# Contributing to आRTHIC (Ledger)

Thank you for contributing! This project follows a strict, layered architecture and a mandatory verification gate so it stays safe, maintainable, and ready to scale from local-first personal use to multi-tenant cloud deployment.

Before writing code, skim [`ARCHITECTURE_RULEBOOK.md`](./ARCHITECTURE_RULEBOOK.md) (the authoritative design contract) and [`DEVELOPMENT.md`](./DEVELOPMENT.md) (local setup).

---

## 1. Branch Strategy & Naming Rules

`main` is the **protected production branch**. Never commit or push directly to `main`—all changes must go through a Pull Request.

### Branch Prefixes

Create a new branch from the latest `main` using lowercase kebab-case:

| Prefix             | When to Use                                         | Example                                  |
| ------------------ | --------------------------------------------------- | ---------------------------------------- |
| `feat/<scope>`     | New user-facing feature or capability               | `feat/monthly-rollup-reads`              |
| `fix/<scope>`      | Bug fix or sync/calculation correction              | `fix/mark-recurring-paid-atomic`         |
| `security/<scope>` | Security hardening, RLS, CSP, or sanitization       | `security/revoke-rollup-rpc`             |
| `refactor/<scope>` | Internal code restructuring with no behavior change | `refactor/move-statement-reader-adapter` |
| `perf/<scope>`     | Performance, indexing, or bundle-size improvements  | `perf/sargable-rollup-query`             |
| `docs/<scope>`     | Documentation-only changes                          | `docs/update-supabase-setup`             |
| `test/<scope>`     | Adding or improving tests                           | `test/delta-sync-conflicts`              |
| `chore/<scope>`    | Configs, dependencies, formatting, CI               | `chore/prettierignore-env`               |

### Branch Workflow

```bash
git checkout main
git pull origin main
git checkout -b feat/your-short-topic
# ... make small, focused commits ...
npm run check
git push -u origin feat/your-short-topic
```

Keep branches **small and single-purpose** (one logical slice per PR). Delete your branch after it merges.

---

## 2. Commit Message Convention

Follow **Conventional Commits** (`<type>(<scope>): <imperative summary>`):

```text
feat(sync): add per-table keyset cursors for delta sync
fix(ledger): persist local snapshot before pushing to cloud
security(db): revoke public execute on refresh_monthly_rollup_for
refactor(scanner): move xlsx parser behind adapter port
docs(contributing): document branch naming and PR checklist
test(core): cover CSV formula injection escaping
chore(format): ignore .env files in prettierignore
```

- Keep the subject line under ~72 characters, imperative mood, no trailing period.
- Reference issue or vulnerability IDs in the body when applicable (e.g., `Fixes V1 in VULNERABILITY_REMEDIATION_PLAN.md`).

---

## 3. Architectural & Coding Rules (Non-Negotiable)

All rules below are enforced by `eslint.config.js`, `tsconfig.json`, and code review:

1. **Strict Hexagonal Dependency Flow:**
   - `src/core/` → pure TypeScript only. **No** `@ports`, `@application`, `@adapters`, `@ui`, `react`, `react-dom`, `@supabase/*`, or browser globals (`window`, `document`, `localStorage`, `indexedDB`, `navigator`).
   - `src/ports/` → interfaces only. May import types from `@core/*` only. No browser globals.
   - `src/application/` → orchestrates `@core` + `@ports`. **No** React, DOM, Supabase, or concrete adapters. No browser globals.
   - `src/adapters/` → concrete implementations (IndexedDB, Supabase, OCR, Speech). **No** `@ui/*`.
   - `src/ui/` → React components, hooks, CSS. **No** `@supabase/*`, `@adapters/supabase/*`, `@adapters/web/*`, `localStorage`, or `indexedDB`.
2. **Exact Integer Arithmetic for Money:**
   - Always use the branded `Paise` type (`number` integer on client, `bigint` in Postgres).
   - Convert floats to paise only at input boundaries (`toPaise`) and format only at display boundaries (`formatINR`). Never accumulate floating-point rupees.
3. **Zero `any` & Explicit Errors:**
   - `@typescript-eslint/no-explicit-any` is an **error**.
   - Return typed `Result<T, AppError>` (`ok(...)` / `err(...)`) for expected failures. No silent `catch {}` blocks.
   - Keep `strict: true` and `noUncheckedIndexedAccess: true` passing cleanly.
4. **Formatting (`.prettierrc.json`):**
   - `printWidth: 100`, `tabWidth: 2`, `semi: true`, `singleQuote: true`, `trailingComma: "all"`, `arrowParens: "always"`.
5. **Security & Zero-Trust Rules:**
   - Never commit `.env.local`, OAuth secrets, or Supabase `service_role` keys.
   - Every new user-owned Postgres table **must** enable RLS (`auth.uid() = user_id` for `SELECT`, `INSERT`, `UPDATE`, `DELETE`).
   - Any new `SECURITY DEFINER` Postgres function **must** set `search_path = public` and explicitly `REVOKE EXECUTE ... FROM PUBLIC, anon, authenticated` unless intended as a client RPC (with `auth.uid()` enforcement).
   - Keep scanner workers (`pdfjs-dist`, `tesseract.js`) bundled from pinned npm dependencies—never load executable scanner code from runtime CDNs.
6. **Product-First UI Copy:**
   - Never leak developer terms (`IndexedDB`, `LocalStorage`, `Supabase`, `pdf.js`, `Tesseract.js`, `RLS`, raw UUIDs) into user-visible text.
7. **Database Migrations:**
   - Never edit an already-applied migration (`0001_init.sql`, `0002_monthly_rollups_trigger.sql`). Always add a new numbered migration (`0003_*.sql`, `0004_*.sql`, ...).
   - Never use `OFFSET` pagination or non-sargable filters (`to_char(tx_date, ...)`) on hot tables; use composite indexes starting with `user_id`.
8. **Future Python Services (`services/`):**
   - Must follow `pyproject.toml`: `black --check .`, `ruff check .`, `lint-imports`, and `mypy .` (strict).

---

## 4. Change-Control Gate

Before implementing a large feature, schema change, or refactor outside an approved slice:

1. Open an issue or PR description stating:
   - **What** behavior or schema changes
   - **Which layer(s)** are affected (`core`, `ports`, `application`, `adapters`, `ui`, `supabase`)
   - **Scale / security impact** (indexes, RLS, sync payload, bundle size)
   - **Trade-offs** considered
2. Wait for alignment if the change alters data schemas, auth flows, or sync contracts.

---

## 5. Testing Requirements

- Add or update Vitest tests in `tests/core/` for any pure domain change (money, dates, NLP, bill/statement parsing, CSV export, ledger rollups, recurring rules).
- Add or update Vitest tests in `tests/application/` for any `LedgerService` change (outbox ordering, account isolation, bulk updates, delta sync pagination, conflict handling).
- Use strict mock implementations of `StoragePort` and `SyncPort`—never require live network or Supabase credentials in unit tests.

---

## 6. Mandatory Verification Gate (Before Opening a PR)

Run the full check suite locally and ensure **every command exits with `0`**:

```bash
npm run format:check   # Prettier formatting check
npm run lint           # ESLint + hexagonal import boundaries
npm run typecheck      # tsc --noEmit (strict)
npm test               # vitest run
npm run build          # tsc --noEmit && vite build
```

Shortcut: `npm run check` runs all five in sequence.

---

## 7. Pull Request Checklist

Copy or verify these items in every PR:

- [ ] Branch created from latest `main` using the correct prefix (`feat/`, `fix/`, `security/`, etc.).
- [ ] PR is focused on one logical change / slice.
- [ ] Commit messages follow Conventional Commits.
- [ ] `npm run check` passes locally with zero errors and zero new warnings.
- [ ] New/updated logic includes Vitest unit tests.
- [ ] No secrets, `.env.local`, or `service_role` keys included.
- [ ] If touching `supabase/migrations/`: migration is additive, RLS is enabled on user-owned tables, and `SECURITY DEFINER` permissions are locked down.
- [ ] If touching `src/ui/`: no developer jargon exposed, light/dark modes and mobile/desktop layouts checked.
- [ ] PR description explains **what changed**, **why**, and **how to test**.
