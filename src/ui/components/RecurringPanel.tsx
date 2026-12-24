import { useState, type ReactElement } from 'react';
import type { NewRecurringDraft } from '@application/ledgerService';
import { formatINR, toPaise } from '@core/money';
import type { EntityId, IsoDate, RecurrenceFrequency, RecurringRule } from '@core/types';

interface RecurringPanelProps {
  readonly dueRules: readonly RecurringRule[];
  readonly allRules: readonly RecurringRule[];
  readonly today: IsoDate;
  readonly showPaise: boolean;
  readonly onMarkPaid: (id: EntityId) => Promise<void>;
  readonly onAddRule: (draft: NewRecurringDraft) => Promise<boolean>;
}

export function RecurringPanel({
  dueRules,
  allRules,
  today,
  showPaise,
  onMarkPaid,
  onAddRule,
}: RecurringPanelProps): ReactElement {
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');
  const [frequency, setFrequency] = useState<RecurrenceFrequency>('monthly');
  const [isSavings, setIsSavings] = useState(false);

  async function handleCreate(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    const numeric = Number(amount);
    if (!name.trim() || !Number.isFinite(numeric) || numeric <= 0) return;
    const ok = await onAddRule({
      name: name.trim(),
      amountPaise: toPaise(numeric),
      frequency,
      nextDue: today,
      category: isSavings ? 'Auto-Save / Recurring' : 'House Rent',
      method: 'Auto-Debit',
      isAutopay: true,
      isSavings,
    });
    if (ok) {
      setName('');
      setAmount('');
    }
  }

  return (
    <section className="card" aria-label="Recurring payments and savings">
      <div className="section-header">
        <h2>Due Recurring &amp; Savings</h2>
        <span className="tx-sub">{allRules.filter((r) => !r.deletedAt).length} active</span>
      </div>

      {dueRules.length === 0 ? (
        <div className="tx-sub">
          Nothing due today. Add your own recurring bills or savings goals below.
        </div>
      ) : (
        <ul className="tx-list" style={{ marginBottom: 12 }}>
          {dueRules.map((rule) => (
            <li key={rule.id} className="tx-row">
              <div className="tx-meta">
                <span className="tx-title">{rule.name}</span>
                <span className="tx-sub">
                  Due {rule.nextDue} · {rule.frequency}
                </span>
              </div>
              <div className="tx-right">
                <span className="amount">{formatINR(rule.amountPaise, showPaise)}</span>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => void onMarkPaid(rule.id)}
                >
                  Mark Paid
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <form className="form-grid" onSubmit={(e) => void handleCreate(e)}>
        <input
          className="input"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Name (e.g. Wi-Fi, Rent)"
        />
        <input
          className="input"
          type="number"
          min="1"
          step="any"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          placeholder="Amount (₹)"
        />
        <select
          className="select"
          value={frequency}
          onChange={(e) => setFrequency(e.target.value as RecurrenceFrequency)}
        >
          <option value="daily">Daily</option>
          <option value="weekly">Weekly</option>
          <option value="monthly">Monthly</option>
          <option value="quarterly">Quarterly</option>
          <option value="yearly">Yearly</option>
        </select>
        <label className="row tx-sub">
          <input
            type="checkbox"
            checked={isSavings}
            onChange={(e) => setIsSavings(e.target.checked)}
          />
          Savings goal
        </label>
        <button type="submit" className="btn">
          Add Rule
        </button>
      </form>
    </section>
  );
}
