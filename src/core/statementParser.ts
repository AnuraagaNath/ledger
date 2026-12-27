import { advanceDueDate, monthKey, parseFlexibleDate } from './dates';
import { paise, toPaise, ZERO_PAISE } from './money';
import { matchCategory } from './nlp';
import { err, ok } from './types';
import type {
  EntityId,
  IdempotencyKey,
  IsoDate,
  PaymentMethod,
  RecurringRule,
  Result,
  TransactionDraft,
} from './types';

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
    return {
      type: 'savings',
      amountPaise,
      category: 'Interest Earned',
      method: 'Auto-Debit',
      date: row.date,
      note: 'Interest credited',
    };
  }
  if (low.includes('daily saver')) {
    return {
      type: 'savings',
      amountPaise,
      category: 'Auto-Save / Recurring',
      method: 'Auto-Debit',
      date: row.date,
      note: 'Auto-save transfer',
    };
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
    return {
      type: 'transfer',
      direction: 'out',
      amountPaise,
      category: 'ATM / Cash Withdrawal',
      method: 'Debit Card',
      date: row.date,
      note: 'ATM withdrawal',
    };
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
    return {
      type: 'income',
      amountPaise,
      category,
      method,
      date: row.date,
      note: tidyNote(details),
    };
  }
  return {
    type: 'expense',
    amountPaise: amountPaise || ZERO_PAISE,
    category: matchCategory(details, 'expense'),
    method: detectStatementMethod(low),
    date: row.date,
    note: tidyNote(details),
  };
}

function tidyNote(details: string): string {
  const d = details.replace(/\u200b/g, '').trim();
  const upi = /^UPI-(?:Debit|Credit|Refund|Reversal)-[^-]*-([^-\n]+)/i.exec(d);
  const merchant = upi?.[1]?.trim();
  if (merchant) return merchant.slice(0, 60);
  return d.slice(0, 60);
}

function detectStatementMethod(low: string): PaymentMethod {
  if (/credit\s*card/.test(low)) return 'Credit Card';
  if (/debit\s*card|\batm\b/.test(low)) return 'Debit Card';
  if (/autopay|auto-debit|mandate|nach/.test(low)) return 'Auto-Debit';
  if (/neft|imps|rtgs|net\s*bank/.test(low)) return 'NetBanking';
  return 'UPI';
}

export interface StatementParseResult {
  readonly drafts: readonly TransactionDraft[];
  readonly expenseCount: number;
  readonly incomeCount: number;
  readonly savingsCount: number;
  readonly transferCount: number;
}

function splitCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i] ?? '';
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else inQuotes = false;
      } else cell += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === ',') {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      row.push(cell.trim());
      cell = '';
      if (row.some((value) => value !== '')) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell.trim());
  if (row.some((value) => value !== '')) rows.push(row);
  return rows;
}

function columnAmount(raw: string | undefined): number {
  if (!raw) return 0;
  const cleaned = raw.replace(/[₹,\s]/g, '').replace(/^\((.*)\)$/, '-$1');
  if (!cleaned) return 0;
  const negative = cleaned.startsWith('-');
  const abs = toPaise(negative ? cleaned.slice(1) : cleaned);
  return negative ? -abs : abs;
}

/**
 * Parse a bank CSV entirely on device. Header row may sit below a preamble.
 * ATM and self-transfers stay transfers so they never inflate spending.
 */
export function parseStatementCsv(text: string): Result<StatementParseResult> {
  const rows = splitCsv(text.replace(/^\uFEFF/, ''));
  let headerAt = -1;
  const scan = Math.min(rows.length, 40);
  for (let i = 0; i < scan; i += 1) {
    const up = (rows[i] ?? []).map((cell) => cell.toUpperCase());
    const hasDate = up.some(
      (cell) =>
        cell === 'DATE' ||
        cell.includes('TXN DATE') ||
        cell.includes('TRANSACTION DATE') ||
        cell === 'VALUE DATE',
    );
    const hasDetails = up.some(
      (cell) =>
        cell.includes('DETAIL') ||
        cell.includes('PARTICULAR') ||
        cell.includes('NARRATION') ||
        cell.includes('DESCRIPTION') ||
        cell.includes('DESC'),
    );
    if (hasDate && hasDetails) {
      headerAt = i;
      break;
    }
  }
  if (headerAt < 0) {
    return err({
      code: 'PARSE_ERROR',
      message:
        'This file needs a header row with a date and a description. Export the statement as CSV and try again.',
    });
  }

  const header = (rows[headerAt] ?? []).map((cell) => cell.toUpperCase());
  const dateIdx = header.findIndex(
    (cell) =>
      cell === 'DATE' ||
      cell.includes('TXN DATE') ||
      cell.includes('TRANSACTION DATE') ||
      cell === 'VALUE DATE',
  );
  const detailsIdx = header.findIndex(
    (cell) =>
      cell.includes('DETAIL') ||
      cell.includes('PARTICULAR') ||
      cell.includes('NARRATION') ||
      cell.includes('DESCRIPTION') ||
      cell.includes('DESC'),
  );
  const debitIdx = header.findIndex((cell) => cell.includes('DEBIT') || cell.includes('WITHDRAW'));
  const creditIdx = header.findIndex((cell) => cell.includes('CREDIT') || cell.includes('DEPOSIT'));
  const amountIdx = header.findIndex((cell) => cell === 'AMOUNT' || cell.includes('AMOUNT'));

  const drafts: TransactionDraft[] = [];
  let expenseCount = 0;
  let incomeCount = 0;
  let savingsCount = 0;
  let transferCount = 0;

  for (let i = headerAt + 1; i < rows.length; i += 1) {
    const cols = rows[i] ?? [];
    const details = (detailsIdx >= 0 ? cols[detailsIdx] : cols[1]) ?? '';
    if (!details.trim()) continue;
    if (/opening balance|closing balance|brought forward|carried forward/i.test(details)) continue;
    const date = parseFlexibleDate((dateIdx >= 0 ? cols[dateIdx] : cols[0]) ?? '');
    if (!date) continue;

    let debit = debitIdx >= 0 ? columnAmount(cols[debitIdx]) : 0;
    let credit = creditIdx >= 0 ? columnAmount(cols[creditIdx]) : 0;
    if (debit < 0) debit = Math.abs(debit);
    if (credit < 0) {
      debit = Math.abs(credit);
      credit = 0;
    }
    if (debit === 0 && credit === 0 && amountIdx >= 0) {
      const signed = columnAmount(cols[amountIdx]);
      if (signed < 0) debit = Math.abs(signed);
      else credit = signed;
    }
    if (debit <= 0 && credit <= 0) continue;

    const classified = classifyStatementRow({
      date,
      details,
      debitPaise: debit,
      creditPaise: credit,
    });
    if (!classified || classified.amountPaise <= 0) continue;
    drafts.push(classified);
    if (classified.type === 'expense') expenseCount += 1;
    else if (classified.type === 'income') incomeCount += 1;
    else if (classified.type === 'savings') savingsCount += 1;
    else transferCount += 1;
  }

  if (drafts.length === 0) {
    return err({
      code: 'PARSE_ERROR',
      message: 'No transactions were found under that header.',
    });
  }

  return ok({ drafts, expenseCount, incomeCount, savingsCount, transferCount });
}

export function detectRecurringCandidates(
  drafts: readonly TransactionDraft[],
  existingRules: readonly RecurringRule[],
  generateId: () => string,
  nowIso: string,
): RecurringRule[] {
  const groups = new Map<
    string,
    { draft: TransactionDraft; dates: IsoDate[]; isSavings: boolean }
  >();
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
    const name = (g.isSavings ? g.draft.category : g.draft.note || g.draft.category)
      .slice(0, 34)
      .trim();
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
