"""Domain types, value objects, entities, and Result<T, E> discriminated union."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Generic, Literal, NewType, TypeVar

Paise = NewType("Paise", int)
IsoDate = NewType("IsoDate", str)
YearMonth = NewType("YearMonth", str)
EntityId = NewType("EntityId", str)
IdempotencyKey = NewType("IdempotencyKey", str)

TransactionType = Literal["expense", "income", "savings", "transfer"]
NonTransferType = Literal["expense", "income", "savings"]
TransferDirection = Literal["in", "out"]
RecurrenceFrequency = Literal["daily", "weekly", "monthly", "quarterly", "yearly"]
ThemePreference = Literal["system", "light", "dark"]
PaymentMethod = Literal[
    "UPI",
    "Credit Card",
    "Debit Card",
    "Cash",
    "NetBanking",
    "Auto-Debit",
]
CategoryIcon = Literal[
    "home",
    "utensils",
    "car",
    "repeat",
    "bag",
    "heart",
    "landmark",
    "users",
    "compass",
    "trending",
    "layers",
    "arrowDown",
    "piggy",
]
AppErrorCode = Literal[
    "VALIDATION_ERROR",
    "NOT_FOUND",
    "STORAGE_ERROR",
    "SYNC_ERROR",
    "PARSE_ERROR",
]


@dataclass(frozen=True)
class CategoryGroup:
    id: str
    name: str
    type: NonTransferType
    icon: CategoryIcon
    subs: tuple[str, ...]


@dataclass(frozen=True)
class CategoryMeta:
    group_id: str
    group_name: str
    icon: CategoryIcon
    type: NonTransferType


@dataclass(frozen=True)
class TransactionDraft:
    type: TransactionType
    amount_paise: Paise
    category: str
    method: PaymentMethod
    date: IsoDate
    note: str
    direction: TransferDirection | None = None
    recurring_id: EntityId | None = None


@dataclass(frozen=True)
class Transaction:
    id: EntityId
    idempotency_key: IdempotencyKey
    type: TransactionType
    amount_paise: Paise
    category: str
    method: PaymentMethod
    date: IsoDate
    note: str
    updated_at: str
    direction: TransferDirection | None = None
    recurring_id: EntityId | None = None
    created_at: str | None = None
    deleted_at: str | None = None


@dataclass(frozen=True)
class RecurringRule:
    id: EntityId
    idempotency_key: IdempotencyKey
    name: str
    amount_paise: Paise
    frequency: RecurrenceFrequency
    next_due: IsoDate
    category: str
    method: PaymentMethod
    is_autopay: bool
    is_savings: bool
    is_active: bool
    updated_at: str
    last_paid_ym: YearMonth | None = None
    last_paid_date: IsoDate | None = None
    deleted_at: str | None = None


@dataclass(frozen=True)
class UserSettings:
    budget_paise: Paise
    theme: ThemePreference
    show_paise: bool
    last_payment_method: PaymentMethod
    recent_categories: tuple[str, ...]
    updated_at: str


@dataclass(frozen=True)
class AppError:
    code: AppErrorCode
    message: str
    cause: object | None = None


T = TypeVar("T")
E = TypeVar("E")


@dataclass(frozen=True)
class Ok(Generic[T]):
    value: T
    ok: Literal[True] = True


@dataclass(frozen=True)
class Err(Generic[E]):
    error: E
    ok: Literal[False] = False


Result = Ok[T] | Err[AppError]


def ok(value: T) -> Ok[T]:
    return Ok(value=value)


def err(error: E) -> Err[E]:
    return Err(error=error)
