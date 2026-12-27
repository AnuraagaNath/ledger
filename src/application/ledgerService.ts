import { advanceDueDate, monthKey } from '@core/dates';
import { reconcileRecurringFromTransactions } from '@core/recurring';
import { err, ok } from '@core/types';
import type {
  EntityId,
  IdempotencyKey,
  IsoDate,
  Paise,
  PaymentMethod,
  RecurrenceFrequency,
  RecurringRule,
  Result,
  Transaction,
  TransactionDraft,
  UserSettings,
} from '@core/types';
import type {
  LocalSnapshot,
  OutboxItem,
  StoragePort,
  SyncCursors,
  SyncPort,
  TableSyncCursor,
} from '@ports/index';

export interface LedgerDependencies {
  readonly storage: StoragePort;
  readonly sync?: SyncPort;
  readonly nowIso: () => string;
  readonly generateId: () => string;
}

export interface NewRecurringDraft {
  readonly name: string;
  readonly amountPaise: Paise;
  readonly frequency: RecurrenceFrequency;
  readonly nextDue: IsoDate;
  readonly category: string;
  readonly method: PaymentMethod;
  readonly isAutopay: boolean;
  readonly isSavings: boolean;
}

export interface RecurringUpdate extends NewRecurringDraft {
  readonly isActive: boolean;
}

export interface AddTransactionOptions {
  /** Drop rows that already exist with the same date, type, amount, category, and note. */
  readonly dedupe?: boolean;
  /** Mark matching bills paid when a manual or imported entry covers them. */
  readonly reconcile?: boolean;
}

export interface UpdateTransactionOptions {
  /** Also apply the new category to other non-deleted transactions with the same note. */
  readonly applyCategoryToSameName?: boolean;
}

export function findSameNameCategoryMatches(
  transactions: readonly Transaction[],
  sourceId: EntityId,
  note: string,
  nextCategory: string,
  type: Transaction['type'],
): Transaction[] {
  const normalizedNote = note.trim().toLowerCase();
  const trimmedCategory = nextCategory.trim();
  if (!normalizedNote || !trimmedCategory) return [];
  return transactions.filter(
    (tx) =>
      !tx.deletedAt &&
      tx.id !== sourceId &&
      tx.type === type &&
      tx.note.trim().toLowerCase() === normalizedNote &&
      tx.category.trim() !== trimmedCategory,
  );
}

function naturalKey(entry: {
  readonly date: string;
  readonly type: string;
  readonly amountPaise: number;
  readonly category: string;
  readonly note: string;
}): string {
  return `${entry.date}|${entry.type}|${entry.amountPaise}|${entry.category.trim().toLowerCase()}|${entry.note.trim().toLowerCase()}`;
}

function withRecentUsage(
  settings: UserSettings,
  drafts: readonly TransactionDraft[],
  now: string,
): UserSettings {
  const recent: string[] = [];
  const incoming = [...drafts]
    .reverse()
    .map((draft) => draft.category.trim())
    .filter((category) => category.length > 0);
  for (const category of [...incoming, ...settings.recentCategories]) {
    if (!recent.includes(category)) recent.push(category);
    if (recent.length >= 8) break;
  }
  const last = drafts[drafts.length - 1];
  return {
    ...settings,
    recentCategories: recent,
    lastPaymentMethod: last?.method ?? settings.lastPaymentMethod,
    updatedAt: now,
  };
}

function usageChanged(prev: UserSettings, next: UserSettings): boolean {
  if (prev.lastPaymentMethod !== next.lastPaymentMethod) return true;
  if (prev.recentCategories.length !== next.recentCategories.length) return true;
  return prev.recentCategories.some((category, index) => category !== next.recentCategories[index]);
}

export function createEmptySnapshot(nowIso: string, ownerId: string | null = null): LocalSnapshot {
  return {
    ownerId,
    transactions: [],
    recurring: [],
    outbox: [],
    settings: {
      budgetPaise: 0 as Paise,
      theme: 'system',
      showPaise: false,
      lastPaymentMethod: 'UPI',
      recentCategories: [],
      updatedAt: nowIso,
    },
  };
}

export class LedgerService {
  constructor(private readonly deps: LedgerDependencies) {}

  private async validateSnapshotOwner(snapshot: LocalSnapshot): Promise<Result<void>> {
    if (!this.deps.sync) return ok(undefined);
    const userId = await this.deps.sync.getCurrentUserId();
    if (snapshot.ownerId !== userId) {
      return err({
        code: 'SYNC_ERROR',
        message: 'This device’s saved ledger belongs to a different account.',
      });
    }
    return ok(undefined);
  }

  async loadOrInit(ownerId: string | null = null): Promise<Result<LocalSnapshot>> {
    const loaded = await this.deps.storage.load(ownerId);
    if (!loaded.ok) return loaded;
    if (loaded.value) {
      if (loaded.value.ownerId !== ownerId) {
        return err({
          code: 'SYNC_ERROR',
          message: 'This device’s saved ledger belongs to a different account.',
        });
      }
      return ok({ ...loaded.value, ownerId, outbox: loaded.value.outbox ?? [] });
    }
    const empty = createEmptySnapshot(this.deps.nowIso(), ownerId);
    const saved = await this.deps.storage.save(empty);
    if (!saved.ok) return saved;
    return ok(empty);
  }

  private enqueue(
    existing: readonly OutboxItem[],
    kind: OutboxItem['kind'],
    entityIds: readonly string[],
    now: string,
  ): OutboxItem[] {
    const next = [...existing];
    for (const entityId of entityIds) {
      if (!next.some((item) => item.kind === kind && item.entityId === entityId)) {
        next.push({ id: this.deps.generateId(), kind, entityId, queuedAt: now });
      }
    }
    return next;
  }

  async addTransactions(
    snapshot: LocalSnapshot,
    drafts: readonly TransactionDraft[],
    options?: AddTransactionOptions,
  ): Promise<Result<LocalSnapshot>> {
    const ownership = await this.validateSnapshotOwner(snapshot);
    if (!ownership.ok) return err(ownership.error);
    const positive = drafts.filter((d) => d.amountPaise > 0 && d.category.trim().length > 0);
    if (positive.length === 0) {
      return err({ code: 'VALIDATION_ERROR', message: 'Enter at least one valid entry above ₹0.' });
    }

    let valid = positive;
    if (options?.dedupe) {
      const seen = new Set(
        snapshot.transactions.filter((t) => !t.deletedAt).map((t) => naturalKey(t)),
      );
      valid = positive.filter((draft) => {
        const key = naturalKey(draft);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
      if (valid.length === 0) {
        return err({
          code: 'VALIDATION_ERROR',
          message: 'These entries are already in your ledger.',
        });
      }
    }

    const now = this.deps.nowIso();
    const today = now.slice(0, 10) as IsoDate;
    const created: Transaction[] = valid.map((d) => ({
      ...d,
      category: d.category.trim(),
      note: d.note.trim(),
      id: this.deps.generateId() as EntityId,
      idempotencyKey: this.deps.generateId() as IdempotencyKey,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    }));

    let outbox = this.enqueue(
      snapshot.outbox,
      'transaction',
      created.map((t) => t.id),
      now,
    );

    const signedIn = Boolean(this.deps.sync && (await this.deps.sync.getCurrentUserId()));
    if (signedIn && this.deps.sync) {
      const pushRes = await this.deps.sync.pushTransactions(created);
      if (pushRes.ok) {
        const pushedIds = new Set<string>(created.map((t) => t.id));
        outbox = outbox.filter(
          (item) => !(item.kind === 'transaction' && pushedIds.has(item.entityId)),
        );
      }
    }

    const transactions = [...snapshot.transactions, ...created];
    let recurring = snapshot.recurring;
    if (options?.reconcile) {
      const reconciled = reconcileRecurringFromTransactions(recurring, transactions, today);
      const changed: RecurringRule[] = [];
      recurring = reconciled.map((rule, index) => {
        const prev = snapshot.recurring[index];
        if (prev && rule === prev) return prev;
        const stamped = { ...rule, updatedAt: now };
        changed.push(stamped);
        return stamped;
      });
      if (changed.length > 0) {
        outbox = this.enqueue(
          outbox,
          'recurring',
          changed.map((rule) => rule.id),
          now,
        );
        if (signedIn && this.deps.sync) {
          const pushRes = await this.deps.sync.pushRecurring(changed);
          if (pushRes.ok) {
            const pushed = new Set<string>(changed.map((rule) => rule.id));
            outbox = outbox.filter(
              (item) => !(item.kind === 'recurring' && pushed.has(item.entityId)),
            );
          }
        }
      }
    }

    const usage = withRecentUsage(snapshot.settings, created, now);
    let settings = snapshot.settings;
    if (usageChanged(snapshot.settings, usage)) {
      settings = usage;
      outbox = this.enqueue(outbox, 'settings', ['self'], now);
      if (signedIn && this.deps.sync) {
        const pushRes = await this.deps.sync.pushSettings(settings);
        if (pushRes.ok) outbox = outbox.filter((item) => item.kind !== 'settings');
      }
    }

    const nextSnapshot: LocalSnapshot = {
      ...snapshot,
      transactions,
      recurring,
      settings,
      outbox,
    };
    const saved = await this.deps.storage.save(nextSnapshot);
    if (!saved.ok) return saved;
    return ok(nextSnapshot);
  }

  async updateTransaction(
    snapshot: LocalSnapshot,
    transactionId: EntityId,
    draft: TransactionDraft,
    options?: UpdateTransactionOptions,
  ): Promise<Result<LocalSnapshot>> {
    const ownership = await this.validateSnapshotOwner(snapshot);
    if (!ownership.ok) return err(ownership.error);
    if (draft.amountPaise <= 0 || draft.category.trim().length === 0) {
      return err({ code: 'VALIDATION_ERROR', message: 'Enter a valid amount above ₹0.' });
    }
    const now = this.deps.nowIso();
    const nextCategory = draft.category.trim();
    const nextNote = draft.note.trim();
    const matchingIds = options?.applyCategoryToSameName
      ? new Set(
          findSameNameCategoryMatches(
            snapshot.transactions,
            transactionId,
            nextNote,
            nextCategory,
            draft.type,
          ).map((tx) => tx.id),
        )
      : new Set<EntityId>();
    let updated: Transaction | null = null;
    const changed: Transaction[] = [];
    const transactions = snapshot.transactions.map((tx) => {
      if (tx.deletedAt) return tx;
      if (tx.id === transactionId) {
        updated = {
          ...tx,
          ...draft,
          category: nextCategory,
          note: nextNote,
          createdAt: tx.createdAt ?? tx.updatedAt,
          updatedAt: now,
          deletedAt: null,
        };
        changed.push(updated);
        return updated;
      }
      if (matchingIds.has(tx.id)) {
        const bulkUpdated: Transaction = {
          ...tx,
          category: nextCategory,
          createdAt: tx.createdAt ?? tx.updatedAt,
          updatedAt: now,
          deletedAt: null,
        };
        changed.push(bulkUpdated);
        return bulkUpdated;
      }
      return tx;
    });
    if (!updated)
      return err({ code: 'NOT_FOUND', message: 'That entry is no longer in your ledger.' });

    const changedIds = changed.map((tx) => tx.id);
    let outbox = this.enqueue(snapshot.outbox, 'transaction', changedIds, now);
    if (this.deps.sync && (await this.deps.sync.getCurrentUserId())) {
      const pushRes = await this.deps.sync.pushTransactions(changed);
      if (pushRes.ok) {
        const pushedSet = new Set<string>(changedIds);
        outbox = outbox.filter(
          (item) => !(item.kind === 'transaction' && pushedSet.has(item.entityId)),
        );
      }
    }

    const usage = withRecentUsage(snapshot.settings, [updated], now);
    let settings = snapshot.settings;
    if (usageChanged(snapshot.settings, usage)) {
      settings = usage;
      outbox = this.enqueue(outbox, 'settings', ['self'], now);
      if (this.deps.sync && (await this.deps.sync.getCurrentUserId())) {
        const pushRes = await this.deps.sync.pushSettings(settings);
        if (pushRes.ok) outbox = outbox.filter((item) => item.kind !== 'settings');
      }
    }

    const nextSnapshot: LocalSnapshot = { ...snapshot, transactions, settings, outbox };
    const saved = await this.deps.storage.save(nextSnapshot);
    if (!saved.ok) return saved;
    return ok(nextSnapshot);
  }

  async softDeleteTransaction(
    snapshot: LocalSnapshot,
    transactionId: EntityId,
  ): Promise<Result<LocalSnapshot>> {
    const ownership = await this.validateSnapshotOwner(snapshot);
    if (!ownership.ok) return err(ownership.error);
    const now = this.deps.nowIso();
    let updated: Transaction | null = null;
    const transactions = snapshot.transactions.map((t) => {
      if (t.id !== transactionId) return t;
      updated = { ...t, updatedAt: now, deletedAt: now };
      return updated;
    });
    if (!updated) return err({ code: 'NOT_FOUND', message: 'Transaction not found.' });

    let outbox = this.enqueue(snapshot.outbox, 'transaction', [transactionId], now);
    if (this.deps.sync && (await this.deps.sync.getCurrentUserId())) {
      const pushRes = await this.deps.sync.pushTransactions([updated]);
      if (pushRes.ok) {
        outbox = outbox.filter(
          (item) => !(item.kind === 'transaction' && item.entityId === transactionId),
        );
      }
    }

    const nextSnapshot: LocalSnapshot = { ...snapshot, transactions, outbox };
    const saved = await this.deps.storage.save(nextSnapshot);
    if (!saved.ok) return saved;
    return ok(nextSnapshot);
  }

  async updateRecurringRule(
    snapshot: LocalSnapshot,
    ruleId: EntityId,
    draft: RecurringUpdate,
  ): Promise<Result<LocalSnapshot>> {
    const ownership = await this.validateSnapshotOwner(snapshot);
    if (!ownership.ok) return err(ownership.error);
    if (draft.amountPaise <= 0 || draft.name.trim().length === 0) {
      return err({ code: 'VALIDATION_ERROR', message: 'Enter a valid name and amount above ₹0.' });
    }
    const now = this.deps.nowIso();
    let updated: RecurringRule | null = null;
    const recurring = snapshot.recurring.map((rule) => {
      if (rule.id !== ruleId || rule.deletedAt) return rule;
      updated = {
        ...rule,
        name: draft.name.trim(),
        amountPaise: draft.amountPaise,
        frequency: draft.frequency,
        nextDue: draft.nextDue,
        category: draft.category.trim(),
        method: draft.method,
        isAutopay: draft.isAutopay,
        isSavings: draft.isSavings,
        isActive: draft.isActive,
        updatedAt: now,
      };
      return updated;
    });
    if (!updated)
      return err({ code: 'NOT_FOUND', message: 'That bill is no longer in your ledger.' });

    let outbox = this.enqueue(snapshot.outbox, 'recurring', [ruleId], now);
    if (this.deps.sync && (await this.deps.sync.getCurrentUserId())) {
      const pushRes = await this.deps.sync.pushRecurring([updated]);
      if (pushRes.ok) {
        outbox = outbox.filter((item) => !(item.kind === 'recurring' && item.entityId === ruleId));
      }
    }

    const nextSnapshot: LocalSnapshot = { ...snapshot, recurring, outbox };
    const saved = await this.deps.storage.save(nextSnapshot);
    if (!saved.ok) return saved;
    return ok(nextSnapshot);
  }

  async softDeleteRecurring(
    snapshot: LocalSnapshot,
    ruleId: EntityId,
  ): Promise<Result<LocalSnapshot>> {
    const ownership = await this.validateSnapshotOwner(snapshot);
    if (!ownership.ok) return err(ownership.error);
    const now = this.deps.nowIso();
    let updated: RecurringRule | null = null;
    const recurring = snapshot.recurring.map((rule) => {
      if (rule.id !== ruleId || rule.deletedAt) return rule;
      updated = { ...rule, isActive: false, updatedAt: now, deletedAt: now };
      return updated;
    });
    if (!updated)
      return err({ code: 'NOT_FOUND', message: 'That bill is no longer in your ledger.' });

    let outbox = this.enqueue(snapshot.outbox, 'recurring', [ruleId], now);
    if (this.deps.sync && (await this.deps.sync.getCurrentUserId())) {
      const pushRes = await this.deps.sync.pushRecurring([updated]);
      if (pushRes.ok) {
        outbox = outbox.filter((item) => !(item.kind === 'recurring' && item.entityId === ruleId));
      }
    }

    const nextSnapshot: LocalSnapshot = { ...snapshot, recurring, outbox };
    const saved = await this.deps.storage.save(nextSnapshot);
    if (!saved.ok) return saved;
    return ok(nextSnapshot);
  }

  async resetLedger(snapshot: LocalSnapshot): Promise<Result<LocalSnapshot>> {
    const ownership = await this.validateSnapshotOwner(snapshot);
    if (!ownership.ok) return err(ownership.error);
    const now = this.deps.nowIso();
    const signedIn = Boolean(this.deps.sync && (await this.deps.sync.getCurrentUserId()));

    if (!signedIn) {
      const empty = createEmptySnapshot(now, snapshot.ownerId);
      const saved = await this.deps.storage.save(empty);
      if (!saved.ok) return saved;
      return ok(empty);
    }

    const transactions = snapshot.transactions.map((tx) =>
      tx.deletedAt ? tx : { ...tx, deletedAt: now, updatedAt: now },
    );
    const recurring = snapshot.recurring.map((rule) =>
      rule.deletedAt ? rule : { ...rule, deletedAt: now, isActive: false, updatedAt: now },
    );
    const settings = createEmptySnapshot(now, snapshot.ownerId).settings;
    const freshTx = transactions.filter((tx) => tx.deletedAt === now && tx.updatedAt === now);
    const freshRules = recurring.filter((rule) => rule.deletedAt === now && rule.updatedAt === now);

    let outbox = this.enqueue(
      snapshot.outbox,
      'transaction',
      freshTx.map((tx) => tx.id),
      now,
    );
    outbox = this.enqueue(
      outbox,
      'recurring',
      freshRules.map((rule) => rule.id),
      now,
    );
    outbox = this.enqueue(outbox, 'settings', ['self'], now);

    if (this.deps.sync) {
      if (freshTx.length > 0) {
        const pushRes = await this.deps.sync.pushTransactions(freshTx);
        if (pushRes.ok) {
          const pushed = new Set<string>(freshTx.map((tx) => tx.id));
          outbox = outbox.filter(
            (item) => !(item.kind === 'transaction' && pushed.has(item.entityId)),
          );
        }
      }
      if (freshRules.length > 0) {
        const pushRes = await this.deps.sync.pushRecurring(freshRules);
        if (pushRes.ok) {
          const pushed = new Set<string>(freshRules.map((rule) => rule.id));
          outbox = outbox.filter(
            (item) => !(item.kind === 'recurring' && pushed.has(item.entityId)),
          );
        }
      }
      const settingsPush = await this.deps.sync.pushSettings(settings);
      if (settingsPush.ok) outbox = outbox.filter((item) => item.kind !== 'settings');
    }

    const nextSnapshot: LocalSnapshot = {
      ...snapshot,
      transactions,
      recurring,
      settings,
      outbox,
    };
    const saved = await this.deps.storage.save(nextSnapshot);
    if (!saved.ok) return saved;
    return ok(nextSnapshot);
  }

  async addRecurringRule(
    snapshot: LocalSnapshot,
    draft: NewRecurringDraft,
  ): Promise<Result<LocalSnapshot>> {
    const ownership = await this.validateSnapshotOwner(snapshot);
    if (!ownership.ok) return err(ownership.error);
    if (draft.amountPaise <= 0 || draft.name.trim().length === 0) {
      return err({ code: 'VALIDATION_ERROR', message: 'Enter a valid name and amount above ₹0.' });
    }
    const now = this.deps.nowIso();
    const rule: RecurringRule = {
      id: this.deps.generateId() as EntityId,
      idempotencyKey: this.deps.generateId() as IdempotencyKey,
      name: draft.name.trim(),
      amountPaise: draft.amountPaise,
      frequency: draft.frequency,
      nextDue: draft.nextDue,
      category: draft.category.trim(),
      method: draft.method,
      isAutopay: draft.isAutopay,
      isSavings: draft.isSavings,
      isActive: true,
      updatedAt: now,
      deletedAt: null,
    };

    let outbox = this.enqueue(snapshot.outbox, 'recurring', [rule.id], now);
    if (this.deps.sync && (await this.deps.sync.getCurrentUserId())) {
      const pushRes = await this.deps.sync.pushRecurring([rule]);
      if (pushRes.ok) {
        outbox = outbox.filter((item) => !(item.kind === 'recurring' && item.entityId === rule.id));
      }
    }

    const nextSnapshot: LocalSnapshot = {
      ...snapshot,
      recurring: [...snapshot.recurring, rule],
      outbox,
    };
    const saved = await this.deps.storage.save(nextSnapshot);
    if (!saved.ok) return saved;
    return ok(nextSnapshot);
  }

  async markRecurringPaid(
    snapshot: LocalSnapshot,
    ruleId: EntityId,
    paidDate: IsoDate,
  ): Promise<Result<LocalSnapshot>> {
    const ownership = await this.validateSnapshotOwner(snapshot);
    if (!ownership.ok) return err(ownership.error);
    const rule = snapshot.recurring.find((r) => r.id === ruleId && !r.deletedAt);
    if (!rule) return err({ code: 'NOT_FOUND', message: 'Recurring rule not found.' });

    const now = this.deps.nowIso();
    const nextRule: RecurringRule = {
      ...rule,
      lastPaidDate: paidDate,
      lastPaidYm: monthKey(paidDate),
      nextDue: advanceDueDate(rule.nextDue, rule.frequency),
      updatedAt: now,
    };

    const txDraft: TransactionDraft = {
      type: rule.isSavings ? 'savings' : 'expense',
      amountPaise: rule.amountPaise,
      category: rule.category,
      method: rule.method,
      date: paidDate,
      note: rule.name,
      recurringId: rule.id,
    };

    const afterTx = await this.addTransactions(snapshot, [txDraft]);
    if (!afterTx.ok) return afterTx;

    let outbox = this.enqueue(afterTx.value.outbox, 'recurring', [nextRule.id], now);
    if (this.deps.sync && (await this.deps.sync.getCurrentUserId())) {
      const pushRes = await this.deps.sync.pushRecurring([nextRule]);
      if (pushRes.ok) {
        outbox = outbox.filter(
          (item) => !(item.kind === 'recurring' && item.entityId === nextRule.id),
        );
      }
    }

    const nextSnapshot: LocalSnapshot = {
      ...afterTx.value,
      recurring: afterTx.value.recurring.map((r) => (r.id === ruleId ? nextRule : r)),
      outbox,
    };
    const saved = await this.deps.storage.save(nextSnapshot);
    if (!saved.ok) return saved;
    return ok(nextSnapshot);
  }

  async updateSettings(
    snapshot: LocalSnapshot,
    patch: Partial<Omit<UserSettings, 'updatedAt'>>,
  ): Promise<Result<LocalSnapshot>> {
    const ownership = await this.validateSnapshotOwner(snapshot);
    if (!ownership.ok) return err(ownership.error);
    const now = this.deps.nowIso();
    const nextSettings: UserSettings = { ...snapshot.settings, ...patch, updatedAt: now };

    let outbox = this.enqueue(snapshot.outbox, 'settings', ['self'], now);
    if (this.deps.sync && (await this.deps.sync.getCurrentUserId())) {
      const pushRes = await this.deps.sync.pushSettings(nextSettings);
      if (pushRes.ok) {
        outbox = outbox.filter((item) => item.kind !== 'settings');
      }
    }

    const nextSnapshot: LocalSnapshot = { ...snapshot, settings: nextSettings, outbox };
    const saved = await this.deps.storage.save(nextSnapshot);
    if (!saved.ok) return saved;
    return ok(nextSnapshot);
  }

  async flushOutbox(snapshot: LocalSnapshot): Promise<Result<LocalSnapshot>> {
    if (!this.deps.sync) return ok(snapshot);
    const ownership = await this.validateSnapshotOwner(snapshot);
    if (!ownership.ok) return err(ownership.error);
    if (snapshot.outbox.length === 0) return ok(snapshot);
    const userId = await this.deps.sync.getCurrentUserId();
    if (!userId) return ok(snapshot);

    let remaining = [...snapshot.outbox];

    const txIds = new Set(remaining.filter((i) => i.kind === 'transaction').map((i) => i.entityId));
    if (txIds.size > 0) {
      const items = snapshot.transactions.filter((t) => txIds.has(t.id));
      const res = await this.deps.sync.pushTransactions(items);
      if (!res.ok) return res;
      remaining = remaining.filter((i) => i.kind !== 'transaction');
    }

    const recIds = new Set(remaining.filter((i) => i.kind === 'recurring').map((i) => i.entityId));
    if (recIds.size > 0) {
      const items = snapshot.recurring.filter((r) => recIds.has(r.id));
      const res = await this.deps.sync.pushRecurring(items);
      if (!res.ok) return res;
      remaining = remaining.filter((i) => i.kind !== 'recurring');
    }

    if (remaining.some((i) => i.kind === 'settings')) {
      const res = await this.deps.sync.pushSettings(snapshot.settings);
      if (!res.ok) return res;
      remaining = remaining.filter((i) => i.kind !== 'settings');
    }

    const nextSnapshot: LocalSnapshot = { ...snapshot, outbox: remaining };
    const saved = await this.deps.storage.save(nextSnapshot);
    if (!saved.ok) return saved;
    return ok(nextSnapshot);
  }

  async syncFromCloud(snapshot: LocalSnapshot): Promise<Result<LocalSnapshot>> {
    if (!this.deps.sync) return ok(snapshot);
    const ownership = await this.validateSnapshotOwner(snapshot);
    if (!ownership.ok) return err(ownership.error);
    if (!snapshot.ownerId) return err({ code: 'SYNC_ERROR', message: 'Not signed in.' });
    const flushed = await this.flushOutbox(snapshot);
    if (!flushed.ok) return flushed;

    const txMap = new Map<string, Transaction>();
    for (const t of flushed.value.transactions) txMap.set(t.id, t);
    const recMap = new Map<string, RecurringRule>();
    for (const r of flushed.value.recurring) recMap.set(r.id, r);

    const sameTableCursor = (a?: TableSyncCursor, b?: TableSyncCursor): boolean =>
      a?.updatedAt === b?.updatedAt && a?.id === b?.id;

    // Legacy snapshots only stored a single shared `lastSyncCursor`; start from
    // epoch once so any rows previously skipped across pages/tables recover.
    let cursors: SyncCursors | undefined = flushed.value.syncCursors;
    let cursor: string | undefined = cursors ? flushed.value.lastSyncCursor : undefined;
    let nextSettings = flushed.value.settings;
    const MAX_PAGES = 100;

    for (let page = 0; page < MAX_PAGES; page += 1) {
      const delta = await this.deps.sync.pullDelta(cursor, cursors);
      if (!delta.ok) return delta;

      for (const t of delta.value.transactions) txMap.set(t.id, t);
      for (const r of delta.value.recurring) recMap.set(r.id, r);
      if (delta.value.settings) nextSettings = delta.value.settings;

      const nextCursors = delta.value.nextCursors;
      const progressed = nextCursors
        ? !sameTableCursor(nextCursors.transactions, cursors?.transactions) ||
          !sameTableCursor(nextCursors.recurring, cursors?.recurring)
        : delta.value.nextCursor !== cursor;
      cursors = nextCursors ?? cursors;
      cursor = delta.value.nextCursor;
      const hasMore =
        delta.value.hasMore ||
        Boolean(delta.value.hasMoreTransactions) ||
        Boolean(delta.value.hasMoreRecurring);
      if (!hasMore || !progressed) break;
    }

    const nextSnapshot: LocalSnapshot = {
      ownerId: flushed.value.ownerId,
      transactions: [...txMap.values()],
      recurring: [...recMap.values()],
      settings: nextSettings,
      outbox: flushed.value.outbox,
      lastSyncCursor: cursor,
      syncCursors: cursors,
    };
    const saved = await this.deps.storage.save(nextSnapshot);
    if (!saved.ok) return saved;
    return ok(nextSnapshot);
  }
}
