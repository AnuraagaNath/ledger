"""Receipt / invoice OCR text -> ParsedBill draft."""

from __future__ import annotations

import math
import re
from dataclasses import dataclass

from ledger_services.domain.money import paise
from ledger_services.domain.nlp import detect_payment_method, extract_iso_date, match_category
from ledger_services.domain.types import IsoDate, Paise, PaymentMethod

_AMT_RE = re.compile(r"(?:₹|rs\.?|inr)?\s*([\d,]+(?:\.\d{1,2})?)", re.IGNORECASE)
_PRIORITY_RE = re.compile(
    r"(grand\s*total|net\s*payable|amount\s*payable|total\s*payable|total\s*amount|"
    r"bill\s*total|amount\s*due|balance\s*due|\btotal\b)",
    re.IGNORECASE,
)
_EXCLUDE_TOTAL_RE = re.compile(r"sub\s*total|tax\s*total|gst|cgst|sgst|qty|items", re.IGNORECASE)
_DECIMAL_RE = re.compile(r"\b\d{1,3}(?:,\d{2,3})*\.\d{2}\b|\b\d+\.\d{2}\b")
_EXCLUDE_MERCHANT_RE = re.compile(
    r"tax invoice|invoice|receipt|gstin|phone|tel|date|bill no|cash memo",
    re.IGNORECASE,
)


@dataclass(frozen=True)
class ParsedBill:
    type: str
    amount_paise: Paise
    category: str
    method: PaymentMethod
    date: IsoDate
    note: str
    raw_text: str


def parse_bill_text(
    raw_text: str,
    today: IsoDate,
    default_method: PaymentMethod = "UPI",
) -> ParsedBill:
    text = raw_text.replace("\r", "\n")
    lines = [line.strip() for line in text.split("\n") if line.strip()]

    best_amount = 0.0
    priority_lines = [
        line for line in lines if _PRIORITY_RE.search(line) and not _EXCLUDE_TOTAL_RE.search(line)
    ]
    for line in reversed(priority_lines):
        for match in _AMT_RE.finditer(line):
            raw_num = match.group(1).replace(",", "")
            if not raw_num:
                continue
            try:
                val = float(raw_num)
            except ValueError:
                continue
            if math.isfinite(val) and 0 < val < 10_000_000 and val > best_amount:
                best_amount = val
        if best_amount > 0:
            break

    if best_amount == 0:
        vals: list[float] = []
        for raw_dec in _DECIMAL_RE.findall(text):
            try:
                val = float(raw_dec.replace(",", ""))
            except ValueError:
                continue
            if math.isfinite(val) and 0 < val < 500_000:
                vals.append(val)
        if vals:
            best_amount = max(vals)

    merchant = next(
        (
            line
            for line in lines[:6]
            if 3 <= len(line) <= 42 and not _EXCLUDE_MERCHANT_RE.search(line) and not line.isdigit()
        ),
        "",
    )

    return ParsedBill(
        type="expense",
        amount_paise=paise(best_amount * 100),
        date=extract_iso_date(text, today),
        category=match_category(f"{merchant} {text}", "expense"),
        method=detect_payment_method(text, default_method),
        note=f"Bill: {merchant}" if merchant else "Scanned purchase bill",
        raw_text=text[:4000],
    )
