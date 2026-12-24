import { err, ok } from '@core/types';
import type { EntityId, IdempotencyKey, Result, Transaction, TransactionDraft } from '@core/types';
import type { LocalSnapshot, StoragePort, SyncPort } from '@ports/index';

export interface LedgerDependencies {
  readonly storage: StoragePort;
  readonly sync?: SyncPort;
  readonly nowIso: () => string;
  readonly generateId: () => string;
}

export class LedgerService {
  constructor(private readonly deps: LedgerDependencies) {}

  async addTransactions(snapshot: LocalSnapshot, drafts: readonly TransactionDraft[]): Promise<Result<LocalSnapshot>> {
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
    const nextSnapshot: LocalSnapshot = { ...snapshot, transactions: [...snapshot.transactions, ...created] };
    const saved = await this.deps.storage.save(nextSnapshot);
    if (!saved.ok) return saved;
    if (this.deps.sync && (await this.deps.sync.getCurrentUserId())) {
      await this.deps.sync.pushTransactions(created);
    }
    return ok(nextSnapshot);
  }
}
