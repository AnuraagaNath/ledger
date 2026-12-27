"""Recurring due-window checks and transaction reconciliation."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import replace

from ledger_services.domain.dates import advance_due_date, days_in_month, month_key, shift_month
from ledger_services.domain.types import IsoDate, RecurringRule, Transaction


def is_recurring_due_now(rule: RecurringRule, today: IsoDate) -> bool:
    if rule.deleted_at or not rule.is_active:
        return False
    cur_ym = month_key(today)
    today_day = int(today[8:10])
    if rule.frequency == "daily":
        return rule.last_paid_date != today and rule.next_due <= today
    if rule.frequency == "monthly":
        if rule.last_paid_ym == cur_ym:
            return False
        due_ym = month_key(rule.next_due)
        return due_ym < cur_ym or (due_ym == cur_ym and (today_day <= 7 or rule.next_due <= today))
    return rule.last_paid_ym != cur_ym and rule.next_due <= today


def reconcile_recurring_from_transactions(
    rules: Sequence[RecurringRule],
    transactions: Sequence[Transaction],
    today: IsoDate,
) -> list[RecurringRule]:
    cur_ym = month_key(today)
    out: list[RecurringRule] = []
    for rule in rules:
        if rule.deleted_at:
            out.append(rule)
            continue
        r_name = rule.name.lower().strip()
        hit = next(
            (
                tx
                for tx in transactions
                if not tx.deleted_at
                and not (rule.frequency == "monthly" and month_key(tx.date) != cur_ym)
                and not (rule.frequency == "daily" and tx.date != today)
                and (
                    (len(r_name) >= 3 and r_name in tx.note.lower())
                    or (
                        tx.category == rule.category
                        and abs(tx.amount_paise - rule.amount_paise) <= 100
                    )
                )
            ),
            None,
        )
        if hit is None:
            out.append(rule)
            continue
        if rule.frequency == "daily":
            next_due = advance_due_date(today, "daily") if rule.next_due <= today else rule.next_due
            out.append(replace(rule, last_paid_date=today, next_due=next_due))
        elif rule.frequency == "monthly":
            next_due = rule.next_due
            if month_key(rule.next_due) <= cur_ym:
                day = int(rule.next_due[8:10]) or 1
                next_ym = shift_month(cur_ym, 1)
                next_due = IsoDate(f"{next_ym}-{min(day, days_in_month(next_ym)):02d}")
            out.append(replace(rule, last_paid_ym=cur_ym, next_due=next_due))
        else:
            out.append(replace(rule, last_paid_ym=cur_ym))
    return out
