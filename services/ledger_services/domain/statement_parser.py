"""Format-agnostic bank statement CSV parser, row classifier, and recurring detector."""

from __future__ import annotations

import re
from collections.abc import Callable, Sequence
from dataclasses import dataclass

from ledger_services.domain.dates import advance_due_date, month_key, parse_flexible_date
from ledger_services.domain.money import ZERO_PAISE, paise, to_paise
from ledger_services.domain.nlp import match_category
from ledger_services.domain.types import (
    AppError,
    EntityId,
    IdempotencyKey,
    IsoDate,
    PaymentMethod,
    RecurrenceFrequency,
    RecurringRule,
    Result,
    TransactionDraft,
    err,
    ok,
)

_UPI_MERCHANT_RE = re.compile(
    r"^UPI-(?:Debit|Credit|Refund|Reversal)-[^-]*-([^-\n]+)",
    re.IGNORECASE,
)
_BALANCE_RE = re.compile(
    r"opening balance|closing balance|brought forward|carried forward",
    re.IGNORECASE,
)


@dataclass(frozen=True)
class RawStatementRow:
    date: IsoDate
    details: str
    debit_paise: int
    credit_paise: int


@dataclass(frozen=True)
class StatementParseResult:
    drafts: tuple[TransactionDraft, ...]
    expense_count: int
    income_count: int
    savings_count: int
    transfer_count: int


def _tidy_note(details: str) -> str:
    cleaned = details.replace("\u200b", "").strip()
    match = _UPI_MERCHANT_RE.match(cleaned)
    if match and match.group(1).strip():
        return match.group(1).strip()[:60]
    return cleaned[:60]


def _detect_statement_method(low: str) -> PaymentMethod:
    if re.search(r"credit\s*card", low):
        return "Credit Card"
    if re.search(r"debit\s*card|\batm\b", low):
        return "Debit Card"
    if re.search(r"autopay|auto-debit|mandate|nach", low):
        return "Auto-Debit"
    if re.search(r"neft|imps|rtgs|net\s*bank", low):
        return "NetBanking"
    return "UPI"


def classify_statement_row(row: RawStatementRow) -> TransactionDraft | None:
    details = row.details.replace("\u200b", "").strip()
    low = details.lower()
    is_credit = row.credit_paise > 0 and row.debit_paise == 0
    raw_amt = row.credit_paise if is_credit else row.debit_paise
    if raw_amt <= 0:
        return None
    amount_paise = paise(raw_amt)

    if details.startswith("Interest Cr."):
        return TransactionDraft(
            type="savings",
            amount_paise=amount_paise,
            category="Interest Earned",
            method="Auto-Debit",
            date=row.date,
            note="Interest credited",
        )
    if "daily saver" in low:
        return TransactionDraft(
            type="savings",
            amount_paise=amount_paise,
            category="Auto-Save / Recurring",
            method="Auto-Debit",
            date=row.date,
            note="Auto-save transfer",
        )
    if "round ups" in low or "round-up" in low:
        return TransactionDraft(
            type="savings",
            amount_paise=amount_paise,
            category="Savings Withdrawal" if is_credit else "Spare Change / Goal Savings",
            method="Auto-Debit",
            date=row.date,
            note="Savings withdrawal" if is_credit else "Goal savings transfer",
        )
    if "emergency fund" in low:
        return TransactionDraft(
            type="savings",
            amount_paise=amount_paise,
            category="Savings Withdrawal" if is_credit else "Emergency Fund",
            method="Auto-Debit",
            date=row.date,
            note="Savings withdrawal" if is_credit else "Emergency fund transfer",
        )
    if details.startswith("ATM-Debit-") or "cash withdrawal" in low:
        return TransactionDraft(
            type="transfer",
            direction="out",
            amount_paise=amount_paise,
            category="ATM / Cash Withdrawal",
            method="Debit Card",
            date=row.date,
            note="ATM withdrawal",
        )
    if "self transfer" in low:
        return TransactionDraft(
            type="transfer",
            direction="in" if is_credit else "out",
            amount_paise=amount_paise,
            category="Self Transfer",
            method="UPI",
            date=row.date,
            note="Self transfer (in)" if is_credit else "Self transfer (out)",
        )
    if is_credit:
        return TransactionDraft(
            type="income",
            amount_paise=amount_paise,
            category=match_category(details, "income"),
            method="NetBanking" if "salary" in low else "UPI",
            date=row.date,
            note=_tidy_note(details),
        )
    return TransactionDraft(
        type="expense",
        amount_paise=amount_paise or ZERO_PAISE,
        category=match_category(details, "expense"),
        method=_detect_statement_method(low),
        date=row.date,
        note=_tidy_note(details),
    )


def _split_csv(text: str) -> list[list[str]]:
    rows: list[list[str]] = []
    row: list[str] = []
    cell: list[str] = []
    in_quotes = False
    i = 0
    length = len(text)
    while i < length:
        ch = text[i]
        if in_quotes:
            if ch == '"':
                if i + 1 < length and text[i + 1] == '"':
                    cell.append('"')
                    i += 1
                else:
                    in_quotes = False
            else:
                cell.append(ch)
        elif ch == '"':
            in_quotes = True
        elif ch == ",":
            row.append("".join(cell).strip())
            cell = []
        elif ch in ("\n", "\r"):
            if ch == "\r" and i + 1 < length and text[i + 1] == "\n":
                i += 1
            row.append("".join(cell).strip())
            cell = []
            if any(value != "" for value in row):
                rows.append(row)
            row = []
        else:
            cell.append(ch)
        i += 1
    row.append("".join(cell).strip())
    if any(value != "" for value in row):
        rows.append(row)
    return rows


def _column_amount(raw: str | None) -> int:
    if not raw:
        return 0
    cleaned = re.sub(r"[₹,\s]", "", raw)
    cleaned = re.sub(r"^\((.*)\)$", r"-\1", cleaned)
    if not cleaned:
        return 0
    negative = cleaned.startswith("-")
    abs_val = to_paise(cleaned[1:] if negative else cleaned)
    return -abs_val if negative else abs_val


def _find_index(header: Sequence[str], predicate: Callable[[str], bool]) -> int:
    for idx, cell in enumerate(header):
        if predicate(cell):
            return idx
    return -1


def parse_statement_csv(text: str) -> Result[StatementParseResult]:
    rows = _split_csv(text.lstrip("\ufeff"))
    header_at = -1
    for i in range(min(len(rows), 40)):
        up = [cell.upper() for cell in rows[i]]
        has_date = any(
            cell in ("DATE", "VALUE DATE") or "TXN DATE" in cell or "TRANSACTION DATE" in cell
            for cell in up
        )
        has_details = any(
            token in cell
            for cell in up
            for token in ("DETAIL", "PARTICULAR", "NARRATION", "DESCRIPTION", "DESC")
        )
        if has_date and has_details:
            header_at = i
            break
    if header_at < 0:
        return err(
            AppError(
                code="PARSE_ERROR",
                message=(
                    "This file needs a header row with a date and a description. "
                    "Export the statement as CSV and try again."
                ),
            )
        )

    header = [cell.upper() for cell in rows[header_at]]
    date_idx = _find_index(
        header,
        lambda c: c in ("DATE", "VALUE DATE") or "TXN DATE" in c or "TRANSACTION DATE" in c,
    )
    details_idx = _find_index(
        header,
        lambda c: any(
            token in c for token in ("DETAIL", "PARTICULAR", "NARRATION", "DESCRIPTION", "DESC")
        ),
    )
    debit_idx = _find_index(header, lambda c: "DEBIT" in c or "WITHDRAW" in c)
    credit_idx = _find_index(header, lambda c: "CREDIT" in c or "DEPOSIT" in c)
    amount_idx = _find_index(header, lambda c: "AMOUNT" in c)

    drafts: list[TransactionDraft] = []
    expense_count = 0
    income_count = 0
    savings_count = 0
    transfer_count = 0

    for cols in rows[header_at + 1 :]:
        details_pos = details_idx if details_idx >= 0 else 1
        details = cols[details_pos] if details_pos < len(cols) else ""
        if not details.strip() or _BALANCE_RE.search(details):
            continue
        date_pos = date_idx if date_idx >= 0 else 0
        raw_date = cols[date_pos] if date_pos < len(cols) else ""
        parsed_date = parse_flexible_date(raw_date)
        if not parsed_date:
            continue

        debit = _column_amount(cols[debit_idx]) if 0 <= debit_idx < len(cols) else 0
        credit = _column_amount(cols[credit_idx]) if 0 <= credit_idx < len(cols) else 0
        if debit < 0:
            debit = abs(debit)
        if credit < 0:
            debit = abs(credit)
            credit = 0
        if debit == 0 and credit == 0 and 0 <= amount_idx < len(cols):
            signed = _column_amount(cols[amount_idx])
            if signed < 0:
                debit = abs(signed)
            else:
                credit = signed
        if debit <= 0 and credit <= 0:
            continue

        classified = classify_statement_row(
            RawStatementRow(
                date=parsed_date,
                details=details,
                debit_paise=debit,
                credit_paise=credit,
            )
        )
        if classified is None or classified.amount_paise <= 0:
            continue
        drafts.append(classified)
        if classified.type == "expense":
            expense_count += 1
        elif classified.type == "income":
            income_count += 1
        elif classified.type == "savings":
            savings_count += 1
        else:
            transfer_count += 1

    if not drafts:
        return err(
            AppError(
                code="PARSE_ERROR",
                message="No transactions were found under that header.",
            )
        )

    return ok(
        StatementParseResult(
            drafts=tuple(drafts),
            expense_count=expense_count,
            income_count=income_count,
            savings_count=savings_count,
            transfer_count=transfer_count,
        )
    )


def detect_recurring_candidates(
    drafts: Sequence[TransactionDraft],
    existing_rules: Sequence[RecurringRule],
    generate_id: Callable[[], str],
    now_iso: str,
) -> list[RecurringRule]:
    groups: dict[str, tuple[TransactionDraft, list[IsoDate], bool]] = {}
    for draft in drafts:
        if draft.amount_paise <= 1000 or draft.type in ("transfer", "income"):
            continue
        is_sav = draft.type == "savings"
        key = f"{draft.type}|{draft.note.upper().strip()[:28]}|{draft.amount_paise}"
        if key not in groups:
            groups[key] = (draft, [draft.date], is_sav)
        else:
            groups[key][1].append(draft.date)

    existing_names = {rule.name.lower().strip() for rule in existing_rules}
    out: list[RecurringRule] = []
    for draft, dates, is_sav in groups.values():
        uniq_days = set(dates)
        uniq_months = {month_key(d) for d in dates}
        looks_daily = is_sav and len(uniq_days) >= 5
        looks_monthly = len(uniq_months) >= 2 and (is_sav or draft.amount_paise >= 9900)
        if not looks_daily and not looks_monthly:
            continue
        name = (draft.category if is_sav else (draft.note or draft.category))[:34].strip()
        if not name or name.lower() in existing_names:
            continue
        existing_names.add(name.lower())
        freq: RecurrenceFrequency = "daily" if looks_daily else "monthly"
        latest = max(dates)
        out.append(
            RecurringRule(
                id=EntityId(generate_id()),
                idempotency_key=IdempotencyKey(generate_id()),
                name=name,
                amount_paise=draft.amount_paise,
                frequency=freq,
                next_due=advance_due_date(latest, freq),
                category=draft.category,
                method="Auto-Debit" if is_sav else draft.method,
                is_autopay=True,
                is_savings=is_sav,
                is_active=True,
                updated_at=now_iso,
                deleted_at=None,
            )
        )
    return out[:12]
