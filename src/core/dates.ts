import type { IsoDate, RecurrenceFrequency, YearMonth } from './types';

export function monthKey(date: IsoDate): YearMonth {
  return date.slice(0, 7) as YearMonth;
}

export function daysInMonth(ym: YearMonth): number {
  const [y = 2000, m = 1] = ym.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export function shiftMonth(ym: YearMonth, delta: number): YearMonth {
  const [y = 2000, m = 1] = ym.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}` as YearMonth;
}

export function advanceDueDate(date: IsoDate, freq: RecurrenceFrequency): IsoDate {
  const [y = 2000, m = 1, d = 1] = date.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (freq === 'daily') dt.setUTCDate(dt.getUTCDate() + 1);
  else if (freq === 'weekly') dt.setUTCDate(dt.getUTCDate() + 7);
  else if (freq === 'quarterly') {
    const nextYm = shiftMonth(monthKey(date), 3);
    return `${nextYm}-${String(Math.min(d, daysInMonth(nextYm))).padStart(2, '0')}` as IsoDate;
  } else if (freq === 'yearly') {
    const nextYm = `${y + 1}-${String(m).padStart(2, '0')}` as YearMonth;
    return `${nextYm}-${String(Math.min(d, daysInMonth(nextYm))).padStart(2, '0')}` as IsoDate;
  } else {
    const nextYm = shiftMonth(monthKey(date), 1);
    return `${nextYm}-${String(Math.min(d, daysInMonth(nextYm))).padStart(2, '0')}` as IsoDate;
  }
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(
    dt.getUTCDate(),
  ).padStart(2, '0')}` as IsoDate;
}

export function daysBetween(from: IsoDate, to: IsoDate): number {
  const [fy = 2000, fm = 1, fd = 1] = from.split('-').map(Number);
  const [ty = 2000, tm = 1, td = 1] = to.split('-').map(Number);
  return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86_400_000);
}
