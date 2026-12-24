import type { Paise } from './types';

export const ZERO_PAISE = 0 as Paise;

export function paise(value: number): Paise {
  return Number.isFinite(value) ? (Math.round(value) as Paise) : ZERO_PAISE;
}

export function toPaise(input: string | number): Paise {
  if (typeof input === 'number') {
    return Number.isFinite(input) && input >= 0 ? (Math.round(input * 100) as Paise) : ZERO_PAISE;
  }
  const clean = input.replace(/[₹,\s]/g, '');
  if (!clean) return ZERO_PAISE;
  const num = Number(clean);
  return Number.isFinite(num) && num >= 0 ? (Math.round(num * 100) as Paise) : ZERO_PAISE;
}

export function formatINR(amount: Paise, showPaise = false): string {
  const isNeg = amount < 0;
  const abs = Math.abs(Math.round(amount));
  const decimals = showPaise || abs % 100 !== 0 ? 2 : 0;
  const formatted = (abs / 100).toLocaleString('en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return `${isNeg ? '−' : ''}₹${formatted}`;
}
