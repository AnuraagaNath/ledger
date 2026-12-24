# Ledger — Architecture & Engineering Rulebook

> **Standard:** Principal / 20+ YOE Software Architecture  
> **Scale Target:** Designed to scale cleanly from **1 user (local-first)** to **millions of concurrent users (cloud-native)**  
> **Scope:** Phase 1 (Vite + React + TypeScript + Supabase) → Phase 2 (Expo React Native + Google Play Store) → Phase 3 (Scaled API/Worker Services)  
> **Status:** Authoritative contract for every build, refactor, PR, and feature addition.

---

## 1. Core Architectural Principles

1. **First-Principles Engineering (No Sacred Cows)**  
   Never treat previous architecture, schemas, or code decisions as ground truth. Re-evaluate every assumption against current requirements, scale targets, and failure modes, and choose the cleanest, most durable route.
2. **Strict Separation of Concerns (Layered / Hexagonal Architecture)**  
   Enforce one-way dependency flow across layers via automated import lint rules:
   - `src/core/` (Domain): Pure TypeScript value objects, entities, and business rules. **Zero** imports from `application`, `ports`, `adapters`, `ui`, React, DOM, or Supabase.
   - `src/ports/` (Contracts): Minimal TypeScript interfaces (`StoragePort`, `SyncPort`, `SpeechPort`, `ScannerPort`). May import types from `core` only.
   - `src/application/` (Use Cases): Orchestrates `core` + `ports` to perform business operations (e.g., `addTransactions`, `reconcileStatements`, `syncWithCloud`). **Zero** React or DOM imports.
   - `src/adapters/` (Infrastructure): Concrete implementations (IndexedDB, Supabase, Web Speech, Camera/OCR, and later Expo native adapters). Implements `ports`; never imported by `core` or `application`.
   - `src/ui/` & `src/features/` (Presentation): React components, hooks, and CSS design tokens. Calls `application` use-cases only; never touches Supabase or raw storage directly.
3. **Exact Integer Arithmetic for Money**  
   Currency is modeled as a `Paise` value type (integer `number` on client, `bigint` in Postgres). Floating-point rupees exist **only** at display/input boundaries (`toPaise`, `formatINR`). Never accumulate floats.
4. **Millions-of-Users Scale Readiness**  
   Every data model, query, and sync pattern must be safe at 10M+ users:
   - **Stateless Horizontal Scaling:** Zero in-memory server session state; authenticate via short-lived JWTs (Supabase Auth / OAuth).
   - **Keyset (Cursor) Pagination:** Never use `OFFSET` on large transaction lists. Always paginate by composite key `(user_id, tx_date DESC, id DESC)`.
   - **Composite Indexing & Partitioning Path:** Index all hot queries with `user_id` leading (`(user_id, tx_date DESC, id DESC)`, `(user_id, updated_at)` for delta sync). Partition `transactions` by `user_id` hash or `tx_date` range when single-node Postgres exceeds tens of millions of rows.
   - **Pre-Aggregated Rollups:** Maintain `monthly_rollups` per `(user_id, ym)` so dashboard loads stay **O(1)** instead of scanning full transaction history on every open.
   - **Idempotency Keys:** Write commands carry a client-generated `idempotency_key` (`uuid`) so network retries on flaky mobile connections never create duplicate ledger rows.
   - **Delta Sync & Soft Deletes:** Sync only rows where `updated_at > last_sync_cursor`, using `deleted_at` tombstones so deletions propagate reliably across devices.
   - **Async Heavy Processing at Scale:** Keep initial client JS lean; offload heavy bulk statement parsing, PDF OCR, or AI categorization to async background workers/queues behind `ScannerPort` when scale demands.
   - **CDN Edge Delivery & Observability:** Serve static web bundles from CDN/GitHub Pages with immutable hashed assets; track p95 latency, error rate, sync lag, and structured logs (never logging PII or bank account numbers).
5. **Zero-Trust Multi-Tenant Security**  
   Enforce Row Level Security (`auth.uid() = user_id` for `SELECT`, `INSERT`, `UPDATE`, `DELETE`) on every user-owned table. Never ship service-role keys, OAuth secrets, or bank header PII in client bundles or logs.
   Partition browser snapshots by authenticated user and reject sync when the snapshot owner differs from the active session. Bundle scanner workers and language data from pinned dependencies; do not execute scanner code from runtime CDNs.
6. **Schema-Validated Boundaries & Explicit Failures**  
   Validate all external data (user input, CSV/XLSX rows, OCR text, cache reads, API responses) before entering domain state. No silent `catch {}` blocks; return typed `Result<T, AppError>` where failures are expected.
7. **Product-First UX (Third-Party Ready)**  
   Never expose developer terminology (`IndexedDB`, `LocalStorage`, `pdf.js`, `Tesseract.js`, `RLS`, raw UUIDs) or hardcoded personal data/seeds in user-facing UI. Every empty state guides a new user clearly.

---

## 2. Code Quality, Formatting & Import-Lint Standards

Different runtimes require their native standard tooling:

### Frontend / TypeScript & React (`src/`)

| Concern               | Tool                                         | Config File        | Rule                                                          |
| --------------------- | -------------------------------------------- | ------------------ | ------------------------------------------------------------- |
| **Formatting**        | **Prettier** _(JS/TS equivalent of `black`)_ | `.prettierrc.json` | 100-col max, 2-space indent, single quotes, trailing commas   |
| **Linting**           | **ESLint**                                   | `eslint.config.js` | Strict TS rules, no `any`, no unused vars, React hooks rules  |
| **Import Boundaries** | **ESLint `no-restricted-imports`**           | `eslint.config.js` | Enforces `core` → `ports` → `application` → `adapters` → `ui` |
| **Type Safety**       | **TypeScript (`tsc --noEmit`)**              | `tsconfig.json`    | `strict: true`, `noUncheckedIndexedAccess: true`              |
| **Unit Testing**      | **Vitest**                                   | `package.json`     | Pure tests for all `src/core/` and `src/application/` modules |

### Future Python Backend / Worker Services (`services/`)

When adding Python microservices (e.g., async OCR, analytics, bank statement workers as user count grows):

| Concern                   | Tool              | Config File      | Rule                                                                       |
| ------------------------- | ----------------- | ---------------- | -------------------------------------------------------------------------- |
| **Formatting**            | **Black**         | `pyproject.toml` | `line-length = 100`, target Python 3.11+                                   |
| **Linting & Import Sort** | **Ruff**          | `pyproject.toml` | `E, F, I, B, UP, S, SIM` rules enabled; auto-sort imports                  |
| **Import Boundaries**     | **import-linter** | `pyproject.toml` | `layers` contract: `domain` → `ports` → `application` → `adapters` → `api` |
| **Type Safety**           | **mypy**          | `pyproject.toml` | `strict = true`                                                            |

---

## 3. Target Repository Layout

```text
ledger-phase1/
├── ARCHITECTURE_RULEBOOK.md      # This authoritative contract
├── package.json                  # Dependencies & quality gate scripts
├── tsconfig.json                 # Strict TypeScript compiler config
├── vite.config.ts                # Vite build (base: '/ledger/' for GitHub Pages)
├── .prettierrc.json              # Prettier formatting rules
├── eslint.config.js              # ESLint + strict import boundary rules
├── pyproject.toml                # Black, Ruff, mypy & import-linter for Python services
├── supabase/
│   └── migrations/
│       └── 0001_init.sql         # Multi-tenant schema, indexes, rollups, triggers & RLS
├── src/
│   ├── core/                     # Layer 0: Pure domain models & rules (zero framework imports)
│   │   ├── types.ts              # Branded types, entities, value objects, Result<T, E>
│   │   ├── money.ts              # Integer paise arithmetic & INR formatting
│   │   ├── dates.ts              # ISO date helpers, month shifts, cycle clamping
│   │   ├── categories.ts         # Canonical taxonomy & exact lookup registry
│   │   ├── ledger.ts             # Monthly summaries, savings rollups, 6-month trend
│   │   ├── recurring.ts          # Due-window rules, reconciliation & statement detection
│   │   ├── nlp.ts                # Multi-entry English natural-language parser
│   │   ├── billParser.ts         # Receipt/invoice text → TransactionDraft
│   │   └── statementParser.ts    # Format-agnostic bank statement row classifier
│   ├── ports/                    # Layer 1: Hexagonal interface contracts
│   │   ├── storage.ts
│   │   ├── sync.ts
│   │   ├── speech.ts
│   │   ├── scanner.ts
│   │   └── index.ts
│   ├── application/              # Layer 2: Use-cases & orchestration (zero React/DOM)
│   │   └── ledgerService.ts
│   ├── adapters/                 # Layer 3: Platform implementations (web/supabase/native)
│   └── ui/                       # Layer 4: Design system tokens, primitives & feature views
└── tests/
    └── core/                     # Automated unit tests for core domain invariants
```

---

## 4. Verification Gate (Mandatory Every Iteration)

1. `npm run format:check` (Prettier) — zero formatting drift.
2. `npm run lint` (ESLint + import boundaries) — zero boundary violations or warnings.
3. `npm run typecheck` (`tsc --noEmit`) — zero type errors.
4. `npm test` (`vitest run`) — 100% pass across all core domain invariants.
5. `npm run build` (`vite build`) — clean production bundle.
6. For any Python service under `services/`: `black --check .`, `ruff check .`, `lint-imports`, `mypy .`.

---

## 5. Change-Control Gate (Mandatory)

- **Ask Before Modifying Behavior or Adding Features:** Present the proposed change, affected layer(s), scale impact, and tradeoffs before editing code outside an approved slice.
- **Keep Slices Small & Reversible:**
  1. Rulebook & Architecture Contract _(complete)_
  2. Scale-Ready DB Migration (`0001_init.sql`) + Pure Core Domain (`src/core/`) + Ports (`src/ports/`) + Application Service (`src/application/`) + Tooling Configs + Tests _(current slice)_
  3. Web & Supabase Adapters (`src/adapters/web/`, `src/adapters/supabase/`) + Offline Outbox
  4. React Design System & Feature Views (`src/ui/`, `src/features/`) + Google Login
  5. GitHub Pages CI/CD Workflow + Load/E2E Verification
