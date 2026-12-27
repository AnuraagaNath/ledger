# Architecture Overview

Ledger (आrthic) uses **Hexagonal / Clean Layered Architecture** with strict one-way dependency rules enforced automatically in both stacks (`eslint.config.js` for TypeScript, `import-linter` in `pyproject.toml` for Python).

## Dual-Stack Layer Map

```mermaid
flowchart TB
  subgraph Client["Frontend (React + TypeScript - src/)"]
    UI["Layer 4: ui/ (Components, Hooks, Modals)"]
    WAD["Layer 3: adapters/web/ (IndexedDB, Tesseract WASM, Web Speech, PythonApiClient)"]
    SAD["Layer 3: adapters/supabase/ (SupabaseSyncAdapter, supabaseClient)"]
    APP["Layer 2: application/ (LedgerService)"]
    PORT["Layer 1: ports/ (StoragePort, SyncPort, SpeechPort, ScannerPort)"]
    CORE["Layer 0: core/ (Pure Domain Logic)"]
  end

  subgraph Backend["Backend (Python 3.11+ - services/ledger_services/)"]
    API["Layer 4: api/ (FastAPI app.py, main.py)"]
    PYAD["Layer 3: adapters/ (SupabaseSyncAdapter, ServerScannerAdapter)"]
    PYAPP["Layer 2: application/ (LedgerService)"]
    PYPORT["Layer 1: ports/ (Protocols & DTOs)"]
    PYDOM["Layer 0: domain/ (Pure Domain Models & Rules)"]
  end

  DB[("Supabase Postgres (RLS + monthly_rollups)")]

  UI --> APP
  UI --> WAD
  WAD --> PORT
  SAD --> PORT
  APP --> PORT
  APP --> CORE
  PORT --> CORE
  WAD -. "HTTPS + Bearer JWT" .-> API
  SAD -. "PostgREST + JWT" .-> DB

  API --> PYAPP
  API --> PYAD
  API --> PYDOM
  PYAD --> PYPORT
  PYAD --> PYDOM
  PYAPP --> PYPORT
  PYAPP --> PYDOM
  PYPORT --> PYDOM
  PYAD -. "PostgREST + JWT" .-> DB
```

## Dependency Rule

Dependencies always point **inward**:

| Layer                     | TypeScript (`src/`) | Python (`services/ledger_services/`) | Allowed Imports                                           |
| ------------------------- | ------------------- | ------------------------------------ | --------------------------------------------------------- |
| **0. Domain**             | `core/`             | `domain/`                            | Standard library only (zero IO, framework, or DB imports) |
| **1. Ports**              | `ports/`            | `ports/`                             | Domain layer only                                         |
| **2. Application**        | `application/`      | `application/`                       | Domain + Ports                                            |
| **3. Adapters**           | `adapters/`         | `adapters/`                          | Domain + Ports + infrastructure SDKs                      |
| **4. Presentation / API** | `ui/`               | `api/`                               | Application + Adapters + Ports + Domain                   |

## Core Engineering & Security Invariants

1. **Exact Integer Money (`Paise`):** Currency is stored as integer paise (`bigint` in Postgres, `NewType("Paise", int)` in Python, branded `number` in TS). Floating-point rupees exist only at input/display boundaries.
2. **Zero-Trust Multi-Tenancy:** Supabase tables enforce Row Level Security (`auth.uid() = user_id`). Browser snapshots are partitioned by `ownerId`; API routes verify `Bearer` JWTs and fail closed when unconfigured.
3. **Explicit Error Values (`Result<T, AppError>`):** Expected failures (validation, parse errors, offline sync, storage failures) return typed `Ok`/`Err` results instead of silent `catch {}` blocks.
4. **Hardened Security Posture (`V1`–`V12`):**
   - **V1:** `supabase/migrations/0003_security_and_indexes.sql` revokes `EXECUTE` on `SECURITY DEFINER` rollup functions from `public`, `anon`, and `authenticated`.
   - **V2:** CSV export neutralizes formula injection (`=`, `+`, `-`, `@`, `\t`, `\r`) in both Python and TypeScript.
   - **V3:** Python `LedgerService` persists `LocalSnapshot` + `outbox` to `storage.save()` **before** any cloud push.
   - **V4:** Python `mark_recurring_paid()` commits the transaction and advanced recurring rule atomically in one `storage.save()` call.
   - **V5:** Python `sync_from_cloud()` merges incoming records by parsed `updated_at` timestamp (rejects stale cloud rows).
   - **V6 & V7:** Sargable date-range rollup query and composite `(user_id, updated_at asc, id asc)` cursor indexes in `0003_security_and_indexes.sql`.
   - **V8:** `safe_extract_xlsx_xml()` limits uploads (`10 MB`), ZIP entries (`100`), per-entry size (`10 MB`), total uncompressed bytes (`20 MB`), streamed chunk reading, and blocks path traversal.
   - **V10:** `StoragePort.clear(ownerId?)` and `IndexedDbStorageAdapter.clear()` isolate per-user deletion and support full store wipe.
   - **V11:** Python recurring reconciliation diffs value fields (`last_paid_ym`, `last_paid_date`, `next_due`) instead of object identity.
   - **V12:** `.prettierignore` excludes `.env*` and `services/`; `index.html` allows user pinch-zoom.
   - _(Note: V3, V4, V5, and V11 are fixed in Python `ledger_service.py`; legacy TS `src/application/ledgerService.ts` retains the original ordering if written to directly.)_
