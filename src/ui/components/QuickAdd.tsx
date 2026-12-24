import { useMemo, useRef, useState, type ReactElement } from 'react';
import { parseBillText } from '@core/billParser';
import { formatINR } from '@core/money';
import { parseNaturalEntries } from '@core/nlp';
import type { IsoDate, PaymentMethod, TransactionDraft } from '@core/types';
import type { ScannerPort, SpeechPort } from '@ports/index';

interface QuickAddProps {
  readonly today: IsoDate;
  readonly defaultMethod: PaymentMethod;
  readonly showPaise: boolean;
  readonly isBusy: boolean;
  readonly speech: SpeechPort;
  readonly scanner: ScannerPort;
  readonly onSubmit: (drafts: readonly TransactionDraft[]) => Promise<boolean>;
}

export function QuickAdd({
  today,
  defaultMethod,
  showPaise,
  isBusy,
  speech,
  scanner,
  onSubmit,
}: QuickAddProps): ReactElement {
  const [input, setInput] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [scanStatus, setScanStatus] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const previewDrafts = useMemo(
    () => (input.trim() ? parseNaturalEntries(input, today, defaultMethod) : []),
    [input, today, defaultMethod],
  );

  async function handleSave(): Promise<void> {
    if (previewDrafts.length === 0) return;
    const saved = await onSubmit(previewDrafts);
    if (saved) {
      setInput('');
      setScanStatus(null);
    }
  }

  async function handleVoiceToggle(): Promise<void> {
    if (isListening) {
      speech.stopListening();
      setIsListening(false);
      return;
    }
    setIsListening(true);
    const res = await speech.startListening(
      'en-IN',
      (text, isFinal) => {
        setInput(text);
        if (isFinal) setIsListening(false);
      },
      () => setIsListening(false),
    );
    if (!res.ok) {
      setIsListening(false);
      setScanStatus(res.error.message);
    }
  }

  async function handleFileScan(event: React.ChangeEvent<HTMLInputElement>): Promise<void> {
    const file = event.target.files?.[0];
    if (!file) return;
    setScanStatus('Reading bill…');
    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    const textRes = isPdf
      ? await scanner.extractPdfText(await file.arrayBuffer())
      : await scanner.extractImageText(file);

    if (!textRes.ok) {
      setScanStatus(textRes.error.message);
      event.target.value = '';
      return;
    }
    const parsed = parseBillText(textRes.value, today, defaultMethod);
    if (!parsed) {
      setScanStatus('Could not detect an amount on this bill.');
    } else {
      const saved = await onSubmit([parsed]);
      setScanStatus(saved ? `Added ${formatINR(parsed.amountPaise, showPaise)} from bill.` : null);
    }
    event.target.value = '';
  }

  return (
    <section className="card" aria-label="Quick add entries">
      <div className="section-header">
        <h2>Quick Add</h2>
        <div className="row">
          {speech.isSupported() && (
            <button type="button" className="btn" onClick={() => void handleVoiceToggle()}>
              {isListening ? 'Stop Voice' : 'Voice'}
            </button>
          )}
          <button type="button" className="btn" onClick={() => fileInputRef.current?.click()}>
            Scan Bill
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*,application/pdf"
            hidden
            onChange={(e) => void handleFileScan(e)}
          />
        </div>
      </div>

      <textarea
        className="textarea"
        value={input}
        onChange={(e) => setInput(e.target.value)}
        placeholder="e.g. Spent 500 on Swiggy, 400 on Metro, saved 5000 for emergency fund"
      />

      {previewDrafts.length > 0 && (
        <div className="pill-list" aria-label="Parsed entry preview">
          {previewDrafts.map((d, idx) => (
            <span
              key={`${d.category}-${idx}`}
              className={`pill ${d.type === 'savings' ? 'pill-savings' : ''}`}
            >
              {d.type === 'savings' ? 'Save' : d.type === 'income' ? 'Income' : 'Spend'}{' '}
              {formatINR(d.amountPaise, showPaise)} · {d.category}
            </span>
          ))}
        </div>
      )}

      <div className="row" style={{ marginTop: 10, justifyContent: 'space-between' }}>
        <span className="tx-sub">
          {scanStatus ?? 'Add one or multiple expenses and savings together.'}
        </span>
        <button
          type="button"
          className="btn btn-primary"
          disabled={isBusy || previewDrafts.length === 0}
          onClick={() => void handleSave()}
        >
          {previewDrafts.length > 1 ? `Add ${previewDrafts.length} Entries` : 'Add Entry'}
        </button>
      </div>
    </section>
  );
}
