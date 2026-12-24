import { getCategoryMeta, normalizeCategory } from './categories';
import { daysInMonth, monthKey, shiftMonth } from './dates';
import { paise, ZERO_PAISE } from './money';
import type {
  CategoryIcon,
  IsoDate,
  Paise,
  PaymentMethod,
  RecurrenceFrequency,
  RecurringRule,
  Transaction,
  YearMonth,
} from './types';

export interface CategoryRollup {
  readonly id: string;
  readonly name: string;
  readonly icon: CategoryIcon;
  readonly totalPaise: Paise;
  readonly count: number;
  readonly subs: Readonly<Record<string, Paise>>;
}

export interface MethodRollup {
  readonly name: PaymentMethod;
  readonly totalPaise: Paise;
}

export interface MonthlySummary {
  readonly ym: YearMonth;
  readonly grossExpensePaise: Paise;
  readonly totalIncomePaise: Paise;
  readonly savingsInPaise: Paise;
  readonly savingsOutPaise: Paise;
  readonly interestEarnedPaise: Paise;
  readonly transfersOutPaise: Paise;
  readonly transfersInPaise: Paise;
  readonly netOutflowPaise: Paise;
  readonly previousExpensePaise: Paise;
  readonly deltaPercent: number | null;
  readonly monthlyCommittedPaise: Paise;
  readonly fixedLoggedPaise: Paise;
  readonly variableSpentPaise: Paise;
  readonly dailyAveragePaise: Paise;
  readonly projectedMonthEndPaise: Paise;
  readonly elapsedDays: number;
  readonly totalDays: number;
  readonly expenseCount: number;
  readonly groupsSorted: readonly CategoryRollup[];
  readonly methodsSorted: readonly MethodRollup[];
}

export interface SavingsSummary {
  readonly interestPaise: Paise;
  readonly autoSavePaise: Paise;
  readonly goalSavingsPaise: Paise;
  readonly emergencyFundPaise: Paise;
  readonly depositsPaise: Paise;
  readonly withdrawalsPaise: Paise;
  readonly totalAddedPaise: Paise;
  readonly netSavedPaise: Paise;
}

export interface TrendPoint {
  readonly ym: YearMonth;
  readonly totalPaise: Paise;
}

export function monthlyEquivalentPaise(amount: Paise, frequency: RecurrenceFrequency): Paise {
  switch (frequency) {
    case 'daily':
      return paise(amount * 30);
    case 'weekly':
      return paise((amount * 52) / 12);
    case 'quarterly':
      return paise(amount / 3);
    case 'yearly':
      return paise(amount / 12);
    default:
      return amount;
  }
}

export function computeAllTimeSavings(transactions: readonly Transaction[]): SavingsSummary {
  let interest = 0;
  let autoSave = 0;
  let goalSavings = 0;
  let emergencyFund = 0;
  let deposits = 0;
  let withdrawals = 0;

  for (const tx of transactions) {
    if (tx.deletedAt || tx.type !== 'savings') continue;
    const cat = normalizeCategory(tx.category);
    if (cat === 'Interest Earned') {
      interest += tx.amountPaise;
    } else if (cat === 'Auto-Save / Recurring') {
      autoSave += tx.amountPaise;
    } else if (cat === 'Spare Change / Goal Savings') {
      goalSavings += tx.amountPaise;
    } else if (cat === 'Emergency Fund') {
      emergencyFund += tx.amountPaise;
    } else if (cat === 'FD / RD / Deposit') {
      deposits += tx.amountPaise;
    } else if (cat === 'Savings Withdrawal') {
      withdrawals += tx.amountPaise;
    } else {
      autoSave += tx.amountPaise;
    }
  }

  const totalAdded = interest + autoSave + goalSavings + emergencyFund + deposits;
  return {
    interestPaise: paise(interest),
    autoSavePaise: paise(autoSave),
    goalSavingsPaise: paise(goalSavings),
    emergencyFundPaise: paise(emergencyFund),
    depositsPaise: paise(deposits),
    withdrawalsPaise: paise(withdrawals),
    totalAddedPaise: paise(totalAdded),
    netSavedPaise: paise(totalAdded - withdrawals),
  };
}

export function computeSixMonthTrend(
  selectedYm: YearMonth,
  transactions: readonly Transaction[],
): TrendPoint[] {
  const points: TrendPoint[] = [];
  for (let i = 5; i >= 0; i -= 1) {
    const ym = shiftMonth(selectedYm, -i);
    let total = 0;
    for (const tx of transactions) {
      if (!tx.deletedAt && tx.type === 'expense' && monthKey(tx.date) === ym) {
        total += tx.amountPaise;
      }
    }
    points.push({ ym, totalPaise: paise(total) });
  }
  return points;
}

export function computeMonthSummary(
  ym: YearMonth,
  today: IsoDate,
  transactions: readonly Transaction[],
  recurring: readonly RecurringRule[],
): MonthlySummary {
  let grossExpense = 0;
  let totalIncome = 0;
  let savingsIn = 0;
  let savingsOut = 0;
  let interestEarned = 0;
  let transfersOut = 0;
  let transfersIn = 0;
  let fixedLogged = 0;
  let expenseCount = 0;

  const byGroup = new Map<
    string,
    {
      id: string;
      name: string;
      icon: CategoryIcon;
      total: number;
      count: number;
      subs: Record<string, number>;
    }
  >();
  const byMethod = new Map<PaymentMethod, number>();

  for (const tx of transactions) {
    if (tx.deletedAt || monthKey(tx.date) !== ym) continue;
    if (tx.type === 'transfer') {
      if (tx.direction === 'in') transfersIn += tx.amountPaise;
      else transfersOut += tx.amountPaise;
      continue;
    }
    if (tx.type === 'savings') {
      const cat = normalizeCategory(tx.category);
      if (cat === 'Interest Earned') {
        interestEarned += tx.amountPaise;
      } else if (cat === 'Savings Withdrawal') {
        savingsOut += tx.amountPaise;
      } else {
        savingsIn += tx.amountPaise;
      }
      continue;
    }
    if (tx.type === 'income') {
      totalIncome += tx.amountPaise;
      continue;
    }

    grossExpense += tx.amountPaise;
    expenseCount += 1;
    if (tx.recurringId) fixedLogged += tx.amountPaise;

    const meta = getCategoryMeta(tx.category);
    const group = byGroup.get(meta.groupId) ?? {
      id: meta.groupId,
      name: meta.groupName,
      icon: meta.icon,
      total: 0,
      count: 0,
      subs: {},
    };
    group.total += tx.amountPaise;
    group.count += 1;
    group.subs[tx.category] = (group.subs[tx.category] ?? 0) + tx.amountPaise;
    byGroup.set(meta.groupId, group);

    byMethod.set(tx.method, (byMethod.get(tx.method) ?? 0) + tx.amountPaise);
  }

  const prevYm = shiftMonth(ym, -1);
  let prevExpense = 0;
  for (const tx of transactions) {
    if (!tx.deletedAt && monthKey(tx.date) === prevYm && tx.type === 'expense') {
      prevExpense += tx.amountPaise;
    }
  }

  const deltaPercent =
    prevExpense > 0 ? Math.round(((grossExpense - prevExpense) / prevExpense) * 1000) / 10 : null;

  const monthlyCommitted = recurring
    .filter((r) => !r.deletedAt && r.isActive && !r.isSavings)
    .reduce((acc, r) => acc + monthlyEquivalentPaise(r.amountPaise, r.frequency), 0);

  const variableSpent = Math.max(0, grossExpense - fixedLogged);
  const totalDays = daysInMonth(ym);
  const currentYm = monthKey(today);
  const elapsedDays = ym === currentYm ? Math.max(1, Number(today.slice(8, 10))) : totalDays;
  const dailyAvg = paise(grossExpense / elapsedDays);
  const variableDailyAvg = Math.round(variableSpent / elapsedDays);
  const projectedTotal =
    ym === currentYm
      ? paise(variableDailyAvg * totalDays + Math.max(fixedLogged, monthlyCommitted))
      : paise(grossExpense);

  const groupsSorted: CategoryRollup[] = [...byGroup.values()]
    .map((g) => ({
      id: g.id,
      name: g.name,
      icon: g.icon,
      totalPaise: paise(g.total),
      count: g.count,
      subs: Object.fromEntries(Object.entries(g.subs).map(([k, v]) => [k, paise(v)])),
    }))
    .sort((a, b) => b.totalPaise - a.totalPaise);

  const methodsSorted = [...byMethod.entries()]
    .map(([name, total]) => ({ name, totalPaise: paise(total) }))
    .sort((a, b) => b.totalPaise - a.totalPaise);

  return {
    ym,
    grossExpensePaise: paise(grossExpense),
    totalIncomePaise: paise(totalIncome),
    savingsInPaise: paise(savingsIn),
    savingsOutPaise: paise(savingsOut),
    interestEarnedPaise: paise(interestEarned),
    transfersOutPaise: paise(transfersOut),
    transfersInPaise: paise(transfersIn),
    netOutflowPaise: paise(grossExpense - totalIncome),
    previousExpensePaise: paise(prevExpense),
    deltaPercent,
    monthlyCommittedPaise: paise(monthlyCommitted),
    fixedLoggedPaise: paise(fixedLogged),
    variableSpentPaise: paise(variableSpent),
    dailyAveragePaise: dailyAvg,
    projectedMonthEndPaise: projectedTotal || ZERO_PAISE,
    elapsedDays,
    totalDays,
    expenseCount,
    groupsSorted,
    methodsSorted,
  };
}
