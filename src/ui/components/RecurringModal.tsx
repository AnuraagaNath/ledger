import { useEffect, useMemo, useState, type ReactElement } from 'react';
import type { NewRecurringDraft, RecurringUpdate } from '@application/ledgerService';
import { CATEGORY_GROUPS, PAYMENT_METHODS } from '@core/categories';
import { toPaise } from '@core/money';
import type {
  EntityId,
  IsoDate,
  PaymentMethod,
  RecurrenceFrequency,
  RecurringRule,
} from '@core/types';
import { ModalSheet } from '@ui/components/ModalSheet';

interface RecurringModalProps {
  readonly open: boolean;
  readonly today: IsoDate;
  readonly editing: RecurringRule | null;
  readonly onCreate: (draft: NewRecurringDraft) => Promise<boolean>;
  readonly onUpdate: (id: EntityId, draft: RecurringUpdate) => Promise<boolean>;
  readonly onDelete: (id: EntityId) => Promise<boolean>;
  readonly onClose: () => void;
}

export function RecurringModal({
  open,
  today,
  editing,
  onCreate,
  onUpdate,
  onDelete,
  onClose,
}: RecurringModalProps): ReactElement | null {
  const [isSavings, setIsSavings] = useState(false);
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');
  const [frequency, setFrequency] = useState<RecurrenceFrequency>('monthly');
  const [nextDue, setNextDue] = useState<IsoDate>(today);
  const [category, setCategory] = useState('House Rent');
  const [method, setMethod] = useState<PaymentMethod>('Auto-Debit');
  const [isAutopay, setIsAutopay] = useState(true);
  const [isActive, setIsActive] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (editing) {
      setIsSavings(editing.isSavings);
      setName(editing.name);
      setAmount(String(editing.amountPaise / 100));
      setFrequency(editing.frequency);
      setNextDue(editing.nextDue);
      setCategory(editing.category);
      setMethod(editing.method);
      setIsAutopay(editing.isAutopay);
      setIsActive(editing.isActive);
    } else {
      setIsSavings(false);
      setName('');
      setAmount('');
      setFrequency('monthly');
      setNextDue(today);
      setCategory('House Rent');
      setMethod('Auto-Debit');
      setIsAutopay(true);
      setIsActive(true);
    }
  }, [open, editing, today]);

  const categories = useMemo(() => {
    const targetType = isSavings ? 'savings' : 'expense';
    return CATEGORY_GROUPS.filter((g) => g.type === targetType).flatMap((g) => g.subs);
  }, [isSavings]);

  async function handleSave(): Promise<void> {
    const num = Number(amount);
    if (!name.trim() || !Number.isFinite(num) || num <= 0) return;
    setIsSaving(true);
    const payload: NewRecurringDraft = {
      name: name.trim(),
      amountPaise: toPaise(num),
      frequency,
      nextDue,
      category,
      method,
      isAutopay,
      isSavings,
    };
    const ok = editing
      ? await onUpdate(editing.id, { ...payload, isActive })
      : await onCreate(payload);
    setIsSaving(false);
    if (ok) onClose();
  }

  return (
    <ModalSheet
      open={open}
      title={editing ? 'Edit Recurring Rule' : 'New Recurring Rule'}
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
            disabled={!name.trim() || Number(amount) <= 0 || isSaving}
            onClick={() => void handleSave()}
          >
            {editing ? 'Save Changes' : 'Save Rule'}
          </button>
        </>
      }
    >
      <div className="seg-control">
        <div
          className="seg-indicator"
          style={{
            width: 'calc((100% - 6px) / 2)',
            transform: `translateX(${isSavings ? 100 : 0}%)`,
          }}
        />
        <button
          type="button"
          className={!isSavings ? 'active' : ''}
          onClick={() => {
            setIsSavings(false);
            setCategory('House Rent');
          }}
        >
          Expense / Bill
        </button>
        <button
          type="button"
          className={isSavings ? 'active' : ''}
          onClick={() => {
            setIsSavings(true);
            setCategory('Auto-Save / Recurring');
          }}
        >
          Savings Goal
        </button>
      </div>

      <div className="field">
        <div className="field-label">
          <span>Name</span>
        </div>
        <input
          type="text"
          className="input"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Apartment Rent, Netflix, SIP"
        />
      </div>

      <div className="field-row">
        <div className="field">
          <div className="field-label">
            <span>Amount (₹)</span>
          </div>
          <input
            type="number"
            inputMode="decimal"
            min="1"
            step="any"
            className="input tnum"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="0"
          />
        </div>
        <div className="field">
          <div className="field-label">
            <span>Frequency</span>
          </div>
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
        </div>
      </div>

      <div className="field-row">
        <div className="field">
          <div className="field-label">
            <span>Next Due Date</span>
          </div>
          <input
            type="date"
            className="input"
            value={nextDue}
            onChange={(e) => setNextDue(e.target.value as IsoDate)}
          />
        </div>
        <div className="field">
          <div className="field-label">
            <span>Payment Method</span>
          </div>
          <select
            className="select"
            value={method}
            onChange={(e) => setMethod(e.target.value as PaymentMethod)}
          >
            {PAYMENT_METHODS.map((pm) => (
              <option key={pm} value={pm}>
                {pm}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="field">
        <div className="field-label">
          <span>Category</span>
        </div>
        <select
          className="select"
          value={category}
          onChange={(e) => setCategory(e.target.value)}
        >
          {categories.map((cat) => (
            <option key={cat} value={cat}>
              {cat}
            </option>
          ))}
        </select>
      </div>

      <div className="seg-control">
        <div
          className="seg-indicator"
          style={{
            width: 'calc((100% - 6px) / 2)',
            transform: `translateX(${isAutopay ? 0 : 100}%)`,
          }}
        />
        <button
          type="button"
          className={isAutopay ? 'active' : ''}
          onClick={() => setIsAutopay(true)}
        >
          Autopay / Mandate
        </button>
        <button
          type="button"
          className={!isAutopay ? 'active' : ''}
          onClick={() => setIsAutopay(false)}
        >
          Manual Reminder
        </button>
      </div>

      {editing && (
        <div className="setting-row" style={{ padding: '10px 4px', borderBottom: 'none' }}>
          <div>
            <div className="setting-label">Rule Active</div>
            <div className="setting-desc">Pause without deleting history</div>
          </div>
          <button
            type="button"
            className={`switch ${isActive ? 'on' : ''}`}
            role="switch"
            aria-checked={isActive}
            onClick={() => setIsActive((v) => !v)}
          />
        </div>
      )}
    </ModalSheet>
  );
}
