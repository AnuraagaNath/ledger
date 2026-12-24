import { useCallback, useEffect, useMemo, useState } from 'react';
import { LedgerService, type NewRecurringDraft } from '@application/ledgerService';
import { monthKey, shiftMonth } from '@core/dates';
import { computeAllTimeSavings, computeMonthSummary } from '@core/ledger';
import { isRecurringDueNow } from '@core/recurring';
import type { EntityId, IsoDate, TransactionDraft, UserSettings, YearMonth } from '@core/types';
import type { LocalSnapshot, SyncPort } from '@ports/index';

function todayIso(): IsoDate {
  return new Date().toISOString().slice(0, 10) as IsoDate;
}

export function useLedgerController(service: LedgerService, sync?: SyncPort) {
  const [snapshot, setSnapshot] = useState<LocalSnapshot | null>(null);
  const [selectedYm, setSelectedYm] = useState<YearMonth>(() => monthKey(todayIso()));
  const [userId, setUserId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  const today = useMemo(() => todayIso(), []);

  useEffect(() => {
    let active = true;
    void (async () => {
      const loaded = await service.loadOrInit();
      if (!active) return;
      if (loaded.ok) {
        setSnapshot(loaded.value);
        document.documentElement.setAttribute('data-theme', loaded.value.settings.theme);
      } else {
        setErrorMessage(loaded.error.message);
      }

      if (sync) {
        const currentUser = await sync.getCurrentUserId();
        if (!active) return;
        setUserId(currentUser);
        if (currentUser && loaded.ok) {
          const synced = await service.syncFromCloud(loaded.value);
          if (active && synced.ok) setSnapshot(synced.value);
        }
      }
    })();

    const unsubscribe = sync?.onAuthStateChange?.((nextUserId) => {
      setUserId(nextUserId);
    });

    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [service, sync]);

  useEffect(() => {
    if (snapshot) {
      document.documentElement.setAttribute('data-theme', snapshot.settings.theme);
    }
  }, [snapshot]);

  const monthSummary = useMemo(() => {
    if (!snapshot) return null;
    return computeMonthSummary(selectedYm, today, snapshot.transactions, snapshot.recurring);
  }, [snapshot, selectedYm, today]);

  const savingsSummary = useMemo(() => {
    if (!snapshot) return null;
    return computeAllTimeSavings(snapshot.transactions);
  }, [snapshot]);

  const dueRecurring = useMemo(() => {
    if (!snapshot) return [];
    return snapshot.recurring.filter((r) => isRecurringDueNow(r, today));
  }, [snapshot, today]);

  const monthTransactions = useMemo(() => {
    if (!snapshot) return [];
    return snapshot.transactions
      .filter((t) => !t.deletedAt && monthKey(t.date) === selectedYm)
      .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.updatedAt.localeCompare(a.updatedAt)));
  }, [snapshot, selectedYm]);

  const addDrafts = useCallback(
    async (drafts: readonly TransactionDraft[]) => {
      if (!snapshot) return false;
      setIsBusy(true);
      setErrorMessage(null);
      const res = await service.addTransactions(snapshot, drafts);
      setIsBusy(false);
      if (res.ok) {
        setSnapshot(res.value);
        return true;
      }
      setErrorMessage(res.error.message);
      return false;
    },
    [service, snapshot],
  );

  const deleteTransaction = useCallback(
    async (id: EntityId) => {
      if (!snapshot) return;
      setErrorMessage(null);
      const res = await service.softDeleteTransaction(snapshot, id);
      if (res.ok) setSnapshot(res.value);
      else setErrorMessage(res.error.message);
    },
    [service, snapshot],
  );

  const addRecurring = useCallback(
    async (draft: NewRecurringDraft) => {
      if (!snapshot) return false;
      setErrorMessage(null);
      const res = await service.addRecurringRule(snapshot, draft);
      if (res.ok) {
        setSnapshot(res.value);
        return true;
      }
      setErrorMessage(res.error.message);
      return false;
    },
    [service, snapshot],
  );

  const markPaid = useCallback(
    async (id: EntityId) => {
      if (!snapshot) return;
      setErrorMessage(null);
      const res = await service.markRecurringPaid(snapshot, id, today);
      if (res.ok) setSnapshot(res.value);
      else setErrorMessage(res.error.message);
    },
    [service, snapshot, today],
  );

  const updateSettings = useCallback(
    async (patch: Partial<Omit<UserSettings, 'updatedAt'>>) => {
      if (!snapshot) return;
      setErrorMessage(null);
      const res = await service.updateSettings(snapshot, patch);
      if (res.ok) setSnapshot(res.value);
      else setErrorMessage(res.error.message);
    },
    [service, snapshot],
  );

  const syncNow = useCallback(async () => {
    if (!snapshot || !sync) return;
    setIsBusy(true);
    setErrorMessage(null);
    const res = await service.syncFromCloud(snapshot);
    setIsBusy(false);
    if (res.ok) setSnapshot(res.value);
    else setErrorMessage(res.error.message);
  }, [service, snapshot, sync]);

  const signInWithGoogle = useCallback(async () => {
    if (!sync) {
      setErrorMessage('Cloud sign-in is not configured for this build.');
      return;
    }
    const res = await sync.signInWithGoogle(window.location.href);
    if (!res.ok) setErrorMessage(res.error.message);
  }, [sync]);

  const signOut = useCallback(async () => {
    if (!sync) return;
    const res = await sync.signOut();
    if (!res.ok) setErrorMessage(res.error.message);
    else setUserId(null);
  }, [sync]);

  const prevMonth = useCallback(() => setSelectedYm((ym) => shiftMonth(ym, -1)), []);
  const nextMonth = useCallback(() => setSelectedYm((ym) => shiftMonth(ym, 1)), []);

  return {
    snapshot,
    today,
    selectedYm,
    userId,
    errorMessage,
    isBusy,
    monthSummary,
    savingsSummary,
    dueRecurring,
    monthTransactions,
    addDrafts,
    deleteTransaction,
    addRecurring,
    markPaid,
    updateSettings,
    syncNow,
    signInWithGoogle,
    signOut,
    prevMonth,
    nextMonth,
    clearError: () => setErrorMessage(null),
  };
}
