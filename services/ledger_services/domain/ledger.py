"""Monthly summaries, all-time savings rollups, and 6-month trend calculations."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass

from ledger_services.domain.categories import get_category_meta, normalize_category
from ledger_services.domain.dates import days_in_month, month_key, shift_month
from ledger_services.domain.money import ZERO_PAISE, paise
from ledger_services.domain.types import (
    CategoryIcon,
    IsoDate,
    Paise,
    PaymentMethod,
    RecurrenceFrequency,
    RecurringRule,
    Transaction,
    YearMonth,
)


@dataclass(frozen=True)
class CategoryRollup:
    id: str
    name: str
    icon: CategoryIcon
    total_paise: Paise
    count: int
    subs: dict[str, Paise]


@dataclass(frozen=True)
class MethodRollup:
    name: PaymentMethod
    total_paise: Paise


@dataclass(frozen=True)
class MonthlySummary:
    ym: YearMonth
    gross_expense_paise: Paise
    total_income_paise: Paise
    savings_in_paise: Paise
    savings_out_paise: Paise
    interest_earned_paise: Paise
    transfers_out_paise: Paise
    transfers_in_paise: Paise
    net_outflow_paise: Paise
    previous_expense_paise: Paise
    delta_percent: float | None
    monthly_committed_paise: Paise
    fixed_logged_paise: Paise
    variable_spent_paise: Paise
    daily_average_paise: Paise
    projected_month_end_paise: Paise
    elapsed_days: int
    total_days: int
    expense_count: int
    groups_sorted: tuple[CategoryRollup, ...]
    methods_sorted: tuple[MethodRollup, ...]


@dataclass(frozen=True)
class SavingsSummary:
    interest_paise: Paise
    auto_save_paise: Paise
    goal_savings_paise: Paise
    emergency_fund_paise: Paise
    deposits_paise: Paise
    withdrawals_paise: Paise
    total_added_paise: Paise
    net_saved_paise: Paise


@dataclass(frozen=True)
class TrendPoint:
    ym: YearMonth
    total_paise: Paise


def monthly_equivalent_paise(amount: Paise, frequency: RecurrenceFrequency) -> Paise:
    if frequency == "daily":
        return paise(amount * 30)
    if frequency == "weekly":
        return paise((amount * 52) / 12)
    if frequency == "quarterly":
        return paise(amount / 3)
    if frequency == "yearly":
        return paise(amount / 12)
    return amount


def compute_all_time_savings(transactions: Sequence[Transaction]) -> SavingsSummary:
    interest = 0
    auto_save = 0
    goal_savings = 0
    emergency_fund = 0
    deposits = 0
    withdrawals = 0

    for tx in transactions:
        if tx.deleted_at or tx.type != "savings":
            continue
        cat = normalize_category(tx.category)
        if cat == "Interest Earned":
            interest += tx.amount_paise
        elif cat == "Auto-Save / Recurring":
            auto_save += tx.amount_paise
        elif cat == "Spare Change / Goal Savings":
            goal_savings += tx.amount_paise
        elif cat == "Emergency Fund":
            emergency_fund += tx.amount_paise
        elif cat == "FD / RD / Deposit":
            deposits += tx.amount_paise
        elif cat == "Savings Withdrawal":
            withdrawals += tx.amount_paise
        else:
            auto_save += tx.amount_paise

    total_added = interest + auto_save + goal_savings + emergency_fund + deposits
    return SavingsSummary(
        interest_paise=paise(interest),
        auto_save_paise=paise(auto_save),
        goal_savings_paise=paise(goal_savings),
        emergency_fund_paise=paise(emergency_fund),
        deposits_paise=paise(deposits),
        withdrawals_paise=paise(withdrawals),
        total_added_paise=paise(total_added),
        net_saved_paise=paise(total_added - withdrawals),
    )


def compute_six_month_trend(
    selected_ym: YearMonth,
    transactions: Sequence[Transaction],
) -> list[TrendPoint]:
    points: list[TrendPoint] = []
    for offset in range(5, -1, -1):
        ym = shift_month(selected_ym, -offset)
        total = sum(
            tx.amount_paise
            for tx in transactions
            if not tx.deleted_at and tx.type == "expense" and month_key(tx.date) == ym
        )
        points.append(TrendPoint(ym=ym, total_paise=paise(total)))
    return points


@dataclass
class _GroupAccumulator:
    id: str
    name: str
    icon: CategoryIcon
    total: int
    count: int
    subs: dict[str, int]


def compute_month_summary(
    ym: YearMonth,
    today: IsoDate,
    transactions: Sequence[Transaction],
    recurring: Sequence[RecurringRule],
) -> MonthlySummary:
    gross_expense = 0
    total_income = 0
    savings_in = 0
    savings_out = 0
    interest_earned = 0
    transfers_out = 0
    transfers_in = 0
    fixed_logged = 0
    expense_count = 0
    by_group: dict[str, _GroupAccumulator] = {}
    by_method: dict[PaymentMethod, int] = {}

    for tx in transactions:
        if tx.deleted_at or month_key(tx.date) != ym:
            continue
        if tx.type == "transfer":
            if tx.direction == "in":
                transfers_in += tx.amount_paise
            else:
                transfers_out += tx.amount_paise
            continue
        if tx.type == "savings":
            cat = normalize_category(tx.category)
            if cat == "Interest Earned":
                interest_earned += tx.amount_paise
            elif cat == "Savings Withdrawal":
                savings_out += tx.amount_paise
            else:
                savings_in += tx.amount_paise
            continue
        if tx.type == "income":
            total_income += tx.amount_paise
            continue

        gross_expense += tx.amount_paise
        expense_count += 1
        if tx.recurring_id:
            fixed_logged += tx.amount_paise

        meta = get_category_meta(tx.category)
        acc = by_group.get(meta.group_id)
        if acc is None:
            acc = _GroupAccumulator(
                id=meta.group_id,
                name=meta.group_name,
                icon=meta.icon,
                total=0,
                count=0,
                subs={},
            )
            by_group[meta.group_id] = acc
        acc.total += tx.amount_paise
        acc.count += 1
        acc.subs[tx.category] = acc.subs.get(tx.category, 0) + tx.amount_paise

        by_method[tx.method] = by_method.get(tx.method, 0) + tx.amount_paise

    prev_ym = shift_month(ym, -1)
    prev_expense = sum(
        tx.amount_paise
        for tx in transactions
        if not tx.deleted_at and month_key(tx.date) == prev_ym and tx.type == "expense"
    )
    delta_percent = (
        round(((gross_expense - prev_expense) / prev_expense) * 1000) / 10
        if prev_expense > 0
        else None
    )

    monthly_committed = sum(
        monthly_equivalent_paise(rule.amount_paise, rule.frequency)
        for rule in recurring
        if not rule.deleted_at and rule.is_active and not rule.is_savings
    )

    variable_spent = max(0, gross_expense - fixed_logged)
    total_days = days_in_month(ym)
    current_ym = month_key(today)
    elapsed_days = max(1, int(today[8:10])) if ym == current_ym else total_days
    daily_avg = paise(gross_expense / elapsed_days)
    variable_daily_avg = round(variable_spent / elapsed_days)
    projected_total = (
        paise(variable_daily_avg * total_days + max(fixed_logged, monthly_committed))
        if ym == current_ym
        else paise(gross_expense)
    )

    groups_sorted = tuple(
        sorted(
            (
                CategoryRollup(
                    id=g.id,
                    name=g.name,
                    icon=g.icon,
                    total_paise=paise(g.total),
                    count=g.count,
                    subs={k: paise(v) for k, v in g.subs.items()},
                )
                for g in by_group.values()
            ),
            key=lambda g: g.total_paise,
            reverse=True,
        )
    )
    methods_sorted = tuple(
        sorted(
            (
                MethodRollup(name=name, total_paise=paise(total))
                for name, total in by_method.items()
            ),
            key=lambda m: m.total_paise,
            reverse=True,
        )
    )

    return MonthlySummary(
        ym=ym,
        gross_expense_paise=paise(gross_expense),
        total_income_paise=paise(total_income),
        savings_in_paise=paise(savings_in),
        savings_out_paise=paise(savings_out),
        interest_earned_paise=paise(interest_earned),
        transfers_out_paise=paise(transfers_out),
        transfers_in_paise=paise(transfers_in),
        net_outflow_paise=paise(gross_expense - total_income),
        previous_expense_paise=paise(prev_expense),
        delta_percent=delta_percent,
        monthly_committed_paise=paise(monthly_committed),
        fixed_logged_paise=paise(fixed_logged),
        variable_spent_paise=paise(variable_spent),
        daily_average_paise=daily_avg,
        projected_month_end_paise=projected_total or ZERO_PAISE,
        elapsed_days=elapsed_days,
        total_days=total_days,
        expense_count=expense_count,
        groups_sorted=groups_sorted,
        methods_sorted=methods_sorted,
    )
