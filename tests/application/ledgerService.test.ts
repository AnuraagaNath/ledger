import { describe, expect, it, vi } from 'vitest';
import { createEmptySnapshot, LedgerService } from '../../src/application/ledgerService';
import { ok } from '../../src/core/types';
import { paise } from '../../src/core/money';
import type { EntityId, IdempotencyKey, IsoDate, Transaction } from '../../src/core/types';
import type { StoragePort, SyncPort } from '../../src/ports';

describe('LedgerService account isolation', () => {
  it('rejects a stored snapshot whose owner does not match the requested account', async () => {
    const storage: StoragePort = {
      load: async () => ok(createEmptySnapshot('2026-12-24T00:00:00.000Z', 'previous-user')),
      save: async () => ok(undefined),
      clear: async () => ok(undefined),
    };
    const service = new LedgerService({
      storage,
      nowIso: () => '2026-12-24T00:00:00.000Z',
      generateId: () => 'generated-id',
    });

    const result = await service.loadOrInit('current-user');

    expect(result).toMatchObject({
      ok: false,
      error: { code: 'SYNC_ERROR' },
    });
  });

  it('does not flush a snapshot owned by another signed-in account', async () => {
    const pushTransactions = vi.fn(async () => ok(undefined));
    const sync: SyncPort = {
      signInWithGoogle: async () => ok(undefined),
      signOut: async () => ok(undefined),
      getCurrentUserId: async () => 'current-user',
      pushTransactions,
      pushRecurring: async () => ok(undefined),
      pushSettings: async () => ok(undefined),
      pullDelta: async () =>
        ok({
          transactions: [],
          recurring: [],
          settings: null,
          nextCursor: '',
          hasMore: false,
        }),
    };
    const storage: StoragePort = {
      load: async () => ok(null),
      save: async () => ok(undefined),
      clear: async () => ok(undefined),
    };
    const transaction: Transaction = {
      id: 'foreign-transaction' as EntityId,
      idempotencyKey: 'foreign-idempotency-key' as IdempotencyKey,
      type: 'expense',
      amountPaise: paise(100),
      category: 'Food',
      method: 'Cash',
      date: '2026-12-24' as IsoDate,
      note: 'Local entry',
      updatedAt: '2026-12-24T00:00:00.000Z',
    };
    const snapshot = {
      ...createEmptySnapshot('2026-12-24T00:00:00.000Z', 'previous-user'),
      transactions: [transaction],
      outbox: [
        {
          id: 'outbox-item',
          kind: 'transaction' as const,
          entityId: transaction.id,
          queuedAt: transaction.updatedAt,
        },
      ],
    };
    const service = new LedgerService({
      storage,
      sync,
      nowIso: () => '2026-12-24T00:00:00.000Z',
      generateId: () => 'generated-id',
    });

    const result = await service.flushOutbox(snapshot);

    expect(result).toMatchObject({
      ok: false,
      error: { code: 'SYNC_ERROR' },
    });
    expect(pushTransactions).not.toHaveBeenCalled();
  });
});

describe('LedgerService bulk category update for same-named transactions', () => {
  function makeTx(
    id: string,
    note: string,
    category: string,
    date: string,
    type: Transaction['type'] = 'expense',
    deletedAt: string | null = null,
  ): Transaction {
    return {
      id: id as EntityId,
      idempotencyKey: `key-${id}` as IdempotencyKey,
      type,
      amountPaise: paise(25000),
      category,
      method: 'UPI',
      date: date as IsoDate,
      note,
      updatedAt: '2026-12-01T00:00:00.000Z',
      deletedAt,
    };
  }

  it('updates all non-deleted same-named transactions of the same type across months when confirmed', async () => {
    const pushTransactions = vi.fn<SyncPort['pushTransactions']>(async () => ok(undefined));
    const storage: StoragePort = {
      load: async () => ok(null),
      save: async () => ok(undefined),
      clear: async () => ok(undefined),
    };
    const sync: SyncPort = {
      signInWithGoogle: async () => ok(undefined),
      signOut: async () => ok(undefined),
      getCurrentUserId: async () => 'user-1',
      pushTransactions,
      pushRecurring: async () => ok(undefined),
      pushSettings: async () => ok(undefined),
      pullDelta: async () =>
        ok({
          transactions: [],
          recurring: [],
          settings: null,
          nextCursor: '',
          hasMore: false,
        }),
    };
    const snapshot = {
      ...createEmptySnapshot('2026-12-01T00:00:00.000Z', 'user-1'),
      transactions: [
        makeTx('t1', 'Swiggy Order', 'Dining Out', '2026-12-20'),
        makeTx('t2', '  swiggy order  ', 'Shopping', '2026-11-05'),
        makeTx('t3', 'Swiggy Order', 'Groceries', '2026-10-12'),
        makeTx(
          't4',
          'Swiggy Order',
          'Dining Out',
          '2026-09-01',
          'expense',
          '2026-09-02T00:00:00.000Z',
        ),
        makeTx('t5', 'Swiggy Order', 'Salary', '2026-12-01', 'income'),
        makeTx('t6', 'Metro Ride', 'Metro / Train', '2026-12-18'),
      ],
    };
    const service = new LedgerService({
      storage,
      sync,
      nowIso: () => '2026-12-24T12:00:00.000Z',
      generateId: () => 'gen-id',
    });

    const result = await service.updateTransaction(
      snapshot,
      't1' as EntityId,
      {
        type: 'expense',
        amountPaise: paise(25000),
        category: 'Food Delivery (Swiggy/Zomato)',
        method: 'UPI',
        date: '2026-12-20' as IsoDate,
        note: 'Swiggy Order',
      },
      { applyCategoryToSameName: true },
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const byId = new Map(result.value.transactions.map((t) => [t.id, t]));
    expect(byId.get('t1' as EntityId)?.category).toBe('Food Delivery (Swiggy/Zomato)');
    expect(byId.get('t2' as EntityId)?.category).toBe('Food Delivery (Swiggy/Zomato)');
    expect(byId.get('t3' as EntityId)?.category).toBe('Food Delivery (Swiggy/Zomato)');
    expect(byId.get('t4' as EntityId)?.category).toBe('Dining Out');
    expect(byId.get('t5' as EntityId)?.category).toBe('Salary');
    expect(byId.get('t6' as EntityId)?.category).toBe('Metro / Train');
    expect(pushTransactions).toHaveBeenCalledTimes(1);
    const pushed = pushTransactions.mock.calls[0]?.[0] ?? [];
    expect(pushed.map((t) => t.id).sort()).toEqual(['t1', 't2', 't3']);
  });

  it('updates only the edited transaction when applyCategoryToSameName is false', async () => {
    const storage: StoragePort = {
      load: async () => ok(null),
      save: async () => ok(undefined),
      clear: async () => ok(undefined),
    };
    const snapshot = {
      ...createEmptySnapshot('2026-12-01T00:00:00.000Z', null),
      transactions: [
        makeTx('t1', 'Swiggy Order', 'Dining Out', '2026-12-20'),
        makeTx('t2', 'Swiggy Order', 'Shopping', '2026-11-05'),
      ],
    };
    const service = new LedgerService({
      storage,
      nowIso: () => '2026-12-24T12:00:00.000Z',
      generateId: () => 'gen-id',
    });

    const result = await service.updateTransaction(
      snapshot,
      't1' as EntityId,
      {
        type: 'expense',
        amountPaise: paise(25000),
        category: 'Food Delivery (Swiggy/Zomato)',
        method: 'UPI',
        date: '2026-12-20' as IsoDate,
        note: 'Swiggy Order',
      },
      { applyCategoryToSameName: false },
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const byId = new Map(result.value.transactions.map((t) => [t.id, t]));
    expect(byId.get('t1' as EntityId)?.category).toBe('Food Delivery (Swiggy/Zomato)');
    expect(byId.get('t2' as EntityId)?.category).toBe('Shopping');
  });
});

describe('LedgerService paginated delta sync', () => {
  it('pages through tied timestamps using per-table cursors and recovers legacy snapshots', async () => {
    const pullDelta = vi.fn<SyncPort['pullDelta']>(async (_cursor, cursors) => {
      if (!cursors?.transactions) {
        return ok({
          transactions: [
            {
              id: 'tx-1' as EntityId,
              idempotencyKey: 'k1' as IdempotencyKey,
              type: 'expense',
              amountPaise: paise(100),
              category: 'Food',
              method: 'UPI',
              date: '2026-12-01' as IsoDate,
              note: 'Batch row 1',
              updatedAt: '2026-12-01T10:00:00.000Z',
              deletedAt: null,
            },
          ],
          recurring: [
            {
              id: 'rec-1' as EntityId,
              idempotencyKey: 'rk1' as IdempotencyKey,
              name: 'Rent',
              amountPaise: paise(1000000),
              frequency: 'monthly',
              nextDue: '2027-01-01' as IsoDate,
              category: 'Rent',
              method: 'Auto-Debit',
              isAutopay: true,
              isSavings: false,
              isActive: true,
              updatedAt: '2026-12-20T10:00:00.000Z',
              deletedAt: null,
            },
          ],
          settings: null,
          nextCursor: '2026-12-20T10:00:00.000Z',
          nextCursors: {
            transactions: { updatedAt: '2026-12-01T10:00:00.000Z', id: 'tx-1' },
            recurring: { updatedAt: '2026-12-20T10:00:00.000Z', id: 'rec-1' },
          },
          hasMore: true,
          hasMoreTransactions: true,
          hasMoreRecurring: false,
        });
      }

      return ok({
        transactions: [
          {
            id: 'tx-2' as EntityId,
            idempotencyKey: 'k2' as IdempotencyKey,
            type: 'expense',
            amountPaise: paise(200),
            category: 'Food',
            method: 'UPI',
            date: '2026-12-01' as IsoDate,
            note: 'Batch row 2 same timestamp',
            updatedAt: '2026-12-01T10:00:00.000Z',
            deletedAt: null,
          },
        ],
        recurring: [],
        settings: null,
        nextCursor: '2026-12-20T10:00:00.000Z',
        nextCursors: {
          transactions: { updatedAt: '2026-12-01T10:00:00.000Z', id: 'tx-2' },
          recurring: cursors.recurring,
        },
        hasMore: false,
        hasMoreTransactions: false,
        hasMoreRecurring: false,
      });
    });

    const storage: StoragePort = {
      load: async () => ok(null),
      save: async () => ok(undefined),
      clear: async () => ok(undefined),
    };
    const sync: SyncPort = {
      signInWithGoogle: async () => ok(undefined),
      signOut: async () => ok(undefined),
      getCurrentUserId: async () => 'user-1',
      pushTransactions: async () => ok(undefined),
      pushRecurring: async () => ok(undefined),
      pushSettings: async () => ok(undefined),
      pullDelta,
    };
    const service = new LedgerService({
      storage,
      sync,
      nowIso: () => '2026-12-24T12:00:00.000Z',
      generateId: () => 'gen-id',
    });

    // Legacy snapshot with only the old shared scalar cursor.
    const legacySnapshot = {
      ...createEmptySnapshot('2026-12-01T00:00:00.000Z', 'user-1'),
      lastSyncCursor: '2026-12-20T10:00:00.000Z',
    };

    const result = await service.syncFromCloud(legacySnapshot);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(pullDelta).toHaveBeenCalledTimes(2);
    expect(pullDelta.mock.calls[0]).toEqual([undefined, undefined]);
    expect(pullDelta.mock.calls[1]?.[1]).toEqual({
      transactions: { updatedAt: '2026-12-01T10:00:00.000Z', id: 'tx-1' },
      recurring: { updatedAt: '2026-12-20T10:00:00.000Z', id: 'rec-1' },
    });
    expect(result.value.transactions.map((t) => t.id)).toEqual(['tx-1', 'tx-2']);
    expect(result.value.recurring.map((r) => r.id)).toEqual(['rec-1']);
    expect(result.value.syncCursors).toEqual({
      transactions: { updatedAt: '2026-12-01T10:00:00.000Z', id: 'tx-2' },
      recurring: { updatedAt: '2026-12-20T10:00:00.000Z', id: 'rec-1' },
    });
  });
});
