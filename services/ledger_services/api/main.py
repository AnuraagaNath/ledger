"""Thin ASGI entrypoint for running the Ledger FastAPI backend locally or in production.

Loads environment variables from `.env` at the repository root (without overriding
already-exported process environment variables):
    ALLOWED_ORIGINS: Comma-separated CORS origins (fail-closed empty list if unset).
    SUPABASE_URL: Supabase project URL used for stateless JWT verification.
    SUPABASE_ANON_KEY: Supabase anon/public key (never use a service-role key here).

Run locally (from repo root with PYTHONPATH=services):
    py services/ledger_services/api/main.py
"""

from __future__ import annotations

import datetime as dt
import os
from pathlib import Path

from ledger_services.api.app import create_app
from ledger_services.domain.types import IsoDate

_REPO_ROOT = Path(__file__).resolve().parents[3]


def _load_dotenv(env_path: Path) -> None:
    """Populate os.environ from a `.env` file using stdlib only (does not override existing)."""
    if not env_path.is_file():
        return
    for raw_line in env_path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, _, value = line.partition("=")
        key = key.strip()
        if key.startswith("export "):
            key = key[7:].strip()
        if not key:
            continue
        cleaned = value.strip()
        if len(cleaned) >= 2 and cleaned[0] == cleaned[-1] and cleaned[0] in ("'", '"'):
            cleaned = cleaned[1:-1]
        os.environ.setdefault(key, cleaned)


_load_dotenv(_REPO_ROOT / ".env")


class SupabaseTokenVerifier:
    """Stateless Bearer JWT verifier backed by Supabase Auth (fails closed if unconfigured)."""

    def __init__(self, supabase_url: str, supabase_anon_key: str) -> None:
        self._url = supabase_url.strip()
        self._anon_key = supabase_anon_key.strip()

    def verify_bearer_token(self, authorization_header: str | None) -> str | None:
        if not authorization_header or not self._url or not self._anon_key:
            return None
        scheme, _, token = authorization_header.partition(" ")
        if scheme.lower() != "bearer" or not token.strip():
            return None
        try:
            from supabase import create_client

            client = create_client(self._url, self._anon_key)
            resp = client.auth.get_user(token.strip())
            user = getattr(resp, "user", None)
            user_id = getattr(user, "id", None)
            return str(user_id) if user_id else None
        except Exception:  # noqa: BLE001
            return None


def _parse_allowed_origins(raw: str) -> tuple[str, ...]:
    return tuple(item.strip() for item in raw.split(",") if item.strip())


def _today_utc() -> IsoDate:
    return IsoDate(dt.datetime.now(tz=dt.UTC).date().isoformat())


_allowed_origins = _parse_allowed_origins(os.getenv("ALLOWED_ORIGINS", ""))
_token_verifier = SupabaseTokenVerifier(
    supabase_url=os.getenv("SUPABASE_URL", ""),
    supabase_anon_key=os.getenv("SUPABASE_ANON_KEY", ""),
)

app = create_app(
    allowed_origins=_allowed_origins,
    token_verifier=_token_verifier,
    today_provider=_today_utc,
)

if __name__ == "__main__":
    import uvicorn

    uvicorn.run("ledger_services.api.main:app", host="127.0.0.1", port=8000, reload=True)
