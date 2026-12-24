import type { ReactElement } from 'react';
import { formatINR } from '@core/money';
import type { MonthlySummary, SavingsSummary } from '@core/ledger';

interface SummaryCardsProps {
  readonly summary: MonthlySummary;
  readonly savings: SavingsSummary;
  readonly showPaise: boolean;
  readonly pendingSyncCount: number;
}

export function SummaryCards({
  summary,
  savings,
  showPaise,
  pendingSyncCount,
}: SummaryCardsProps): ReactElement {
  return (
    <section aria-label="Monthly overview" className="kpi-grid">
      <div className="kpi-card">
        <span className="kpi-label">Spent this month</span>
        <span className="kpi-value">{formatINR(summary.grossExpensePaise, showPaise)}</span>
        <span className="kpi-sub">
          {summary.expenseCount} {summary.expenseCount === 1 ? 'entry' : 'entries'}
        </span>
      </div>
      <div className="kpi-card">
        <span className="kpi-label">Income</span>
        <span className="kpi-value">{formatINR(summary.totalIncomePaise, showPaise)}</span>
        <span className="kpi-sub">Net: {formatINR(summary.netOutflowPaise, showPaise)}</span>
      </div>
      <div className="kpi-card">
        <span className="kpi-label">Total saved</span>
        <span className="kpi-value">{formatINR(savings.netSavedPaise, showPaise)}</span>
        <span className="kpi-sub">All-time net savings</span>
      </div>
      <div className="kpi-card">
        <span className="kpi-label">Daily avg</span>
        <span className="kpi-value">{formatINR(summary.dailyAveragePaise, showPaise)}</span>
        <span className="kpi-sub">
          {pendingSyncCount > 0
            ? `${pendingSyncCount} pending sync`
            : `Projected: ${formatINR(summary.projectedMonthEndPaise, showPaise)}`}
        </span>
      </div>
    </section>
  );
}
