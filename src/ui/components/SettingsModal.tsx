import { useEffect, useRef, useState, type ReactElement } from 'react';
import { formatINR, toPaise } from '@core/money';
import { classifyStatementRow } from '@core/statementParser';
import type { IsoDate, ThemePreference, TransactionDraft, UserSettings } from '@core/types';
import { ConfirmModal } from '@ui/components/ConfirmModal';
import { IconDownload, IconUpload } from '@ui/components/Icons';
import { ModalSheet } from '@ui/components/ModalSheet';
import { readStatementFile } from '@ui/utils/statementReader';

interface SettingsModalProps {
  readonly open: boolean;
  readonly settings: UserSettings;
  readonly today: IsoDate;
  readonly pendingSyncCount: number;
  readonly showPaise: boolean;
  readonly onUpdate: (patch: Partial<Omit<UserSettings, 'updatedAt'>>) => Promise<void>;
  readonly onImportDrafts: (drafts: readonly TransactionDraft[]) => Promise<boolean>;
  readonly onExportCsv: () => void;
  readonly onSignOut: () => Promise<void>;
  readonly onResetAll: () => Promise<boolean>;
  readonly onClose: () => void;
}

const THEMES: readonly ThemePreference[] = ['system', 'light', 'dark'];

export function SettingsModal({
  open,
  settings,
  pendingSyncCount,
  showPaise,
  onUpdate,
  onImportDrafts,
  onExportCsv,
  onSignOut,
  onResetAll,
  onClose,
}: SettingsModalProps): ReactElement | null {
  const [budgetDraft, setBudgetDraft] = useState(
    settings.budgetPaise > 0 ? String(settings.budgetPaise / 100) : '',
  );
  const [importDrafts, setImportDrafts] = useState<readonly TransactionDraft[] | null>(null);
  const [importMonths, setImportMonths] = useState<
    ReadonlyArray<{ readonly ym: string; readonly count: number }>
  >([]);
  const [importSkipped, setImportSkipped] = useState(0);
  const [importMsg, setImportMsg] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setBudgetDraft(settings.budgetPaise > 0 ? String(settings.budgetPaise / 100) : '');
  }, [settings.budgetPaise, open]);

  async function handleFileSelect(event: React.ChangeEvent<HTMLInputElement>): Promise<void> {
    const file = event.target.files?.[0];
    if (!file) return;
    setImportMsg('Reading statement offline…');
    try {
      const result = await readStatementFile(file);
      const drafts: TransactionDraft[] = [];
      for (const row of result.rows) {
        const classified = classifyStatementRow({
          date: row.date,
          details: row.details,
          debitPaise: toPaise(row.debit),
          creditPaise: toPaise(row.credit),
        });
        if (classified) drafts.push(classified);
      }
      if (drafts.length === 0) {
        setImportMsg(
          result.skippedInvalidDates > 0
            ? `No valid dated rows found (${result.skippedInvalidDates} rows skipped).`
            : 'No valid debit or credit rows detected.',
        );
      } else {
        setImportDrafts(drafts);
        setImportMonths(result.monthCounts);
        setImportSkipped(result.skippedInvalidDates);
        setImportMsg(null);
      }
    } catch (cause) {
      setImportMsg(cause instanceof Error ? cause.message : 'Unable to read this statement file.');
    }
    event.target.value = '';
  }

  async function confirmImport(): Promise<void> {
    if (!importDrafts || importDrafts.length === 0) return;
    const ok = await onImportDrafts(importDrafts);
    setImportMsg(ok ? `Imported ${importDrafts.length} entries.` : 'Import failed.');
    setImportDrafts(null);
  }

  const themeIdx = THEMES.indexOf(settings.theme);

  return (
    <>
      <ModalSheet open={open} title="Settings" onClose={onClose}>
        <div className="eyebrow" style={{ marginBottom: 8 }}>
          Preferences
        </div>
        <div className="setting-group">
          <div className="setting-row">
            <div>
              <div className="setting-label">Monthly Budget</div>
              <div className="setting-desc">Leave 0 to hide progress bar</div>
            </div>
            <input
              type="number"
              min="0"
              className="input tnum"
              style={{ width: 130, textAlign: 'right' }}
              value={budgetDraft}
              onChange={(e) => setBudgetDraft(e.target.value)}
              onBlur={() => {
                const num = Number(budgetDraft);
                if (Number.isFinite(num) && num >= 0) {
                  void onUpdate({ budgetPaise: toPaise(num) });
                }
              }}
              placeholder="₹0"
            />
          </div>

          <div
            className="setting-row"
            style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8 }}
          >
            <div>
              <div className="setting-label">Appearance</div>
              <div className="setting-desc">Apple Light &amp; OLED Dark palettes</div>
            </div>
            <div className="seg-control" style={{ marginBottom: 0 }}>
              <div
                className="seg-indicator"
                style={{
                  width: 'calc((100% - 6px) / 3)',
                  transform: `translateX(${themeIdx * 100}%)`,
                }}
              />
              {THEMES.map((t) => (
                <button
                  key={t}
                  type="button"
                  className={settings.theme === t ? 'active' : ''}
                  onClick={() => void onUpdate({ theme: t })}
                >
                  {t === 'system' ? 'System' : t === 'light' ? 'Light' : 'Dark'}
                </button>
              ))}
            </div>
          </div>

          <div className="setting-row">
            <div>
              <div className="setting-label">Always Show Paise</div>
              <div className="setting-desc">Display ₹1,200.00 instead of ₹1,200</div>
            </div>
            <button
              type="button"
              className={`switch ${settings.showPaise ? 'on' : ''}`}
              role="switch"
              aria-checked={settings.showPaise}
              onClick={() => void onUpdate({ showPaise: !settings.showPaise })}
            />
          </div>
        </div>

        <div className="eyebrow" style={{ marginBottom: 8 }}>
          Account &amp; Sync
        </div>
        <div className="setting-group">
          <div className="setting-row">
            <div>
              <div className="setting-label">Google Account</div>
              <div className="setting-desc">
                {pendingSyncCount > 0
                  ? `${pendingSyncCount} changes waiting to sync`
                  : 'All entries synced across devices'}
              </div>
            </div>
            <button
              type="button"
              className="btn-soft btn-soft-danger"
              onClick={() => {
                void onSignOut();
                onClose();
              }}
            >
              Log out
            </button>
          </div>
        </div>

        <div className="eyebrow" style={{ marginBottom: 8 }}>
          Your Data
        </div>
        <div className="setting-group">
          <div className="setting-row">
            <div>
              <div className="setting-label">Import Bank Statement</div>
              <div className="setting-desc">
                {importMsg ?? 'Upload Excel (.xlsx) or .csv — auto-dedupes & separates transfers'}
              </div>
            </div>
            <button type="button" className="btn-soft" onClick={() => fileRef.current?.click()}>
              <IconUpload size={14} />
              Choose File
            </button>
            <input
              ref={fileRef}
              type="file"
              accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              hidden
              onChange={(e) => void handleFileSelect(e)}
            />
          </div>

          <div className="setting-row">
            <div>
              <div className="setting-label">Export CSV Spreadsheet</div>
              <div className="setting-desc">Compatible with Excel &amp; Apple Numbers</div>
            </div>
            <button type="button" className="btn-soft" onClick={onExportCsv}>
              <IconDownload size={14} />
              Export
            </button>
          </div>

          <div className="setting-row">
            <div>
              <div className="setting-label" style={{ color: 'var(--red)' }}>
                Reset All Data
              </div>
              <div className="setting-desc">Clear all entries and start fresh</div>
            </div>
            <button
              type="button"
              className="btn-soft btn-soft-danger"
              onClick={() => setConfirmReset(true)}
            >
              Reset
            </button>
          </div>
        </div>
      </ModalSheet>

      {/* Statement Import Preview Sheet */}
      <ModalSheet
        open={importDrafts !== null}
        title="Preview Import"
        subtitle={
          importDrafts
            ? `${importDrafts.length} transactions across ${importMonths.length} ${importMonths.length === 1 ? 'month' : 'months'}`
            : undefined
        }
        onClose={() => setImportDrafts(null)}
        footer={
          <>
            <button
              type="button"
              className="btn-sheet btn-sheet-secondary"
              onClick={() => setImportDrafts(null)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn-sheet btn-sheet-primary"
              onClick={() => void confirmImport()}
            >
              Import {importDrafts?.length ?? 0} Entries
            </button>
          </>
        }
      >
        {importMonths.length > 0 && (
          <div className="chip-row" style={{ marginBottom: 12 }}>
            {importMonths.map((mc) => (
              <span key={mc.ym} className="chip chip-sm chip-inc">
                {mc.ym} · {mc.count}
              </span>
            ))}
            {importSkipped > 0 && (
              <span className="chip chip-sm" style={{ color: 'var(--orange)' }}>
                {importSkipped} non-tx rows skipped
              </span>
            )}
          </div>
        )}
        <div className="list-group">
          {importDrafts?.slice(0, 40).map((d, i) => (
            <div key={`${d.date}-${i}`} className="list-row">
              <div className="row-meta">
                <span className="row-title">{d.note || d.category}</span>
                <span className="row-sub">
                  {d.date} · {d.category} · {d.type}
                </span>
              </div>
              <span
                className={`row-amount ${
                  d.type === 'income'
                    ? 'amount-income'
                    : d.type === 'savings'
                      ? 'amount-savings'
                      : ''
                }`}
              >
                {formatINR(d.amountPaise, showPaise)}
              </span>
            </div>
          ))}
          {(importDrafts?.length ?? 0) > 40 && (
            <p className="setting-desc" style={{ textAlign: 'center', paddingTop: 10 }}>
              + {(importDrafts?.length ?? 0) - 40} more rows will be imported
            </p>
          )}
        </div>
      </ModalSheet>

      <ConfirmModal
        open={confirmReset}
        title="Reset All Data?"
        message="This will remove all transactions, recurring rules, and preferences from your ledger. This action cannot be undone."
        confirmLabel="Reset Everything"
        danger
        onConfirm={() => {
          setConfirmReset(false);
          void onResetAll();
          onClose();
        }}
        onCancel={() => setConfirmReset(false)}
      />
    </>
  );
}
