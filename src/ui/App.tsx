import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactElement,
} from 'react';
import { findSameNameCategoryMatches, type LedgerService } from '@application/ledgerService';
import { transactionsToCsv } from '@core/csvExport';
import type {
  EntityId,
  RecurringRule,
  Transaction,
  TransactionDraft,
  TransactionType,
} from '@core/types';
import type { ScannerPort, SpeechPort, SyncPort } from '@ports/index';
import { ActivityView } from '@ui/components/ActivityView';
import { BillScanModal } from '@ui/components/BillScanModal';
import { ConfirmModal } from '@ui/components/ConfirmModal';
import {
  IconActivity,
  IconChevronLeft,
  IconChevronRight,
  IconEye,
  IconEyeOff,
  IconInsights,
  IconOverview,
  IconPlus,
  IconRecurring,
  IconSavings,
  IconSettings,
  IconSync,
} from '@ui/components/Icons';
import { InsightsView } from '@ui/components/InsightsView';
import { LoginScreen } from '@ui/components/LoginScreen';
import { OverviewView } from '@ui/components/OverviewView';
import { QuickAddBar } from '@ui/components/QuickAddBar';
import { RecurringModal } from '@ui/components/RecurringModal';
import { RecurringView } from '@ui/components/RecurringView';
import { SavingsView } from '@ui/components/SavingsView';
import { SettingsModal } from '@ui/components/SettingsModal';
import { Toast, type ToastState } from '@ui/components/Toast';
import { TransactionModal } from '@ui/components/TransactionModal';
import { useLedgerController } from '@ui/hooks/useLedgerController';

interface AppProps {
  readonly service: LedgerService;
  readonly sync?: SyncPort;
  readonly speech: SpeechPort;
  readonly scanner: ScannerPort;
}

type TabKey = 'overview' | 'activity' | 'savings' | 'recurring' | 'insights';

const NAV_ITEMS: readonly { readonly key: TabKey; readonly label: string }[] = [
  { key: 'overview', label: 'Overview' },
  { key: 'activity', label: 'Activity' },
  { key: 'savings', label: 'Savings' },
  { key: 'recurring', label: 'Recurring' },
  { key: 'insights', label: 'Insights' },
];

function formatMonthLabel(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  if (!y || !m) return ym;
  return new Date(y, m - 1, 1).toLocaleDateString('en-IN', {
    month: 'long',
    year: 'numeric',
  });
}

function renderTabIcon(key: TabKey): ReactElement {
  switch (key) {
    case 'overview':
      return <IconOverview size={20} />;
    case 'activity':
      return <IconActivity size={20} />;
    case 'savings':
      return <IconSavings size={20} />;
    case 'recurring':
      return <IconRecurring size={20} />;
    case 'insights':
      return <IconInsights size={20} />;
  }
}

export function App({ service, sync, speech, scanner }: AppProps): ReactElement {
  const ctrl = useLedgerController(service, sync);

  const [tab, setTab] = useState<TabKey>('overview');
  const [showSettings, setShowSettings] = useState(false);
  const [showScanner, setShowScanner] = useState(false);
  const [hideNumbers, setHideNumbers] = useState(false);

  const [txModalOpen, setTxModalOpen] = useState(false);
  const [txModalType, setTxModalType] = useState<Exclude<TransactionType, 'transfer'>>('expense');
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);

  const [recModalOpen, setRecModalOpen] = useState(false);
  const [editingRec, setEditingRec] = useState<RecurringRule | null>(null);

  const [pendingCategorySync, setPendingCategorySync] = useState<{
    readonly editingId: EntityId;
    readonly draft: TransactionDraft;
    readonly matchCount: number;
    readonly name: string;
    readonly nextCategory: string;
  } | null>(null);

  const [toast, setToast] = useState<ToastState | null>(null);
  const toastTimer = useRef<number | null>(null);

  // Sliding pill measurement for desktop segmented nav
  const navRef = useRef<HTMLElement | null>(null);
  const btnRefs = useRef<Partial<Record<TabKey, HTMLButtonElement | null>>>({});
  const [indicator, setIndicator] = useState<{ left: number; width: number }>({
    left: 0,
    width: 0,
  });

  const updateIndicator = useCallback(() => {
    const activeBtn = btnRefs.current[tab];
    const navEl = navRef.current;
    if (!activeBtn || !navEl) return;
    setIndicator({
      left: activeBtn.offsetLeft - 3,
      width: activeBtn.offsetWidth,
    });
  }, [tab]);

  useLayoutEffect(() => {
    updateIndicator();
  }, [updateIndicator, ctrl.snapshot]);

  useEffect(() => {
    window.addEventListener('resize', updateIndicator);
    return () => window.removeEventListener('resize', updateIndicator);
  }, [updateIndicator]);

  const showToast = useCallback(
    (
      message: string,
      tone: 'default' | 'success' | 'error' = 'default',
      actionLabel?: string,
      onAction?: () => void,
    ) => {
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
      setToast({ id: Date.now(), message, tone, actionLabel, onAction });
      toastTimer.current = window.setTimeout(() => setToast(null), actionLabel ? 4600 : 2800);
    },
    [],
  );

  useEffect(() => {
    return () => {
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
    };
  }, []);

  const handleOpenAddTx = useCallback((type: Exclude<TransactionType, 'transfer'> = 'expense') => {
    setEditingTx(null);
    setTxModalType(type);
    setTxModalOpen(true);
  }, []);

  const handleEditTx = useCallback((tx: Transaction) => {
    setEditingTx(tx);
    setTxModalOpen(true);
  }, []);

  const handleSaveTx = useCallback(
    async (draft: TransactionDraft, editingId?: EntityId): Promise<boolean> => {
      if (editingId && ctrl.snapshot) {
        const original = ctrl.snapshot.transactions.find((t) => t.id === editingId && !t.deletedAt);
        const nextCategory = draft.category.trim();
        const nextNote = draft.note.trim();
        if (original && original.category.trim() !== nextCategory && nextNote.length > 0) {
          const matches = findSameNameCategoryMatches(
            ctrl.snapshot.transactions,
            editingId,
            nextNote,
            nextCategory,
            draft.type,
          );
          if (matches.length > 0) {
            setPendingCategorySync({
              editingId,
              draft,
              matchCount: matches.length,
              name: nextNote,
              nextCategory,
            });
            return true;
          }
        }
      }
      const ok = editingId
        ? await ctrl.updateTransaction(editingId, draft)
        : await ctrl.addDrafts([draft], { reconcile: true });
      if (ok) showToast(editingId ? 'Entry updated' : 'Entry saved', 'success');
      return ok;
    },
    [ctrl, showToast],
  );

  const handleConfirmCategorySync = useCallback(
    async (applyAll: boolean): Promise<void> => {
      if (!pendingCategorySync) return;
      const pending = pendingCategorySync;
      setPendingCategorySync(null);
      const ok = await ctrl.updateTransaction(pending.editingId, pending.draft, {
        applyCategoryToSameName: applyAll,
      });
      if (ok) {
        showToast(
          applyAll
            ? `Updated ${pending.matchCount + 1} entries to ${pending.nextCategory}`
            : 'Entry updated',
          'success',
        );
      }
    },
    [ctrl, pendingCategorySync, showToast],
  );

  const handleDeleteTx = useCallback(
    async (id: EntityId): Promise<void> => {
      const removed = await ctrl.deleteTransaction(id);
      if (removed) {
        showToast('Entry deleted', 'default', 'Undo', () => {
          void ctrl.addDrafts([
            {
              type: removed.type,
              direction: removed.direction,
              amountPaise: removed.amountPaise,
              category: removed.category,
              method: removed.method,
              date: removed.date,
              note: removed.note,
              recurringId: removed.recurringId,
            },
          ]);
        });
      }
    },
    [ctrl, showToast],
  );

  const handleExportCsv = useCallback(() => {
    if (!ctrl.snapshot) return;
    const csv = transactionsToCsv(ctrl.snapshot.transactions);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `ledger-${ctrl.selectedYm}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    showToast('CSV exported', 'success');
  }, [ctrl.snapshot, ctrl.selectedYm, showToast]);

  const handleMarkPaid = useCallback(
    async (id: EntityId): Promise<void> => {
      const ok = await ctrl.markPaid(id);
      if (ok) showToast('Marked as paid', 'success');
    },
    [ctrl, showToast],
  );

  if (!ctrl.authReady) {
    return (
      <main className="loading-screen">
        <div
          className="brand-mark"
          style={{ width: 44, height: 44, fontSize: 22, borderRadius: 13 }}
        >
          ₹
        </div>
        <span style={{ fontSize: 14, fontWeight: 550 }}>Loading आRTHIC…</span>
      </main>
    );
  }

  if (!ctrl.userId) {
    return (
      <LoginScreen
        errorMessage={ctrl.errorMessage}
        isSigningIn={ctrl.isSigningIn}
        onSignIn={ctrl.signInWithGoogle}
        onDismissError={ctrl.clearError}
      />
    );
  }

  if (!ctrl.snapshot || !ctrl.monthSummary || !ctrl.savingsSummary) {
    return (
      <main className="loading-screen">
        <div
          className="brand-mark"
          style={{ width: 44, height: 44, fontSize: 22, borderRadius: 13 }}
        >
          ₹
        </div>
        <span style={{ fontSize: 14, fontWeight: 550 }}>Loading आRTHIC…</span>
      </main>
    );
  }

  const savingsRules = ctrl.snapshot.recurring.filter(
    (r) => !r.deletedAt && r.isActive && r.isSavings,
  );
  const pendingCount = ctrl.snapshot.outbox.length;

  return (
    <div className="app" data-hide-numbers={hideNumbers ? 'true' : undefined}>
      {/* Frosted Glass Sticky Topbar */}
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <div className="brand-mark">₹</div>
            <span className="brand-title brand-wordmark" aria-label="Arthic">
              <span className="brand-wordmark-aa" aria-hidden="true">
                आ
              </span>
              <span className="brand-wordmark-latin" aria-hidden="true">
                RTHIC
              </span>
            </span>
          </div>

          <nav ref={navRef} className="desk-nav" aria-label="Primary navigation">
            {indicator.width > 0 && (
              <div
                className="desk-nav-indicator"
                style={{
                  width: indicator.width,
                  transform: `translateX(${indicator.left}px)`,
                }}
              />
            )}
            {NAV_ITEMS.map((item) => (
              <button
                key={item.key}
                ref={(el) => {
                  btnRefs.current[item.key] = el;
                }}
                type="button"
                className={`desk-nav-btn ${tab === item.key ? 'active' : ''}`}
                onClick={() => setTab(item.key)}
              >
                {item.label}
              </button>
            ))}
          </nav>

          <div className="topbar-actions">
            <button
              type="button"
              className={`icon-btn ${hideNumbers ? 'active' : ''}`}
              aria-label={hideNumbers ? 'Show numbers' : 'Hide numbers'}
              aria-pressed={hideNumbers}
              title={hideNumbers ? 'Show numbers' : 'Hide numbers'}
              onClick={() => setHideNumbers((prev) => !prev)}
            >
              {hideNumbers ? <IconEyeOff size={18} /> : <IconEye size={18} />}
            </button>
            {ctrl.userId && (
              <button
                type="button"
                className={`icon-btn ${ctrl.isBusy ? 'spinning' : ''}`}
                aria-label="Sync now"
                title="Sync with cloud"
                onClick={() => {
                  void ctrl.syncNow().then((ok) => {
                    if (ok) showToast('Synced', 'success');
                  });
                }}
              >
                <IconSync size={18} />
              </button>
            )}
            <button
              type="button"
              className="icon-btn"
              aria-label="Settings"
              title="Settings"
              onClick={() => setShowSettings(true)}
            >
              <IconSettings size={19} />
            </button>
            <button
              type="button"
              className="btn-primary-pill desktop-only"
              onClick={() => handleOpenAddTx('expense')}
            >
              <IconPlus size={15} />
              New Entry
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Stage */}
      <main className="main">
        {ctrl.errorMessage && (
          <div className="banner-error" role="alert">
            <span>{ctrl.errorMessage}</span>
            <button type="button" className="link-btn" onClick={ctrl.clearError}>
              Dismiss
            </button>
          </div>
        )}

        <div className="month-bar">
          <div className="month-switcher">
            <button type="button" onClick={ctrl.prevMonth} aria-label="Previous month">
              <IconChevronLeft size={17} />
            </button>
            <span className="month-label">{formatMonthLabel(ctrl.selectedYm)}</span>
            <button type="button" onClick={ctrl.nextMonth} aria-label="Next month">
              <IconChevronRight size={17} />
            </button>
          </div>

          <div className="status-pill">
            <span className={`status-dot ${pendingCount > 0 ? 'pending' : ''}`} />
            <span>
              {pendingCount > 0
                ? `${pendingCount} pending sync`
                : ctrl.userId
                  ? 'Synced'
                  : 'Private on device'}
            </span>
          </div>
        </div>

        {(tab === 'overview' || tab === 'activity') && (
          <QuickAddBar
            today={ctrl.today}
            defaultMethod={ctrl.snapshot.settings.lastPaymentMethod}
            showPaise={ctrl.snapshot.settings.showPaise}
            isBusy={ctrl.isBusy}
            speech={speech}
            onSubmit={(drafts) => ctrl.addDrafts(drafts, { reconcile: true })}
            onOpenScanner={() => setShowScanner(true)}
            onToast={(msg, tone) => showToast(msg, tone)}
          />
        )}

        {tab === 'overview' && (
          <OverviewView
            summary={ctrl.monthSummary}
            savings={ctrl.savingsSummary}
            trend={ctrl.sixMonthTrend}
            dueRecurring={ctrl.dueRecurring}
            recentTransactions={ctrl.monthTransactions}
            budgetPaise={ctrl.snapshot.settings.budgetPaise}
            showPaise={ctrl.snapshot.settings.showPaise}
            hideNumbers={hideNumbers}
            pendingSyncCount={pendingCount}
            onMarkPaid={handleMarkPaid}
            onEditTransaction={handleEditTx}
            onNavigate={(next) => setTab(next)}
            onOpenAdd={() => handleOpenAddTx('expense')}
          />
        )}

        {tab === 'activity' && (
          <ActivityView
            items={ctrl.monthTransactions}
            today={ctrl.today}
            showPaise={ctrl.snapshot.settings.showPaise}
            hideNumbers={hideNumbers}
            onEdit={handleEditTx}
            onDelete={handleDeleteTx}
            onOpenAdd={() => handleOpenAddTx('expense')}
          />
        )}

        {tab === 'savings' && (
          <SavingsView
            summary={ctrl.monthSummary}
            savings={ctrl.savingsSummary}
            transactions={ctrl.snapshot.transactions}
            savingsRules={savingsRules}
            showPaise={ctrl.snapshot.settings.showPaise}
            hideNumbers={hideNumbers}
            onOpenAddSavings={() => handleOpenAddTx('savings')}
            onEditTransaction={handleEditTx}
          />
        )}

        {tab === 'recurring' && (
          <RecurringView
            dueRules={ctrl.dueRecurring}
            allRules={ctrl.snapshot.recurring}
            showPaise={ctrl.snapshot.settings.showPaise}
            hideNumbers={hideNumbers}
            onMarkPaid={handleMarkPaid}
            onEdit={(rule) => {
              setEditingRec(rule);
              setRecModalOpen(true);
            }}
            onOpenAdd={() => {
              setEditingRec(null);
              setRecModalOpen(true);
            }}
          />
        )}

        {tab === 'insights' && (
          <InsightsView
            summary={ctrl.monthSummary}
            trend={ctrl.sixMonthTrend}
            showPaise={ctrl.snapshot.settings.showPaise}
            hideNumbers={hideNumbers}
            onExportCsv={handleExportCsv}
          />
        )}
      </main>

      {/* Mobile Floating Action Button */}
      <button
        type="button"
        className="fab"
        aria-label="Add new entry"
        onClick={() => handleOpenAddTx('expense')}
      >
        <IconPlus size={24} />
      </button>

      {/* Mobile Frosted Bottom Tab Bar */}
      <nav className="tabbar" aria-label="Mobile navigation">
        {NAV_ITEMS.map((item) => (
          <button
            key={item.key}
            type="button"
            className={tab === item.key ? 'active' : ''}
            onClick={() => setTab(item.key)}
          >
            {renderTabIcon(item.key)}
            <span>{item.label}</span>
          </button>
        ))}
      </nav>

      {/* Modals & Sheets */}
      <TransactionModal
        open={txModalOpen}
        today={ctrl.today}
        defaultMethod={ctrl.snapshot.settings.lastPaymentMethod}
        recentCategories={ctrl.snapshot.settings.recentCategories}
        initialType={txModalType}
        editing={editingTx}
        onSave={handleSaveTx}
        onDelete={handleDeleteTx}
        onClose={() => setTxModalOpen(false)}
      />

      <RecurringModal
        open={recModalOpen}
        today={ctrl.today}
        editing={editingRec}
        onCreate={async (draft) => {
          const ok = await ctrl.addRecurring(draft);
          if (ok) showToast('Recurring rule added', 'success');
          return ok;
        }}
        onUpdate={async (id, draft) => {
          const ok = await ctrl.updateRecurring(id, draft);
          if (ok) showToast('Recurring rule updated', 'success');
          return ok;
        }}
        onDelete={async (id) => {
          const ok = await ctrl.deleteRecurring(id);
          if (ok) showToast('Recurring rule deleted');
          return ok;
        }}
        onClose={() => setRecModalOpen(false)}
      />

      <BillScanModal
        open={showScanner}
        today={ctrl.today}
        defaultMethod={ctrl.snapshot.settings.lastPaymentMethod}
        scanner={scanner}
        onSave={async (draft) => {
          const ok = await ctrl.addDrafts([draft], { reconcile: true });
          if (ok) showToast('Added from bill', 'success');
          return ok;
        }}
        onClose={() => setShowScanner(false)}
      />

      <SettingsModal
        open={showSettings}
        settings={ctrl.snapshot.settings}
        today={ctrl.today}
        pendingSyncCount={pendingCount}
        showPaise={ctrl.snapshot.settings.showPaise}
        onUpdate={ctrl.updateSettings}
        onImportDrafts={(drafts) => ctrl.addDrafts(drafts, { dedupe: true, reconcile: true })}
        onExportCsv={handleExportCsv}
        onSignOut={ctrl.signOut}
        onResetAll={async () => {
          const ok = await ctrl.resetAllData();
          if (ok) showToast('All data cleared');
          return ok;
        }}
        onClose={() => setShowSettings(false)}
      />

      <ConfirmModal
        open={Boolean(pendingCategorySync)}
        title="Update matching entries?"
        message={
          pendingCategorySync
            ? `Update ${pendingCategorySync.matchCount} other ${pendingCategorySync.matchCount === 1 ? 'transaction' : 'transactions'} named "${pendingCategorySync.name}" to "${pendingCategorySync.nextCategory}" across all months?`
            : ''
        }
        confirmLabel="Yes, update all"
        cancelLabel="Only this one"
        danger={false}
        onConfirm={() => void handleConfirmCategorySync(true)}
        onCancel={() => void handleConfirmCategorySync(false)}
      />

      <Toast toast={toast} onDismiss={() => setToast(null)} />
    </div>
  );
}
