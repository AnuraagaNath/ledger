# Sequence Diagrams

## 1. Local-First Transaction Write & Sync (Python `LedgerService` — V3)

```mermaid
sequenceDiagram
  autonumber
  participant Caller as UI / API
  participant Svc as LedgerService
  participant Store as StoragePort
  participant Sync as SyncPort (Supabase)

  Caller->>Svc: add_transactions(snapshot, drafts, options)
  Svc->>Sync: get_current_user_id()
  Sync-->>Svc: user_id (matches snapshot.owner_id)
  Svc->>Svc: Validate amount > 0, dedupe, build Transaction + OutboxItem
  Svc->>Store: save(next_snapshot with outbox)
  alt Local save fails
    Store-->>Svc: Err(STORAGE_ERROR)
    Svc-->>Caller: Err(STORAGE_ERROR) (no cloud push)
  else Local save succeeds
    Store-->>Svc: Ok(None)
    Svc->>Sync: push_transactions(created)
    alt Push succeeds
      Sync-->>Svc: Ok(None)
      Svc->>Store: save(slimmed snapshot without pushed outbox IDs)
      Svc-->>Caller: Ok(slimmed_snapshot)
    else Push fails (offline)
      Sync-->>Svc: Err(SYNC_ERROR)
      Svc-->>Caller: Ok(next_snapshot with outbox retained)
    end
  end
```

## 2. Conflict-Safe Delta Sync (V5)

```mermaid
sequenceDiagram
  autonumber
  participant Svc as LedgerService
  participant Sync as SupabaseSyncAdapter
  participant DB as Supabase Postgres

  Svc->>Svc: flush_outbox(snapshot)
  loop While has_more and cursor progressed (max 100 pages)
    Svc->>Sync: pull_delta(cursor, cursors)
    Sync->>DB: SELECT * FROM transactions WHERE user_id = u ORDER BY updated_at ASC, id ASC LIMIT 500
    Sync->>DB: SELECT * FROM recurring_rules WHERE user_id = u ORDER BY updated_at ASC, id ASC LIMIT 500
    Sync->>DB: SELECT * FROM user_settings WHERE user_id = u
    DB-->>Sync: Rows
    Sync-->>Svc: DeltaSyncPayload(rows, next_cursors, has_more)
    Svc->>Svc: _merge_by_updated_at() (keep newer local row on tie/stale cloud)
  end
  Svc->>Store: save(merged_snapshot)
```

## 3. Receipt OCR Pipeline (Browser Tesseract WASM)

```mermaid
sequenceDiagram
  autonumber
  participant User
  participant Modal as BillScanModal
  participant Scan as WebScannerAdapter
  participant Vite as Vite /tessdata Middleware
  participant Worker as Tesseract Web Worker
  participant Parser as billParser

  User->>Modal: Upload receipt photo / snap camera frame
  Modal->>Scan: extractImageText(file)
  Scan->>Scan: prepareImageForOcr() (downscale > 1800px to JPEG)
  Scan->>Worker: createWorker('eng', 1, { workerPath, corePath, langPath: '/tessdata', errorHandler })
  Worker->>Vite: GET /tessdata/eng.traineddata.gz
  Vite-->>Worker: 200 OK (application/gzip)
  Worker->>Worker: gunzip + load LSTM model (45s timeout guard)
  Scan->>Worker: recognize(preparedImage) (45s timeout guard)
  Worker-->>Scan: raw OCR text
  Scan->>Worker: terminate() (in finally block)
  Scan-->>Modal: Ok(rawText)
  Modal->>Parser: parseBillText(rawText, today, defaultMethod)
  Parser-->>Modal: ParsedBill (amount, date, category, method, note)
```

## 4. Voice Entry Pipeline (`WebSpeechAdapter` → NLP)

```mermaid
sequenceDiagram
  autonumber
  participant User
  participant UI as QuickAddBar / QuickAdd
  participant Speech as WebSpeechAdapter
  participant API as Browser SpeechRecognition
  participant NLP as parseNaturalEntries

  User->>UI: Tap microphone
  UI->>Speech: startListening('en-IN', onText, onEnd)
  Speech->>API: new SpeechRecognition() (interimResults=true, maxAlternatives=1)
  loop Speaking
    API-->>Speech: onresult(results[])
    Speech-->>UI: onText(transcript.trim(), isFinal)
  end
  API-->>Speech: onend()
  Speech-->>UI: onEnd()
  UI->>NLP: parseNaturalEntries(transcript, today, defaultMethod)
  NLP-->>UI: TransactionDraft[] (multiple entries from one sentence)
```

## 5. FastAPI Authenticated Parse Request

```mermaid
sequenceDiagram
  autonumber
  participant Client as PythonApiClient
  participant API as FastAPI (app.py / main.py)
  participant Auth as SupabaseTokenVerifier
  participant Domain as ledger_services.domain

  Client->>API: POST /v1/parse/nlp (Authorization: Bearer <jwt>)
  API->>Auth: verify_bearer_token(header)
  alt Missing/invalid token or missing Supabase env vars
    Auth-->>API: None
    API-->>Client: 401 Unauthorized
  else Valid JWT
    Auth-->>API: user_id
    API->>Domain: parse_natural_entries(text, today_utc, default_method)
    Domain-->>API: list[TransactionDraft]
    API-->>Client: 200 OK { drafts: [...] }
  end
```
