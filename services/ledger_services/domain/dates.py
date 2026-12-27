"""ISO date helpers, month shifts, cycle clamping, and flexible statement date parsing."""

from __future__ import annotations

import calendar
import datetime as dt
import re

from ledger_services.domain.types import IsoDate, RecurrenceFrequency, YearMonth

_MONTH_ABBR: dict[str, int] = {
    "jan": 1,
    "feb": 2,
    "mar": 3,
    "apr": 4,
    "may": 5,
    "jun": 6,
    "jul": 7,
    "aug": 8,
    "sep": 9,
    "oct": 10,
    "nov": 11,
    "dec": 12,
}

_ISO_RE = re.compile(r"^(\d{4})-(\d{2})-(\d{2})")
_EXCEL_SERIAL_RE = re.compile(r"^\d{5}(\.\d+)?$")
_NAMED_RE = re.compile(r"^(\d{1,2})\s+([A-Za-z]{3,})\s+'?(\d{2,4})$")
_NUMERIC_RE = re.compile(r"^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$")
_EXCEL_EPOCH = dt.date(1899, 12, 30)


def _as_iso(year: int, month: int, day: int) -> IsoDate | None:
    try:
        parsed = dt.date(year, month, day)
    except ValueError:
        return None
    return IsoDate(parsed.isoformat())


def month_key(date_str: IsoDate) -> YearMonth:
    return YearMonth(date_str[:7])


def days_in_month(ym: YearMonth) -> int:
    year_str, month_str = ym.split("-")
    return calendar.monthrange(int(year_str), int(month_str))[1]


def shift_month(ym: YearMonth, delta: int) -> YearMonth:
    year_str, month_str = ym.split("-")
    total_months = int(year_str) * 12 + (int(month_str) - 1) + delta
    new_year, new_month_zero = divmod(total_months, 12)
    return YearMonth(f"{new_year:04d}-{new_month_zero + 1:02d}")


def advance_due_date(date_str: IsoDate, freq: RecurrenceFrequency) -> IsoDate:
    year, month, day = (int(part) for part in date_str.split("-"))
    if freq == "daily":
        return IsoDate((dt.date(year, month, day) + dt.timedelta(days=1)).isoformat())
    if freq == "weekly":
        return IsoDate((dt.date(year, month, day) + dt.timedelta(days=7)).isoformat())
    if freq == "quarterly":
        next_ym = shift_month(month_key(date_str), 3)
        clamped = min(day, days_in_month(next_ym))
        return IsoDate(f"{next_ym}-{clamped:02d}")
    if freq == "yearly":
        next_ym = YearMonth(f"{year + 1:04d}-{month:02d}")
        clamped = min(day, days_in_month(next_ym))
        return IsoDate(f"{next_ym}-{clamped:02d}")
    next_ym = shift_month(month_key(date_str), 1)
    clamped = min(day, days_in_month(next_ym))
    return IsoDate(f"{next_ym}-{clamped:02d}")


def days_between(from_date: IsoDate, to_date: IsoDate) -> int:
    start = dt.date.fromisoformat(from_date)
    end = dt.date.fromisoformat(to_date)
    return (end - start).days


def parse_flexible_date(raw: str) -> IsoDate | None:
    """Parse ISO, DD/MM/YYYY, `02 Dec 2026`, or Excel serial dates. Defaults to day-first."""
    s = raw.strip()
    if not s:
        return None

    iso = _ISO_RE.match(s)
    if iso:
        return _as_iso(int(iso.group(1)), int(iso.group(2)), int(iso.group(3)))

    if _EXCEL_SERIAL_RE.match(s):
        days = int(float(s))
        return IsoDate((_EXCEL_EPOCH + dt.timedelta(days=days)).isoformat())

    named = _NAMED_RE.match(s)
    if named:
        month = _MONTH_ABBR.get(named.group(2)[:3].lower())
        if month is None:
            return None
        year_raw = named.group(3)
        year = int(f"20{year_raw}") if len(year_raw) == 2 else int(year_raw)
        return _as_iso(year, month, int(named.group(1)))

    numeric = _NUMERIC_RE.match(s)
    if numeric:
        day = int(numeric.group(1))
        month = int(numeric.group(2))
        if day <= 12 and month > 12:
            day, month = month, day
        year_raw = numeric.group(3)
        year = int(f"20{year_raw}") if len(year_raw) == 2 else int(year_raw)
        return _as_iso(year, month, day)

    return None
