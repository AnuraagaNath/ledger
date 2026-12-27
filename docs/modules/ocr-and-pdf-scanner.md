# Module: OCR & PDF Scanner (Tesseract WASM + Server Scanner)

Extracts raw text from receipt photos, PDF bills, and `.xlsx` bank statements, then hands the text to `billParser` or `statementParser`.

## Source Files

- **Browser Adapter (Layer 3):** `src/adapters/web/webScannerAdapter.ts` (`WebScannerAdapter`)
- **Vite Asset Plugin:** `vite.config.ts` (`tesseractDataPlugin()`)
- **Server Adapter (Layer 3):** `services/ledger_services/adapters/ocr/scanner_adapter.py` (`ServerScannerAdapter`, `safe_extract_xlsx_xml`)
- **Bill Parser (Layer 0):** `src/core/billParser.ts` and `services/ledger_services/domain/bill_parser.py`

## How Browser Tesseract OCR Works (`WebScannerAdapter`)

1. **Image Preprocessing (`prepareImageForOcr`):** Decodes the uploaded `Blob`/`Uint8Array` with `createImageBitmap()`. If the longest side exceeds `1800px`, it renders onto an offscreen canvas with a white background and exports a downscaled JPEG (`0.9` quality). This prevents multi-megapixel phone photos from stalling WASM.
2. **Model Loading via `tesseractDataPlugin`:**
   - `tesseract.js` treats `langPath` as a **directory URL** and always appends `/${lang}.traineddata.gz`.
   - Passing a hashed file URL as `langPath` caused an invalid request (`/assets/eng.traineddata-HASH.gz/eng.traineddata.gz`) and hung the worker forever.
   - `tesseractDataPlugin()` in `vite.config.ts` serves `node_modules/@tesseract.js-data/eng/4.0.0/eng.traineddata.gz` at `/tessdata/eng.traineddata.gz` in dev and emits `tessdata/eng.traineddata.gz` into `dist/` during `vite build` (without committing a 10.9 MB binary into `public/`).
   - `WebScannerAdapter` passes `langPath: "${import.meta.env.BASE_URL}tessdata"`.
3. **Worker Error & Timeout Safety:**
   - Attaches `errorHandler` to `createWorker()` raced via `Promise.race` so worker errors reject immediately instead of hanging.
   - Wraps both `createWorker()` and `worker.recognize()` in `withTimeout(..., 45_000)` (`OCR_TIMEOUT_MS`).
   - Always calls `worker.terminate()` in `finally` to avoid leaking Web Workers.
4. **PDF Extraction (`extractPdfText`):** Dynamically imports `pdfjs-dist` and its worker URL, extracts text from up to `3` pages, and returns `Ok(text)`.

## How Server-Side Scanning Works (`ServerScannerAdapter`)

- **Magic-Byte Validation:** Accepts only PDF (`%PDF-`) or JPEG/PNG/WebP headers before calling `pypdf` or `Pillow`/`pytesseract`.
- **Upload Cap:** Rejects files larger than `10 MB` (`MAX_UPLOAD_BYTES`).
- **In-Memory Processing:** Uses `io.BytesIO` (zero temp files left on disk), caps PDF reads to `3` pages, applies `ImageOps.exif_transpose()`, converts to grayscale (`"L"`), thumbnails to `(1800, 1800)`, and enforces a `30s` OCR timeout.
- **V8 `.xlsx` Zip-Bomb Protection (`safe_extract_xlsx_xml`):**
  - Max compressed upload: `10 MB`
  - Max ZIP entries: `100`
  - Max single uncompressed XML entry: `10 MB`
  - Max total uncompressed size: `20 MB`
  - Reads entries in `64 KB` chunks (`_read_stream_bounded`) and aborts immediately when the byte budget is exceeded.
  - Rejects path traversal (`..`, leading `/` or `\`, null bytes).

## Bill Parser (`parseBillText` / `parse_bill_text`)

1. Prioritizes lines matching `grand total`, `net payable`, `amount payable`, `total amount`, `bill total`, `amount due`, `balance due`, or `total` while excluding `sub total`, `gst`, `cgst`, `sgst`, `qty`, and `items`.
2. Scans priority lines from bottom to top and picks the largest valid amount.
3. Falls back to the largest decimal currency amount (`< 500,000`) anywhere in the receipt text.
4. Extracts merchant name from the first 6 non-header lines, categorizes with `match_category()`, detects payment method, extracts date, and caps `raw_text` at `4,000` characters.
