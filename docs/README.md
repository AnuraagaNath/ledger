# Ledger (आrthic) — Documentation

Technical documentation covering the clean hexagonal architecture, UML diagrams, processing pipelines, and per-module deep dives for both the **React + TypeScript** frontend (`src/`) and the **Python 3.11+ FastAPI** backend (`services/ledger_services/`).

## Architecture (`docs/architecture/`)

- [Architecture Overview](architecture/overview.md) — Layer boundaries, dependency rules, dual-stack layout, and security guarantees (`V1`–`V12`).
- [Class Diagrams](architecture/class-diagrams.md) — Mermaid UML class diagrams for domain entities, ports, `LedgerService`, adapters, and API components.
- [Sequence Diagrams](architecture/sequence-diagrams.md) — Mermaid sequence diagrams for local-first writes, delta sync, receipt OCR, voice entry, and statement import.
- [Pipelines](architecture/pipelines.md) — End-to-end data pipelines, OCR/PDF/XLSX pipelines, and quality/test gates.

## Modules (`docs/modules/`)

- [Domain Core](modules/domain-core.md) — `types`, `money`, `dates`, `categories`, `csv_export`, `ledger`, `recurring`.
- [NLP & Voice Input](modules/nlp-and-voice.md) — `WebSpeechAdapter` and multi-entry natural-language parser.
- [OCR & PDF Scanner](modules/ocr-and-pdf-scanner.md) — Browser Tesseract WASM (`WebScannerAdapter`), Vite `tesseractDataPlugin`, and server-side `ServerScannerAdapter` with V8 `.xlsx` zip-bomb protection.
- [Statement Parser](modules/statement-parser.md) — Bank CSV parser, row classifier, and recurring candidate detector.
- [Application & Sync](modules/application-and-sync.md) — `LedgerService`, `IndexedDbStorageAdapter`, `SupabaseSyncAdapter`, and offline outbox durability.
- [FastAPI Backend & Client](modules/fastapi-backend.md) — `create_app()`, `main.py` ASGI entrypoint, `SupabaseTokenVerifier`, and `PythonApiClient`.
