import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  LedgerService,
  type AddTransactionOptions,
  type NewRecurringDraft,
  type RecurringUpdate,
  type UpdateTransactionOptions,
} from '@application/ledgerService';
import { monthKey, shiftMonth } from '@core/dates';
import {
  computeAllTimeSavings,
  computeMonthSummary,
  computeSixMonthTrend,
  type MonthlySummary,
  type SavingsSummary,
  type TrendPoint,
} from '@core/ledger';
import { isRecurringDueNow } from '@core/recurring';
import type {
  EntityId,
  IsoDate,
  RecurringRule,
  Transaction,
  TransactionDraft,
  UserSettings,
  YearMonth,
} from '@core/types';
import type { LocalSnapshot, SyncPort } from '@ports/index';

function todayIso(): IsoDate {
  return new Date().toISOString().slice(0, 10) as IsoDate;
}

export interface LedgerController {
  readonly snapshot: LocalSnapshot | null;
  readonly today: IsoDate;
  readonly selectedYm: YearMonth;
  readonly userId: string | null;
  readonly authReady: boolean;
  readonly isSigningIn: boolean;
  readonly errorMessage: string | null;
  readonly isBusy: boolean;
  readonly monthSummary: MonthlySummary | null;
  readonly savingsSummary: SavingsSummary | null;
  readonly sixMonthTrend: readonly TrendPoint[];
  readonly dueRecurring: readonly RecurringRule[];
  readonly monthTransactions: readonly Transaction[];
  readonly addDrafts: (
    drafts: readonly TransactionDraft[],
    options?: AddTransactionOptions,
  ) => Promise<boolean>;
  readonly updateTransaction: (
    id: EntityId,
    draft: TransactionDraft,
    options?: UpdateTransactionOptions,
  ) => Promise<boolean>;
  readonly deleteTransaction: (id: EntityId) => Promise<Transaction | null>;
  readonly addRecurring: (draft: NewRecurringDraft) => Promise<boolean>;
  readonly updateRecurring: (id: EntityId, draft: RecurringUpdate) => Promise<boolean>;
  readonly deleteRecurring: (id: EntityId) => Promise<boolean>;
  readonly markPaid: (id: EntityId) => Promise<boolean>;
  readonly updateSettings: (patch: Partial<Omit<UserSettings, 'updatedAt'>>) => Promise<void>;
  readonly resetAllData: () => Promise<boolean>;
  readonly syncNow: () => Promise<boolean>;
  readonly signInWithGoogle: () => Promise<void>;
  readonly signOut: () => Promise<void>;
  readonly prevMonth: () => void;
  readonly nextMonth: () => void;
  readonly goToMonth: (ym: YearMonth) => void;
  readonly clearError: () => void;
}

export function useLedgerController(service: LedgerService, sync?: SyncPort): LedgerController {
  const [snapshot, setSnapshot] = useState<LocalSnapshot | null>(null);
  const [selectedYm, setSelectedYm] = useState<YearMonth>(() => monthKey(todayIso()));
  const [userId, setUserId] = useState<string | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  const today = useMemo(() => todayIso(), []);

  useEffect(() => {
    let active = true;
    let loadRequest = 0;
    let activeUserId: string | null = null;
    let unsubscribe: (() => void) | undefined;
    const clearSignedOutState = (): void => {
      loadRequest += 1;
      activeUserId = null;
      setUserId(null);
      setSnapshot(null);
      setIsSigningIn(false);
      setAuthReady(true);
    };
    const loadForUser = async (ownerId: string): Promise<void> => {
      if (activeUserId === ownerId) return;
      activeUserId = ownerId;
      const request = ++loadRequest;
      setSnapshot(null);
      setUserId(ownerId);
      setIsSigningIn(false);
      setAuthReady(true);
      const loaded = await service.loadOrInit(ownerId);
      if (!active || request !== loadRequest) return;
      if (loaded.ok) {
        setSnapshot(loaded.value);
        document.documentElement.setAttribute('data-theme', loaded.value.settings.theme);
      } else {
        setErrorMessage(loaded.error.message);
      }

      if (sync && loaded.ok) {
        const synced = await service.syncFromCloud(loaded.value);
        if (!active || request !== loadRequest) return;
        if (synced.ok) setSnapshot(synced.value);
        else setErrorMessage(synced.error.message);
      }
    };

    if (sync) {
      unsubscribe = sync.onAuthStateChange?.((nextUserId) => {
        if (!active) return;
        if (nextUserId) {
          void loadForUser(nextUserId);
        } else {
          clearSignedOutState();
        }
      });

      void sync
        .getCurrentUserId()
        .then((ownerId) => {
          if (!active) return;
          if (ownerId) {
            void loadForUser(ownerId);
          } else if (!activeUserId) {
            clearSignedOutState();
          }
        })
        .catch((cause: unknown) => {
          if (active) {
            setAuthReady(true);
            setErrorMessage(cause instanceof Error ? cause.message : 'Unable to load account.');
          }
        });
    } else {
      clearSignedOutState();
    }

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

  const sixMonthTrend = useMemo(() => {
    if (!snapshot) return [];
    return computeSixMonthTrend(selectedYm, snapshot.transactions);
  }, [snapshot, selectedYm]);

  const dueRecurring = useMemo(() => {
    if (!snapshot) return [];
    return snapshot.recurring.filter((r) => isRecurringDueNow(r, today));
  }, [snapshot, today]);

  const monthTransactions = useMemo(() => {
    if (!snapshot) return [];
    return snapshot.transactions
      .filter((t) => !t.deletedAt && monthKey(t.date) === selectedYm)
      .sort((a, b) => {
        if (a.date !== b.date) return a.date < b.date ? 1 : -1;
        const aCreated = a.createdAt ?? a.updatedAt;
        const bCreated = b.createdAt ?? b.updatedAt;
        if (aCreated !== bCreated) return bCreated.localeCompare(aCreated);
        return b.id.localeCompare(a.id);
      });
  }, [snapshot, selectedYm]);

  const addDrafts = useCallback(
    async (drafts: readonly TransactionDraft[], options?: AddTransactionOptions) => {
      if (!snapshot) return false;
      setIsBusy(true);
      setErrorMessage(null);
      const res = await service.addTransactions(snapshot, drafts, options);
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

  const updateTransaction = useCallback(
    async (id: EntityId, draft: TransactionDraft, options?: UpdateTransactionOptions) => {
      if (!snapshot) return false;
      setIsBusy(true);
      setErrorMessage(null);
      const res = await service.updateTransaction(snapshot, id, draft, options);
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
    async (id: EntityId): Promise<Transaction | null> => {
      if (!snapshot) return null;
      const existing = snapshot.transactions.find((t) => t.id === id && !t.deletedAt) ?? null;
      setErrorMessage(null);
      const res = await service.softDeleteTransaction(snapshot, id);
      if (res.ok) {
        setSnapshot(res.value);
        return existing;
      }
      setErrorMessage(res.error.message);
      return null;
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

  const updateRecurring = useCallback(
    async (id: EntityId, draft: RecurringUpdate) => {
      if (!snapshot) return false;
      setErrorMessage(null);
      const res = await service.updateRecurringRule(snapshot, id, draft);
      if (res.ok) {
        setSnapshot(res.value);
        return true;
      }
      setErrorMessage(res.error.message);
      return false;
    },
    [service, snapshot],
  );

  const deleteRecurring = useCallback(
    async (id: EntityId) => {
      if (!snapshot) return false;
      setErrorMessage(null);
      const res = await service.softDeleteRecurring(snapshot, id);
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
      if (!snapshot) return false;
      setErrorMessage(null);
      const res = await service.markRecurringPaid(snapshot, id, today);
      if (res.ok) {
        setSnapshot(res.value);
        return true;
      }
      setErrorMessage(res.error.message);
      return false;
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

  const resetAllData = useCallback(async () => {
    if (!snapshot) return false;
    setIsBusy(true);
    setErrorMessage(null);
    const res = await service.resetLedger(snapshot);
    setIsBusy(false);
    if (res.ok) {
      setSnapshot(res.value);
      return true;
    }
    setErrorMessage(res.error.message);
    return false;
  }, [service, snapshot]);

  const syncNow = useCallback(async () => {
    if (!snapshot || !sync) return false;
    setIsBusy(true);
    setErrorMessage(null);
    const res = await service.syncFromCloud(snapshot);
    setIsBusy(false);
    if (res.ok) {
      setSnapshot(res.value);
      return true;
    }
    setErrorMessage(res.error.message);
    return false;
  }, [service, snapshot, sync]);

  const signInWithGoogle = useCallback(async () => {
    if (!sync) {
      setErrorMessage('Cloud sign-in is not configured for this build.');
      return;
    }
    setIsSigningIn(true);
    setErrorMessage(null);
    const redirectUrl = `${window.location.origin}${window.location.pathname}`;
    const res = await sync.signInWithGoogle(redirectUrl);
    if (!res.ok) {
      setIsSigningIn(false);
      setErrorMessage(res.error.message);
    }
  }, [sync]);

  const signOut = useCallback(async () => {
    if (!sync) return;
    setErrorMessage(null);
    const res = await sync.signOut();
    if (!res.ok) {
      setErrorMessage(res.error.message);
    } else {
      setUserId(null);
      setSnapshot(null);
      setIsSigningIn(false);
    }
  }, [sync]);

  const prevMonth = useCallback(() => setSelectedYm((ym) => shiftMonth(ym, -1)), []);
  const nextMonth = useCallback(() => setSelectedYm((ym) => shiftMonth(ym, 1)), []);
  const goToMonth = useCallback((ym: YearMonth) => setSelectedYm(ym), []);

  return {
    snapshot,
    today,
    selectedYm,
    userId,
    authReady,
    isSigningIn,
    errorMessage,
    isBusy,
    monthSummary,
    savingsSummary,
    sixMonthTrend,
    dueRecurring,
    monthTransactions,
    addDrafts,
    updateTransaction,
    deleteTransaction,
    addRecurring,
    updateRecurring,
    deleteRecurring,
    markPaid,
    updateSettings,
    resetAllData,
    syncNow,
    signInWithGoogle,
    signOut,
    prevMonth,
    nextMonth,
    goToMonth,
    clearError: () => setErrorMessage(null),
  };
}
