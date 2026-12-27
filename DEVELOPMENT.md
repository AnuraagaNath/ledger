# Development Guide — आRTHIC (Ledger)

Everything a new developer needs to set up, run, understand, debug, and extend this codebase locally.

---

## 1. Prerequisites

- **Node.js** `20+` (LTS recommended) and **npm** `10+`
- **Git**
- **Supabase account** (Free tier works) with a project for Google OAuth + Postgres sync
- **Google Cloud Console** OAuth 2.0 Client ID (Web application) for Google sign-in
- _(Optional, future Python services only)_ Python `3.11+` with `black`, `ruff`, `mypy`, and `import-linter`

---

## 2. Local Environment Setup

```bash
# 1. Clone the repository
git clone <your-repo-url>
cd ledger

# 2. Install dependencies
npm install

# 3. Create your local environment file
cp .env.example .env.local
```

Populate `.env.local`:

```env
VITE_SUPABASE_URL=https://<your-project-ref>.supabase.co
VITE_SUPABASE_ANON_KEY=<your-anon-public-key>
```

> **Security Warning:** Only use the **anon public** key in `.env.local`. Never place a `service_role` key or Google OAuth Client Secret in frontend env vars or GitHub Actions client secrets.

Note: If `VITE_SUPABASE_URL` or `VITE_SUPABASE_ANON_KEY` is missing, `getSupabaseClient()` returns `null`, and the app boots without a configured sync adapter (showing a sign-in configuration message).

---

## 3. Database & OAuth Setup

Follow [`SUPABASE_SETUP.md`](./SUPABASE_SETUP.md) for the step-by-step checklist. In summary:

1. In **Supabase → SQL Editor**, run migrations **in order**:
   - `supabase/migrations/0001_init.sql` (enums, `recurring_rules`, `transactions`, `user_settings`, `monthly_rollups`, indexes, RLS policies)
   - `supabase/migrations/0002_monthly_rollups_trigger.sql` (incremental rollup trigger)
   - _(Any future `0003_*.sql` migrations added to `supabase/migrations/`)_
2. In **Google Cloud Console**, create an OAuth 2.0 Client ID with authorized redirect URI:
   ```text
   https://<project-ref>.supabase.co/auth/v1/callback
   ```
3. In **Supabase → Authentication → Providers → Google**, enable Google and paste your Client ID and Client Secret.
4. In **Supabase → Authentication → URL Configuration**, allow your local dev URL (`http://localhost:5173/**` or `http://localhost:5173/ledger/**` depending on Vite `base`) and your production URL.

---

## 4. Running & Verifying Locally

```bash
npm run dev            # Start Vite dev server (default: http://localhost:5173)
npm run format         # Auto-format with Prettier
npm run format:check   # Verify Prettier formatting
npm run lint           # ESLint + hexagonal import boundaries
npm run typecheck      # Strict TypeScript check (no emit)
npm test               # Run Vitest unit test suite
npm run test:watch     # Watch mode for active TDD
npm run build          # Type-check + build production bundle into dist/
npm run preview        # Serve dist/ locally to verify production build
npm run check          # Run format:check + lint + typecheck + test + build
```

---

## 5. Repository Structure & Path Aliases

TypeScript (`tsconfig.json`) and Vite (`vite.config.ts`) share identical path aliases:

| Alias            | Path                | Layer                                    |
| ---------------- | ------------------- | ---------------------------------------- |
| `@core/*`        | `src/core/*`        | Layer 0: Pure domain                     |
| `@ports/*`       | `src/ports/*`       | Layer 1: Interface contracts             |
| `@application/*` | `src/application/*` | Layer 2: Use cases (`LedgerService`)     |
| `@adapters/*`    | `src/adapters/*`    | Layer 3: Web & Supabase implementations  |
| `@ui/*`          | `src/ui/*`          | Layer 4: React components, hooks, tokens |

### Key Files to Read First

1. **`src/main.tsx`** — Composition root. Instantiates `IndexedDbStorageAdapter`, `SupabaseSyncAdapter`, `WebSpeechAdapter`, `WebScannerAdapter`, wires them into `LedgerService`, and renders `<App />`.
2. **`src/core/types.ts`** — Branded types (`Paise`, `IsoDate`, `YearMonth`, `EntityId`, `IdempotencyKey`), domain entities, and `Result<T, AppError>`.
3. **`src/ports/index.ts`** — Contracts for `StoragePort`, `SyncPort`, `SpeechPort`, `ScannerPort`, `LocalSnapshot`, `OutboxItem`, and `SyncCursors`.
4. **`src/application/ledgerService.ts`** — All state mutations, account-ownership checks (`validateSnapshotOwner`), outbox enqueue/flush, bulk same-name category updates, recurring reconciliation, and paginated delta sync.
5. **`src/adapters/supabase/supabaseSyncAdapter.ts`** — Chunked upserts (`200` rows/batch) on `(user_id, idempotency_key)` and keyset-paginated delta pulls (`500` rows/page) ordered by `(updated_at ASC, id ASC)`.
6. **`src/adapters/web/indexedDbStorage.ts`** — Stores per-user snapshots in `LedgerAppDB` under key `snapshot_v1:user:<ownerId>`.
7. **`src/ui/hooks/useLedgerController.ts`** — React bridge between `LedgerService` and views; manages auth listener, month selection, derived summaries, and UI actions.

---

## 6. How Data Flows End-to-End

```text
User Action (UI component)
  → useLedgerController callback
    → LedgerService method (src/application/ledgerService.ts)
      → validates snapshot owner (account isolation)
      → runs pure domain rules from src/core/
      → updates outbox + calls StoragePort (IndexedDB)
      → calls SyncPort (Supabase upsert / pullDelta)
    ← returns Result<LocalSnapshot, AppError>
  ← updates React state & renders view
```

### Sync Design Details

- **Idempotency:** Every created `Transaction` and `RecurringRule` carries a client-generated `idempotencyKey` UUID. Retries upsert on `unique (user_id, idempotency_key)` so flaky mobile networks don't duplicate entries.
- **Soft Deletes:** Deletions set `deletedAt` instead of hard-deleting rows so tombstones propagate across devices during delta sync.
- **Per-Table Keyset Cursors:** `syncCursors` tracks `{ updatedAt, id }` independently for `transactions` and `recurring`, ensuring tied timestamps never skip rows across pages.
- **Account Isolation:** Browser snapshots are keyed by `ownerId`. `LedgerService.validateSnapshotOwner()` rejects reads/pushes if the snapshot owner differs from the active session.

---

## 7. Common Development Tasks

### Adding a New Feature End-to-End

1. **Domain (`src/core/`):** Add types and pure business logic. Write unit tests in `tests/core/`.
2. **Port (`src/ports/index.ts`):** Only if a new external capability (storage, API, device hardware) is needed.
3. **Use Case (`src/application/ledgerService.ts`):** Add or update a `LedgerService` method returning `Result<LocalSnapshot, AppError>`. Write unit tests in `tests/application/`.
4. **Adapter (`src/adapters/`):** Implement any new port method for web/Supabase.
5. **UI (`src/ui/`):** Call the new use case through `useLedgerController`. Reuse CSS tokens from `src/ui/styles/tokens.css`.
6. **Verify:** Run `npm run check`.

### Adding a Database Migration

1. Create a new numbered file: `supabase/migrations/000N_<short_description>.sql`.
2. Make changes additive and idempotent (`if not exists`, `drop ... if exists` before recreate).
3. Enable RLS and define `auth.uid() = user_id` policies for every user-owned table.
4. For any `SECURITY DEFINER` function, set `set search_path = public` and revoke `EXECUTE` from `public, anon, authenticated` unless explicitly meant to be called via RPC.
5. Update `src/adapters/supabase/supabaseSyncAdapter.ts` row mappers and `src/core/types.ts` if columns change.

### Replacing a Backend or Storage Engine

Because `LedgerService` depends only on `StoragePort` and `SyncPort`, you can swap Supabase for another backend (e.g., Neon Postgres or Cloudflare Workers + D1) or upgrade IndexedDB to normalized object stores by writing a new adapter in `src/adapters/` and wiring it in `src/main.tsx`—zero changes required in `src/core/` or `src/ui/`.

---

## 8. Troubleshooting

| Symptom                                                      | Likely Cause                                            | Fix                                                                                                            |
| ------------------------------------------------------------ | ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `Cloud sign-in is not configured for this build.`            | Missing `VITE_SUPABASE_URL` or `VITE_SUPABASE_ANON_KEY` | Create `.env.local` from `.env.example`, restart `npm run dev`                                                 |
| `npm run format:check` errors on `.env.example`              | `.env*` isn't excluded in `.prettierignore`             | Add `.env*` to `.prettierignore`                                                                               |
| `This device's saved ledger belongs to a different account.` | Snapshot `ownerId` mismatch                             | Sign out and sign back in with the matching account, or clear site data for `LedgerAppDB`                      |
| ESLint `no-restricted-imports` error                         | Layer boundary violation                                | Check the allowed import direction in `eslint.config.js` (`core → ports → application → adapters → ui`)        |
| Assets 404 on GitHub Pages                                   | `vite.config.ts` `base` mismatch                        | Set `base: '/ledger/'` for GitHub Pages subpath hosting, or `base: '/'` for root-domain hosting (e.g., Vercel) |

---

## 9. Deployment Notes

- **Root Domain (Vercel / Netlify / Cloudflare Pages):** Keep `base: '/'` in `vite.config.ts` and configure `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in the platform's environment settings.
- **GitHub Pages (`/<repo>/`):** Set `base: '/ledger/'` in `vite.config.ts`, add the two `VITE_SUPABASE_*` secrets in **Settings → Secrets and variables → Actions**, and configure **Settings → Pages → Source: GitHub Actions**.
- Always add the deployed URL to **Supabase → Authentication → URL Configuration → Redirect URLs**.
