"""Layer 2: LedgerService application use-cases.

Security & durability fixes enforced here:
- V3: Every mutation persists LocalSnapshot + outbox via storage.save() BEFORE cloud push.
- V4: mark_recurring_paid saves the transaction and advanced RecurringRule atomically in one save().
- V5: sync_from_cloud merges incoming rows by updated_at timestamp (never overwrites newer edits).
- V11: reconcile diff compares value fields rather than object identity.
"""

from __future__ import annotations

import datetime as dt
from collections.abc import Callable, Sequence
from dataclasses import dataclass, replace
from typing import Protocol

from ledger_services.domain.dates import advance_due_date, month_key
from ledger_services.domain.recurring import reconcile_recurring_from_transactions
from ledger_services.domain.types import (
    AppError,
    EntityId,
    IdempotencyKey,
    IsoDate,
    Paise,
    PaymentMethod,
    RecurrenceFrequency,
    RecurringRule,
    Result,
    Transaction,
    TransactionDraft,
    TransactionType,
    UserSettings,
    err,
    ok,
)
from ledger_services.ports import (
    LocalSnapshot,
    OutboxEntityKind,
    OutboxItem,
    StoragePort,
    SyncPort,
    TableSyncCursor,
)


@dataclass(frozen=True)
class LedgerDependencies:
    storage: StoragePort
    now_iso: Callable[[], str]
    generate_id: Callable[[], str]
    sync: SyncPort | None = None


@dataclass(frozen=True)
class NewRecurringDraft:
    name: str
    amount_paise: Paise
    frequency: RecurrenceFrequency
    next_due: IsoDate
    category: str
    method: PaymentMethod
    is_autopay: bool
    is_savings: bool


@dataclass(frozen=True)
class RecurringUpdate(NewRecurringDraft):
    is_active: bool


@dataclass(frozen=True)
class AddTransactionOptions:
    dedupe: bool = False
    reconcile: bool = False


@dataclass(frozen=True)
class UpdateTransactionOptions:
    apply_category_to_same_name: bool = False


class _VersionedEntity(Protocol):
    @property
    def id(self) -> EntityId: ...

    @property
    def updated_at(self) -> str: ...


def _parse_iso_timestamp(value: str) -> float:
    normalized = value[:-1] + "+00:00" if value.endswith("Z") else value
    try:
        parsed = dt.datetime.fromisoformat(normalized)
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=dt.UTC)
        return parsed.timestamp()
    except ValueError:
        return 0.0


def _merge_by_updated_at(
    store: dict[EntityId, _VersionedEntity],
    incoming: _VersionedEntity,
) -> None:
    existing = store.get(incoming.id)
    if existing is None or _parse_iso_timestamp(incoming.updated_at) >= _parse_iso_timestamp(
        existing.updated_at
    ):
        store[incoming.id] = incoming


def find_same_name_category_matches(
    transactions: Sequence[Transaction],
    source_id: EntityId,
    note: str,
    next_category: str,
    tx_type: TransactionType,
) -> list[Transaction]:
    normalized_note = note.strip().lower()
    trimmed_category = next_category.strip()
    if not normalized_note or not trimmed_category:
        return []
    return [
        tx
        for tx in transactions
        if not tx.deleted_at
        and tx.id != source_id
        and tx.type == tx_type
        and tx.note.strip().lower() == normalized_note
        and tx.category.strip() != trimmed_category
    ]


def _natural_key(date: str, tx_type: str, amount_paise: int, category: str, note: str) -> str:
    return f"{date}|{tx_type}|{amount_paise}|{category.strip().lower()}|{note.strip().lower()}"


def _with_recent_usage(
    settings: UserSettings,
    drafts: Sequence[Transaction],
    now: str,
) -> UserSettings:
    recent: list[str] = []
    incoming = [d.category.strip() for d in reversed(drafts) if d.category.strip()]
    for category in (*incoming, *settings.recent_categories):
        if category not in recent:
            recent.append(category)
        if len(recent) >= 8:
            break
    last_method = drafts[-1].method if drafts else settings.last_payment_method
    return replace(
        settings,
        recent_categories=tuple(recent),
        last_payment_method=last_method,
        updated_at=now,
    )


def _usage_changed(prev: UserSettings, nxt: UserSettings) -> bool:
    return (
        prev.last_payment_method != nxt.last_payment_method
        or prev.recent_categories != nxt.recent_categories
    )


def _rule_schedule_changed(prev: RecurringRule, nxt: RecurringRule) -> bool:
    return (
        prev.last_paid_ym != nxt.last_paid_ym
        or prev.last_paid_date != nxt.last_paid_date
        or prev.next_due != nxt.next_due
    )


def create_empty_snapshot(now_iso: str, owner_id: str | None = None) -> LocalSnapshot:
    return LocalSnapshot(
        owner_id=owner_id,
        transactions=(),
        recurring=(),
        outbox=(),
        settings=UserSettings(
            budget_paise=Paise(0),
            theme="system",
            show_paise=False,
            last_payment_method="UPI",
            recent_categories=(),
            updated_at=now_iso,
        ),
    )


class LedgerService:
    def __init__(self, deps: LedgerDependencies) -> None:
        self._deps = deps

    def _validate_snapshot_owner(self, snapshot: LocalSnapshot) -> Result[None]:
        if self._deps.sync is None:
            return ok(None)
        user_id = self._deps.sync.get_current_user_id()
        if snapshot.owner_id != user_id:
            return err(
                AppError(
                    code="SYNC_ERROR",
                    message="This device’s saved ledger belongs to a different account.",
                )
            )
        return ok(None)

    def _enqueue(
        self,
        existing: Sequence[OutboxItem],
        kind: OutboxEntityKind,
        entity_ids: Sequence[str],
        now: str,
    ) -> tuple[OutboxItem, ...]:
        items = list(existing)
        existing_keys = {(item.kind, item.entity_id) for item in items}
        for entity_id in entity_ids:
            if (kind, entity_id) not in existing_keys:
                items.append(
                    OutboxItem(
                        id=self._deps.generate_id(),
                        kind=kind,
                        entity_id=entity_id,
                        queued_at=now,
                    )
                )
                existing_keys.add((kind, entity_id))
        return tuple(items)

    def _persist_then_push(
        self,
        snapshot: LocalSnapshot,
        tx_items: tuple[Transaction, ...] = (),
        rule_items: tuple[RecurringRule, ...] = (),
        push_settings: bool = False,
    ) -> Result[LocalSnapshot]:
        """V3: Always commit locally with outbox BEFORE any network push."""
        saved = self._deps.storage.save(snapshot)
        if not saved.ok:
            return saved

        if self._deps.sync is None or self._deps.sync.get_current_user_id() is None:
            return ok(snapshot)

        outbox = snapshot.outbox
        changed_outbox = False

        if tx_items:
            push_res = self._deps.sync.push_transactions(tx_items)
            if push_res.ok:
                pushed_ids = {t.id for t in tx_items}
                outbox = tuple(
                    item
                    for item in outbox
                    if not (item.kind == "transaction" and item.entity_id in pushed_ids)
                )
                changed_outbox = True

        if rule_items:
            push_res = self._deps.sync.push_recurring(rule_items)
            if push_res.ok:
                pushed_ids = {r.id for r in rule_items}
                outbox = tuple(
                    item
                    for item in outbox
                    if not (item.kind == "recurring" and item.entity_id in pushed_ids)
                )
                changed_outbox = True

        if push_settings:
            push_res = self._deps.sync.push_settings(snapshot.settings)
            if push_res.ok:
                outbox = tuple(item for item in outbox if item.kind != "settings")
                changed_outbox = True

        if not changed_outbox:
            return ok(snapshot)

        slimmed = replace(snapshot, outbox=outbox)
        slim_saved = self._deps.storage.save(slimmed)
        if not slim_saved.ok:
            return ok(snapshot)
        return ok(slimmed)

    def load_or_init(self, owner_id: str | None = None) -> Result[LocalSnapshot]:
        loaded = self._deps.storage.load(owner_id)
        if not loaded.ok:
            return loaded
        if loaded.value is not None:
            if loaded.value.owner_id != owner_id:
                return err(
                    AppError(
                        code="SYNC_ERROR",
                        message="This device’s saved ledger belongs to a different account.",
                    )
                )
            return ok(replace(loaded.value, owner_id=owner_id))
        empty = create_empty_snapshot(self._deps.now_iso(), owner_id)
        saved = self._deps.storage.save(empty)
        if not saved.ok:
            return saved
        return ok(empty)

    def add_transactions(
        self,
        snapshot: LocalSnapshot,
        drafts: Sequence[TransactionDraft],
        options: AddTransactionOptions | None = None,
    ) -> Result[LocalSnapshot]:
        ownership = self._validate_snapshot_owner(snapshot)
        if not ownership.ok:
            return ownership
        opts = options or AddTransactionOptions()
        positive = [d for d in drafts if d.amount_paise > 0 and d.category.strip()]
        if not positive:
            return err(
                AppError(
                    code="VALIDATION_ERROR",
                    message="Enter at least one valid entry above ₹0.",
                )
            )

        valid = positive
        if opts.dedupe:
            seen = {
                _natural_key(t.date, t.type, t.amount_paise, t.category, t.note)
                for t in snapshot.transactions
                if not t.deleted_at
            }
            deduped: list[TransactionDraft] = []
            for d in positive:
                key = _natural_key(d.date, d.type, d.amount_paise, d.category, d.note)
                if key not in seen:
                    seen.add(key)
                    deduped.append(d)
            if not deduped:
                return err(
                    AppError(
                        code="VALIDATION_ERROR",
                        message="These entries are already in your ledger.",
                    )
                )
            valid = deduped

        now = self._deps.now_iso()
        today = IsoDate(now[:10])
        created = tuple(
            Transaction(
                id=EntityId(self._deps.generate_id()),
                idempotency_key=IdempotencyKey(self._deps.generate_id()),
                type=d.type,
                direction=d.direction,
                amount_paise=d.amount_paise,
                category=d.category.strip(),
                method=d.method,
                date=d.date,
                note=d.note.strip(),
                recurring_id=d.recurring_id,
                created_at=now,
                updated_at=now,
                deleted_at=None,
            )
            for d in valid
        )
        transactions = snapshot.transactions + created
        outbox = self._enqueue(snapshot.outbox, "transaction", [t.id for t in created], now)

        recurring = snapshot.recurring
        changed_rules: list[RecurringRule] = []
        if opts.reconcile:
            reconciled = reconcile_recurring_from_transactions(recurring, transactions, today)
            next_rules: list[RecurringRule] = []
            for prev, rule in zip(snapshot.recurring, reconciled, strict=True):
                if not _rule_schedule_changed(prev, rule):
                    next_rules.append(prev)
                else:
                    stamped = replace(rule, updated_at=now)
                    changed_rules.append(stamped)
                    next_rules.append(stamped)
            recurring = tuple(next_rules)
            if changed_rules:
                outbox = self._enqueue(outbox, "recurring", [r.id for r in changed_rules], now)

        usage = _with_recent_usage(snapshot.settings, created, now)
        settings = snapshot.settings
        push_settings = False
        if _usage_changed(snapshot.settings, usage):
            settings = usage
            outbox = self._enqueue(outbox, "settings", ["self"], now)
            push_settings = True

        next_snapshot = replace(
            snapshot,
            transactions=transactions,
            recurring=recurring,
            settings=settings,
            outbox=outbox,
        )
        return self._persist_then_push(
            next_snapshot,
            tx_items=created,
            rule_items=tuple(changed_rules),
            push_settings=push_settings,
        )

    def update_transaction(
        self,
        snapshot: LocalSnapshot,
        transaction_id: EntityId,
        draft: TransactionDraft,
        options: UpdateTransactionOptions | None = None,
    ) -> Result[LocalSnapshot]:
        ownership = self._validate_snapshot_owner(snapshot)
        if not ownership.ok:
            return ownership
        if draft.amount_paise <= 0 or not draft.category.strip():
            return err(AppError(code="VALIDATION_ERROR", message="Enter a valid amount above ₹0."))
        opts = options or UpdateTransactionOptions()
        now = self._deps.now_iso()
        next_category = draft.category.strip()
        next_note = draft.note.strip()
        matching_ids = (
            {
                tx.id
                for tx in find_same_name_category_matches(
                    snapshot.transactions, transaction_id, next_note, next_category, draft.type
                )
            }
            if opts.apply_category_to_same_name
            else set()
        )
        updated: Transaction | None = None
        changed: list[Transaction] = []
        next_txs: list[Transaction] = []
        for tx in snapshot.transactions:
            if tx.deleted_at:
                next_txs.append(tx)
            elif tx.id == transaction_id:
                updated = replace(
                    tx,
                    type=draft.type,
                    direction=draft.direction,
                    amount_paise=draft.amount_paise,
                    category=next_category,
                    method=draft.method,
                    date=draft.date,
                    note=next_note,
                    recurring_id=draft.recurring_id,
                    created_at=tx.created_at or tx.updated_at,
                    updated_at=now,
                    deleted_at=None,
                )
                changed.append(updated)
                next_txs.append(updated)
            elif tx.id in matching_ids:
                bulk = replace(
                    tx,
                    category=next_category,
                    created_at=tx.created_at or tx.updated_at,
                    updated_at=now,
                    deleted_at=None,
                )
                changed.append(bulk)
                next_txs.append(bulk)
            else:
                next_txs.append(tx)
        if updated is None:
            return err(
                AppError(code="NOT_FOUND", message="That entry is no longer in your ledger.")
            )

        outbox = self._enqueue(snapshot.outbox, "transaction", [t.id for t in changed], now)
        usage = _with_recent_usage(snapshot.settings, (updated,), now)
        settings = snapshot.settings
        push_settings = False
        if _usage_changed(snapshot.settings, usage):
            settings = usage
            outbox = self._enqueue(outbox, "settings", ["self"], now)
            push_settings = True

        next_snapshot = replace(
            snapshot,
            transactions=tuple(next_txs),
            settings=settings,
            outbox=outbox,
        )
        return self._persist_then_push(
            next_snapshot,
            tx_items=tuple(changed),
            push_settings=push_settings,
        )

    def soft_delete_transaction(
        self,
        snapshot: LocalSnapshot,
        transaction_id: EntityId,
    ) -> Result[LocalSnapshot]:
        ownership = self._validate_snapshot_owner(snapshot)
        if not ownership.ok:
            return ownership
        now = self._deps.now_iso()
        updated: Transaction | None = None
        next_txs: list[Transaction] = []
        for tx in snapshot.transactions:
            if tx.id == transaction_id:
                updated = replace(tx, updated_at=now, deleted_at=now)
                next_txs.append(updated)
            else:
                next_txs.append(tx)
        if updated is None:
            return err(AppError(code="NOT_FOUND", message="Transaction not found."))

        outbox = self._enqueue(snapshot.outbox, "transaction", [transaction_id], now)
        next_snapshot = replace(snapshot, transactions=tuple(next_txs), outbox=outbox)
        return self._persist_then_push(next_snapshot, tx_items=(updated,))

    def add_recurring_rule(
        self,
        snapshot: LocalSnapshot,
        draft: NewRecurringDraft,
    ) -> Result[LocalSnapshot]:
        ownership = self._validate_snapshot_owner(snapshot)
        if not ownership.ok:
            return ownership
        if draft.amount_paise <= 0 or not draft.name.strip():
            return err(
                AppError(code="VALIDATION_ERROR", message="Enter a valid name and amount above ₹0.")
            )
        now = self._deps.now_iso()
        rule = RecurringRule(
            id=EntityId(self._deps.generate_id()),
            idempotency_key=IdempotencyKey(self._deps.generate_id()),
            name=draft.name.strip(),
            amount_paise=draft.amount_paise,
            frequency=draft.frequency,
            next_due=draft.next_due,
            category=draft.category.strip(),
            method=draft.method,
            is_autopay=draft.is_autopay,
            is_savings=draft.is_savings,
            is_active=True,
            updated_at=now,
            deleted_at=None,
        )
        outbox = self._enqueue(snapshot.outbox, "recurring", [rule.id], now)
        next_snapshot = replace(snapshot, recurring=(*snapshot.recurring, rule), outbox=outbox)
        return self._persist_then_push(next_snapshot, rule_items=(rule,))

    def update_recurring_rule(
        self,
        snapshot: LocalSnapshot,
        rule_id: EntityId,
        draft: RecurringUpdate,
    ) -> Result[LocalSnapshot]:
        ownership = self._validate_snapshot_owner(snapshot)
        if not ownership.ok:
            return ownership
        if draft.amount_paise <= 0 or not draft.name.strip():
            return err(
                AppError(code="VALIDATION_ERROR", message="Enter a valid name and amount above ₹0.")
            )
        now = self._deps.now_iso()
        updated: RecurringRule | None = None
        next_rules: list[RecurringRule] = []
        for rule in snapshot.recurring:
            if rule.id == rule_id and not rule.deleted_at:
                updated = replace(
                    rule,
                    name=draft.name.strip(),
                    amount_paise=draft.amount_paise,
                    frequency=draft.frequency,
                    next_due=draft.next_due,
                    category=draft.category.strip(),
                    method=draft.method,
                    is_autopay=draft.is_autopay,
                    is_savings=draft.is_savings,
                    is_active=draft.is_active,
                    updated_at=now,
                )
                next_rules.append(updated)
            else:
                next_rules.append(rule)
        if updated is None:
            return err(AppError(code="NOT_FOUND", message="That bill is no longer in your ledger."))

        outbox = self._enqueue(snapshot.outbox, "recurring", [rule_id], now)
        next_snapshot = replace(snapshot, recurring=tuple(next_rules), outbox=outbox)
        return self._persist_then_push(next_snapshot, rule_items=(updated,))

    def soft_delete_recurring(
        self,
        snapshot: LocalSnapshot,
        rule_id: EntityId,
    ) -> Result[LocalSnapshot]:
        ownership = self._validate_snapshot_owner(snapshot)
        if not ownership.ok:
            return ownership
        now = self._deps.now_iso()
        updated: RecurringRule | None = None
        next_rules: list[RecurringRule] = []
        for rule in snapshot.recurring:
            if rule.id == rule_id and not rule.deleted_at:
                updated = replace(rule, is_active=False, updated_at=now, deleted_at=now)
                next_rules.append(updated)
            else:
                next_rules.append(rule)
        if updated is None:
            return err(AppError(code="NOT_FOUND", message="That bill is no longer in your ledger."))

        outbox = self._enqueue(snapshot.outbox, "recurring", [rule_id], now)
        next_snapshot = replace(snapshot, recurring=tuple(next_rules), outbox=outbox)
        return self._persist_then_push(next_snapshot, rule_items=(updated,))

    def mark_recurring_paid(
        self,
        snapshot: LocalSnapshot,
        rule_id: EntityId,
        paid_date: IsoDate,
    ) -> Result[LocalSnapshot]:
        """V4: Commit the created transaction and advanced rule atomically in one save()."""
        ownership = self._validate_snapshot_owner(snapshot)
        if not ownership.ok:
            return ownership
        rule = next((r for r in snapshot.recurring if r.id == rule_id and not r.deleted_at), None)
        if rule is None:
            return err(AppError(code="NOT_FOUND", message="Recurring rule not found."))

        now = self._deps.now_iso()
        next_rule = replace(
            rule,
            last_paid_date=paid_date,
            last_paid_ym=month_key(paid_date),
            next_due=advance_due_date(rule.next_due, rule.frequency),
            updated_at=now,
        )
        created_tx = Transaction(
            id=EntityId(self._deps.generate_id()),
            idempotency_key=IdempotencyKey(self._deps.generate_id()),
            type="savings" if rule.is_savings else "expense",
            amount_paise=rule.amount_paise,
            category=rule.category,
            method=rule.method,
            date=paid_date,
            note=rule.name,
            recurring_id=rule.id,
            created_at=now,
            updated_at=now,
            deleted_at=None,
        )

        outbox = self._enqueue(snapshot.outbox, "transaction", [created_tx.id], now)
        outbox = self._enqueue(outbox, "recurring", [next_rule.id], now)

        usage = _with_recent_usage(snapshot.settings, (created_tx,), now)
        settings = snapshot.settings
        push_settings = False
        if _usage_changed(snapshot.settings, usage):
            settings = usage
            outbox = self._enqueue(outbox, "settings", ["self"], now)
            push_settings = True

        next_snapshot = replace(
            snapshot,
            transactions=(*snapshot.transactions, created_tx),
            recurring=tuple(next_rule if r.id == rule_id else r for r in snapshot.recurring),
            settings=settings,
            outbox=outbox,
        )
        return self._persist_then_push(
            next_snapshot,
            tx_items=(created_tx,),
            rule_items=(next_rule,),
            push_settings=push_settings,
        )

    def update_settings(
        self,
        snapshot: LocalSnapshot,
        next_settings: UserSettings,
    ) -> Result[LocalSnapshot]:
        ownership = self._validate_snapshot_owner(snapshot)
        if not ownership.ok:
            return ownership
        now = self._deps.now_iso()
        stamped = replace(next_settings, updated_at=now)
        outbox = self._enqueue(snapshot.outbox, "settings", ["self"], now)
        next_snapshot = replace(snapshot, settings=stamped, outbox=outbox)
        return self._persist_then_push(next_snapshot, push_settings=True)

    def flush_outbox(self, snapshot: LocalSnapshot) -> Result[LocalSnapshot]:
        if self._deps.sync is None:
            return ok(snapshot)
        ownership = self._validate_snapshot_owner(snapshot)
        if not ownership.ok:
            return ownership
        if not snapshot.outbox or self._deps.sync.get_current_user_id() is None:
            return ok(snapshot)

        remaining = list(snapshot.outbox)
        tx_ids = {item.entity_id for item in remaining if item.kind == "transaction"}
        if tx_ids:
            tx_items = tuple(t for t in snapshot.transactions if t.id in tx_ids)
            res = self._deps.sync.push_transactions(tx_items)
            if not res.ok:
                return res
            remaining = [item for item in remaining if item.kind != "transaction"]

        rec_ids = {item.entity_id for item in remaining if item.kind == "recurring"}
        if rec_ids:
            rule_items = tuple(r for r in snapshot.recurring if r.id in rec_ids)
            res = self._deps.sync.push_recurring(rule_items)
            if not res.ok:
                return res
            remaining = [item for item in remaining if item.kind != "recurring"]

        if any(item.kind == "settings" for item in remaining):
            res = self._deps.sync.push_settings(snapshot.settings)
            if not res.ok:
                return res
            remaining = [item for item in remaining if item.kind != "settings"]

        next_snapshot = replace(snapshot, outbox=tuple(remaining))
        saved = self._deps.storage.save(next_snapshot)
        if not saved.ok:
            return saved
        return ok(next_snapshot)

    def sync_from_cloud(self, snapshot: LocalSnapshot) -> Result[LocalSnapshot]:
        """V5: Conflict-safe delta sync that never overwrites newer local rows with stale ones."""
        if self._deps.sync is None:
            return ok(snapshot)
        ownership = self._validate_snapshot_owner(snapshot)
        if not ownership.ok:
            return ownership
        if not snapshot.owner_id:
            return err(AppError(code="SYNC_ERROR", message="Not signed in."))

        flushed = self.flush_outbox(snapshot)
        if not flushed.ok:
            return flushed

        tx_map: dict[EntityId, Transaction] = {t.id: t for t in flushed.value.transactions}
        rec_map: dict[EntityId, RecurringRule] = {r.id: r for r in flushed.value.recurring}

        def same_table_cursor(a: TableSyncCursor | None, b: TableSyncCursor | None) -> bool:
            return (a.updated_at if a else None) == (b.updated_at if b else None) and (
                a.id if a else None
            ) == (b.id if b else None)

        cursors = flushed.value.sync_cursors
        cursor = flushed.value.last_sync_cursor if cursors else None
        next_settings = flushed.value.settings
        max_pages = 100

        for _ in range(max_pages):
            delta = self._deps.sync.pull_delta(cursor, cursors)
            if not delta.ok:
                return delta

            for incoming_tx in delta.value.transactions:
                _merge_by_updated_at(tx_map, incoming_tx)  # type: ignore[arg-type]
            for incoming_rule in delta.value.recurring:
                _merge_by_updated_at(rec_map, incoming_rule)  # type: ignore[arg-type]
            if delta.value.settings is not None and _parse_iso_timestamp(
                delta.value.settings.updated_at
            ) >= _parse_iso_timestamp(next_settings.updated_at):
                next_settings = delta.value.settings

            next_cursors = delta.value.next_cursors
            if next_cursors is not None:
                progressed = not same_table_cursor(
                    next_cursors.transactions, cursors.transactions if cursors else None
                ) or not same_table_cursor(
                    next_cursors.recurring, cursors.recurring if cursors else None
                )
            else:
                progressed = delta.value.next_cursor != cursor
            cursors = next_cursors or cursors
            cursor = delta.value.next_cursor
            has_more = (
                delta.value.has_more
                or delta.value.has_more_transactions
                or delta.value.has_more_recurring
            )
            if not has_more or not progressed:
                break

        next_snapshot = LocalSnapshot(
            owner_id=flushed.value.owner_id,
            transactions=tuple(tx_map.values()),
            recurring=tuple(rec_map.values()),
            settings=next_settings,
            outbox=flushed.value.outbox,
            last_sync_cursor=cursor,
            sync_cursors=cursors,
        )
        saved = self._deps.storage.save(next_snapshot)
        if not saved.ok:
            return saved
        return ok(next_snapshot)
