# Module: Application & Sync

Orchestrates domain rules, local persistence, offline outbox queuing, and multi-device Supabase delta sync.

## Source Files

- **Ports:** `src/ports/index.ts`, `services/ledger_services/ports/__init__.py`
- **Application Service:** `src/application/ledgerService.ts`, `services/ledger_services/application/ledger_service.py`
- **Local Storage Adapter:** `src/adapters/web/indexedDbStorage.ts` (`IndexedDbStorageAdapter`)
- **Cloud Sync Adapters:** `src/adapters/supabase/supabaseSyncAdapter.ts`, `services/ledger_services/adapters/supabase/sync_adapter.py`
- **Supabase Client Factory:** `src/adapters/supabase/supabaseClient.ts`
- **DB Security Migration:** `supabase/migrations/0003_security_and_indexes.sql`

## Key Guarantees in Python `LedgerService`

1. **Owner Partitioning (`_validate_snapshot_owner`):** Every mutating and sync operation verifies `snapshot.owner_id == sync.get_current_user_id()`, preventing cross-account data bleed.
2. **Local-First Durability (V3):** `_persist_then_push()` saves `LocalSnapshot` + `outbox` items to `storage.save()` **before** attempting any cloud push. If local save fails, it aborts without pushing. If push succeeds, it removes pushed IDs from `outbox` and saves the slimmed snapshot.
3. **Atomic Recurring Payment (V4):** `mark_recurring_paid()` creates the `Transaction`, advances `RecurringRule.next_due`/`last_paid_ym`/`last_paid_date`, updates recent categories, enqueues all items in `outbox`, and commits in **one** `storage.save()` call.
4. **Conflict-Safe Delta Merge (V5):** `sync_from_cloud()` merges incoming rows using `_parse_iso_timestamp()` / `_merge_by_updated_at()` so stale cloud copies never overwrite newer local edits.
5. **Value-Based Reconciliation Diff (V11):** `_rule_schedule_changed()` compares `(last_paid_ym, last_paid_date, next_due)` rather than object identity.

## IndexedDB Storage (`IndexedDbStorageAdapter`)

- Stores snapshots under user-scoped keys (`snapshot_v1:user:<ownerId>` or legacy `snapshot_v1`).
- **V10 fix:** `clear(ownerId?)` deletes only `snapshotKey(ownerId)` when scoped, or wipes the entire object store when `ownerId` is omitted.

## Supabase Sync Adapter (`SupabaseSyncAdapter`)

- **Chunked Idempotent Upserts:** Sends batches of `200` rows with `on_conflict="user_id,idempotency_key"`.
- **Composite Keyset Pagination:** Fetches `500`-row pages ordered by `(updated_at ASC, id ASC)` using `updated_at.gt.<ts>,and(updated_at.eq.<ts>,id.gt.<id>)`.
- **PostgREST Filter Hardening:** `quote_postgrest_value()` escapes `\` and `"` and rejects ASCII control characters (`ord(ch) < 32`).
- **DB Indexes & Security (`0003_security_and_indexes.sql`):**
  - Revokes `EXECUTE` on `refresh_monthly_rollup_for` and `trg_tx_refresh_rollup` from `public`, `anon`, and `authenticated` (**V1**).
  - Uses sargable date range predicates instead of `to_char(tx_date, 'YYYY-MM')` (**V6**).
  - Adds composite `(user_id, updated_at asc, id asc)` indexes for both `transactions` and `recurring_rules` (**V7**).
