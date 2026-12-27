# Class Diagrams

## Domain & Ports (Layer 0 & Layer 1)

```mermaid
classDiagram
  class TransactionDraft {
    +TransactionType type
    +Paise amount_paise
    +str category
    +PaymentMethod method
    +IsoDate date
    +str note
    +TransferDirection? direction
    +EntityId? recurring_id
  }

  class Transaction {
    +EntityId id
    +IdempotencyKey idempotency_key
    +TransactionType type
    +Paise amount_paise
    +str category
    +PaymentMethod method
    +IsoDate date
    +str note
    +str updated_at
    +str? created_at
    +str? deleted_at
  }

  class RecurringRule {
    +EntityId id
    +IdempotencyKey idempotency_key
    +str name
    +Paise amount_paise
    +RecurrenceFrequency frequency
    +IsoDate next_due
    +str category
    +PaymentMethod method
    +bool is_autopay
    +bool is_savings
    +bool is_active
    +YearMonth? last_paid_ym
    +IsoDate? last_paid_date
    +str updated_at
    +str? deleted_at
  }

  class UserSettings {
    +Paise budget_paise
    +ThemePreference theme
    +bool show_paise
    +PaymentMethod last_payment_method
    +tuple~str~ recent_categories
    +str updated_at
  }

  class LocalSnapshot {
    +str? owner_id
    +tuple~Transaction~ transactions
    +tuple~RecurringRule~ recurring
    +UserSettings settings
    +tuple~OutboxItem~ outbox
    +str? last_sync_cursor
    +SyncCursors? sync_cursors
  }

  class StoragePort {
    <<interface>>
    +load(owner_id) Result~LocalSnapshot?~
    +save(snapshot) Result~None~
    +clear(owner_id) Result~None~
  }

  class SyncPort {
    <<interface>>
    +get_current_user_id() str?
    +push_transactions(items) Result~None~
    +push_recurring(items) Result~None~
    +push_settings(settings) Result~None~
    +pull_delta(cursor, cursors) Result~DeltaSyncPayload~
  }

  class ScannerPort {
    <<interface>>
    +extract_pdf_text(file_bytes) Result~str~
    +extract_image_text(image_bytes) Result~str~
  }

  class SpeechPort {
    <<interface>>
    +isSupported() bool
    +startListening(locale, onText, onEnd) Result~void~
    +stopListening() void
  }

  LocalSnapshot *-- Transaction
  LocalSnapshot *-- RecurringRule
  LocalSnapshot *-- UserSettings
```

## Application, Adapters & API (Layers 2–4)

```mermaid
classDiagram
  class LedgerService {
    -LedgerDependencies deps
    +load_or_init(owner_id) Result~LocalSnapshot~
    +add_transactions(snapshot, drafts, options) Result~LocalSnapshot~
    +update_transaction(snapshot, tx_id, draft, options) Result~LocalSnapshot~
    +soft_delete_transaction(snapshot, tx_id) Result~LocalSnapshot~
    +add_recurring_rule(snapshot, draft) Result~LocalSnapshot~
    +update_recurring_rule(snapshot, rule_id, draft) Result~LocalSnapshot~
    +soft_delete_recurring(snapshot, rule_id) Result~LocalSnapshot~
    +mark_recurring_paid(snapshot, rule_id, paid_date) Result~LocalSnapshot~
    +update_settings(snapshot, settings) Result~LocalSnapshot~
    +flush_outbox(snapshot) Result~LocalSnapshot~
    +sync_from_cloud(snapshot) Result~LocalSnapshot~
    -_persist_then_push(snapshot, tx_items, rule_items, push_settings) Result~LocalSnapshot~
  }

  class IndexedDbStorageAdapter {
    +load(ownerId) Result~LocalSnapshot?~
    +save(snapshot) Result~void~
    +clear(ownerId) Result~void~
  }

  class SupabaseSyncAdapter {
    +get_current_user_id() str?
    +push_transactions(items) Result~None~
    +push_recurring(items) Result~None~
    +push_settings(settings) Result~None~
    +pull_delta(cursor, cursors) Result~DeltaSyncPayload~
  }

  class WebScannerAdapter {
    +extractPdfText(file) Result~string~
    +extractImageText(imageData) Result~string~
  }

  class ServerScannerAdapter {
    +extract_pdf_text(file_bytes) Result~str~
    +extract_image_text(image_bytes) Result~str~
  }

  class WebSpeechAdapter {
    -BrowserSpeechRecognition? active
    +isSupported() bool
    +startListening(locale, onText, onEnd) Result~void~
    +stopListening() void
  }

  class PythonApiClient {
    -str baseUrl
    -int timeoutMs
    +parseNaturalLanguage(text, defaultMethod) Result~TransactionDraft[]~
    +parseStatementCsv(csvText) Result~ApiStatementParseResponse~
  }

  class SupabaseTokenVerifier {
    -str url
    -str anon_key
    +verify_bearer_token(authorization_header) str?
  }

  LedgerService --> StoragePort
  LedgerService --> SyncPort
  IndexedDbStorageAdapter ..|> StoragePort
  SupabaseSyncAdapter ..|> SyncPort
  WebScannerAdapter ..|> ScannerPort
  ServerScannerAdapter ..|> ScannerPort
  WebSpeechAdapter ..|> SpeechPort
```
