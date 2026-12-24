import type { ReactElement } from 'react';
import { formatINR } from '@core/money';
import type { EntityId, Transaction } from '@core/types';

interface TransactionListProps {
  readonly items: readonly Transaction[];
  readonly showPaise: boolean;
  readonly onDelete: (id: EntityId) => Promise<void>;
}

export function TransactionList({
  items,
  showPaise,
  onDelete,
}: TransactionListProps): ReactElement {
  return (
    <section className="card" aria-label="Transactions">
      <div className="section-header">
        <h2>Transactions</h2>
        <span className="tx-sub">{items.length} this month</span>
      </div>

      {items.length === 0 ? (
        <div className="empty-state">
          No entries yet for this month. Use Quick Add, Voice, or Scan Bill to get started.
        </div>
      ) : (
        <ul className="tx-list">
          {items.map((tx) => {
            const cls =
              tx.type === 'savings'
                ? 'amount amount-savings'
                : tx.type === 'income'
                  ? 'amount amount-income'
                  : 'amount';
            const sign = tx.type === 'income' ? '+' : '';
            return (
              <li key={tx.id} className="tx-row">
                <div className="tx-meta">
                  <span className="tx-title">{tx.note || tx.category}</span>
                  <span className="tx-sub">
                    {tx.date} · {tx.category} · {tx.method}
                  </span>
                </div>
                <div className="tx-right">
                  <span className={cls}>
                    {sign}
                    {formatINR(tx.amountPaise, showPaise)}
                  </span>
                  <button
                    type="button"
                    className="btn btn-danger"
                    aria-label={`Delete ${tx.note || tx.category}`}
                    onClick={() => void onDelete(tx.id)}
                  >
                    Remove
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
