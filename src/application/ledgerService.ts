import { advanceDueDate, monthKey } from '@core/dates';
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
import type { LocalSnapshot, OutboxItem, StoragePort, SyncPort } from '@ports/index';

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

export function createEmptySnapshot(nowIso: string): LocalSnapshot {
  return {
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

  async loadOrInit(): Promise<Result<LocalSnapshot>> {
    const loaded = await this.deps.storage.load();
    if (!loaded.ok) return loaded;
    if (loaded.value) {
      return ok({ ...loaded.value, outbox: loaded.value.outbox ?? [] });
    }
    const empty = createEmptySnapshot(this.deps.nowIso());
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
  ): Promise<Result<LocalSnapshot>> {
    const valid = drafts.filter((d) => d.amountPaise > 0 && d.category.trim().length > 0);
    if (valid.length === 0) {
      return err({ code: 'VALIDATION_ERROR', message: 'Enter at least one valid entry above ₹0.' });
    }
    const now = this.deps.nowIso();
    const created: Transaction[] = valid.map((d) => ({
      ...d,
      id: this.deps.generateId() as EntityId,
      idempotencyKey: this.deps.generateId() as IdempotencyKey,
      updatedAt: now,
      deletedAt: null,
    }));

    let outbox = this.enqueue(
      snapshot.outbox,
      'transaction',
      created.map((t) => t.id),
      now,
    );

    if (this.deps.sync && (await this.deps.sync.getCurrentUserId())) {
      const pushRes = await this.deps.sync.pushTransactions(created);
      if (pushRes.ok) {
        const pushedIds = new Set<string>(created.map((t) => t.id));
        outbox = outbox.filter((item) => !(item.kind === 'transaction' && pushedIds.has(item.entityId)));
      }
    }

    const nextSnapshot: LocalSnapshot = {
      ...snapshot,
      transactions: [...snapshot.transactions, ...created],
      outbox,
    };
    const saved = await this.deps.storage.save(nextSnapshot);
    if (!saved.ok) return saved;
    return ok(nextSnapshot);
  }

  async softDeleteTransaction(
    snapshot: LocalSnapshot,
    transactionId: EntityId,
  ): Promise<Result<LocalSnapshot>> {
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

  async addRecurringRule(
    snapshot: LocalSnapshot,
    draft: NewRecurringDraft,
  ): Promise<Result<LocalSnapshot>> {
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
    if (!this.deps.sync || snapshot.outbox.length === 0) return ok(snapshot);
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
    const flushed = await this.flushOutbox(snapshot);
    if (!flushed.ok) return flushed;

    const txMap = new Map<string, Transaction>();
    for (const t of flushed.value.transactions) txMap.set(t.id, t);
    const recMap = new Map<string, RecurringRule>();
    for (const r of flushed.value.recurring) recMap.set(r.id, r);

    let cursor = flushed.value.lastSyncCursor;
    let nextSettings = flushed.value.settings;
    const MAX_PAGES = 20;

    for (let page = 0; page < MAX_PAGES; page += 1) {
      const delta = await this.deps.sync.pullDelta(cursor);
      if (!delta.ok) return delta;

      for (const t of delta.value.transactions) txMap.set(t.id, t);
      for (const r of delta.value.recurring) recMap.set(r.id, r);
      if (delta.value.settings) nextSettings = delta.value.settings;

      const progressed = delta.value.nextCursor !== cursor;
      cursor = delta.value.nextCursor;
      if (!delta.value.hasMore || !progressed) break;
    }

    const nextSnapshot: LocalSnapshot = {
      transactions: [...txMap.values()],
      recurring: [...recMap.values()],
      settings: nextSettings,
      outbox: flushed.value.outbox,
      lastSyncCursor: cursor,
    };
    const saved = await this.deps.storage.save(nextSnapshot);
    if (!saved.ok) return saved;
    return ok(nextSnapshot);
  }
}
