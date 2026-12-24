import { paise } from './money';
import { detectPaymentMethod, extractIsoDate, matchCategory } from './nlp';
import type { IsoDate, PaymentMethod, TransactionDraft } from './types';

export interface ParsedBill extends TransactionDraft {
  readonly rawText: string;
}

export function parseBillText(
  rawText: string,
  today: IsoDate,
  defaultMethod: PaymentMethod = 'UPI',
): ParsedBill {
  const text = rawText.replace(/\r/g, '\n');
  const lines = text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const amtPattern = /(?:₹|rs\.?|inr)?\s*([\d,]+(?:\.\d{1,2})?)/gi;
  let bestAmount = 0;

  const priorityLines = lines.filter(
    (l) =>
      /(grand\s*total|net\s*payable|amount\s*payable|total\s*payable|total\s*amount|bill\s*total|amount\s*due|balance\s*due|\btotal\b)/i.test(
        l,
      ) && !/sub\s*total|tax\s*total|gst|cgst|sgst|qty|items/i.test(l),
  );

  for (const line of [...priorityLines].reverse()) {
    let m: RegExpExecArray | null;
    amtPattern.lastIndex = 0;
    while ((m = amtPattern.exec(line)) !== null) {
      const val = Number((m[1] ?? '').replace(/,/g, ''));
      if (Number.isFinite(val) && val > 0 && val < 10_000_000 && val > bestAmount) {
        bestAmount = val;
      }
    }
    if (bestAmount > 0) break;
  }

  if (bestAmount === 0) {
    const decimals = text.match(/\b\d{1,3}(?:,\d{2,3})*\.\d{2}\b|\b\d+\.\d{2}\b/g) ?? [];
    const vals = decimals
      .map((s) => Number(s.replace(/,/g, '')))
      .filter((v) => Number.isFinite(v) && v > 0 && v < 500_000);
    if (vals.length > 0) bestAmount = Math.max(...vals);
  }

  const merchant =
    lines
      .slice(0, 6)
      .find(
        (l) =>
          l.length >= 3 &&
          l.length <= 42 &&
          !/tax invoice|invoice|receipt|gstin|phone|tel|date|bill no|cash memo/i.test(l) &&
          !/^\d+$/.test(l),
      ) ?? '';

  return {
    type: 'expense',
    amountPaise: paise(bestAmount * 100),
    date: extractIsoDate(text, today),
    category: matchCategory(`${merchant} ${text}`, 'expense'),
    method: detectPaymentMethod(text, defaultMethod),
    note: merchant ? `Bill: ${merchant}` : 'Scanned purchase bill',
    rawText: text.slice(0, 4000),
  };
}
