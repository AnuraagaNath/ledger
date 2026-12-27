import type { ReactElement } from 'react';
import type { MonthlySummary, SavingsSummary } from '@core/ledger';
import type { RecurringRule, Transaction } from '@core/types';
import { IconPlus, IconSavings } from '@ui/components/Icons';

import { formatDisplayCount, formatDisplayINR, formatDisplayPct } from '@ui/utils/privacy';

interface SavingsViewProps {
  readonly summary: MonthlySummary;
  readonly savings: SavingsSummary;
  readonly transactions: readonly Transaction[];
  readonly savingsRules: readonly RecurringRule[];
  readonly showPaise: boolean;
  readonly hideNumbers?: boolean;
  readonly onOpenAddSavings: () => void;
  readonly onEditTransaction: (tx: Transaction) => void;
}

export function SavingsView({
  summary,
  savings,
  transactions,
  savingsRules,
  showPaise,
  hideNumbers = false,
  onOpenAddSavings,
  onEditTransaction,
}: SavingsViewProps): ReactElement {
  const rate =
    summary.totalIncomePaise > 0
      ? Math.min(
          100,
          Math.max(0, Math.round((summary.savingsInPaise / summary.totalIncomePaise) * 100)),
        )
      : 0;
  const r = 38;
  const circumference = 2 * Math.PI * r;
  const offset = circumference - (rate / 100) * circumference;

  const savingsEntries = transactions
    .filter((tx) => !tx.deletedAt && tx.type === 'savings')
    .slice()
    .sort((a, b) => {
      if (a.date !== b.date) return a.date < b.date ? 1 : -1;
      const aCreated = a.createdAt ?? a.updatedAt;
      const bCreated = b.createdAt ?? b.updatedAt;
      if (aCreated !== bCreated) return bCreated.localeCompare(aCreated);
      return b.id.localeCompare(a.id);
    });

  const buckets = [
    { label: 'Emergency Fund', value: savings.emergencyFundPaise, desc: 'Liquid safety net' },
    { label: 'Auto-Save / Recurring', value: savings.autoSavePaise, desc: 'Automated deposits' },
    { label: 'Goal Savings', value: savings.goalSavingsPaise, desc: 'Targets & round-ups' },
    { label: 'FD / RD / Deposits', value: savings.depositsPaise, desc: 'Term deposits' },
    { label: 'Interest Earned', value: savings.interestPaise, desc: 'Returns & credits' },
    { label: 'Withdrawals', value: savings.withdrawalsPaise, desc: 'Drawn from savings' },
  ];

  return (
    <div className="view-stage">
      <section className="hero-card hero-savings stagger-1">
        <div
          className="hero-content"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 20,
            flexWrap: 'wrap',
          }}
        >
          <div>
            <div className="eyebrow">All-time net savings</div>
            <div className="hero-amount" style={{ color: 'var(--green)' }}>
              {formatDisplayINR(savings.netSavedPaise, showPaise, hideNumbers)}
            </div>
            <div className="hero-meta">
              <span>
                This month: +{formatDisplayINR(summary.savingsInPaise, showPaise, hideNumbers)}
              </span>
              {summary.interestEarnedPaise > 0 && (
                <>
                  <span>·</span>
                  <span>
                    Interest +
                    {formatDisplayINR(summary.interestEarnedPaise, showPaise, hideNumbers)}
                  </span>
                </>
              )}
            </div>
            <button
              type="button"
              className="btn-primary-pill"
              style={{ marginTop: 14 }}
              onClick={onOpenAddSavings}
            >
              <IconPlus size={15} />
              Log Savings
            </button>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <div className="ring-wrap" aria-label={`Monthly savings rate ${rate}%`}>
              <svg width="96" height="96" viewBox="0 0 96 96">
                <circle
                  cx="48"
                  cy="48"
                  r={r}
                  fill="none"
                  stroke="var(--bg-secondary)"
                  strokeWidth="8"
                />
                <circle
                  cx="48"
                  cy="48"
                  r={r}
                  fill="none"
                  stroke="var(--green-bright)"
                  strokeWidth="8"
                  strokeLinecap="round"
                  strokeDasharray={circumference}
                  strokeDashoffset={offset}
                  transform="rotate(-90 48 48)"
                  style={{ transition: 'stroke-dashoffset 0.8s var(--spring)' }}
                />
              </svg>
              <div className="ring-center">{formatDisplayPct(rate, hideNumbers)}</div>
            </div>
            <div>
              <div style={{ fontSize: 13.5, fontWeight: 650 }}>Savings Rate</div>
              <div className="kpi-sub">of this month’s income</div>
            </div>
          </div>
        </div>
      </section>

      <section className="bento-grid stagger-2" aria-label="Savings buckets">
        {buckets.map((bucket) => (
          <div key={bucket.label} className="kpi-card">
            <span className="kpi-label">{bucket.label}</span>
            <span className="kpi-val">
              {formatDisplayINR(bucket.value, showPaise, hideNumbers)}
            </span>
            <span className="kpi-sub">{bucket.desc}</span>
          </div>
        ))}
      </section>

      {savingsRules.length > 0 && (
        <section className="card stagger-3" style={{ marginBottom: 16 }}>
          <div className="card-header">
            <h3 className="card-title">Automated Savings Goals</h3>
            <span className="badge badge-auto">
              {formatDisplayCount(savingsRules.length, hideNumbers)} active
            </span>
          </div>
          <div className="list-group">
            {savingsRules.map((rule) => (
              <div key={rule.id} className="list-row">
                <div className="row-left">
                  <div className="cat-badge tint-green">
                    <IconSavings size={17} />
                  </div>
                  <div className="row-meta">
                    <span className="row-title">{rule.name}</span>
                    <span className="row-sub">
                      {rule.frequency} · Next {rule.nextDue} · {rule.method}
                    </span>
                  </div>
                </div>
                <span className="row-amount amount-savings">
                  {formatDisplayINR(rule.amountPaise, showPaise, hideNumbers)}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="card stagger-4">
        <div className="card-header">
          <h3 className="card-title">Savings History</h3>
          <span className="kpi-sub">
            {formatDisplayCount(savingsEntries.length, hideNumbers)} total
          </span>
        </div>
        {savingsEntries.length === 0 ? (
          <div className="empty-state">
            <div className="empty-icon">
              <IconSavings size={20} />
            </div>
            <p className="empty-title">Build your cushion</p>
            <p className="empty-desc">
              Log an emergency fund transfer, SIP, FD, or round-up savings entry to watch it grow.
            </p>
          </div>
        ) : (
          <div className="list-group">
            {savingsEntries.slice(0, 20).map((tx) => (
              <div
                key={tx.id}
                className="list-row list-row-click"
                onClick={() => onEditTransaction(tx)}
                role="button"
                tabIndex={0}
              >
                <div className="row-left">
                  <div className="cat-badge tint-green">
                    <IconSavings size={17} />
                  </div>
                  <div className="row-meta">
                    <span className="row-title">{tx.note || tx.category}</span>
                    <span className="row-sub">
                      {tx.date} · {tx.category} · {tx.method}
                    </span>
                  </div>
                </div>
                <span className="row-amount amount-savings">
                  {tx.category === 'Savings Withdrawal' ? '−' : '+'}
                  {formatDisplayINR(tx.amountPaise, showPaise, hideNumbers)}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
