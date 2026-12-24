export type Paise = number & { readonly __brand: 'Paise' };
export type IsoDate = string & { readonly __brand: 'IsoDate' };
export type YearMonth = string & { readonly __brand: 'YearMonth' };
export type EntityId = string & { readonly __brand: 'EntityId' };
export type IdempotencyKey = string & { readonly __brand: 'IdempotencyKey' };

export type TransactionType = 'expense' | 'income' | 'savings' | 'transfer';
export type TransferDirection = 'in' | 'out';
export type RecurrenceFrequency = 'daily' | 'weekly' | 'monthly' | 'quarterly' | 'yearly';
export type ThemePreference = 'system' | 'light' | 'dark';

export type PaymentMethod =
  'UPI' | 'Credit Card' | 'Debit Card' | 'Cash' | 'NetBanking' | 'Auto-Debit';

export type CategoryIcon =
  | 'home'
  | 'utensils'
  | 'car'
  | 'repeat'
  | 'bag'
  | 'heart'
  | 'landmark'
  | 'users'
  | 'compass'
  | 'trending'
  | 'layers'
  | 'arrowDown'
  | 'piggy';

export interface CategoryGroup {
  readonly id: string;
  readonly name: string;
  readonly type: Exclude<TransactionType, 'transfer'>;
  readonly icon: CategoryIcon;
  readonly subs: readonly string[];
}

export interface CategoryMeta {
  readonly groupId: string;
  readonly groupName: string;
  readonly icon: CategoryIcon;
  readonly type: Exclude<TransactionType, 'transfer'>;
}

export interface TransactionDraft {
  readonly type: TransactionType;
  readonly direction?: TransferDirection;
  readonly amountPaise: Paise;
  readonly category: string;
  readonly method: PaymentMethod;
  readonly date: IsoDate;
  readonly note: string;
  readonly recurringId?: EntityId;
}

export interface Transaction extends TransactionDraft {
  readonly id: EntityId;
  readonly idempotencyKey: IdempotencyKey;
  readonly createdAt?: string;
  readonly updatedAt: string;
  readonly deletedAt?: string | null;
}

export interface RecurringRule {
  readonly id: EntityId;
  readonly idempotencyKey: IdempotencyKey;
  readonly name: string;
  readonly amountPaise: Paise;
  readonly frequency: RecurrenceFrequency;
  readonly nextDue: IsoDate;
  readonly category: string;
  readonly method: PaymentMethod;
  readonly isAutopay: boolean;
  readonly isSavings: boolean;
  readonly isActive: boolean;
  readonly lastPaidYm?: YearMonth;
  readonly lastPaidDate?: IsoDate;
  readonly updatedAt: string;
  readonly deletedAt?: string | null;
}

export interface UserSettings {
  readonly budgetPaise: Paise;
  readonly theme: ThemePreference;
  readonly showPaise: boolean;
  readonly lastPaymentMethod: PaymentMethod;
  readonly recentCategories: readonly string[];
  readonly updatedAt: string;
}

export interface AppError {
  readonly code: 'VALIDATION_ERROR' | 'NOT_FOUND' | 'STORAGE_ERROR' | 'SYNC_ERROR' | 'PARSE_ERROR';
  readonly message: string;
  readonly cause?: unknown;
}

export type Result<T, E = AppError> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: E };

export const ok = <T>(value: T): Result<T, never> => ({ ok: true, value });
export const err = <E>(error: E): Result<never, E> => ({ ok: false, error });
