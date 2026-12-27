# आRTHIC (Ledger)

A local-first, multi-tenant INR personal finance tracker built with **React 18, TypeScript, Vite, and Supabase**. Designed around strict **Hexagonal (Ports & Adapters) Architecture**, exact integer-paise arithmetic, offline-capable sync, and on-device receipt/statement parsing.

---

## Features

- **Exact INR Accounting:** All money values are stored and computed as integer `Paise` (`number` on client, `bigint` in Postgres) to eliminate floating-point drift.
- **Offline-First Storage & Cloud Sync:** Local snapshots persist in IndexedDB (isolated per authenticated user) and sync incrementally to Supabase Postgres using per-table keyset cursors (`updated_at`, `id`), soft deletes (`deleted_at`), and client-generated `idempotency_key` UUIDs.
- **Zero-Trust Multi-Tenancy:** Every user-owned Postgres table enforces Row Level Security (`auth.uid() = user_id`). Google OAuth handles sign-in.
- **Smart Entry & Parsing:**
  - Multi-entry English natural-language Quick Add (`src/core/nlp.ts`)
  - Web Speech API voice entry (`src/adapters/web/webSpeechAdapter.ts`)
  - On-device PDF & image receipt OCR using bundled `pdfjs-dist` and `tesseract.js` (`src/adapters/web/webScannerAdapter.ts`)
  - Zero-dependency `.xlsx` and `.csv` Indian bank statement importer (`src/ui/utils/statementReader.ts` + `src/core/statementParser.ts`)
- **Views:** Overview (budget, trends, due bills), Activity (filter/search/edit/bulk-recategorize), Savings (all-time breakdown & interest), Recurring (due windows & reconciliation), and Insights (6-month trend & CSV export).
- **Privacy Toggle:** One-click hide/show numbers mode in the top bar.

---

## Tech Stack

| Layer                   | Technology                                                                                         |
| ----------------------- | -------------------------------------------------------------------------------------------------- |
| **UI & Build**          | React 18, TypeScript 5.6 (`strict`, `noUncheckedIndexedAccess`), Vite 6                            |
| **Auth & Cloud DB**     | Supabase Auth (Google OAuth), PostgreSQL with RLS & incremental rollup triggers                    |
| **Local Storage**       | IndexedDB (per-user snapshot isolation)                                                            |
| **On-Device OCR / PDF** | `tesseract.js` 6 (bundled `@tesseract.js-data/eng`), `pdfjs-dist` 4                                |
| **Quality Gate**        | Prettier 3, ESLint 9 (strict TS + import-boundary rules), Vitest 4                                 |
| **Future Services**     | Python 3.11+ tooling pre-configured in `pyproject.toml` (`black`, `ruff`, `mypy`, `import-linter`) |

---

## Architecture Overview

Dependencies flow strictly in one direction, enforced automatically by ESLint (`eslint.config.js`):

```text
src/core/  →  src/ports/  →  src/application/  →  src/adapters/  →  src/ui/
```

| Folder                 | Role                                                                                                                                              | Key Constraint                                                                                                             |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `src/core/`            | Pure domain types, `Paise` math, dates, categories, rollups, NLP, bill/statement parsers, CSV export                                              | Zero imports from React, DOM, Supabase, or outer layers                                                                    |
| `src/ports/`           | Hexagonal interfaces (`StoragePort`, `SyncPort`, `SpeechPort`, `ScannerPort`)                                                                     | May import types from `@core/*` only                                                                                       |
| `src/application/`     | Use cases & sync/outbox orchestration (`LedgerService`)                                                                                           | Zero React, DOM, or adapter imports                                                                                        |
| `src/adapters/`        | Concrete web (`indexedDbStorage`, `webScannerAdapter`, `webSpeechAdapter`) and Supabase (`supabaseClient`, `supabaseSyncAdapter`) implementations | Must not import `@ui/*`                                                                                                    |
| `src/ui/`              | React components, hooks (`useLedgerController`), CSS tokens (`tokens.css`)                                                                        | Must not import `@supabase/*`, `@adapters/supabase/*`, or `@adapters/web/*`, or access `localStorage`/`indexedDB` directly |
| `supabase/migrations/` | Versioned Postgres schema, RLS policies, indexes, and rollup triggers                                                                             | Additive migrations only after initial apply                                                                               |
| `tests/`               | Vitest unit tests for `core` and `application`                                                                                                    | Mirrors `src/` structure                                                                                                   |

See [`ARCHITECTURE_RULEBOOK.md`](./ARCHITECTURE_RULEBOOK.md) for the authoritative engineering contract and [`VULNERABILITY_REMEDIATION_PLAN.md`](./VULNERABILITY_REMEDIATION_PLAN.md) for the current prioritized hardening roadmap.

---

## Quick Start

```bash
# 1. Install dependencies
npm install

# 2. Configure environment variables
cp .env.example .env.local
# Fill in VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY (never use service_role)

# 3. Apply database migrations (in Supabase SQL Editor, in order)
#    supabase/migrations/0001_init.sql
#    supabase/migrations/0002_monthly_rollups_trigger.sql

# 4. Run the full verification gate
npm run check

# 5. Start the local dev server
npm run dev
```

For full onboarding, debugging, and deployment instructions, see [`DEVELOPMENT.md`](./DEVELOPMENT.md) and [`SUPABASE_SETUP.md`](./SUPABASE_SETUP.md).

---

## Available Scripts

| Command                | Description                                                         |
| ---------------------- | ------------------------------------------------------------------- |
| `npm run dev`          | Start Vite dev server (HMR)                                         |
| `npm run build`        | Type-check (`tsc --noEmit`) and build production bundle to `dist/`  |
| `npm run preview`      | Preview the production build locally                                |
| `npm run format`       | Format all files with Prettier                                      |
| `npm run format:check` | Check formatting without modifying files                            |
| `npm run lint`         | Run ESLint + hexagonal import-boundary checks on `src` and `tests`  |
| `npm run typecheck`    | Run strict TypeScript type-checking (`tsc --noEmit`)                |
| `npm test`             | Run Vitest unit tests once                                          |
| `npm run test:watch`   | Run Vitest in watch mode                                            |
| `npm run check`        | Run full gate: `format:check && lint && typecheck && test && build` |

---

## Contributing

Contributions are welcome! Before opening a pull request, please read [`CONTRIBUTING.md`](./CONTRIBUTING.md) for branch naming rules, commit conventions, architectural boundaries, and the mandatory verification gate.

---

## Security Notes

- **Never** commit `.env.local`, OAuth client secrets, or Supabase `service_role` keys.
- Only `VITE_SUPABASE_URL` and the public `VITE_SUPABASE_ANON_KEY` belong in client environments.
- Never expose developer terminology (`IndexedDB`, `LocalStorage`, `pdf.js`, `Tesseract.js`, `RLS`, raw UUIDs) in user-facing UI strings.
- See [`VULNERABILITY_REMEDIATION_PLAN.md`](./VULNERABILITY_REMEDIATION_PLAN.md) for known open security/scale items (`V1`–`V12`) tracked for remediation.
