import { useMemo, useState, type KeyboardEvent, type ReactElement } from 'react';
import { formatINR } from '@core/money';
import { parseNaturalEntries } from '@core/nlp';
import type { IsoDate, PaymentMethod, TransactionDraft } from '@core/types';
import type { SpeechPort } from '@ports/index';
import { IconCamera, IconClose, IconMic, IconSparkles } from '@ui/components/Icons';

interface QuickAddBarProps {
  readonly today: IsoDate;
  readonly defaultMethod: PaymentMethod;
  readonly showPaise: boolean;
  readonly isBusy: boolean;
  readonly speech: SpeechPort;
  readonly onSubmit: (drafts: readonly TransactionDraft[]) => Promise<boolean>;
  readonly onOpenScanner: () => void;
  readonly onToast: (msg: string, tone?: 'default' | 'success' | 'error') => void;
}

function formatPreviewDate(iso: IsoDate, today: IsoDate): string {
  if (iso === today) return 'Today';
  const [ty = 2000, tm = 1, td = 1] = today.split('-').map(Number);
  const yesterday = new Date(Date.UTC(ty, tm - 1, td - 1)).toISOString().slice(0, 10);
  if (iso === yesterday) return 'Yesterday';
  const [y = 2000, m = 1, d = 1] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: iso.slice(0, 4) === today.slice(0, 4) ? undefined : 'numeric',
    timeZone: 'UTC',
  });
}

const EXAMPLE_PROMPTS = [
  'Spent 480 on Swiggy via UPI',
  '250 Metro, 180 Coffee, saved 2000 emergency fund',
  'Salary 85000 NetBanking',
];

export function QuickAddBar({
  today,
  defaultMethod,
  showPaise,
  isBusy,
  speech,
  onSubmit,
  onOpenScanner,
  onToast,
}: QuickAddBarProps): ReactElement {
  const [input, setInput] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [dismissedIdx, setDismissedIdx] = useState<readonly number[]>([]);
  const [voiceNote, setVoiceNote] = useState<string | null>(null);

  const parsedAll = useMemo(
    () => (input.trim() ? parseNaturalEntries(input, today, defaultMethod) : []),
    [input, today, defaultMethod],
  );

  const previewDrafts = useMemo(
    () => parsedAll.filter((_, idx) => !dismissedIdx.includes(idx)),
    [parsedAll, dismissedIdx],
  );

  function handleChange(next: string): void {
    setInput(next);
    if (dismissedIdx.length > 0) setDismissedIdx([]);
  }

  async function handleSave(): Promise<void> {
    if (previewDrafts.length === 0 || isBusy) return;
    const saved = await onSubmit(previewDrafts);
    if (saved) {
      onToast(
        previewDrafts.length === 1
          ? `Added ${formatINR(previewDrafts[0]?.amountPaise ?? (0 as never), showPaise)}`
          : `Added ${previewDrafts.length} entries`,
        'success',
      );
      setInput('');
      setDismissedIdx([]);
      setVoiceNote(null);
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>): void {
    if (event.key === 'Enter' && previewDrafts.length > 0) {
      event.preventDefault();
      void handleSave();
    }
  }

  async function handleVoiceToggle(): Promise<void> {
    if (isListening) {
      speech.stopListening();
      setIsListening(false);
      setVoiceNote(null);
      return;
    }
    setIsListening(true);
    setVoiceNote('Listening… speak naturally in ₹');
    const res = await speech.startListening(
      'en-IN',
      (text, isFinal) => {
        handleChange(text);
        if (isFinal) {
          setIsListening(false);
          setVoiceNote(null);
        }
      },
      () => {
        setIsListening(false);
        setVoiceNote(null);
      },
    );
    if (!res.ok) {
      setIsListening(false);
      setVoiceNote(res.error.message);
    }
  }

  return (
    <section className="nl-card stagger-1" aria-label="Quick add entries">
      <div className="nl-head">
        <span className="nl-title-wrap">
          <IconSparkles size={15} />
          Quick Add
        </span>
        <div style={{ display: 'flex', gap: 6 }}>
          <button
            type="button"
            className="btn-soft btn-soft-accent"
            style={{ height: 30, fontSize: 12.5, padding: '0 11px' }}
            onClick={onOpenScanner}
          >
            <IconCamera size={14} />
            Scan Bill
          </button>
        </div>
      </div>

      <div className="nl-row">
        <input
          type="text"
          className="nl-input"
          value={input}
          onChange={(e) => handleChange(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Type naturally: “500 Swiggy, 180 metro, saved 5000”"
          aria-label="Natural language expense entry"
        />
        {speech.isSupported() && (
          <button
            type="button"
            className={`mic-btn ${isListening ? 'listening' : ''}`}
            onClick={() => void handleVoiceToggle()}
            aria-label={isListening ? 'Stop voice input' : 'Start voice input'}
            title={isListening ? 'Stop listening' : 'Voice entry'}
          >
            <IconMic size={19} />
          </button>
        )}
      </div>

      {voiceNote && (
        <div className={`nl-status ${isListening ? 'listening' : ''}`}>{voiceNote}</div>
      )}

      {previewDrafts.length > 0 && (
        <div className="nl-preview" aria-label="Parsed entry preview">
          {parsedAll.map((draft, idx) => {
            if (dismissedIdx.includes(idx)) return null;
            const typeClass =
              draft.type === 'savings' ? 'chip-sav' : draft.type === 'income' ? 'chip-inc' : '';
            const typeLabel =
              draft.type === 'savings' ? 'Save' : draft.type === 'income' ? 'Income' : 'Spend';
            return (
              <div
                key={`${draft.category}-${draft.amountPaise}-${idx}`}
                className="nl-preview-item"
              >
                <div className="nl-chips">
                  <span className={`chip chip-sm ${typeClass || 'chip-amt'}`}>
                    {typeLabel} · {formatINR(draft.amountPaise, showPaise)}
                  </span>
                  <span className="chip chip-sm">{draft.category}</span>
                  <span className="chip chip-sm">{draft.method}</span>
                  <span className="chip chip-sm">{formatPreviewDate(draft.date, today)}</span>
                  {draft.note && <span className="chip chip-sm">{draft.note}</span>}
                </div>
                <button
                  type="button"
                  className="icon-btn"
                  style={{ width: 26, height: 26 }}
                  aria-label="Remove parsed item"
                  onClick={() => setDismissedIdx((prev) => [...prev, idx])}
                >
                  <IconClose size={13} />
                </button>
              </div>
            );
          })}
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 4 }}>
            <button
              type="button"
              className="btn-primary-pill"
              disabled={isBusy}
              onClick={() => void handleSave()}
            >
              {previewDrafts.length > 1 ? `Add ${previewDrafts.length} Entries` : 'Add Entry'}
            </button>
          </div>
        </div>
      )}

      {!input.trim() && (
        <div className="nl-examples">
          {EXAMPLE_PROMPTS.map((prompt) => (
            <button
              key={prompt}
              type="button"
              className="chip chip-sm"
              style={{ color: 'var(--label-secondary)' }}
              onClick={() => handleChange(prompt)}
            >
              {prompt}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
