import type { SupabaseClient } from '@supabase/supabase-js';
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
  ThemePreference,
  Transaction,
  TransferDirection,
  TransactionType,
  UserSettings,
  YearMonth,
} from '@core/types';
import type { DeltaSyncPayload, SyncCursors, SyncPort, TableSyncCursor } from '@ports/index';

interface TransactionRow {
  id: string;
  idempotency_key: string;
  type: TransactionType;
  direction: TransferDirection | null;
  amount_paise: number | string;
  category: string;
  method: PaymentMethod;
  tx_date: string;
  note: string;
  recurring_id: string | null;
  updated_at: string;
  deleted_at: string | null;
}

interface RecurringRow {
  id: string;
  idempotency_key: string;
  name: string;
  amount_paise: number | string;
  frequency: RecurrenceFrequency;
  next_due: string;
  category: string;
  method: PaymentMethod;
  is_autopay: boolean;
  is_savings: boolean;
  is_active: boolean;
  last_paid_ym: string | null;
  last_paid_date: string | null;
  updated_at: string;
  deleted_at: string | null;
}

interface SettingsRow {
  budget_paise: number | string;
  theme: ThemePreference;
  show_paise: boolean;
  last_payment_method: PaymentMethod;
  recent_categories: string[];
  updated_at: string;
}

const DELTA_PAGE_SIZE = 500;
const UPSERT_CHUNK_SIZE = 200;
const EPOCH_ISO = '1970-01-01T00:00:00.000Z';

function quotePostgrestValue(value: string): string {
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

function compareTimestamps(a: string, b: string): number {
  const ta = Date.parse(a);
  const tb = Date.parse(b);
  if (!Number.isNaN(ta) && !Number.isNaN(tb) && ta !== tb) {
    return ta - tb;
  }
  return a < b ? -1 : a > b ? 1 : 0;
}

function maxTimestamp(a: string, b: string | undefined): string {
  if (!b) return a;
  return compareTimestamps(b, a) > 0 ? b : a;
}

export class SupabaseSyncAdapter implements SyncPort {
  constructor(private readonly client: SupabaseClient) {}

  async signInWithGoogle(redirectUrl: string): Promise<Result<void>> {
    const { error } = await this.client.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: redirectUrl },
    });
    if (error) return err({ code: 'SYNC_ERROR', message: error.message, cause: error });
    return ok(undefined);
  }

  async signOut(): Promise<Result<void>> {
    const { error } = await this.client.auth.signOut();
    if (error) return err({ code: 'SYNC_ERROR', message: error.message, cause: error });
    return ok(undefined);
  }

  async getCurrentUserId(): Promise<string | null> {
    const { data: sessionData } = await this.client.auth.getSession();
    if (sessionData.session?.user?.id) {
      return sessionData.session.user.id;
    }
    const { data } = await this.client.auth.getUser();
    return data.user?.id ?? null;
  }

  onAuthStateChange(callback: (userId: string | null) => void): () => void {
    const { data } = this.client.auth.onAuthStateChange((_event, session) => {
      callback(session?.user?.id ?? null);
    });
    return () => data.subscription.unsubscribe();
  }

  private async upsertInChunks(
    table: string,
    rows: readonly Record<string, unknown>[],
    onConflict: string,
  ): Promise<Result<void>> {
    for (let i = 0; i < rows.length; i += UPSERT_CHUNK_SIZE) {
      const chunk = rows.slice(i, i + UPSERT_CHUNK_SIZE);
      const { error } = await this.client.from(table).upsert(chunk, { onConflict });
      if (error) return err({ code: 'SYNC_ERROR', message: error.message, cause: error });
    }
    return ok(undefined);
  }

  async pushTransactions(items: readonly Transaction[]): Promise<Result<void>> {
    const userId = await this.getCurrentUserId();
    if (!userId) return err({ code: 'SYNC_ERROR', message: 'Not signed in.' });
    const rows = items.map((t) => ({
      id: t.id,
      user_id: userId,
      idempotency_key: t.idempotencyKey,
      type: t.type,
      direction: t.direction ?? null,
      amount_paise: t.amountPaise,
      category: t.category,
      method: t.method,
      tx_date: t.date,
      note: t.note,
      recurring_id: t.recurringId ?? null,
      updated_at: t.updatedAt,
      deleted_at: t.deletedAt ?? null,
    }));
    return this.upsertInChunks('transactions', rows, 'user_id,idempotency_key');
  }

  async pushRecurring(items: readonly RecurringRule[]): Promise<Result<void>> {
    const userId = await this.getCurrentUserId();
    if (!userId) return err({ code: 'SYNC_ERROR', message: 'Not signed in.' });
    const rows = items.map((r) => ({
      id: r.id,
      user_id: userId,
      idempotency_key: r.idempotencyKey,
      name: r.name,
      amount_paise: r.amountPaise,
      frequency: r.frequency,
      next_due: r.nextDue,
      category: r.category,
      method: r.method,
      is_autopay: r.isAutopay,
      is_savings: r.isSavings,
      is_active: r.isActive,
      last_paid_ym: r.lastPaidYm ?? null,
      last_paid_date: r.lastPaidDate ?? null,
      updated_at: r.updatedAt,
      deleted_at: r.deletedAt ?? null,
    }));
    return this.upsertInChunks('recurring_rules', rows, 'user_id,idempotency_key');
  }

  async pushSettings(settings: UserSettings): Promise<Result<void>> {
    const userId = await this.getCurrentUserId();
    if (!userId) return err({ code: 'SYNC_ERROR', message: 'Not signed in.' });
    const { error } = await this.client.from('user_settings').upsert({
      user_id: userId,
      budget_paise: settings.budgetPaise,
      theme: settings.theme,
      show_paise: settings.showPaise,
      last_payment_method: settings.lastPaymentMethod,
      recent_categories: [...settings.recentCategories],
      updated_at: settings.updatedAt,
    });
    if (error) return err({ code: 'SYNC_ERROR', message: error.message, cause: error });
    return ok(undefined);
  }

  private async fetchTableDelta<TRow>(
    table: string,
    userId: string,
    tableCursor: TableSyncCursor | undefined,
    fallbackSince: string,
  ): Promise<Result<TRow[]>> {
    let query = this.client
      .from(table)
      .select('*')
      .eq('user_id', userId)
      .order('updated_at', { ascending: true })
      .order('id', { ascending: true })
      .limit(DELTA_PAGE_SIZE);

    if (tableCursor) {
      const ts = quotePostgrestValue(tableCursor.updatedAt);
      const id = quotePostgrestValue(tableCursor.id);
      query = query.or(`updated_at.gt.${ts},and(updated_at.eq.${ts},id.gt.${id})`);
    } else {
      query = query.gt('updated_at', fallbackSince);
    }

    const { data, error } = await query;
    if (error) return err({ code: 'SYNC_ERROR', message: error.message, cause: error });
    return ok((data ?? []) as TRow[]);
  }

  async pullDelta(cursor?: string, cursors?: SyncCursors): Promise<Result<DeltaSyncPayload>> {
    const userId = await this.getCurrentUserId();
    if (!userId) return err({ code: 'SYNC_ERROR', message: 'Not signed in.' });

    const fallbackSince = cursors ? EPOCH_ISO : (cursor ?? EPOCH_ISO);
    const [txRes, recRes, setRes] = await Promise.all([
      this.fetchTableDelta<TransactionRow>(
        'transactions',
        userId,
        cursors?.transactions,
        fallbackSince,
      ),
      this.fetchTableDelta<RecurringRow>(
        'recurring_rules',
        userId,
        cursors?.recurring,
        fallbackSince,
      ),
      this.client.from('user_settings').select('*').eq('user_id', userId).maybeSingle(),
    ]);

    if (!txRes.ok) return txRes;
    if (!recRes.ok) return recRes;
    if (setRes.error)
      return err({ code: 'SYNC_ERROR', message: setRes.error.message, cause: setRes.error });

    const txRows = txRes.value;
    const recRows = recRes.value;
    const settingsRow = setRes.data as SettingsRow | null;

    const lastTx = txRows[txRows.length - 1];
    const lastRec = recRows[recRows.length - 1];

    const nextCursors: SyncCursors = {
      transactions: lastTx
        ? { updatedAt: lastTx.updated_at, id: lastTx.id }
        : cursors?.transactions,
      recurring: lastRec ? { updatedAt: lastRec.updated_at, id: lastRec.id } : cursors?.recurring,
    };

    let nextCursor = fallbackSince;
    nextCursor = maxTimestamp(nextCursor, nextCursors.transactions?.updatedAt);
    nextCursor = maxTimestamp(nextCursor, nextCursors.recurring?.updatedAt);

    const transactions: Transaction[] = txRows.map((r) => ({
      id: r.id as EntityId,
      idempotencyKey: r.idempotency_key as IdempotencyKey,
      type: r.type,
      direction: r.direction ?? undefined,
      amountPaise: Number(r.amount_paise) as Paise,
      category: r.category,
      method: r.method,
      date: r.tx_date as IsoDate,
      note: r.note,
      recurringId: r.recurring_id ? (r.recurring_id as EntityId) : undefined,
      updatedAt: r.updated_at,
      deletedAt: r.deleted_at,
    }));

    const recurring: RecurringRule[] = recRows.map((r) => ({
      id: r.id as EntityId,
      idempotencyKey: r.idempotency_key as IdempotencyKey,
      name: r.name,
      amountPaise: Number(r.amount_paise) as Paise,
      frequency: r.frequency,
      nextDue: r.next_due as IsoDate,
      category: r.category,
      method: r.method,
      isAutopay: r.is_autopay,
      isSavings: r.is_savings,
      isActive: r.is_active,
      lastPaidYm: r.last_paid_ym ? (r.last_paid_ym as YearMonth) : undefined,
      lastPaidDate: r.last_paid_date ? (r.last_paid_date as IsoDate) : undefined,
      updatedAt: r.updated_at,
      deletedAt: r.deleted_at,
    }));

    const settings: UserSettings | null = settingsRow
      ? {
          budgetPaise: Number(settingsRow.budget_paise) as Paise,
          theme: settingsRow.theme,
          showPaise: settingsRow.show_paise,
          lastPaymentMethod: settingsRow.last_payment_method,
          recentCategories: settingsRow.recent_categories,
          updatedAt: settingsRow.updated_at,
        }
      : null;

    const hasMoreTransactions = txRows.length === DELTA_PAGE_SIZE;
    const hasMoreRecurring = recRows.length === DELTA_PAGE_SIZE;
    const hasMore = hasMoreTransactions || hasMoreRecurring;
    return ok({
      transactions,
      recurring,
      settings,
      nextCursor,
      nextCursors,
      hasMore,
      hasMoreTransactions,
      hasMoreRecurring,
    });
  }
}
