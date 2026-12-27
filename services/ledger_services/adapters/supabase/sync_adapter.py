"""Layer 3: SupabaseSyncAdapter implementing SyncPort with keyset cursor pagination."""

from __future__ import annotations

import datetime as dt
from collections.abc import Callable, Sequence
from typing import Any, Protocol

from ledger_services.domain.types import (
    AppError,
    EntityId,
    IdempotencyKey,
    IsoDate,
    Paise,
    RecurringRule,
    Result,
    Transaction,
    UserSettings,
    YearMonth,
    err,
    ok,
)
from ledger_services.ports import DeltaSyncPayload, SyncCursors, TableSyncCursor

DELTA_PAGE_SIZE = 500
UPSERT_CHUNK_SIZE = 200
EPOCH_ISO = "1970-01-01T00:00:00.000Z"


class _SupabaseClientLike(Protocol):
    def from_(self, table: str) -> Any: ...


def quote_postgrest_value(value: str) -> str:
    """Safely quote a value for PostgREST `.or()` filters and reject control characters."""
    if any(ord(ch) < 32 for ch in value):
        raise ValueError("Cursor value contains forbidden control characters.")
    escaped = value.replace("\\", "\\\\").replace('"', '\\"')
    return f'"{escaped}"'


def _parse_ts(value: str) -> float:
    normalized = value[:-1] + "+00:00" if value.endswith("Z") else value
    try:
        parsed = dt.datetime.fromisoformat(normalized)
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=dt.UTC)
        return parsed.timestamp()
    except ValueError:
        return 0.0


def _max_timestamp(current: str, candidate: str | None) -> str:
    if not candidate:
        return current
    return candidate if _parse_ts(candidate) > _parse_ts(current) else current


class SupabaseSyncAdapter:
    """Implements `SyncPort` using a Supabase PostgREST client scoped to the active JWT user."""

    def __init__(
        self,
        client: _SupabaseClientLike,
        get_user_id: Callable[[], str | None],
    ) -> None:
        self._client = client
        self._get_user_id = get_user_id

    def get_current_user_id(self) -> str | None:
        return self._get_user_id()

    def _upsert_in_chunks(
        self,
        table: str,
        rows: Sequence[dict[str, Any]],
        on_conflict: str,
    ) -> Result[None]:
        for start in range(0, len(rows), UPSERT_CHUNK_SIZE):
            chunk = list(rows[start : start + UPSERT_CHUNK_SIZE])
            resp = self._client.from_(table).upsert(chunk, on_conflict=on_conflict).execute()
            if getattr(resp, "error", None):
                return err(
                    AppError(
                        code="SYNC_ERROR",
                        message=str(resp.error),
                        cause=resp.error,
                    )
                )
        return ok(None)

    def push_transactions(self, items: tuple[Transaction, ...]) -> Result[None]:
        user_id = self.get_current_user_id()
        if not user_id:
            return err(AppError(code="SYNC_ERROR", message="Not signed in."))
        rows = [
            {
                "id": t.id,
                "user_id": user_id,
                "idempotency_key": t.idempotency_key,
                "type": t.type,
                "direction": t.direction,
                "amount_paise": int(t.amount_paise),
                "category": t.category,
                "method": t.method,
                "tx_date": t.date,
                "note": t.note,
                "recurring_id": t.recurring_id,
                "updated_at": t.updated_at,
                "deleted_at": t.deleted_at,
            }
            for t in items
        ]
        return self._upsert_in_chunks("transactions", rows, "user_id,idempotency_key")

    def push_recurring(self, items: tuple[RecurringRule, ...]) -> Result[None]:
        user_id = self.get_current_user_id()
        if not user_id:
            return err(AppError(code="SYNC_ERROR", message="Not signed in."))
        rows = [
            {
                "id": r.id,
                "user_id": user_id,
                "idempotency_key": r.idempotency_key,
                "name": r.name,
                "amount_paise": int(r.amount_paise),
                "frequency": r.frequency,
                "next_due": r.next_due,
                "category": r.category,
                "method": r.method,
                "is_autopay": r.is_autopay,
                "is_savings": r.is_savings,
                "is_active": r.is_active,
                "last_paid_ym": r.last_paid_ym,
                "last_paid_date": r.last_paid_date,
                "updated_at": r.updated_at,
                "deleted_at": r.deleted_at,
            }
            for r in items
        ]
        return self._upsert_in_chunks("recurring_rules", rows, "user_id,idempotency_key")

    def push_settings(self, settings: UserSettings) -> Result[None]:
        user_id = self.get_current_user_id()
        if not user_id:
            return err(AppError(code="SYNC_ERROR", message="Not signed in."))
        resp = (
            self._client.from_("user_settings")
            .upsert(
                {
                    "user_id": user_id,
                    "budget_paise": int(settings.budget_paise),
                    "theme": settings.theme,
                    "show_paise": settings.show_paise,
                    "last_payment_method": settings.last_payment_method,
                    "recent_categories": list(settings.recent_categories),
                    "updated_at": settings.updated_at,
                }
            )
            .execute()
        )
        if getattr(resp, "error", None):
            return err(AppError(code="SYNC_ERROR", message=str(resp.error), cause=resp.error))
        return ok(None)

    def _fetch_table_delta(
        self,
        table: str,
        user_id: str,
        table_cursor: TableSyncCursor | None,
        fallback_since: str,
    ) -> Result[list[dict[str, Any]]]:
        query = (
            self._client.from_(table)
            .select("*")
            .eq("user_id", user_id)
            .order("updated_at", ascending=True)
            .order("id", ascending=True)
            .limit(DELTA_PAGE_SIZE)
        )
        try:
            if table_cursor is not None:
                ts = quote_postgrest_value(table_cursor.updated_at)
                row_id = quote_postgrest_value(table_cursor.id)
                query = query.or_(f"updated_at.gt.{ts},and(updated_at.eq.{ts},id.gt.{row_id})")
            else:
                query = query.gt("updated_at", fallback_since)
        except ValueError as exc:
            return err(AppError(code="VALIDATION_ERROR", message=str(exc), cause=exc))

        resp = query.execute()
        if getattr(resp, "error", None):
            return err(AppError(code="SYNC_ERROR", message=str(resp.error), cause=resp.error))
        return ok(list(resp.data or []))

    def pull_delta(
        self,
        cursor: str | None = None,
        cursors: SyncCursors | None = None,
    ) -> Result[DeltaSyncPayload]:
        user_id = self.get_current_user_id()
        if not user_id:
            return err(AppError(code="SYNC_ERROR", message="Not signed in."))

        fallback_since = EPOCH_ISO if cursors is not None else (cursor or EPOCH_ISO)
        tx_res = self._fetch_table_delta(
            "transactions",
            user_id,
            cursors.transactions if cursors else None,
            fallback_since,
        )
        if not tx_res.ok:
            return tx_res

        rec_res = self._fetch_table_delta(
            "recurring_rules",
            user_id,
            cursors.recurring if cursors else None,
            fallback_since,
        )
        if not rec_res.ok:
            return rec_res

        set_resp = (
            self._client.from_("user_settings")
            .select("*")
            .eq("user_id", user_id)
            .maybe_single()
            .execute()
        )
        if getattr(set_resp, "error", None):
            return err(
                AppError(code="SYNC_ERROR", message=str(set_resp.error), cause=set_resp.error)
            )

        tx_rows = tx_res.value
        rec_rows = rec_res.value
        settings_row: dict[str, Any] | None = set_resp.data

        next_cursors = SyncCursors(
            transactions=(
                TableSyncCursor(
                    updated_at=str(tx_rows[-1]["updated_at"]),
                    id=str(tx_rows[-1]["id"]),
                )
                if tx_rows
                else (cursors.transactions if cursors else None)
            ),
            recurring=(
                TableSyncCursor(
                    updated_at=str(rec_rows[-1]["updated_at"]), id=str(rec_rows[-1]["id"])
                )
                if rec_rows
                else (cursors.recurring if cursors else None)
            ),
        )
        next_cursor = _max_timestamp(
            fallback_since,
            next_cursors.transactions.updated_at if next_cursors.transactions else None,
        )
        next_cursor = _max_timestamp(
            next_cursor,
            next_cursors.recurring.updated_at if next_cursors.recurring else None,
        )

        transactions = tuple(
            Transaction(
                id=EntityId(str(r["id"])),
                idempotency_key=IdempotencyKey(str(r["idempotency_key"])),
                type=r["type"],
                direction=r.get("direction"),
                amount_paise=Paise(int(r["amount_paise"])),
                category=str(r["category"]),
                method=r["method"],
                date=IsoDate(str(r["tx_date"])),
                note=str(r["note"]),
                recurring_id=EntityId(str(r["recurring_id"])) if r.get("recurring_id") else None,
                updated_at=str(r["updated_at"]),
                deleted_at=str(r["deleted_at"]) if r.get("deleted_at") else None,
            )
            for r in tx_rows
        )
        recurring = tuple(
            RecurringRule(
                id=EntityId(str(r["id"])),
                idempotency_key=IdempotencyKey(str(r["idempotency_key"])),
                name=str(r["name"]),
                amount_paise=Paise(int(r["amount_paise"])),
                frequency=r["frequency"],
                next_due=IsoDate(str(r["next_due"])),
                category=str(r["category"]),
                method=r["method"],
                is_autopay=bool(r["is_autopay"]),
                is_savings=bool(r["is_savings"]),
                is_active=bool(r["is_active"]),
                last_paid_ym=YearMonth(str(r["last_paid_ym"])) if r.get("last_paid_ym") else None,
                last_paid_date=(
                    IsoDate(str(r["last_paid_date"])) if r.get("last_paid_date") else None
                ),
                updated_at=str(r["updated_at"]),
                deleted_at=str(r["deleted_at"]) if r.get("deleted_at") else None,
            )
            for r in rec_rows
        )
        settings = (
            UserSettings(
                budget_paise=Paise(int(settings_row["budget_paise"])),
                theme=settings_row["theme"],
                show_paise=bool(settings_row["show_paise"]),
                last_payment_method=settings_row["last_payment_method"],
                recent_categories=tuple(settings_row.get("recent_categories") or ()),
                updated_at=str(settings_row["updated_at"]),
            )
            if settings_row is not None
            else None
        )

        has_more_tx = len(tx_rows) == DELTA_PAGE_SIZE
        has_more_rec = len(rec_rows) == DELTA_PAGE_SIZE
        return ok(
            DeltaSyncPayload(
                transactions=transactions,
                recurring=recurring,
                settings=settings,
                next_cursor=next_cursor,
                next_cursors=next_cursors,
                has_more=has_more_tx or has_more_rec,
                has_more_transactions=has_more_tx,
                has_more_recurring=has_more_rec,
            )
        )
