"""Phase 1 Domain unit tests (TDD Red -> Verify -> Green).

Compatible with both `pytest` and `python -m unittest`.
Covers: money, dates, categories, csv_export (including V2 formula injection),
ledger rollups, recurring rules, nlp, bill_parser, and statement_parser.
"""

from __future__ import annotations

import unittest

from ledger_services.domain.bill_parser import parse_bill_text
from ledger_services.domain.categories import get_category_meta, normalize_category
from ledger_services.domain.csv_export import transactions_to_csv
from ledger_services.domain.dates import (
    advance_due_date,
    days_between,
    days_in_month,
    month_key,
    parse_flexible_date,
    shift_month,
)
from ledger_services.domain.ledger import (
    compute_all_time_savings,
    compute_month_summary,
    compute_six_month_trend,
    monthly_equivalent_paise,
)
from ledger_services.domain.money import ZERO_PAISE, format_inr, paise, to_paise
from ledger_services.domain.nlp import parse_natural_entries
from ledger_services.domain.recurring import (
    is_recurring_due_now,
    reconcile_recurring_from_transactions,
)
from ledger_services.domain.statement_parser import (
    RawStatementRow,
    classify_statement_row,
    detect_recurring_candidates,
    parse_statement_csv,
)
from ledger_services.domain.types import (
    EntityId,
    IdempotencyKey,
    IsoDate,
    RecurringRule,
    Transaction,
    YearMonth,
)


class TestMoney(unittest.TestCase):
    def test_converts_inr_strings_to_exact_integer_paise(self) -> None:
        self.assertEqual(to_paise("₹10,000.50"), 1000050)
        self.assertEqual(to_paise("1,23,456.78"), 12345678)
        self.assertEqual(to_paise(19.99), 1999)
        self.assertEqual(to_paise(""), ZERO_PAISE)
        self.assertEqual(to_paise("not-a-number"), ZERO_PAISE)
        self.assertEqual(to_paise(-50), ZERO_PAISE)

    def test_rejects_non_finite_numbers(self) -> None:
        self.assertEqual(paise(float("nan")), ZERO_PAISE)
        self.assertEqual(paise(float("inf")), ZERO_PAISE)
        self.assertEqual(to_paise(float("inf")), ZERO_PAISE)

    def test_formats_inr_with_indian_grouping(self) -> None:
        self.assertEqual(format_inr(paise(1000050)), "₹10,000.50")
        self.assertEqual(format_inr(paise(1450000)), "₹14,500")
        self.assertEqual(format_inr(paise(1450000), show_paise=True), "₹14,500.00")
        self.assertEqual(format_inr(paise(12345678)), "₹1,23,456.78")
        self.assertEqual(format_inr(paise(-50000)), "−₹500")
        self.assertEqual(format_inr(paise(0)), "₹0")


class TestDates(unittest.TestCase):
    def test_clamps_month_end_due_dates_across_february(self) -> None:
        self.assertEqual(advance_due_date(IsoDate("2027-01-31"), "monthly"), "2027-02-28")
        self.assertEqual(advance_due_date(IsoDate("2024-01-31"), "monthly"), "2024-02-29")
        self.assertEqual(advance_due_date(IsoDate("2024-02-29"), "yearly"), "2025-02-28")
        self.assertEqual(advance_due_date(IsoDate("2027-01-31"), "quarterly"), "2027-04-30")
        self.assertEqual(advance_due_date(IsoDate("2026-12-24"), "weekly"), "2026-12-31")
        self.assertEqual(advance_due_date(IsoDate("2026-12-31"), "daily"), "2027-01-01")

    def test_days_and_month_helpers(self) -> None:
        self.assertEqual(days_between(IsoDate("2026-12-24"), IsoDate("2027-01-01")), 8)
        self.assertEqual(month_key(IsoDate("2026-12-24")), "2026-12")
        self.assertEqual(days_in_month(YearMonth("2024-02")), 29)
        self.assertEqual(shift_month(YearMonth("2026-12"), 1), "2027-01")
        self.assertEqual(shift_month(YearMonth("2026-01"), -1), "2025-12")

    def test_parse_flexible_date(self) -> None:
        self.assertEqual(parse_flexible_date("2026-12-25"), "2026-12-25")
        self.assertEqual(parse_flexible_date("25/12/2026"), "2026-12-25")
        self.assertEqual(parse_flexible_date("02 Dec 2026"), "2026-12-02")
        self.assertEqual(parse_flexible_date("02 Dec '26"), "2026-12-02")
        self.assertEqual(parse_flexible_date("46381"), "2026-12-25")
        self.assertIsNone(parse_flexible_date("2026-02-31"))
        self.assertIsNone(parse_flexible_date("not a date"))


class TestCategories(unittest.TestCase):
    def test_normalizes_legacy_aliases_and_looks_up_meta(self) -> None:
        self.assertEqual(normalize_category("  Daily Interest "), "Interest Earned")
        meta = get_category_meta("Daily Saver")
        self.assertEqual(meta.group_id, "savings")
        self.assertEqual(meta.type, "savings")
        fallback = get_category_meta("Unknown Category")
        self.assertEqual(fallback.group_id, "misc")
        self.assertEqual(fallback.type, "expense")


class TestCsvExport(unittest.TestCase):
    def test_neutralizes_formula_injection_v2(self) -> None:
        txs = [
            Transaction(
                id=EntityId("1"),
                idempotency_key=IdempotencyKey("k1"),
                type="expense",
                amount_paise=paise(10050),
                category="Groceries & Supermarket",
                method="UPI",
                date=IsoDate("2026-12-25"),
                note='=SUM(A1:A10), "bad"',
                updated_at="2026-12-25T00:00:00Z",
            ),
            Transaction(
                id=EntityId("2"),
                idempotency_key=IdempotencyKey("k2"),
                type="expense",
                amount_paise=paise(20000),
                category="+Danger",
                method="Cash",
                date=IsoDate("2026-12-24"),
                note="@cmd|'/C calc'!A0",
                updated_at="2026-12-24T00:00:00Z",
            ),
            Transaction(
                id=EntityId("3"),
                idempotency_key=IdempotencyKey("k3"),
                type="expense",
                amount_paise=paise(30000),
                category="Deleted",
                method="Cash",
                date=IsoDate("2026-12-23"),
                note="should be excluded",
                updated_at="2026-12-23T00:00:00Z",
                deleted_at="2026-12-23T01:00:00Z",
            ),
        ]
        csv_out = transactions_to_csv(txs)
        lines = csv_out.strip().split("\n")
        self.assertEqual(len(lines), 3)
        self.assertEqual(lines[0], "date,type,amount,category,method,note")
        self.assertEqual(
            lines[1],
            "2026-12-24,expense,200.00,'+Danger,Cash,'@cmd|'/C calc'!A0",
        )
        self.assertEqual(
            lines[2],
            '2026-12-25,expense,100.50,Groceries & Supermarket,UPI,"\'=SUM(A1:A10), ""bad"""',
        )


class TestNlp(unittest.TestCase):
    def test_splits_expenses_and_savings_cleanly_from_one_sentence(self) -> None:
        out = parse_natural_entries(
            "I spent 500 rupees on Swiggy, 400 rupees on Metro, also I saved 50 rupees on the "
            "part of daily savings and also I saved 10,000 rupees from my salary to the savings "
            "account for emergency fund",
            IsoDate("2026-12-24"),
        )
        self.assertEqual(len(out), 4)
        self.assertEqual(out[0].type, "expense")
        self.assertEqual(out[0].amount_paise, 50000)
        self.assertEqual(out[0].category, "Food Delivery (Swiggy/Zomato)")
        self.assertEqual(out[1].type, "expense")
        self.assertEqual(out[1].amount_paise, 40000)
        self.assertEqual(out[1].category, "Metro / Local Train / Bus")
        self.assertEqual(out[2].type, "savings")
        self.assertEqual(out[2].amount_paise, 5000)
        self.assertEqual(out[2].category, "Auto-Save / Recurring")
        self.assertEqual(out[3].type, "savings")
        self.assertEqual(out[3].amount_paise, 1000000)
        self.assertEqual(out[3].category, "Emergency Fund")


class TestBillParser(unittest.TestCase):
    def test_extracts_grand_total_and_categorizes_pharmacy_bills(self) -> None:
        parsed = parse_bill_text(
            "Apollo Pharmacy\nSub Total 200.00\nGST 10.00\nGrand Total 210.00",
            IsoDate("2026-12-24"),
        )
        self.assertEqual(parsed.amount_paise, 21000)
        self.assertEqual(parsed.category, "Medicines & Pharmacy")
        self.assertEqual(parsed.note, "Bill: Apollo Pharmacy")

    def test_caps_raw_text_length(self) -> None:
        parsed = parse_bill_text("A" * 6000 + "\nTotal 99.00", IsoDate("2026-12-24"))
        self.assertEqual(len(parsed.raw_text), 4000)


class TestStatementParserAndLedger(unittest.TestCase):
    def test_excludes_atm_from_gross_expense_and_isolates_savings(self) -> None:
        atm = classify_statement_row(
            RawStatementRow(
                date=IsoDate("2026-12-02"),
                details="ATM-Debit-Cash Withdrawal",
                debit_paise=1450000,
                credit_paise=0,
            )
        )
        sav = classify_statement_row(
            RawStatementRow(
                date=IsoDate("2026-12-05"),
                details="Emergency fund transfer",
                debit_paise=500000,
                credit_paise=0,
            )
        )
        assert atm is not None and sav is not None
        txs = [
            Transaction(
                id=EntityId("0"),
                idempotency_key=IdempotencyKey("k0"),
                type=atm.type,
                direction=atm.direction,
                amount_paise=atm.amount_paise,
                category=atm.category,
                method=atm.method,
                date=atm.date,
                note=atm.note,
                updated_at="2026-12-05T00:00:00Z",
            ),
            Transaction(
                id=EntityId("1"),
                idempotency_key=IdempotencyKey("k1"),
                type=sav.type,
                direction=sav.direction,
                amount_paise=sav.amount_paise,
                category=sav.category,
                method=sav.method,
                date=sav.date,
                note=sav.note,
                updated_at="2026-12-05T00:00:00Z",
            ),
        ]
        summary = compute_month_summary(YearMonth("2026-12"), IsoDate("2026-12-24"), txs, [])
        all_sav = compute_all_time_savings(txs)
        self.assertEqual(summary.gross_expense_paise, 0)
        self.assertEqual(summary.transfers_out_paise, 1450000)
        self.assertEqual(all_sav.emergency_fund_paise, 500000)
        self.assertEqual(monthly_equivalent_paise(paise(120000), "yearly"), 10000)
        trend = compute_six_month_trend(YearMonth("2026-12"), txs)
        self.assertEqual(len(trend), 6)
        self.assertEqual(trend[-1].ym, "2026-12")

    def test_parses_statement_csv_with_preamble_and_detects_recurring(self) -> None:
        csv_text = (
            "Bank Statement Export\n"
            "Date,Narration,Debit,Credit\n"
            "01/11/2026,UPI-Debit-123-NETFLIX,649.00,\n"
            "01/12/2026,UPI-Debit-456-NETFLIX,649.00,\n"
            "02/12/2026,Opening Balance,1000.00,\n"
        )
        res = parse_statement_csv(csv_text)
        self.assertTrue(res.ok)
        assert res.ok
        self.assertEqual(res.value.expense_count, 2)
        counter = 0

        def next_id() -> str:
            nonlocal counter
            counter += 1
            return f"id-{counter}"

        candidates = detect_recurring_candidates(
            res.value.drafts, [], next_id, "2026-12-25T00:00:00Z"
        )
        self.assertEqual(len(candidates), 1)
        self.assertEqual(candidates[0].frequency, "monthly")
        self.assertEqual(candidates[0].amount_paise, 64900)


class TestRecurring(unittest.TestCase):
    def test_hides_next_month_autopays_until_month_start(self) -> None:
        rule = RecurringRule(
            id=EntityId("r1"),
            idempotency_key=IdempotencyKey("ik1"),
            name="Rent",
            amount_paise=paise(1450000),
            frequency="monthly",
            next_due=IsoDate("2027-01-02"),
            category="House Rent",
            method="Cash",
            is_autopay=True,
            is_savings=False,
            is_active=True,
            updated_at="2026-12-23T00:00:00Z",
        )
        self.assertFalse(is_recurring_due_now(rule, IsoDate("2026-12-24")))
        self.assertTrue(is_recurring_due_now(rule, IsoDate("2027-01-01")))

    def test_reconciles_paid_monthly_rule_from_transaction(self) -> None:
        rule = RecurringRule(
            id=EntityId("r1"),
            idempotency_key=IdempotencyKey("ik1"),
            name="Rent",
            amount_paise=paise(1450000),
            frequency="monthly",
            next_due=IsoDate("2026-12-05"),
            category="House Rent",
            method="UPI",
            is_autopay=False,
            is_savings=False,
            is_active=True,
            updated_at="2026-12-01T00:00:00Z",
        )
        tx = Transaction(
            id=EntityId("t1"),
            idempotency_key=IdempotencyKey("tk1"),
            type="expense",
            amount_paise=paise(1450000),
            category="House Rent",
            method="UPI",
            date=IsoDate("2026-12-04"),
            note="Paid Rent",
            updated_at="2026-12-04T00:00:00Z",
        )
        updated = reconcile_recurring_from_transactions([rule], [tx], IsoDate("2026-12-10"))
        self.assertEqual(updated[0].last_paid_ym, "2026-12")
        self.assertEqual(updated[0].next_due, "2027-01-05")


if __name__ == "__main__":
    unittest.main()
