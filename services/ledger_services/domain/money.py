"""Exact integer paise arithmetic and locale-independent INR formatting."""

from __future__ import annotations

import math
import re

from ledger_services.domain.types import Paise

ZERO_PAISE: Paise = Paise(0)
_CLEAN_RE = re.compile(r"[₹,\s]")


def paise(value: int | float) -> Paise:
    if isinstance(value, bool):
        return ZERO_PAISE
    if not math.isfinite(value):
        return ZERO_PAISE
    return Paise(round(value))


def to_paise(value: str | int | float) -> Paise:
    if isinstance(value, bool):
        return ZERO_PAISE
    if isinstance(value, (int, float)):
        if not math.isfinite(value) or value < 0:
            return ZERO_PAISE
        return Paise(round(value * 100))
    clean = _CLEAN_RE.sub("", value)
    if not clean:
        return ZERO_PAISE
    try:
        num = float(clean)
    except ValueError:
        return ZERO_PAISE
    if not math.isfinite(num) or num < 0:
        return ZERO_PAISE
    return Paise(round(num * 100))


def _group_indian(digits: str) -> str:
    if len(digits) <= 3:
        return digits
    last_three = digits[-3:]
    rest = digits[:-3]
    groups: list[str] = []
    while len(rest) > 2:
        groups.append(rest[-2:])
        rest = rest[:-2]
    if rest:
        groups.append(rest)
    groups.reverse()
    return f"{','.join(groups)},{last_three}"


def format_inr(amount: Paise, show_paise: bool = False) -> str:
    is_neg = amount < 0
    abs_paise = abs(round(amount))
    rupees, rem_paise = divmod(abs_paise, 100)
    grouped = _group_indian(str(rupees))
    body = f"{grouped}.{rem_paise:02d}" if show_paise or rem_paise != 0 else grouped
    return f"{'−' if is_neg else ''}₹{body}"
