"""Layer 4: Thin stateless FastAPI app factory with zero-trust JWT verification.

Security properties:
- Zero in-memory user sessions; every protected route verifies `Authorization: Bearer <jwt>`.
- Strict CORS origin allowlist (never `*` with credentials).
- Bounded input payloads for NLP, bill text, and CSV exports.
"""

from __future__ import annotations

from collections.abc import Callable, Sequence
from dataclasses import asdict
from typing import Protocol

from ledger_services.domain.bill_parser import parse_bill_text
from ledger_services.domain.nlp import parse_natural_entries
from ledger_services.domain.statement_parser import parse_statement_csv
from ledger_services.domain.types import IsoDate, PaymentMethod

MAX_TEXT_INPUT_CHARS = 50_000
MAX_CSV_INPUT_BYTES = 5 * 1024 * 1024


class TokenVerifier(Protocol):
    def verify_bearer_token(self, authorization_header: str | None) -> str | None: ...


def create_app(
    *,
    allowed_origins: Sequence[str],
    token_verifier: TokenVerifier,
    today_provider: Callable[[], IsoDate],
) -> object:
    """Build the FastAPI application with lazy FastAPI import so domain/tests stay lightweight."""
    from fastapi import Depends, FastAPI, Header, HTTPException
    from fastapi.middleware.cors import CORSMiddleware
    from pydantic import BaseModel, Field

    app = FastAPI(title="Ledger API", version="0.1.0")
    app.add_middleware(
        CORSMiddleware,
        allow_origins=list(allowed_origins),
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "DELETE"],
        allow_headers=["Authorization", "Content-Type"],
    )

    def require_user_id(authorization: str | None = Header(default=None)) -> str:
        user_id = token_verifier.verify_bearer_token(authorization)
        if not user_id:
            raise HTTPException(status_code=401, detail="Invalid or missing bearer token.")
        return user_id

    class ParseTextRequest(BaseModel):
        text: str = Field(min_length=1, max_length=MAX_TEXT_INPUT_CHARS)
        default_method: PaymentMethod = "UPI"

    class ParseCsvRequest(BaseModel):
        csv_text: str = Field(min_length=1, max_length=MAX_CSV_INPUT_BYTES)

    @app.get("/health")
    def health() -> dict[str, str]:
        return {"status": "ok"}

    @app.post("/v1/parse/nlp")
    def parse_nlp(
        payload: ParseTextRequest,
        _user_id: str = Depends(require_user_id),
    ) -> dict[str, object]:
        drafts = parse_natural_entries(payload.text, today_provider(), payload.default_method)
        return {"drafts": [asdict(d) for d in drafts]}

    @app.post("/v1/parse/bill")
    def parse_bill(
        payload: ParseTextRequest,
        _user_id: str = Depends(require_user_id),
    ) -> dict[str, object]:
        parsed = parse_bill_text(payload.text, today_provider(), payload.default_method)
        return {"bill": asdict(parsed)}

    @app.post("/v1/parse/statement-csv")
    def parse_statement(
        payload: ParseCsvRequest,
        _user_id: str = Depends(require_user_id),
    ) -> dict[str, object]:
        res = parse_statement_csv(payload.csv_text)
        if not res.ok:
            raise HTTPException(status_code=422, detail=res.error.message)
        return {
            "drafts": [asdict(d) for d in res.value.drafts],
            "expense_count": res.value.expense_count,
            "income_count": res.value.income_count,
            "savings_count": res.value.savings_count,
            "transfer_count": res.value.transfer_count,
        }

    return app
