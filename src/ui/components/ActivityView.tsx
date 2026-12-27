import { useMemo, useState, type ReactElement } from 'react';
import { CATEGORY_GROUPS, PAYMENT_METHODS, getCategoryMeta } from '@core/categories';
import type { EntityId, Paise, Transaction, TransactionType } from '@core/types';
import { CategoryIconGlyph, IconSearch, IconTrash, getCategoryTint } from '@ui/components/Icons';

import { formatDisplayCount, formatDisplayINR } from '@ui/utils/privacy';

interface ActivityViewProps {
  readonly items: readonly Transaction[];
  readonly today: string;
  readonly showPaise: boolean;
  readonly hideNumbers?: boolean;
  readonly onEdit: (tx: Transaction) => void;
  readonly onDelete: (id: EntityId) => Promise<void>;
  readonly onOpenAdd: () => void;
}

type TypeFilter = 'all' | TransactionType;
type SortOrder =
  | 'newest'
  | 'oldest'
  | 'created_newest'
  | 'created_oldest'
  | 'highest'
  | 'lowest'
  | 'category_az'
  | 'category_za'
  | 'method_az'
  | 'note_az'
  | 'note_za';

function getCreatedKey(tx: Transaction): string {
  return tx.createdAt ?? tx.updatedAt;
}

function compareByDateAndCreated(a: Transaction, b: Transaction, desc: boolean): number {
  const dir = desc ? -1 : 1;
  if (a.date !== b.date) return (a.date < b.date ? -1 : 1) * dir;
  const aCreated = getCreatedKey(a);
  const bCreated = getCreatedKey(b);
  if (aCreated !== bCreated) return aCreated.localeCompare(bCreated) * dir;
  return a.id.localeCompare(b.id) * dir;
}

function formatDayHeading(iso: string, today: string): string {
  if (iso === today) return 'Today';
  const tDate = new Date(`${today}T00:00:00`);
  const yDate = new Date(tDate.getTime() - 86400000).toISOString().slice(0, 10);
  if (iso === yDate) return 'Yesterday';
  const d = new Date(`${iso}T00:00:00`);
  return d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
}

export function ActivityView({
  items,
  today,
  showPaise,
  hideNumbers = false,
  onEdit,
  onDelete,
  onOpenAdd,
}: ActivityViewProps): ReactElement {
  const [query, setQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');
  const [methodFilter, setMethodFilter] = useState<string>('all');
  const [groupFilter, setGroupFilter] = useState<string>('all');
  const [sortOrder, setSortOrder] = useState<SortOrder>('newest');

  const hasActiveFilters =
    query.trim().length > 0 ||
    typeFilter !== 'all' ||
    methodFilter !== 'all' ||
    groupFilter !== 'all';

  function clearFilters(): void {
    setQuery('');
    setTypeFilter('all');
    setMethodFilter('all');
    setGroupFilter('all');
  }

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = items.filter((tx) => {
      if (typeFilter !== 'all' && tx.type !== typeFilter) return false;
      if (methodFilter !== 'all' && tx.method !== methodFilter) return false;
      if (groupFilter !== 'all') {
        const meta = getCategoryMeta(tx.category);
        if (meta.groupId !== groupFilter) return false;
      }
      if (q) {
        const hay =
          `${tx.note} ${tx.category} ${tx.method} ${tx.date} ${tx.amountPaise / 100}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return list.slice().sort((a, b) => {
      switch (sortOrder) {
        case 'oldest':
          return compareByDateAndCreated(a, b, false);
        case 'created_newest': {
          const cmp = getCreatedKey(b).localeCompare(getCreatedKey(a));
          return cmp !== 0 ? cmp : b.id.localeCompare(a.id);
        }
        case 'created_oldest': {
          const cmp = getCreatedKey(a).localeCompare(getCreatedKey(b));
          return cmp !== 0 ? cmp : a.id.localeCompare(b.id);
        }
        case 'highest':
          return b.amountPaise - a.amountPaise || compareByDateAndCreated(a, b, true);
        case 'lowest':
          return a.amountPaise - b.amountPaise || compareByDateAndCreated(a, b, true);
        case 'category_az':
          return a.category.localeCompare(b.category) || compareByDateAndCreated(a, b, true);
        case 'category_za':
          return b.category.localeCompare(a.category) || compareByDateAndCreated(a, b, true);
        case 'method_az':
          return a.method.localeCompare(b.method) || compareByDateAndCreated(a, b, true);
        case 'note_az':
          return (
            (a.note || a.category).localeCompare(b.note || b.category) ||
            compareByDateAndCreated(a, b, true)
          );
        case 'note_za':
          return (
            (b.note || b.category).localeCompare(a.note || a.category) ||
            compareByDateAndCreated(a, b, true)
          );
        case 'newest':
        default:
          return compareByDateAndCreated(a, b, true);
      }
    });
  }, [items, query, typeFilter, methodFilter, groupFilter, sortOrder]);

  const groupedByDate = useMemo(() => {
    if (sortOrder !== 'newest' && sortOrder !== 'oldest') {
      return [{ date: '', rows: filtered, dayTotal: 0 }];
    }
    const map = new Map<string, { rows: Transaction[]; dayTotal: number }>();
    for (const tx of filtered) {
      const entry = map.get(tx.date) ?? { rows: [], dayTotal: 0 };
      entry.rows.push(tx);
      if (tx.type === 'expense') entry.dayTotal += tx.amountPaise;
      map.set(tx.date, entry);
    }
    return [...map.entries()].map(([date, data]) => ({ date, ...data }));
  }, [filtered, sortOrder]);

  const netExpense = useMemo(
    () => filtered.filter((t) => t.type === 'expense').reduce((s, t) => s + t.amountPaise, 0),
    [filtered],
  );

  const TYPE_PILLS: readonly { key: TypeFilter; label: string }[] = [
    { key: 'all', label: 'All' },
    { key: 'expense', label: 'Expenses' },
    { key: 'income', label: 'Income' },
    { key: 'savings', label: 'Savings' },
    { key: 'transfer', label: 'Transfers' },
  ];

  return (
    <div className="view-stage">
      <section className="card stagger-1" style={{ marginBottom: 16 }}>
        <div className="filter-bar">
          <div className="search-wrap">
            <IconSearch size={15} />
            <input
              type="search"
              className="search-input"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search notes, categories, amounts…"
              aria-label="Search transactions"
            />
          </div>
          <select
            className="filter-select"
            value={methodFilter}
            onChange={(e) => setMethodFilter(e.target.value)}
            aria-label="Filter by payment method"
          >
            <option value="all">All Methods</option>
            {PAYMENT_METHODS.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
          <select
            className="filter-select"
            value={groupFilter}
            onChange={(e) => setGroupFilter(e.target.value)}
            aria-label="Filter by category group"
          >
            <option value="all">All Categories</option>
            {CATEGORY_GROUPS.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
          <select
            className="filter-select"
            value={sortOrder}
            onChange={(e) => setSortOrder(e.target.value as SortOrder)}
            aria-label="Sort transactions"
          >
            <option value="newest">Date: Newest first</option>
            <option value="oldest">Date: Oldest first</option>
            <option value="created_newest">Added: Latest first</option>
            <option value="created_oldest">Added: Earliest first</option>
            <option value="highest">Amount: High to low</option>
            <option value="lowest">Amount: Low to high</option>
            <option value="category_az">Category: A–Z</option>
            <option value="category_za">Category: Z–A</option>
            <option value="method_az">Method: A–Z</option>
            <option value="note_az">Title: A–Z</option>
            <option value="note_za">Title: Z–A</option>
          </select>
        </div>

        <div className="chip-row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
          <div className="chip-row">
            {TYPE_PILLS.map((pill) => (
              <button
                key={pill.key}
                type="button"
                className={`chip chip-sm ${typeFilter === pill.key ? 'active' : ''}`}
                onClick={() => setTypeFilter(pill.key)}
              >
                {pill.label}
              </button>
            ))}
            {hasActiveFilters && (
              <button
                type="button"
                className="link-btn"
                style={{ fontSize: 12.5, marginLeft: 4 }}
                onClick={clearFilters}
              >
                Clear filters
              </button>
            )}
          </div>
          <span className="kpi-sub tnum">
            {formatDisplayCount(filtered.length, hideNumbers)}{' '}
            {filtered.length === 1 ? 'item' : 'items'}
            {netExpense > 0
              ? ` · Spent ${formatDisplayINR(netExpense as Paise, showPaise, hideNumbers)}`
              : ''}
          </span>
        </div>
      </section>

      {filtered.length === 0 ? (
        <section className="card stagger-2">
          <div className="empty-state">
            <div className="empty-icon">
              <IconSearch size={20} />
            </div>
            <p className="empty-title">No matching entries</p>
            <p className="empty-desc">
              {items.length === 0
                ? 'Start tracking this month by adding your first transaction.'
                : 'Try adjusting your search or clearing one of the filters.'}
            </p>
            {items.length === 0 && (
              <button
                type="button"
                className="btn-primary-pill"
                style={{ marginTop: 14 }}
                onClick={onOpenAdd}
              >
                Add Entry
              </button>
            )}
          </div>
        </section>
      ) : (
        <div className="stagger-2">
          {groupedByDate.map((group) => (
            <section
              key={group.date || 'sorted'}
              className="card date-group"
              style={{ padding: '14px 18px' }}
            >
              {group.date && (
                <div className="date-group-hdr">
                  <span>{formatDayHeading(group.date, today)}</span>
                  {group.dayTotal > 0 && (
                    <span className="tnum">
                      Spent {formatDisplayINR(group.dayTotal as Paise, showPaise, hideNumbers)}
                    </span>
                  )}
                </div>
              )}
              <div className="list-group">
                {group.rows.map((tx) => {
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
                      onClick={() => onEdit(tx)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onEdit(tx);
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
                            {group.date ? '' : `${tx.date} · `}
                            {tx.category} · {tx.method}
                          </span>
                        </div>
                      </div>
                      <div className="row-right">
                        <span className={`row-amount ${amtClass}`}>
                          {sign}
                          {formatDisplayINR(tx.amountPaise, showPaise, hideNumbers)}
                        </span>
                        <button
                          type="button"
                          className="icon-btn"
                          style={{ width: 30, height: 30, color: 'var(--red)' }}
                          aria-label={`Delete ${tx.note || tx.category}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            void onDelete(tx.id);
                          }}
                        >
                          <IconTrash size={15} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
