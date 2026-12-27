"""CSV export with V2 formula-injection neutralization."""

from __future__ import annotations

import re
from collections.abc import Sequence

from ledger_services.domain.types import Transaction

_FORMULA_PREFIX_RE = re.compile(r"^[=+\-@\t\r]")
_NEEDS_QUOTE_RE = re.compile(r'[",\n\r]')


def _safe_cell(value: str) -> str:
    safe = f"'{value}" if _FORMULA_PREFIX_RE.match(value) else value
    if _NEEDS_QUOTE_RE.search(safe):
        escaped = safe.replace('"', '""')
        return f'"{escaped}"'
    return safe


def transactions_to_csv(transactions: Sequence[Transaction]) -> str:
    """Export non-deleted transactions sorted by date then ID, neutralizing formula injection."""
    header = "date,type,amount,category,method,note"
    lines = [header]
    rows = sorted(
        (tx for tx in transactions if not tx.deleted_at),
        key=lambda tx: (tx.date, tx.id),
    )
    for tx in rows:
        rupees = f"{tx.amount_paise / 100:.2f}"
        lines.append(
            ",".join(
                [
                    tx.date,
                    tx.type,
                    rupees,
                    _safe_cell(tx.category),
                    _safe_cell(tx.method),
                    _safe_cell(tx.note),
                ]
            )
        )
    return "\n".join(lines) + "\n"
