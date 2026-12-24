import { useEffect, useMemo, useState, type ReactElement } from 'react';
import { CATEGORY_GROUPS, PAYMENT_METHODS } from '@core/categories';
import { toPaise } from '@core/money';
import type {
  EntityId,
  IsoDate,
  PaymentMethod,
  Transaction,
  TransactionDraft,
  TransactionType,
} from '@core/types';
import { ModalSheet } from '@ui/components/ModalSheet';

interface TransactionModalProps {
  readonly open: boolean;
  readonly today: IsoDate;
  readonly defaultMethod: PaymentMethod;
  readonly recentCategories: readonly string[];
  readonly initialType?: Exclude<TransactionType, 'transfer'>;
  readonly editing: Transaction | null;
  readonly onSave: (draft: TransactionDraft, editingId?: EntityId) => Promise<boolean>;
  readonly onDelete: (id: EntityId) => Promise<void>;
  readonly onClose: () => void;
}

const ENTRY_TYPES: readonly Exclude<TransactionType, 'transfer'>[] = [
  'expense',
  'income',
  'savings',
];

const QUICK_AMOUNTS = [50, 100, 250, 500, 1000];

export function TransactionModal({
  open,
  today,
  defaultMethod,
  recentCategories,
  initialType = 'expense',
  editing,
  onSave,
  onDelete,
  onClose,
}: TransactionModalProps): ReactElement | null {
  const [type, setType] = useState<Exclude<TransactionType, 'transfer'>>(initialType);
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState('');
  const [method, setMethod] = useState<PaymentMethod>(defaultMethod);
  const [date, setDate] = useState<IsoDate>(today);
  const [note, setNote] = useState('');
  const [showAllCats, setShowAllCats] = useState(false);
  const [catQuery, setCatQuery] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (editing) {
      setType(editing.type === 'transfer' ? 'expense' : editing.type);
      setAmount(String(editing.amountPaise / 100));
      setCategory(editing.category);
      setMethod(editing.method);
      setDate(editing.date);
      setNote(editing.note);
      setShowAllCats(false);
      setCatQuery('');
    } else {
      setType(initialType);
      setAmount('');
      const fallbackCat =
        initialType === 'income'
          ? 'Salary'
          : initialType === 'savings'
            ? 'Emergency Fund'
            : (recentCategories[0] ?? 'Food Delivery (Swiggy/Zomato)');
      setCategory(fallbackCat);
      setMethod(defaultMethod);
      setDate(today);
      setNote('');
      setShowAllCats(false);
      setCatQuery('');
    }
  }, [open, editing, initialType, defaultMethod, today, recentCategories]);

  const typeGroups = useMemo(
    () => CATEGORY_GROUPS.filter((g) => g.type === type),
    [type],
  );

  const filteredGroups = useMemo(() => {
    const q = catQuery.trim().toLowerCase();
    if (!q) return typeGroups;
    return typeGroups
      .map((g) => ({
        ...g,
        subs: g.subs.filter(
          (sub) => sub.toLowerCase().includes(q) || g.name.toLowerCase().includes(q),
        ),
      }))
      .filter((g) => g.subs.length > 0);
  }, [typeGroups, catQuery]);

  const quickCats = useMemo(() => {
    const allowed = new Set(typeGroups.flatMap((g) => g.subs));
    const list: string[] = [];
    for (const c of [category, ...recentCategories]) {
      if (c && allowed.has(c) && !list.includes(c)) list.push(c);
    }
    for (const g of typeGroups) {
      for (const s of g.subs) {
        if (!list.includes(s)) list.push(s);
        if (list.length >= 8) return list;
      }
    }
    return list;
  }, [typeGroups, recentCategories, category]);

  function handleTypeSwitch(nextType: Exclude<TransactionType, 'transfer'>): void {
    setType(nextType);
    const allowed = CATEGORY_GROUPS.filter((g) => g.type === nextType).flatMap((g) => g.subs);
    if (!allowed.includes(category)) {
      setCategory(allowed[0] ?? 'Other / Uncategorized');
    }
  }

  function addQuick(delta: number): void {
    const cur = Number(amount) || 0;
    setAmount(String(cur + delta));
  }

  async function handleSave(): Promise<void> {
    const num = Number(amount);
    if (!Number.isFinite(num) || num <= 0 || !category.trim()) return;
    setIsSaving(true);
    const ok = await onSave(
      {
        type,
        amountPaise: toPaise(num),
        category: category.trim(),
        method,
        date,
        note: note.trim(),
        recurringId: editing?.recurringId,
      },
      editing?.id,
    );
    setIsSaving(false);
    if (ok) onClose();
  }

  const segIndex = ENTRY_TYPES.indexOf(type);
  const canSave = Number(amount) > 0 && category.trim().length > 0 && !isSaving;

  return (
    <ModalSheet
      open={open}
      title={editing ? 'Edit Entry' : 'New Entry'}
      onClose={onClose}
      footer={
        <>
          {editing && (
            <button
              type="button"
              className="btn-sheet btn-sheet-danger"
              style={{ flex: '0 0 100px' }}
              onClick={() => {
                void onDelete(editing.id);
                onClose();
              }}
            >
              Delete
            </button>
          )}
          <button
            type="button"
            className="btn-sheet btn-sheet-primary"
            disabled={!canSave}
            onClick={() => void handleSave()}
          >
            {editing
              ? 'Save Changes'
              : `Save ${type === 'income' ? 'Income' : type === 'savings' ? 'Savings' : 'Expense'}`}
          </button>
        </>
      }
    >
      <div className="seg-control" role="tablist" aria-label="Entry type">
        <div
          className="seg-indicator"
          style={{
            width: `calc((100% - 6px) / 3)`,
            transform: `translateX(${segIndex * 100}%)`,
          }}
        />
        {ENTRY_TYPES.map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={type === t}
            className={type === t ? 'active' : ''}
            onClick={() => handleTypeSwitch(t)}
          >
            {t === 'expense' ? 'Expense' : t === 'income' ? 'Income' : 'Savings'}
          </button>
        ))}
      </div>

      <div className="amount-box">
        <span className="currency-prefix">₹</span>
        <input
          type="number"
          inputMode="decimal"
          min="0"
          step="any"
          className="amount-input"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          placeholder="0"
          autoFocus
        />
      </div>

      <div className="chip-row" style={{ justifyContent: 'center', marginBottom: 18 }}>
        {QUICK_AMOUNTS.map((val) => (
          <button
            key={val}
            type="button"
            className="chip chip-sm"
            onClick={() => addQuick(val)}
          >
            +{val.toLocaleString('en-IN')}
          </button>
        ))}
        <button type="button" className="chip chip-sm" onClick={() => setAmount('')}>
          Clear
        </button>
      </div>

      <div className="field">
        <div className="field-label">
          <span>Category</span>
          <button
            type="button"
            className="link-btn"
            onClick={() => setShowAllCats((v) => !v)}
          >
            {showAllCats ? 'Hide browser' : 'Browse all 85+'}
          </button>
        </div>
        <div className="chip-row">
          {quickCats.map((cat) => (
            <button
              key={cat}
              type="button"
              className={`chip chip-sm ${category === cat ? 'active' : ''}`}
              onClick={() => setCategory(cat)}
            >
              {cat}
            </button>
          ))}
        </div>

        {showAllCats && (
          <div style={{ marginTop: 10 }}>
            <input
              type="search"
              className="input"
              value={catQuery}
              onChange={(e) => setCatQuery(e.target.value)}
              placeholder="Search categories (e.g. metro, maid, OTT, SIP)…"
            />
            <div className="cat-browser">
              {filteredGroups.map((group) => (
                <div key={group.id}>
                  <div className="cat-group-title">{group.name}</div>
                  <div className="chip-row">
                    {group.subs.map((sub) => (
                      <button
                        key={sub}
                        type="button"
                        className={`chip chip-sm ${category === sub ? 'active' : ''}`}
                        onClick={() => {
                          setCategory(sub);
                          setShowAllCats(false);
                        }}
                      >
                        {sub}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="field">
        <div className="field-label">
          <span>Payment Method</span>
        </div>
        <div className="chip-row">
          {PAYMENT_METHODS.map((pm) => (
            <button
              key={pm}
              type="button"
              className={`chip chip-sm ${method === pm ? 'active' : ''}`}
              onClick={() => setMethod(pm)}
            >
              {pm}
            </button>
          ))}
        </div>
      </div>

      <div className="field-row">
        <div className="field">
          <div className="field-label">
            <span>Date</span>
          </div>
          <input
            type="date"
            className="input"
            value={date}
            onChange={(e) => setDate(e.target.value as IsoDate)}
          />
        </div>
        <div className="field">
          <div className="field-label">
            <span>Note (optional)</span>
          </div>
          <input
            type="text"
            className="input"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="e.g. Lunch with Amit"
          />
        </div>
      </div>
    </ModalSheet>
  );
}
