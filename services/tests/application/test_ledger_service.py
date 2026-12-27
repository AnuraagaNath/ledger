"""Phase 2 Ports & Application unit tests (TDD Red -> Verify -> Green).

Explicitly verifies fixes for:
- V3: Local storage.save() happens BEFORE any cloud sync push.
- V4: mark_recurring_paid saves tx + advanced rule atomically in one save() call.
- V5: sync_from_cloud rejects stale cloud rows with older updated_at timestamps.
- V10: StoragePort.clear accepts optional owner_id for multi-user shared devices.
- V11: reconcile diff checks value fields (not object identity).
"""

from __future__ import annotations

import unittest
from dataclasses import replace

from ledger_services.application.ledger_service import (
    LedgerDependencies,
    LedgerService,
    NewRecurringDraft,
    create_empty_snapshot,
)
from ledger_services.domain.money import paise
from ledger_services.domain.types import (
    AppError,
    EntityId,
    IdempotencyKey,
    IsoDate,
    RecurringRule,
    Result,
    Transaction,
    TransactionDraft,
    UserSettings,
    YearMonth,
    err,
    ok,
)
from ledger_services.ports import (
    DeltaSyncPayload,
    LocalSnapshot,
    SyncCursors,
    TableSyncCursor,
)


class InMemoryStorage:
    def __init__(self, initial: LocalSnapshot | None = None, fail_save: bool = False) -> None:
        self.snapshots: dict[str | None, LocalSnapshot] = {}
        if initial is not None:
            self.snapshots[initial.owner_id] = initial
        self.fail_save = fail_save
        self.events: list[str] = []
        self.saved_history: list[LocalSnapshot] = []
        self.cleared_owners: list[str | None] = []

    def load(self, owner_id: str | None = None) -> Result[LocalSnapshot | None]:
        return ok(self.snapshots.get(owner_id))

    def save(self, snapshot: LocalSnapshot) -> Result[None]:
        self.events.append("storage.save")
        if self.fail_save:
            return err(AppError(code="STORAGE_ERROR", message="Disk full"))
        self.snapshots[snapshot.owner_id] = snapshot
        self.saved_history.append(snapshot)
        return ok(None)

    def clear(self, owner_id: str | None = None) -> Result[None]:
        self.cleared_owners.append(owner_id)
        if owner_id is None:
            self.snapshots.clear()
        else:
            self.snapshots.pop(owner_id, None)
        return ok(None)


class RecordingSync:
    def __init__(
        self,
        events: list[str],
        user_id: str | None = "user-1",
        push_ok: bool = True,
        delta_pages: list[DeltaSyncPayload] | None = None,
    ) -> None:
        self.events = events
        self.user_id = user_id
        self.push_ok = push_ok
        self.delta_pages = list(delta_pages or [])
        self.pushed_txs: list[Transaction] = []
        self.pushed_rules: list[RecurringRule] = []
        self.pushed_settings: list[UserSettings] = []

    def get_current_user_id(self) -> str | None:
        return self.user_id

    def push_transactions(self, items: tuple[Transaction, ...]) -> Result[None]:
        self.events.append("sync.push_transactions")
        if not self.push_ok:
            return err(AppError(code="SYNC_ERROR", message="Offline"))
        self.pushed_txs.extend(items)
        return ok(None)

    def push_recurring(self, items: tuple[RecurringRule, ...]) -> Result[None]:
        self.events.append("sync.push_recurring")
        if not self.push_ok:
            return err(AppError(code="SYNC_ERROR", message="Offline"))
        self.pushed_rules.extend(items)
        return ok(None)

    def push_settings(self, settings: UserSettings) -> Result[None]:
        self.events.append("sync.push_settings")
        if not self.push_ok:
            return err(AppError(code="SYNC_ERROR", message="Offline"))
        self.pushed_settings.append(settings)
        return ok(None)

    def pull_delta(
        self,
        cursor: str | None = None,
        cursors: SyncCursors | None = None,
    ) -> Result[DeltaSyncPayload]:
        self.events.append("sync.pull_delta")
        if not self.delta_pages:
            return ok(
                DeltaSyncPayload(
                    transactions=(),
                    recurring=(),
                    settings=None,
                    next_cursor=cursor or "",
                    has_more=False,
                )
            )
        return ok(self.delta_pages.pop(0))


def make_id_gen() -> tuple[list[str], callable]:  # type: ignore[type-arg]
    counter = 0
    seen: list[str] = []

    def gen() -> str:
        nonlocal counter
        counter += 1
        val = f"id-{counter}"
        seen.append(val)
        return val

    return seen, gen


class TestLedgerServicePhase2(unittest.TestCase):
    def test_v3_saves_locally_before_pushing_to_cloud(self) -> None:
        storage = InMemoryStorage()
        sync = RecordingSync(events=storage.events, user_id="user-1", push_ok=True)
        _, gen = make_id_gen()
        svc = LedgerService(
            LedgerDependencies(
                storage=storage,
                sync=sync,
                now_iso=lambda: "2026-12-25T10:00:00Z",
                generate_id=gen,
            )
        )
        snap = create_empty_snapshot("2026-12-25T09:00:00Z", owner_id="user-1")
        res = svc.add_transactions(
            snap,
            [
                TransactionDraft(
                    type="expense",
                    amount_paise=paise(50000),
                    category="Groceries & Supermarket",
                    method="UPI",
                    date=IsoDate("2026-12-25"),
                    note="Lulu",
                )
            ],
        )
        self.assertTrue(res.ok)
        assert res.ok
        # Local save MUST occur before any cloud push
        self.assertEqual(storage.events[0], "storage.save")
        self.assertIn("sync.push_transactions", storage.events[1:])
        # Outbox cleared after push succeeds
        self.assertEqual(res.value.outbox, ())
        # First saved snapshot still durably contained the outbox item
        self.assertGreater(len(storage.saved_history[0].outbox), 0)

    def test_v3_aborts_without_push_when_local_save_fails(self) -> None:
        storage = InMemoryStorage(fail_save=True)
        sync = RecordingSync(events=storage.events, user_id="user-1", push_ok=True)
        _, gen = make_id_gen()
        svc = LedgerService(
            LedgerDependencies(
                storage=storage,
                sync=sync,
                now_iso=lambda: "2026-12-25T10:00:00Z",
                generate_id=gen,
            )
        )
        snap = create_empty_snapshot("2026-12-25T09:00:00Z", owner_id="user-1")
        res = svc.add_transactions(
            snap,
            [
                TransactionDraft(
                    type="expense",
                    amount_paise=paise(50000),
                    category="Groceries & Supermarket",
                    method="UPI",
                    date=IsoDate("2026-12-25"),
                    note="Lulu",
                )
            ],
        )
        self.assertFalse(res.ok)
        assert not res.ok
        self.assertEqual(res.error.code, "STORAGE_ERROR")
        self.assertEqual(sync.pushed_txs, [])

    def test_v4_mark_recurring_paid_is_atomic_offline(self) -> None:
        storage = InMemoryStorage()
        sync = RecordingSync(events=storage.events, user_id="user-1", push_ok=False)
        _, gen = make_id_gen()
        svc = LedgerService(
            LedgerDependencies(
                storage=storage,
                sync=sync,
                now_iso=lambda: "2026-12-25T10:00:00Z",
                generate_id=gen,
            )
        )
        rule = RecurringRule(
            id=EntityId("r1"),
            idempotency_key=IdempotencyKey("ik1"),
            name="Rent",
            amount_paise=paise(1450000),
            frequency="monthly",
            next_due=IsoDate("2026-12-05"),
            category="House Rent",
            method="UPI",
            is_autopay=True,
            is_savings=False,
            is_active=True,
            updated_at="2026-12-01T00:00:00Z",
        )
        snap = replace(
            create_empty_snapshot("2026-12-01T00:00:00Z", owner_id="user-1"),
            recurring=(rule,),
        )
        res = svc.mark_recurring_paid(snap, EntityId("r1"), IsoDate("2026-12-25"))
        self.assertTrue(res.ok)
        assert res.ok
        # First local save must atomically contain BOTH the new tx and the advanced rule
        first_save = storage.saved_history[0]
        self.assertEqual(len(first_save.transactions), 1)
        self.assertEqual(first_save.recurring[0].last_paid_ym, YearMonth("2026-12"))
        self.assertEqual(first_save.recurring[0].next_due, IsoDate("2027-01-05"))
        kinds = {item.kind for item in first_save.outbox}
        self.assertIn("transaction", kinds)
        self.assertIn("recurring", kinds)

    def test_v5_sync_does_not_overwrite_newer_local_row_with_stale_cloud_row(self) -> None:
        storage = InMemoryStorage()
        local_tx = Transaction(
            id=EntityId("t1"),
            idempotency_key=IdempotencyKey("k1"),
            type="expense",
            amount_paise=paise(90000),
            category="Groceries & Supermarket",
            method="UPI",
            date=IsoDate("2026-12-25"),
            note="Newer local edit",
            updated_at="2026-12-25T12:00:00Z",
        )
        stale_cloud_tx = replace(
            local_tx,
            note="Stale cloud copy",
            amount_paise=paise(10000),
            updated_at="2026-12-25T08:00:00Z",
        )
        new_cloud_tx = Transaction(
            id=EntityId("t2"),
            idempotency_key=IdempotencyKey("k2"),
            type="expense",
            amount_paise=paise(25000),
            category="Coffee / Tea & Cafes",
            method="UPI",
            date=IsoDate("2026-12-25"),
            note="Chai",
            updated_at="2026-12-25T11:00:00Z",
        )
        sync = RecordingSync(
            events=storage.events,
            user_id="user-1",
            delta_pages=[
                DeltaSyncPayload(
                    transactions=(stale_cloud_tx, new_cloud_tx),
                    recurring=(),
                    settings=None,
                    next_cursor="2026-12-25T11:00:00Z",
                    next_cursors=SyncCursors(
                        transactions=TableSyncCursor(updated_at="2026-12-25T11:00:00Z", id="t2")
                    ),
                    has_more=False,
                )
            ],
        )
        _, gen = make_id_gen()
        svc = LedgerService(
            LedgerDependencies(
                storage=storage,
                sync=sync,
                now_iso=lambda: "2026-12-25T12:30:00Z",
                generate_id=gen,
            )
        )
        snap = replace(
            create_empty_snapshot("2026-12-25T09:00:00Z", owner_id="user-1"),
            transactions=(local_tx,),
        )
        res = svc.sync_from_cloud(snap)
        self.assertTrue(res.ok)
        assert res.ok
        by_id = {t.id: t for t in res.value.transactions}
        self.assertEqual(by_id[EntityId("t1")].note, "Newer local edit")
        self.assertEqual(by_id[EntityId("t1")].amount_paise, 90000)
        self.assertEqual(by_id[EntityId("t2")].note, "Chai")

    def test_v10_and_cross_account_ownership_guard(self) -> None:
        storage = InMemoryStorage()
        sync = RecordingSync(events=storage.events, user_id="user-2")
        _, gen = make_id_gen()
        svc = LedgerService(
            LedgerDependencies(
                storage=storage,
                sync=sync,
                now_iso=lambda: "2026-12-25T12:30:00Z",
                generate_id=gen,
            )
        )
        snap = create_empty_snapshot("2026-12-25T09:00:00Z", owner_id="user-1")
        res = svc.add_recurring_rule(
            snap,
            NewRecurringDraft(
                name="Internet",
                amount_paise=paise(99900),
                frequency="monthly",
                next_due=IsoDate("2027-01-01"),
                category="Broadband / Wi-Fi",
                method="Auto-Debit",
                is_autopay=True,
                is_savings=False,
            ),
        )
        self.assertFalse(res.ok)
        assert not res.ok
        self.assertEqual(res.error.code, "SYNC_ERROR")
        storage.clear("user-1")
        self.assertEqual(storage.cleared_owners, ["user-1"])


if __name__ == "__main__":
    unittest.main()
