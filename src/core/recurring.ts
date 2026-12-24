import { advanceDueDate, daysInMonth, monthKey, shiftMonth } from './dates';
import type { IsoDate, RecurringRule, Transaction } from './types';

export function isRecurringDueNow(rule: RecurringRule, today: IsoDate): boolean {
  if (rule.deletedAt || !rule.isActive) return false;
  const curYm = monthKey(today);
  const todayDay = Number(today.slice(8, 10));
  if (rule.frequency === 'daily') return rule.lastPaidDate !== today && rule.nextDue <= today;
  if (rule.frequency === 'monthly') {
    if (rule.lastPaidYm === curYm) return false;
    const dueYm = monthKey(rule.nextDue);
    return dueYm < curYm || (dueYm === curYm && (todayDay <= 7 || rule.nextDue <= today));
  }
  return rule.lastPaidYm !== curYm && rule.nextDue <= today;
}

export function reconcileRecurringFromTransactions(
  rules: readonly RecurringRule[],
  transactions: readonly Transaction[],
  today: IsoDate,
): RecurringRule[] {
  const curYm = monthKey(today);
  return rules.map((rule) => {
    if (rule.deletedAt) return rule;
    const hit = transactions.find((tx) => {
      if (tx.deletedAt) return false;
      if (rule.frequency === 'monthly' && monthKey(tx.date) !== curYm) return false;
      if (rule.frequency === 'daily' && tx.date !== today) return false;
      const rName = rule.name.toLowerCase().trim();
      const note = tx.note.toLowerCase();
      return (
        (rName.length >= 3 && note.includes(rName)) ||
        (tx.category === rule.category && Math.abs(tx.amountPaise - rule.amountPaise) <= 100)
      );
    });
    if (!hit) return rule;
    if (rule.frequency === 'daily') {
      return {
        ...rule,
        lastPaidDate: today,
        nextDue: rule.nextDue <= today ? advanceDueDate(today, 'daily') : rule.nextDue,
      };
    }
    if (rule.frequency === 'monthly') {
      let nextDue = rule.nextDue;
      if (monthKey(rule.nextDue) <= curYm) {
        const day = Number(rule.nextDue.slice(8, 10)) || 1;
        const nextYm = shiftMonth(curYm, 1);
        nextDue =
          `${nextYm}-${String(Math.min(day, daysInMonth(nextYm))).padStart(2, '0')}` as IsoDate;
      }
      return { ...rule, lastPaidYm: curYm, nextDue };
    }
    return { ...rule, lastPaidYm: curYm };
  });
}
