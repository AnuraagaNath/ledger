import { useEffect, useRef, useState, type ReactElement } from 'react';
import { toPaise } from '@core/money';
import { classifyStatementRow } from '@core/statementParser';
import type { IsoDate, ThemePreference, TransactionDraft, UserSettings } from '@core/types';

interface SettingsPanelProps {
  readonly settings: UserSettings;
  readonly today: IsoDate;
  readonly isSignedIn: boolean;
  readonly onUpdate: (patch: Partial<Omit<UserSettings, 'updatedAt'>>) => Promise<void>;
  readonly onImportDrafts: (drafts: readonly TransactionDraft[]) => Promise<boolean>;
  readonly onSignOut: () => Promise<void>;
}

function splitCsvLine(line: string): string[] {
  const cells: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (ch === ',' && !inQuotes) {
      cells.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  cells.push(cur.trim());
  return cells;
}

function parseCsvAmount(raw: string | undefined): number {
  if (!raw) return 0;
  const cleaned = raw.replace(/[₹,\s]/g, '');
  const val = Number(cleaned);
  return Number.isFinite(val) ? Math.abs(val) : 0;
}

function normalizeCsvDate(raw: string | undefined, fallback: IsoDate): IsoDate {
  if (!raw) return fallback;
  const iso = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}` as IsoDate;
  const dmy = raw.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/);
  if (dmy && dmy[1] && dmy[2] && dmy[3]) {
    return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}` as IsoDate;
  }
  return fallback;
}

export function SettingsPanel({
  settings,
  today,
  isSignedIn,
  onUpdate,
  onImportDrafts,
  onSignOut,
}: SettingsPanelProps): ReactElement {
  const [budgetDraft, setBudgetDraft] = useState(
    settings.budgetPaise > 0 ? String(settings.budgetPaise / 100) : '',
  );
  const [importStatus, setImportStatus] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setBudgetDraft(settings.budgetPaise > 0 ? String(settings.budgetPaise / 100) : '');
  }, [settings.budgetPaise]);

  async function handleCsvImport(event: React.ChangeEvent<HTMLInputElement>): Promise<void> {
    const file = event.target.files?.[0];
    if (!file) return;
    setImportStatus('Importing statement…');
    const text = await file.text();
    const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
    if (lines.length < 2) {
      setImportStatus('No transaction rows found in this file.');
      event.target.value = '';
      return;
    }

    const header = splitCsvLine(lines[0] ?? '').map((h) => h.toLowerCase());
    const dateIdx = header.findIndex((h) => h.includes('date'));
    const descIdx = header.findIndex(
      (h) => h.includes('narration') || h.includes('description') || h.includes('particular'),
    );
    const debitIdx = header.findIndex((h) => h.includes('debit') || h.includes('withdrawal'));
    const creditIdx = header.findIndex((h) => h.includes('credit') || h.includes('deposit'));
    const amountIdx = header.findIndex((h) => h === 'amount' || h.includes('amount'));

    const drafts: TransactionDraft[] = [];
    for (let i = 1; i < lines.length; i += 1) {
      const cols = splitCsvLine(lines[i] ?? '');
      const narration = descIdx >= 0 ? (cols[descIdx] ?? '') : (cols[1] ?? '');
      if (!narration) continue;
      const date = normalizeCsvDate(dateIdx >= 0 ? cols[dateIdx] : cols[0], today);
      const debit = debitIdx >= 0 ? parseCsvAmount(cols[debitIdx]) : 0;
      const credit = creditIdx >= 0 ? parseCsvAmount(cols[creditIdx]) : 0;
      const rawAmt = amountIdx >= 0 ? parseCsvAmount(cols[amountIdx]) : 0;

      const debitPaise = toPaise(debit > 0 ? debit : credit === 0 ? rawAmt : 0);
      const creditPaise = toPaise(credit);
      if (debitPaise === 0 && creditPaise === 0) continue;

      const classified = classifyStatementRow({
        date,
        details: narration,
        debitPaise,
        creditPaise,
      });
      if (classified) drafts.push(classified);
    }

    if (drafts.length === 0) {
      setImportStatus('Could not detect any debit or credit rows.');
    } else {
      const ok = await onImportDrafts(drafts);
      setImportStatus(
        ok ? `Imported ${drafts.length} entries from statement.` : 'Import failed. Please retry.',
      );
    }
    event.target.value = '';
  }

  return (
    <section className="card" aria-label="Preferences">
      <div className="section-header">
        <h2>Preferences</h2>
        {isSignedIn && (
          <button type="button" className="btn" onClick={() => void onSignOut()}>
            Sign out
          </button>
        )}
      </div>

      <div className="form-grid">
        <label className="tx-sub">
          Theme
          <select
            className="select"
            value={settings.theme}
            onChange={(e) => void onUpdate({ theme: e.target.value as ThemePreference })}
          >
            <option value="system">System</option>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
          </select>
        </label>

        <label className="tx-sub">
          Monthly Budget (₹)
          <input
            className="input"
            type="number"
            min="0"
            value={budgetDraft}
            onChange={(e) => setBudgetDraft(e.target.value)}
            onBlur={() => {
              const num = Number(budgetDraft);
              if (Number.isFinite(num) && num >= 0) {
                void onUpdate({ budgetPaise: toPaise(num) });
              }
            }}
            placeholder="Optional"
          />
        </label>

        <label className="row tx-sub" style={{ alignSelf: 'end', paddingBottom: 10 }}>
          <input
            type="checkbox"
            checked={settings.showPaise}
            onChange={(e) => void onUpdate({ showPaise: e.target.checked })}
          />
          Show paise
        </label>
      </div>

      <div className="row" style={{ marginTop: 14, justifyContent: 'space-between' }}>
        <span className="tx-sub">
          {importStatus ??
            'Import bank statements (.csv) — ATM and self-transfers are separated automatically.'}
        </span>
        <button type="button" className="btn" onClick={() => fileRef.current?.click()}>
          Import Statement
        </button>
        <input
          ref={fileRef}
          type="file"
          accept=".csv,text/csv"
          hidden
          onChange={(e) => void handleCsvImport(e)}
        />
      </div>
    </section>
  );
}
