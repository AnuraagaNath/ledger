import { useState } from 'react';
import type { LedgerService } from '@application/ledgerService';
import type { ScannerPort, SpeechPort, SyncPort } from '@ports/index';
import { QuickAdd } from '@ui/components/QuickAdd';
import { RecurringPanel } from '@ui/components/RecurringPanel';
import { SettingsPanel } from '@ui/components/SettingsPanel';
import { SummaryCards } from '@ui/components/SummaryCards';
import { TransactionList } from '@ui/components/TransactionList';
import { useLedgerController } from '@ui/hooks/useLedgerController';

interface AppProps {
  readonly service: LedgerService;
  readonly sync?: SyncPort;
  readonly speech: SpeechPort;
  readonly scanner: ScannerPort;
}

export function App({ service, sync, speech, scanner }: AppProps) {
  const [showSettings, setShowSettings] = useState(false);
  const ctrl = useLedgerController(service, sync);

  if (!ctrl.snapshot || !ctrl.monthSummary || !ctrl.savingsSummary) {
    return (
      <main className="app-shell">
        <div className="empty-state">Loading Ledger…</div>
      </main>
    );
  }

  return (
    <main className="app-shell">
      <header className="topbar">
        <div className="brand">
          <h1>Ledger</h1>
          <span>Personal expense &amp; savings tracker</span>
        </div>

        <div className="topbar-actions">
          <button type="button" className="btn" onClick={ctrl.prevMonth} aria-label="Previous month">
            ‹
          </button>
          <span className="pill">{ctrl.selectedYm}</span>
          <button type="button" className="btn" onClick={ctrl.nextMonth} aria-label="Next month">
            ›
          </button>

          {ctrl.userId ? (
            <button type="button" className="btn" onClick={() => void ctrl.syncNow()} disabled={ctrl.isBusy}>
              Sync
            </button>
          ) : (
            sync && (
              <button type="button" className="btn btn-primary" onClick={() => void ctrl.signInWithGoogle()}>
                Sign in with Google
              </button>
            )
          )}

          <button type="button" className="btn" onClick={() => setShowSettings((v) => !v)}>
            {showSettings ? 'Close Settings' : 'Settings'}
          </button>
        </div>
      </header>

      {ctrl.errorMessage && (
        <div className="banner-error" role="alert">
          {ctrl.errorMessage}{' '}
          <button type="button" className="btn" onClick={ctrl.clearError} style={{ marginLeft: 8 }}>
            Dismiss
          </button>
        </div>
      )}

      {showSettings && (
        <SettingsPanel
          settings={ctrl.snapshot.settings}
          today={ctrl.today}
          isSignedIn={Boolean(ctrl.userId)}
          onUpdate={ctrl.updateSettings}
          onImportDrafts={ctrl.addDrafts}
          onSignOut={ctrl.signOut}
        />
      )}

      <SummaryCards
        summary={ctrl.monthSummary}
        savings={ctrl.savingsSummary}
        showPaise={ctrl.snapshot.settings.showPaise}
        pendingSyncCount={ctrl.snapshot.outbox.length}
      />

      <QuickAdd
        today={ctrl.today}
        defaultMethod={ctrl.snapshot.settings.lastPaymentMethod}
        showPaise={ctrl.snapshot.settings.showPaise}
        isBusy={ctrl.isBusy}
        speech={speech}
        scanner={scanner}
        onSubmit={ctrl.addDrafts}
      />

      <RecurringPanel
        dueRules={ctrl.dueRecurring}
        allRules={ctrl.snapshot.recurring}
        today={ctrl.today}
        showPaise={ctrl.snapshot.settings.showPaise}
        onMarkPaid={ctrl.markPaid}
        onAddRule={ctrl.addRecurring}
      />

      <TransactionList
        items={ctrl.monthTransactions}
        showPaise={ctrl.snapshot.settings.showPaise}
        onDelete={ctrl.deleteTransaction}
      />
    </main>
  );
}
