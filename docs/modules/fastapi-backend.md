# Module: FastAPI Backend & Typed Frontend Client

Stateless HTTP API layer exposing Python domain parsing with zero-trust JWT authentication, paired with a typed TypeScript frontend client.

## Source Files

- **API Factory (Layer 4):** `services/ledger_services/api/app.py` (`create_app`)
- **ASGI Entrypoint (Layer 4):** `services/ledger_services/api/main.py` (`app`, `SupabaseTokenVerifier`)
- **Frontend HTTP Adapter (Layer 3):** `src/adapters/web/pythonApiClient.ts` (`PythonApiClient`)
- **Dependencies:** `services/requirements.txt`, `services/requirements-dev.txt`

## Endpoints (`create_app`)

| Method | Path                      | Auth       | Limits & Validation                         | Response                                  |
| ------ | ------------------------- | ---------- | ------------------------------------------- | ----------------------------------------- |
| `GET`  | `/health`                 | Public     | None                                        | `{"status": "ok"}`                        |
| `POST` | `/v1/parse/nlp`           | Bearer JWT | `text`: `1..50,000` chars, `default_method` | `{"drafts": [...]}`                       |
| `POST` | `/v1/parse/bill`          | Bearer JWT | `text`: `1..50,000` chars, `default_method` | `{"bill": {...}}`                         |
| `POST` | `/v1/parse/statement-csv` | Bearer JWT | `csv_text`: `1..5,242,880` chars            | `{"drafts": [...], "expense_count", ...}` |

## Security Model (`main.py`)

- **Fail-Closed Auth:** `SupabaseTokenVerifier.verify_bearer_token()` returns `None` (causing HTTP `401`) if `SUPABASE_URL` or `SUPABASE_ANON_KEY` are unset, the header is not `Bearer <token>`, or Supabase rejects the token.
- **Fail-Closed CORS:** `ALLOWED_ORIGINS` is parsed from a comma-separated environment variable and defaults to an empty allowlist `()` when unset (never `*` with credentials).
- **Zero Hardcoded Secrets:** All configuration comes from environment variables.

## Running Locally

```powershell
pip install -r services/requirements-dev.txt
$env:PYTHONPATH = "services"
$env:ALLOWED_ORIGINS = "http://localhost:5173"
$env:SUPABASE_URL = "<your-supabase-url>"
$env:SUPABASE_ANON_KEY = "<your-supabase-anon-key>"
uvicorn ledger_services.api.main:app --reload --port 8000
```

## Frontend Adapter (`PythonApiClient`)

- Attaches `Authorization: Bearer <token>` on every request.
- Aborts requests after `15,000 ms` via `AbortController`.
- Normalizes HTTP failures, timeouts, and network errors into typed `Result<T, AppError>` values.
