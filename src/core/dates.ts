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

const MONTH_ABBR: Readonly<Record<string, string>> = {
  jan: '01',
  feb: '02',
  mar: '03',
  apr: '04',
  may: '05',
  jun: '06',
  jul: '07',
  aug: '08',
  sep: '09',
  oct: '10',
  nov: '11',
  dec: '12',
};

function asIso(year: string, month: string, day: string): IsoDate | null {
  const y = Number(year);
  const m = Number(month);
  const d = Number(day);
  if (!Number.isInteger(y) || m < 1 || m > 12 || d < 1 || d > 31) return null;
  return `${year}-${month}-${day}` as IsoDate;
}

/** Bank exports use ISO, DD/MM/YYYY, `02 Dec 2026`, or Excel serials. INR defaults to day-first. */
export function parseFlexibleDate(raw: string): IsoDate | null {
  const s = raw.trim();
  if (!s) return null;

  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (iso?.[1] && iso[2] && iso[3]) return asIso(iso[1], iso[2], iso[3]);

  if (/^\d{5}(\.\d+)?$/.test(s)) {
    const days = Math.floor(Number(s));
    if (!Number.isFinite(days)) return null;
    const dt = new Date(Date.UTC(1899, 11, 30) + days * 86_400_000);
    return dt.toISOString().slice(0, 10) as IsoDate;
  }

  const named = /^(\d{1,2})\s+([A-Za-z]{3,})\s+'?(\d{2,4})$/.exec(s);
  if (named?.[1] && named[2] && named[3]) {
    const month = MONTH_ABBR[named[2].slice(0, 3).toLowerCase()];
    if (!month) return null;
    const year = named[3].length === 2 ? `20${named[3]}` : named[3];
    return asIso(year, month, named[1].padStart(2, '0'));
  }

  const numeric = /^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/.exec(s);
  if (numeric?.[1] && numeric[2] && numeric[3]) {
    let day = Number(numeric[1]);
    let month = Number(numeric[2]);
    if (day <= 12 && month > 12) {
      day = Number(numeric[2]);
      month = Number(numeric[1]);
    }
    const year = numeric[3].length === 2 ? `20${numeric[3]}` : numeric[3];
    return asIso(year, String(month).padStart(2, '0'), String(day).padStart(2, '0'));
  }

  return null;
}
