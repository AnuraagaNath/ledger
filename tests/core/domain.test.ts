import { describe, expect, it } from 'vitest';
import { parseBillText } from '../../src/core/billParser';
import { advanceDueDate, daysBetween } from '../../src/core/dates';
import { computeAllTimeSavings, computeMonthSummary } from '../../src/core/ledger';
import { formatINR, paise, toPaise } from '../../src/core/money';
import { parseNaturalEntries } from '../../src/core/nlp';
import { isRecurringDueNow } from '../../src/core/recurring';
import { classifyStatementRow } from '../../src/core/statementParser';
import type {
  EntityId,
  IdempotencyKey,
  IsoDate,
  RecurringRule,
  YearMonth,
} from '../../src/core/types';

describe('money', () => {
  it('converts INR strings to exact integer paise', () => {
    expect(toPaise('₹10,000.50')).toBe(1000050);
    expect(formatINR(paise(1000050))).toBe('₹10,000.50');
    expect(formatINR(paise(1450000))).toBe('₹14,500');
  });
});

describe('dates', () => {
  it('clamps month-end due dates across February', () => {
    expect(advanceDueDate('2027-01-31' as IsoDate, 'monthly')).toBe('2027-02-28');
    expect(daysBetween('2026-12-24' as IsoDate, '2027-01-01' as IsoDate)).toBe(8);
  });
});

describe('multi-entry NLP', () => {
  it('splits expenses and savings cleanly from one sentence', () => {
    const out = parseNaturalEntries(
      'I spent 500 rupees on Swiggy, 400 rupees on Metro, also I saved 50 rupees on the part of daily savings and also I saved 10,000 rupees from my salary to the savings account for emergency fund',
      '2026-12-24' as IsoDate,
    );
    expect(out).toHaveLength(4);
    expect(out[0]).toMatchObject({
      type: 'expense',
      amountPaise: 50000,
      category: 'Food Delivery (Swiggy/Zomato)',
    });
    expect(out[1]).toMatchObject({
      type: 'expense',
      amountPaise: 40000,
      category: 'Metro / Local Train / Bus',
    });
    expect(out[2]).toMatchObject({
      type: 'savings',
      amountPaise: 5000,
      category: 'Auto-Save / Recurring',
    });
    expect(out[3]).toMatchObject({
      type: 'savings',
      amountPaise: 1000000,
      category: 'Emergency Fund',
    });
  });
});

describe('billParser', () => {
  it('extracts grand total and categorizes pharmacy bills', () => {
    const parsed = parseBillText(
      'Apollo Pharmacy\nSub Total 200.00\nGST 10.00\nGrand Total 210.00',
      '2026-12-24' as IsoDate,
    );
    expect(parsed.amountPaise).toBe(21000);
    expect(parsed.category).toBe('Medicines & Pharmacy');
  });
});

describe('statementParser & ledger', () => {
  it('excludes ATM withdrawals from grossExpense and isolates savings', () => {
    const atm = classifyStatementRow({
      date: '2026-12-02' as IsoDate,
      details: 'ATM-Debit-Cash Withdrawal',
      debitPaise: 1450000,
      creditPaise: 0,
    });
    const sav = classifyStatementRow({
      date: '2026-12-05' as IsoDate,
      details: 'Emergency fund transfer',
      debitPaise: 500000,
      creditPaise: 0,
    });
    const txs = [atm, sav]
      .filter((x): x is NonNullable<typeof x> => x !== null)
      .map((d, i) => ({
        ...d,
        id: String(i) as EntityId,
        idempotencyKey: `k${i}` as IdempotencyKey,
        updatedAt: '2026-12-05T00:00:00Z',
      }));
    const summary = computeMonthSummary('2026-12' as YearMonth, '2026-12-24' as IsoDate, txs, []);
    const allSav = computeAllTimeSavings(txs);
    expect(summary.grossExpensePaise).toBe(0);
    expect(summary.transfersOutPaise).toBe(1450000);
    expect(allSav.emergencyFundPaise).toBe(500000);
  });
});

describe('recurring due windows', () => {
  it('hides next month autopays until month start', () => {
    const rule: RecurringRule = {
      id: 'r1' as EntityId,
      idempotencyKey: 'ik1' as IdempotencyKey,
      name: 'Rent',
      amountPaise: paise(1450000),
      frequency: 'monthly',
      nextDue: '2027-01-02' as IsoDate,
      category: 'House Rent',
      method: 'Cash',
      isAutopay: true,
      isSavings: false,
      isActive: true,
      updatedAt: '2026-12-23T00:00:00Z',
    };
    expect(isRecurringDueNow(rule, '2026-12-24' as IsoDate)).toBe(false);
    expect(isRecurringDueNow(rule, '2027-01-01' as IsoDate)).toBe(true);
  });
});
