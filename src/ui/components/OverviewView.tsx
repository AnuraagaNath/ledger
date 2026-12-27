import type { ReactElement } from 'react';
import { getCategoryMeta } from '@core/categories';
import type { MonthlySummary, SavingsSummary, TrendPoint } from '@core/ledger';
import type { EntityId, Paise, RecurringRule, Transaction } from '@core/types';
import {
  CATEGORY_HEX_COLORS,
  CategoryIconGlyph,
  IconAlert,
  IconChevronRight,
  getCategoryTint,
} from '@ui/components/Icons';
import {
  formatCompactDisplayINR,
  formatDisplayCount,
  formatDisplayINR,
  formatDisplayPct,
} from '@ui/utils/privacy';

interface OverviewViewProps {
  readonly summary: MonthlySummary;
  readonly savings: SavingsSummary;
  readonly trend: readonly TrendPoint[];
  readonly dueRecurring: readonly RecurringRule[];
  readonly recentTransactions: readonly Transaction[];
  readonly budgetPaise: Paise;
  readonly showPaise: boolean;
  readonly hideNumbers?: boolean;
  readonly pendingSyncCount: number;
  readonly onMarkPaid: (id: EntityId) => Promise<void>;
  readonly onEditTransaction: (tx: Transaction) => void;
  readonly onNavigate: (tab: 'activity' | 'savings' | 'recurring' | 'insights') => void;
  readonly onOpenAdd: () => void;
}

function shortMonth(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  if (!y || !m) return ym;
  return new Date(y, m - 1, 1).toLocaleDateString('en-IN', { month: 'short' });
}

export function OverviewView({
  summary,
  savings,
  trend,
  dueRecurring,
  recentTransactions,
  budgetPaise,
  showPaise,
  hideNumbers = false,
  pendingSyncCount,
  onMarkPaid,
  onEditTransaction,
  onNavigate,
  onOpenAdd,
}: OverviewViewProps): ReactElement {
  const budgetRatio =
    budgetPaise > 0 ? Math.min(100, (summary.grossExpensePaise / budgetPaise) * 100) : 0;
  const budgetTone = budgetRatio >= 100 ? 'over' : budgetRatio >= 80 ? 'warn' : '';
  const remainingPaise = Math.max(0, budgetPaise - summary.grossExpensePaise) as Paise;

  const maxTrend = Math.max(1, ...trend.map((p) => p.totalPaise));
  const topGroups = summary.groupsSorted.slice(0, 5);
  const maxGroup = Math.max(1, ...topGroups.map((g) => g.totalPaise));

  const savingsRate =
    summary.totalIncomePaise > 0
      ? Math.max(0, Math.round((summary.savingsInPaise / summary.totalIncomePaise) * 100))
      : null;

  return (
    <div className="view-stage">
      {/* Hero Spending Card */}
      <section className="hero-card stagger-1" aria-label="Monthly spending summary">
        <div className="hero-content">
          <div className="hero-top">
            <div>
              <div className="eyebrow">Spent this month</div>
              <div className="hero-amount">
                {formatDisplayINR(summary.grossExpensePaise, showPaise, hideNumbers)}
              </div>
              <div className="hero-meta">
                <span>
                  {formatDisplayCount(summary.expenseCount, hideNumbers)}{' '}
                  {summary.expenseCount === 1 ? 'entry' : 'entries'}
                </span>
                <span>·</span>
                <span>
                  Day {formatDisplayCount(summary.elapsedDays, hideNumbers)} of{' '}
                  {formatDisplayCount(summary.totalDays, hideNumbers)}
                </span>
                {summary.monthlyCommittedPaise > 0 && (
                  <>
                    <span>·</span>
                    <span>
                      Fixed{' '}
                      {formatDisplayINR(summary.monthlyCommittedPaise, showPaise, hideNumbers)}/mo
                    </span>
                  </>
                )}
              </div>
            </div>

            <div className="hero-side">
              {summary.deltaPercent !== null ? (
                <span
                  className={`delta-pill ${
                    summary.deltaPercent > 0
                      ? 'delta-up'
                      : summary.deltaPercent < 0
                        ? 'delta-down'
                        : 'delta-flat'
                  }`}
                >
                  {summary.deltaPercent > 0 ? '↑' : summary.deltaPercent < 0 ? '↓' : '→'}{' '}
                  {formatDisplayPct(Math.abs(summary.deltaPercent), hideNumbers)} vs last month
                </span>
              ) : (
                <span className="delta-pill delta-flat">First tracked month</span>
              )}
              <span className="kpi-sub">
                Projected:{' '}
                <strong>
                  {formatDisplayINR(summary.projectedMonthEndPaise, showPaise, hideNumbers)}
                </strong>
              </span>
            </div>
          </div>

          {budgetPaise > 0 && (
            <div className="progress-wrap">
              <div className="progress-labels">
                <span>
                  {formatDisplayPct(
                    Math.round((summary.grossExpensePaise / budgetPaise) * 100),
                    hideNumbers,
                  )}{' '}
                  of {formatDisplayINR(budgetPaise, showPaise, hideNumbers)} budget
                </span>
                <span>
                  {summary.grossExpensePaise > budgetPaise
                    ? `${formatDisplayINR((summary.grossExpensePaise - budgetPaise) as Paise, showPaise, hideNumbers)} over`
                    : `${formatDisplayINR(remainingPaise, showPaise, hideNumbers)} left`}
                </span>
              </div>
              <div className="progress-track">
                <div
                  className={`progress-fill ${budgetTone}`}
                  style={{ width: `${budgetRatio}%` }}
                />
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Due Recurring Alert Strip */}
      {dueRecurring.length > 0 && (
        <section className="due-banner stagger-2" aria-label="Upcoming bills due">
          <div className="due-banner-left">
            <div className="due-banner-icon">
              <IconAlert size={17} />
            </div>
            <div>
              <div style={{ fontSize: 13.5, fontWeight: 650 }}>
                {formatDisplayCount(dueRecurring.length, hideNumbers)}{' '}
                {dueRecurring.length === 1 ? 'bill due now' : 'bills due now'}
              </div>
              <div style={{ fontSize: 12.5, color: 'var(--label-secondary)' }}>
                {dueRecurring[0]?.name} ·{' '}
                {formatDisplayINR(
                  dueRecurring[0]?.amountPaise ?? (0 as Paise),
                  showPaise,
                  hideNumbers,
                )}
                {dueRecurring.length > 1
                  ? ` +${formatDisplayCount(dueRecurring.length - 1, hideNumbers)} more`
                  : ''}
              </div>
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            {dueRecurring[0] && (
              <button
                type="button"
                className="btn-primary-pill"
                style={{ height: 32, fontSize: 12.5 }}
                onClick={() => void onMarkPaid(dueRecurring[0]?.id as EntityId)}
              >
                Mark Paid
              </button>
            )}
            <button
              type="button"
              className="btn-soft"
              style={{ height: 32, fontSize: 12.5 }}
              onClick={() => onNavigate('recurring')}
            >
              View All
            </button>
          </div>
        </section>
      )}

      {/* KPI Bento Grid */}
      <section className="kpi-grid stagger-2" aria-label="Key metrics">
        <div className="kpi-card">
          <span className="kpi-label">Income</span>
          <span className="kpi-val amount-income">
            {formatDisplayINR(summary.totalIncomePaise, showPaise, hideNumbers)}
          </span>
          <span className="kpi-sub">
            Net: {formatDisplayINR(summary.netOutflowPaise, showPaise, hideNumbers)}
          </span>
        </div>

        <div
          className="kpi-card"
          style={{ cursor: 'pointer' }}
          onClick={() => onNavigate('savings')}
        >
          <span className="kpi-label">Total Saved</span>
          <span className="kpi-val amount-savings">
            {formatDisplayINR(savings.netSavedPaise, showPaise, hideNumbers)}
          </span>
          <span className="kpi-sub">
            {savingsRate !== null
              ? `${formatDisplayPct(savingsRate, hideNumbers)} saved this month`
              : 'All-time net savings'}
          </span>
        </div>

        <div className="kpi-card">
          <span className="kpi-label">Daily Average</span>
          <span className="kpi-val">
            {formatDisplayINR(summary.dailyAveragePaise, showPaise, hideNumbers)}
          </span>
          <span className="kpi-sub">
            Variable: {formatDisplayINR(summary.variableSpentPaise, showPaise, hideNumbers)}
          </span>
        </div>

        <div className="kpi-card">
          <span className="kpi-label">Top Category</span>
          <span className="kpi-val" style={{ fontSize: 'clamp(15px, 2vw, 18px)' }}>
            {topGroups[0]?.name ?? '—'}
          </span>
          <span className="kpi-sub">
            {pendingSyncCount > 0
              ? `${formatDisplayCount(pendingSyncCount, hideNumbers)} pending sync`
              : topGroups[0]
                ? formatDisplayINR(topGroups[0].totalPaise, showPaise, hideNumbers)
                : 'No spending yet'}
          </span>
        </div>
      </section>

      {/* Two-Column Analytics Row */}
      <div className="grid-2 stagger-3">
        <section className="card card-interactive">
          <div className="card-header">
            <h3 className="card-title">6-Month Trend</h3>
            <button type="button" className="link-btn" onClick={() => onNavigate('insights')}>
              Insights
            </button>
          </div>
          <div className="trend-chart" role="img" aria-label="6-month spending bar chart">
            {trend.map((pt, idx) => {
              const heightPct =
                pt.totalPaise > 0 ? Math.max(8, (pt.totalPaise / maxTrend) * 100) : 0;
              const isCurrent = idx === trend.length - 1;
              return (
                <div
                  key={pt.ym}
                  className={`trend-col ${isCurrent ? 'current' : ''}`}
                  title={`${shortMonth(pt.ym)}: ${formatDisplayINR(pt.totalPaise, showPaise, hideNumbers)}`}
                >
                  {pt.totalPaise > 0 && (
                    <span className="trend-val">
                      {formatCompactDisplayINR(pt.totalPaise, hideNumbers)}
                    </span>
                  )}
                  <div className="trend-bar-track">
                    <div
                      className="trend-bar-fill"
                      style={{
                        height: `${heightPct}%`,
                        animationDelay: `${idx * 55}ms`,
                      }}
                    />
                  </div>
                  <span className="trend-lbl">{shortMonth(pt.ym)}</span>
                </div>
              );
            })}
          </div>
        </section>

        <section className="card card-interactive">
          <div className="card-header">
            <h3 className="card-title">Top Spending</h3>
            <button type="button" className="link-btn" onClick={() => onNavigate('insights')}>
              Breakdown
            </button>
          </div>
          {topGroups.length === 0 ? (
            <div className="empty-state" style={{ padding: '28px 12px' }}>
              <p className="empty-desc">Your top spending categories will appear here.</p>
            </div>
          ) : (
            <div>
              {topGroups.map((group, idx) => {
                const pct =
                  summary.grossExpensePaise > 0
                    ? Math.round((group.totalPaise / summary.grossExpensePaise) * 100)
                    : 0;
                const widthPct = Math.max(5, (group.totalPaise / maxGroup) * 100);
                const color = CATEGORY_HEX_COLORS[idx % CATEGORY_HEX_COLORS.length] ?? '#0071E3';
                return (
                  <div key={group.id} className="bar-row">
                    <div className="bar-top">
                      <span className="bar-name">
                        <span className="bar-dot" style={{ background: color }} />
                        <span>{group.name}</span>
                      </span>
                      <span className="tnum" style={{ fontWeight: 600 }}>
                        {formatDisplayINR(group.totalPaise, showPaise, hideNumbers)}{' '}
                        <span style={{ color: 'var(--label-tertiary)', fontWeight: 500 }}>
                          {formatDisplayPct(pct, hideNumbers)}
                        </span>
                      </span>
                    </div>
                    <div className="bar-track">
                      <div
                        className="bar-fill"
                        style={{
                          width: `${widthPct}%`,
                          background: color,
                          animationDelay: `${idx * 60}ms`,
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Recent Activity Preview */}
      <section className="card stagger-4">
        <div className="card-header">
          <h3 className="card-title">Recent Activity</h3>
          <button
            type="button"
            className="link-btn"
            style={{ display: 'inline-flex', alignItems: 'center', gap: 2 }}
            onClick={() => onNavigate('activity')}
          >
            View all <IconChevronRight size={14} />
          </button>
        </div>

        {recentTransactions.length === 0 ? (
          <div className="empty-state">
            <div className="empty-icon">₹</div>
            <p className="empty-title">Your ledger is clean</p>
            <p className="empty-desc">
              Use Quick Add above, tap Voice, scan a bill, or add your first entry manually.
            </p>
            <button
              type="button"
              className="btn-primary-pill"
              style={{ marginTop: 14 }}
              onClick={onOpenAdd}
            >
              Add First Entry
            </button>
          </div>
        ) : (
          <div className="list-group">
            {recentTransactions.slice(0, 6).map((tx) => {
              const meta = getCategoryMeta(tx.category);
              const amtClass =
                tx.type === 'income'
                  ? 'amount-income'
                  : tx.type === 'savings'
                    ? 'amount-savings'
                    : tx.type === 'transfer'
                      ? 'amount-transfer'
                      : '';
              const sign = tx.type === 'income' ? '+' : tx.type === 'expense' ? '−' : '';
              return (
                <div
                  key={tx.id}
                  className="list-row list-row-click"
                  onClick={() => onEditTransaction(tx)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onEditTransaction(tx);
                    }
                  }}
                >
                  <div className="row-left">
                    <div className={`cat-badge ${getCategoryTint(meta.icon)}`}>
                      <CategoryIconGlyph icon={meta.icon} />
                    </div>
                    <div className="row-meta">
                      <span className="row-title">{tx.note || tx.category}</span>
                      <span className="row-sub">
                        {tx.date} · {tx.category} · {tx.method}
                      </span>
                    </div>
                  </div>
                  <div className="row-right">
                    <span className={`row-amount ${amtClass}`}>
                      {sign}
                      {formatDisplayINR(tx.amountPaise, showPaise, hideNumbers)}
                    </span>
                    <IconChevronRight size={15} className="desktop-only" />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
