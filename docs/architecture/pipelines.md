# Data & Quality-Gate Pipelines

## 1. Ingestion Pipelines (Input → Domain Drafts)

```mermaid
flowchart LR
  subgraph Inputs
    Voice["Voice (Web Speech API)"]
    Text["Typed Natural Language"]
    Receipt["Receipt Photo (JPEG/PNG/WebP)"]
    PDF["PDF Bill (<= 3 pages)"]
    CSV["Bank Statement CSV"]
    XLSX["Bank Statement XLSX"]
  end

  subgraph Extraction
    NLP["parseNaturalEntries / parse_natural_entries"]
    OCR["WebScannerAdapter (Tesseract WASM) / ServerScannerAdapter (pytesseract)"]
    PDFX["pdf.js / pypdf"]
    ZIP["safe_extract_xlsx_xml (V8 limits)"]
  end

  subgraph Domain
    Bill["parseBillText / parse_bill_text"]
    Stmt["parseStatementCsv / parse_statement_csv"]
    Drafts["TransactionDraft[] (integer Paise)"]
  end

  Voice --> NLP --> Drafts
  Text --> NLP
  Receipt --> OCR --> Bill --> Drafts
  PDF --> PDFX --> Bill
  CSV --> Stmt --> Drafts
  XLSX --> ZIP --> Stmt
```

## 2. Persistence & Aggregation Pipeline

1. **Client Validation:** Reject `amountPaise <= 0`, blank categories, and mismatched `ownerId`.
2. **Local Write-Ahead Log (Python V3):** Persist `LocalSnapshot` + `outbox` entries locally before any network call.
3. **Chunked Idempotent Push:** Upsert in `200`-row chunks with `on_conflict="user_id,idempotency_key"` so retries never create duplicates.
4. **Incremental Rollup Trigger:** On `INSERT`/`UPDATE`/`DELETE` in `public.transactions`, `trg_tx_refresh_rollup()` refreshes `public.monthly_rollups` using the sargable date-range query from `0003_security_and_indexes.sql`.
5. **Delta Pull:** Fetch `500`-row pages ordered by `(updated_at ASC, id ASC)` using the composite cursor indexes, then merge by `updated_at` timestamp (V5).

## 3. Quality-Gate Pipelines

### Frontend (TypeScript / React)

```powershell
npm run format:check   # Prettier (100-col, ignores .env* and services/)
npm run lint           # ESLint + strict import boundary rules
npm run typecheck      # tsc --noEmit (strict)
npm test               # Vitest unit tests
npm run build          # Production Vite build (emits dist/tessdata/eng.traineddata.gz)
```

### Backend (Python 3.11+)

```powershell
$env:PYTHONPATH = "services"
black --check services         # line-length = 100
ruff check services            # E, F, I, B, UP, S, SIM rules (S101 ignored in tests/)
mypy services/ledger_services  # strict = true
lint-imports                   # Enforces api -> adapters -> application -> ports -> domain
pytest services/tests -v       # Unit & security regression tests (unittest + pytest compatible)
```
