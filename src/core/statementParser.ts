import { advanceDueDate, monthKey } from './dates';
import { paise, ZERO_PAISE } from './money';
import { matchCategory } from './nlp';
import type { EntityId, IdempotencyKey, IsoDate, PaymentMethod, RecurringRule, TransactionDraft } from './types';

export interface RawStatementRow {
  readonly date: IsoDate;
  readonly details: string;
  readonly debitPaise: number;
  readonly creditPaise: number;
}

export function classifyStatementRow(row: RawStatementRow): TransactionDraft | null {
  const details = row.details.replace(/\u200b/g, '').trim();
  const low = details.toLowerCase();
  const isCredit = row.creditPaise > 0 && row.debitPaise === 0;
  const rawAmt = isCredit ? row.creditPaise : row.debitPaise;
  if (rawAmt <= 0) return null;
  const amountPaise = paise(rawAmt);

  if (details.startsWith('Interest Cr.')) {
    return { type: 'savings', amountPaise, category: 'Interest Earned', method: 'Auto-Debit', date: row.date, note: 'Interest credited' };
  }
  if (low.includes('daily saver')) {
    return { type: 'savings', amountPaise, category: 'Auto-Save / Recurring', method: 'Auto-Debit', date: row.date, note: 'Auto-save transfer' };
  }
  if (low.includes('round ups') || low.includes('round-up')) {
    return {
      type: 'savings',
      amountPaise,
      category: isCredit ? 'Savings Withdrawal' : 'Spare Change / Goal Savings',
      method: 'Auto-Debit',
      date: row.date,
      note: isCredit ? 'Savings withdrawal' : 'Goal savings transfer',
    };
  }
  if (low.includes('emergency fund')) {
    return {
      type: 'savings',
      amountPaise,
      category: isCredit ? 'Savings Withdrawal' : 'Emergency Fund',
      method: 'Auto-Debit',
      date: row.date,
      note: isCredit ? 'Savings withdrawal' : 'Emergency fund transfer',
    };
  }
  if (details.startsWith('ATM-Debit-') || low.includes('cash withdrawal')) {
    return { type: 'transfer', direction: 'out', amountPaise, category: 'ATM / Cash Withdrawal', method: 'Debit Card', date: row.date, note: 'ATM withdrawal' };
  }
  if (low.includes('self transfer')) {
    return {
      type: 'transfer',
      direction: isCredit ? 'in' : 'out',
      amountPaise,
      category: 'Self Transfer',
      method: 'UPI',
      date: row.date,
      note: isCredit ? 'Self transfer (in)' : 'Self transfer (out)',
    };
  }
  if (isCredit) {
    const category = matchCategory(details, 'income');
    const method: PaymentMethod = low.includes('salary') ? 'NetBanking' : 'UPI';
    return { type: 'income', amountPaise, category, method, date: row.date, note: details.slice(0, 60) };
  }
  return {
    type: 'expense',
    amountPaise: amountPaise || ZERO_PAISE,
    category: matchCategory(details, 'expense'),
    method: 'UPI',
    date: row.date,
    note: details.slice(0, 60),
  };
}

export function detectRecurringCandidates(
  drafts: readonly TransactionDraft[],
  existingRules: readonly RecurringRule[],
  generateId: () => string,
  nowIso: string,
): RecurringRule[] {
  const groups = new Map<string, { draft: TransactionDraft; dates: IsoDate[]; isSavings: boolean }>();
  for (const d of drafts) {
    if (d.amountPaise <= 1000 || d.type === 'transfer' || d.type === 'income') continue;
    const isSav = d.type === 'savings';
    const key = `${d.type}|${d.note.toUpperCase().trim().slice(0, 28)}|${d.amountPaise}`;
    const g = groups.get(key) ?? { draft: d, dates: [], isSavings: isSav };
    g.dates.push(d.date);
    groups.set(key, g);
  }

  const existingNames = new Set(existingRules.map((r) => r.name.toLowerCase().trim()));
  const out: RecurringRule[] = [];
  for (const g of groups.values()) {
    const uniqDays = new Set(g.dates);
    const uniqMonths = new Set(g.dates.map(monthKey));
    const looksDaily = g.isSavings && uniqDays.size >= 5;
    const looksMonthly = uniqMonths.size >= 2 && (g.isSavings || g.draft.amountPaise >= 9900);
    if (!looksDaily && !looksMonthly) continue;
    const name = (g.isSavings ? g.draft.category : g.draft.note || g.draft.category).slice(0, 34).trim();
    if (!name || existingNames.has(name.toLowerCase())) continue;
    existingNames.add(name.toLowerCase());
    const freq = looksDaily ? 'daily' : 'monthly';
    const latest = [...g.dates].sort().pop() as IsoDate;
    out.push({
      id: generateId() as EntityId,
      idempotencyKey: generateId() as IdempotencyKey,
      name,
      amountPaise: g.draft.amountPaise,
      frequency: freq,
      nextDue: advanceDueDate(latest, freq),
      category: g.draft.category,
      method: g.isSavings ? 'Auto-Debit' : g.draft.method,
      isAutopay: true,
      isSavings: g.isSavings,
      isActive: true,
      updatedAt: nowIso,
      deletedAt: null,
    });
  }
  return out.slice(0, 12);
}
