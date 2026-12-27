# Module: NLP & Voice Input

Converts spoken or typed English sentences into one or more structured `TransactionDraft` records.

## Source Files

- **Voice Adapter (Layer 3):** `src/adapters/web/webSpeechAdapter.ts` (`WebSpeechAdapter` implementing `SpeechPort`)
- **NLP Parser (Layer 0):** `src/core/nlp.ts` and `services/ledger_services/domain/nlp.py`

## How the Voice Module Works (`WebSpeechAdapter`)

1. **Feature Detection:** `getSpeechCtor()` checks `window.SpeechRecognition` and `window.webkitSpeechRecognition`. `isSupported()` returns `false` cleanly on unsupported browsers.
2. **Session Lifecycle:** Calling `startListening(locale, onText, onEnd)` stops any prior active session first (`this.stopListening()`), instantiates the recognizer with `interimResults = true` and `maxAlternatives = 1`, and starts listening.
3. **Streaming Results:** `onresult` concatenates `event.results[i][0].transcript` across the result list, reads `isFinal`, and emits `onText(transcript.trim(), isFinal)`.
4. **Teardown:** `onend` clears `this.active` and invokes `onEnd()`. Any exception during `start()` clears `this.active` and returns `err({ code: 'PARSE_ERROR', ... })`.

## How the NLP Parser Works (`parseNaturalEntries` / `parse_natural_entries`)

1. **Comma Protection:** Removes thousands-separator commas inside numbers (`10,000` → `10000`) before splitting clauses so Indian/Western number formatting never splits a single amount into two clauses.
2. **Clause Splitting:** Splits input on newlines, semicolons, non-decimal periods, commas, and conjunctions (`and also`, `also`, `plus`, `and then`, `then`, or `and` when followed by an amount within 40 characters).
3. **Type Inheritance:** Tracks `current_type` (`expense`, `income`, or `savings`) across clauses. Verbs like `spent`/`paid`/`bought` set `expense`; `saved`/`round-up`/`emergency fund`/`fd`/`rd` set `savings`; `received`/`earned`/`refund`/`cashback` set `income`.
4. **Amount Extraction:** Strips years (`20xx`), numeric dates, and named dates before extracting amounts with `₹`/`rs`/`inr` prefixes or `k` multiplier (`1.5k` → `150000` paise).
5. **Category, Method & Date Enrichment:** Runs `match_category()`, `detect_payment_method()`, and `extract_iso_date()` (supports `yesterday`, ISO dates, and named months like `25 Dec 2026`).
