import type { Transaction } from './types';

function cell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  if (/[",\n\r]/.test(safe)) return `"${safe.replace(/"/g, '""')}"`;
  return safe;
}

/** Ledger export. Amounts are decimal rupees; paise stay exact via two fraction digits. */
export function transactionsToCsv(transactions: readonly Transaction[]): string {
  const header = ['date', 'type', 'amount', 'category', 'method', 'note'];
  const lines = [header.join(',')];
  const rows = transactions
    .filter((tx) => !tx.deletedAt)
    .slice()
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.id.localeCompare(b.id)));
  for (const tx of rows) {
    const rupees = (tx.amountPaise / 100).toFixed(2);
    lines.push(
      [tx.date, tx.type, rupees, cell(tx.category), cell(tx.method), cell(tx.note)].join(','),
    );
  }
  return `${lines.join('\n')}\n`;
}
