# Module: Bank Statement Parser

Format-agnostic CSV bank statement parser, row classifier, and recurring-bill candidate detector.

## Source Files

- **TypeScript:** `src/core/statementParser.ts`
- **Python:** `services/ledger_services/domain/statement_parser.py`

## Pipeline (`parseStatementCsv` / `parse_statement_csv`)

1. **BOM Stripping & CSV Tokenization:** Strips leading UTF-8 BOM (`\uFEFF`) and parses quoted fields (including escaped `""` quotes) and CRLF/LF newlines.
2. **Header Discovery:** Scans up to the first `40` rows (skipping bank preambles) to find a row containing both a date column (`DATE`, `TXN DATE`, `TRANSACTION DATE`, `VALUE DATE`) and a description column (`DETAIL`, `PARTICULAR`, `NARRATION`, `DESCRIPTION`, `DESC`).
3. **Flexible Column Mapping:** Maps `debit`/`withdraw`, `credit`/`deposit`, or signed `amount` columns. Handles parenthesized negatives like `(500.00)` as debits.
4. **Noise Filtering:** Skips blank lines, `opening balance`, `closing balance`, `brought forward`, `carried forward`, and rows with invalid dates or zero amounts.
5. **Row Classification (`classifyStatementRow`):**
   - `Interest Cr.` → `savings` (`Interest Earned`)
   - `daily saver` → `savings` (`Auto-Save / Recurring`)
   - `round ups` / `round-up` → `savings` (`Spare Change / Goal Savings` or `Savings Withdrawal`)
   - `emergency fund` → `savings` (`Emergency Fund` or `Savings Withdrawal`)
   - `ATM-Debit-` / `cash withdrawal` → `transfer` (`ATM / Cash Withdrawal`, excluded from `gross_expense`)
   - `self transfer` → `transfer` (`in`/`out`, excluded from `gross_expense`)
   - Remaining credits → `income`; remaining debits → `expense`
6. **Note Cleanup:** Extracts the merchant segment from `UPI-(Debit|Credit|Refund|Reversal)-<ref>-<merchant>` narrations and truncates to 60 characters.

## Recurring Candidate Detection (`detectRecurringCandidates`)

Groups non-income, non-transfer drafts above `₹10` (`1000` paise) by `(type, note[:28], amount_paise)`:

- **Daily savings:** detected when appearing on `>= 5` distinct days.
- **Monthly bills/savings:** detected when appearing in `>= 2` distinct months (`>= ₹99` for expenses).
- Deduplicates against existing rule names and returns up to `12` new `RecurringRule` candidates.
