import type { RecurringRule, Result, Transaction, UserSettings } from '@core/types';

export interface LocalSnapshot {
  readonly transactions: readonly Transaction[];
  readonly recurring: readonly RecurringRule[];
  readonly settings: UserSettings;
  readonly lastSyncCursor?: string;
}

export interface StoragePort {
  load(): Promise<Result<LocalSnapshot | null>>;
  save(snapshot: LocalSnapshot): Promise<Result<void>>;
  clear(): Promise<Result<void>>;
}

export interface SyncPort {
  getCurrentUserId(): Promise<string | null>;
  pushTransactions(items: readonly Transaction[]): Promise<Result<void>>;
  pushRecurring(items: readonly RecurringRule[]): Promise<Result<void>>;
  pushSettings(settings: UserSettings): Promise<Result<void>>;
}

export interface SpeechPort {
  isSupported(): boolean;
  startListening(locale: string, onText: (text: string, isFinal: boolean) => void, onEnd: () => void): Promise<Result<void>>;
  stopListening(): void;
}

export interface ScannerPort {
  extractPdfText(file: ArrayBuffer): Promise<Result<string>>;
  extractImageText(imageData: Blob | Uint8Array): Promise<Result<string>>;
}
