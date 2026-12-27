"""Phase 3 SupabaseSyncAdapter unit tests (TDD Red -> Verify -> Green)."""

from __future__ import annotations

import unittest
from dataclasses import dataclass
from typing import Any

from ledger_services.adapters.supabase.sync_adapter import (
    DELTA_PAGE_SIZE,
    SupabaseSyncAdapter,
    quote_postgrest_value,
)
from ledger_services.domain.money import paise
from ledger_services.domain.types import (
    EntityId,
    IdempotencyKey,
    IsoDate,
    Transaction,
)
from ledger_services.ports import SyncCursors, TableSyncCursor


@dataclass
class _FakeResponse:
    data: Any = None
    error: Any = None


class _FakeQuery:
    def __init__(self, table: str, store: dict[str, list[dict[str, Any]]], log: list[str]) -> None:
        self._table = table
        self._store = store
        self._log = log
        self._or_filter: str | None = None
        self._gt_filter: tuple[str, str] | None = None
        self._user_id: str | None = None
        self._limit: int | None = None
        self._single = False

    def select(self, _cols: str) -> _FakeQuery:
        return self

    def eq(self, col: str, val: str) -> _FakeQuery:
        if col == "user_id":
            self._user_id = val
        return self

    def order(self, col: str, ascending: bool = True) -> _FakeQuery:
        self._log.append(f"order:{self._table}:{col}:{ascending}")
        return self

    def limit(self, count: int) -> _FakeQuery:
        self._limit = count
        return self

    def or_(self, expr: str) -> _FakeQuery:
        self._or_filter = expr
        self._log.append(f"or:{self._table}:{expr}")
        return self

    def gt(self, col: str, val: str) -> _FakeQuery:
        self._gt_filter = (col, val)
        self._log.append(f"gt:{self._table}:{col}:{val}")
        return self

    def maybe_single(self) -> _FakeQuery:
        self._single = True
        return self

    def upsert(self, rows: Any, on_conflict: str | None = None) -> _FakeQuery:
        count = len(rows) if isinstance(rows, list) else 1
        self._log.append(f"upsert:{self._table}:{on_conflict}:{count}")
        return self

    def execute(self) -> _FakeResponse:
        rows = list(self._store.get(self._table, []))
        if self._user_id is not None:
            rows = [r for r in rows if r.get("user_id") == self._user_id]
        if self._single:
            return _FakeResponse(data=rows[0] if rows else None, error=None)
        if self._limit is not None:
            rows = rows[: self._limit]
        return _FakeResponse(data=rows, error=None)


class _FakeSupabaseClient:
    def __init__(self, user_id: str | None, store: dict[str, list[dict[str, Any]]]) -> None:
        self.user_id = user_id
        self.store = store
        self.log: list[str] = []

    def from_(self, table: str) -> _FakeQuery:
        return _FakeQuery(table, self.store, self.log)


class TestSupabaseSyncAdapter(unittest.TestCase):
    def test_quote_postgrest_value_escapes_and_blocks_control_chars(self) -> None:
        self.assertEqual(quote_postgrest_value('a"b\\c'), '"a\\"b\\\\c"')
        with self.assertRaises(ValueError):
            quote_postgrest_value("bad\x00value")

    def test_rejects_push_when_unauthenticated(self) -> None:
        client = _FakeSupabaseClient(user_id=None, store={})
        adapter = SupabaseSyncAdapter(client=client, get_user_id=lambda: None)
        tx = Transaction(
            id=EntityId("t1"),
            idempotency_key=IdempotencyKey("k1"),
            type="expense",
            amount_paise=paise(10000),
            category="Groceries & Supermarket",
            method="UPI",
            date=IsoDate("2026-12-25"),
            note="Milk",
            updated_at="2026-12-25T10:00:00Z",
        )
        res = adapter.push_transactions((tx,))
        self.assertFalse(res.ok)
        assert not res.ok
        self.assertEqual(res.error.code, "SYNC_ERROR")

    def test_chunks_upserts_and_uses_composite_conflict_key(self) -> None:
        client = _FakeSupabaseClient(user_id="u1", store={})
        adapter = SupabaseSyncAdapter(client=client, get_user_id=lambda: "u1")
        items = tuple(
            Transaction(
                id=EntityId(f"t-{i}"),
                idempotency_key=IdempotencyKey(f"k-{i}"),
                type="expense",
                amount_paise=paise(100),
                category="Coffee / Tea & Cafes",
                method="UPI",
                date=IsoDate("2026-12-25"),
                note="Chai",
                updated_at="2026-12-25T10:00:00Z",
            )
            for i in range(205)
        )
        res = adapter.push_transactions(items)
        self.assertTrue(res.ok)
        upserts = [entry for entry in client.log if entry.startswith("upsert:transactions:")]
        self.assertEqual(
            upserts,
            [
                "upsert:transactions:user_id,idempotency_key:200",
                "upsert:transactions:user_id,idempotency_key:5",
            ],
        )

    def test_pull_delta_uses_composite_cursor_and_maps_rows(self) -> None:
        store = {
            "transactions": [
                {
                    "id": "t2",
                    "user_id": "u1",
                    "idempotency_key": "k2",
                    "type": "expense",
                    "direction": None,
                    "amount_paise": "16511",
                    "category": "Groceries & Supermarket",
                    "method": "UPI",
                    "tx_date": "2026-12-25",
                    "note": "Lulu Daily",
                    "recurring_id": None,
                    "updated_at": "2026-12-25T12:00:00Z",
                    "deleted_at": None,
                }
            ],
            "recurring_rules": [],
            "user_settings": [],
        }
        client = _FakeSupabaseClient(user_id="u1", store=store)
        adapter = SupabaseSyncAdapter(client=client, get_user_id=lambda: "u1")
        cursors = SyncCursors(
            transactions=TableSyncCursor(updated_at="2026-12-25T10:00:00Z", id="t1")
        )
        res = adapter.pull_delta(cursors=cursors)
        self.assertTrue(res.ok)
        assert res.ok
        self.assertEqual(len(res.value.transactions), 1)
        self.assertEqual(res.value.transactions[0].amount_paise, 16511)
        self.assertEqual(res.value.next_cursors.transactions.id, "t2")  # type: ignore[union-attr]
        self.assertFalse(res.value.has_more)
        self.assertIn(
            (
                'or:transactions:updated_at.gt."2026-12-25T10:00:00Z",'
                'and(updated_at.eq."2026-12-25T10:00:00Z",id.gt."t1")'
            ),
            client.log,
        )
        self.assertGreater(DELTA_PAGE_SIZE, 0)


if __name__ == "__main__":
    unittest.main()
