import type { RecurringRule, Result, Transaction, UserSettings } from '@core/types';

export type OutboxEntityKind = 'transaction' | 'recurring' | 'settings';

export interface OutboxItem {
  readonly id: string;
  readonly kind: OutboxEntityKind;
  readonly entityId: string;
  readonly queuedAt: string;
}

export interface TableSyncCursor {
  readonly updatedAt: string;
  readonly id: string;
}

export interface SyncCursors {
  readonly transactions?: TableSyncCursor;
  readonly recurring?: TableSyncCursor;
}

export interface LocalSnapshot {
  readonly ownerId: string | null;
  readonly transactions: readonly Transaction[];
  readonly recurring: readonly RecurringRule[];
  readonly settings: UserSettings;
  readonly outbox: readonly OutboxItem[];
  readonly lastSyncCursor?: string;
  readonly syncCursors?: SyncCursors;
}

export interface DeltaSyncPayload {
  readonly transactions: readonly Transaction[];
  readonly recurring: readonly RecurringRule[];
  readonly settings: UserSettings | null;
  readonly nextCursor: string;
  readonly nextCursors?: SyncCursors;
  readonly hasMore: boolean;
  readonly hasMoreTransactions?: boolean;
  readonly hasMoreRecurring?: boolean;
}

export interface StoragePort {
  load(ownerId?: string | null): Promise<Result<LocalSnapshot | null>>;
  save(snapshot: LocalSnapshot): Promise<Result<void>>;
  clear(ownerId?: string | null): Promise<Result<void>>;
}

export interface SyncPort {
  signInWithGoogle(redirectUrl: string): Promise<Result<void>>;
  signOut(): Promise<Result<void>>;
  getCurrentUserId(): Promise<string | null>;
  pushTransactions(items: readonly Transaction[]): Promise<Result<void>>;
  pushRecurring(items: readonly RecurringRule[]): Promise<Result<void>>;
  pushSettings(settings: UserSettings): Promise<Result<void>>;
  pullDelta(cursor?: string, cursors?: SyncCursors): Promise<Result<DeltaSyncPayload>>;
  onAuthStateChange?(callback: (userId: string | null) => void): () => void;
}

export interface SpeechPort {
  isSupported(): boolean;
  startListening(
    locale: string,
    onText: (text: string, isFinal: boolean) => void,
    onEnd: () => void,
  ): Promise<Result<void>>;
  stopListening(): void;
}

export interface ScannerPort {
  extractPdfText(file: ArrayBuffer): Promise<Result<string>>;
  extractImageText(imageData: Blob | Uint8Array): Promise<Result<string>>;
}
