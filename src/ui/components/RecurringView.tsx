import type { ReactElement } from 'react';
import { getCategoryMeta } from '@core/categories';
import { monthlyEquivalentPaise } from '@core/ledger';
import type { EntityId, Paise, RecurringRule } from '@core/types';
import {
  CategoryIconGlyph,
  IconAlert,
  IconPlus,
  IconRecurring,
  getCategoryTint,
} from '@ui/components/Icons';

import { formatDisplayCount, formatDisplayINR } from '@ui/utils/privacy';

interface RecurringViewProps {
  readonly dueRules: readonly RecurringRule[];
  readonly allRules: readonly RecurringRule[];
  readonly showPaise: boolean;
  readonly hideNumbers?: boolean;
  readonly onMarkPaid: (id: EntityId) => Promise<void>;
  readonly onEdit: (rule: RecurringRule) => void;
  readonly onOpenAdd: () => void;
}

export function RecurringView({
  dueRules,
  allRules,
  showPaise,
  hideNumbers = false,
  onMarkPaid,
  onEdit,
  onOpenAdd,
}: RecurringViewProps): ReactElement {
  const active = allRules.filter((r) => !r.deletedAt && r.isActive);
  const paused = allRules.filter((r) => !r.deletedAt && !r.isActive);
  const bills = active.filter((r) => !r.isSavings);
  const monthlyCommitted = bills.reduce(
    (sum, r) => sum + monthlyEquivalentPaise(r.amountPaise, r.frequency),
    0,
  ) as Paise;
  const autopayCount = active.filter((r) => r.isAutopay).length;

  return (
    <div className="view-stage">
      <section className="hero-card stagger-1">
        <div className="hero-content">
          <div className="hero-top">
            <div>
              <div className="eyebrow">Monthly committed bills</div>
              <div className="hero-amount">
                {formatDisplayINR(monthlyCommitted, showPaise, hideNumbers)}
              </div>
              <div className="hero-meta">
                <span>{formatDisplayCount(bills.length, hideNumbers)} active bills</span>
                <span>·</span>
                <span>{formatDisplayCount(autopayCount, hideNumbers)} on autopay</span>
                <span>·</span>
                <span>{formatDisplayCount(dueRules.length, hideNumbers)} due now</span>
              </div>
            </div>
            <button type="button" className="btn-primary-pill" onClick={onOpenAdd}>
              <IconPlus size={15} />
              New Rule
            </button>
          </div>
        </div>
      </section>

      {dueRules.length > 0 && (
        <section className="card stagger-2" style={{ marginBottom: 16 }}>
          <div className="card-header">
            <h3
              className="card-title"
              style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}
            >
              <IconAlert size={16} />
              Due Now
            </h3>
            <span className="badge badge-due">
              {formatDisplayCount(dueRules.length, hideNumbers)} pending
            </span>
          </div>
          <div className="list-group">
            {dueRules.map((rule) => {
              const meta = getCategoryMeta(rule.category);
              return (
                <div
                  key={rule.id}
                  className="list-row list-row-click"
                  onClick={() => onEdit(rule)}
                  role="button"
                  tabIndex={0}
                >
                  <div className="row-left">
                    <div className={`cat-badge ${getCategoryTint(meta.icon)}`}>
                      <CategoryIconGlyph icon={meta.icon} />
                    </div>
                    <div className="row-meta">
                      <span className="row-title">{rule.name}</span>
                      <span className="row-sub">
                        Due {rule.nextDue} · {rule.frequency} · {rule.method}
                      </span>
                    </div>
                  </div>
                  <div className="row-right">
                    <span className="row-amount">
                      {formatDisplayINR(rule.amountPaise, showPaise, hideNumbers)}
                    </span>
                    <button
                      type="button"
                      className="btn-primary-pill"
                      style={{ height: 32, fontSize: 12.5, padding: '0 12px' }}
                      onClick={(e) => {
                        e.stopPropagation();
                        void onMarkPaid(rule.id);
                      }}
                    >
                      Mark Paid
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      <section className="card stagger-3" style={{ marginBottom: 16 }}>
        <div className="card-header">
          <h3 className="card-title">All Active Rules</h3>
          <span className="kpi-sub">{formatDisplayCount(active.length, hideNumbers)} active</span>
        </div>

        {active.length === 0 ? (
          <div className="empty-state">
            <div className="empty-icon">
              <IconRecurring size={20} />
            </div>
            <p className="empty-title">No recurring rules yet</p>
            <p className="empty-desc">
              Track rent, EMIs, Wi-Fi, OTT subscriptions, or monthly savings SIPs automatically.
            </p>
            <button
              type="button"
              className="btn-primary-pill"
              style={{ marginTop: 14 }}
              onClick={onOpenAdd}
            >
              Add First Rule
            </button>
          </div>
        ) : (
          <div className="list-group">
            {active.map((rule) => {
              const meta = getCategoryMeta(rule.category);
              return (
                <div
                  key={rule.id}
                  className="list-row list-row-click"
                  onClick={() => onEdit(rule)}
                  role="button"
                  tabIndex={0}
                >
                  <div className="row-left">
                    <div className={`cat-badge ${getCategoryTint(meta.icon)}`}>
                      <CategoryIconGlyph icon={meta.icon} />
                    </div>
                    <div className="row-meta">
                      <span className="row-title">{rule.name}</span>
                      <span className="row-sub">
                        Next {rule.nextDue} · {rule.frequency} · {rule.method}
                      </span>
                    </div>
                  </div>
                  <div className="row-right">
                    <span className={`badge ${rule.isAutopay ? 'badge-auto' : 'badge-paused'}`}>
                      {rule.isAutopay ? 'Autopay' : 'Manual'}
                    </span>
                    <span className={`row-amount ${rule.isSavings ? 'amount-savings' : ''}`}>
                      {formatDisplayINR(rule.amountPaise, showPaise, hideNumbers)}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {paused.length > 0 && (
        <section className="card stagger-4">
          <div className="card-header">
            <h3 className="card-title">Paused</h3>
            <span className="kpi-sub">{formatDisplayCount(paused.length, hideNumbers)}</span>
          </div>
          <div className="list-group">
            {paused.map((rule) => (
              <div
                key={rule.id}
                className="list-row list-row-click"
                style={{ opacity: 0.72 }}
                onClick={() => onEdit(rule)}
                role="button"
                tabIndex={0}
              >
                <div className="row-left">
                  <div className="cat-badge tint-slate">
                    <IconRecurring size={16} />
                  </div>
                  <div className="row-meta">
                    <span className="row-title">{rule.name}</span>
                    <span className="row-sub">{rule.frequency} · Paused</span>
                  </div>
                </div>
                <span className="row-amount">
                  {formatDisplayINR(rule.amountPaise, showPaise, hideNumbers)}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
