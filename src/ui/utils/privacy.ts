import { formatINR } from '@core/money';
import type { Paise } from '@core/types';

export const MASKED_INR = '₹****';
export const MASKED_COMPACT_INR = '₹**';
export const MASKED_PCT = '**%';
export const MASKED_COUNT = '**';

export function formatDisplayINR(amount: Paise, showPaise: boolean, hidden: boolean): string {
  return hidden ? MASKED_INR : formatINR(amount, showPaise);
}

export function formatCompactDisplayINR(amountPaise: number, hidden: boolean): string {
  if (hidden) return MASKED_COMPACT_INR;
  const rs = amountPaise / 100;
  if (rs >= 100000) return `₹${(rs / 100000).toFixed(1)}L`;
  if (rs >= 1000) return `₹${(rs / 1000).toFixed(rs >= 10000 ? 0 : 1)}k`;
  return `₹${Math.round(rs)}`;
}

export function formatDisplayPct(value: number, hidden: boolean): string {
  return hidden ? MASKED_PCT : `${value}%`;
}

export function formatDisplayCount(value: number, hidden: boolean): string {
  return hidden ? MASKED_COUNT : String(value);
}
