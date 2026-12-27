"""Layer 1: Hexagonal port contracts (Protocol interfaces + boundary DTOs).

Imports from `ledger_services.domain` ONLY.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal, Protocol

from ledger_services.domain.types import RecurringRule, Result, Transaction, UserSettings

OutboxEntityKind = Literal["transaction", "recurring", "settings"]


@dataclass(frozen=True)
class OutboxItem:
    id: str
    kind: OutboxEntityKind
    entity_id: str
    queued_at: str


@dataclass(frozen=True)
class TableSyncCursor:
    updated_at: str
    id: str


@dataclass(frozen=True)
class SyncCursors:
    transactions: TableSyncCursor | None = None
    recurring: TableSyncCursor | None = None


@dataclass(frozen=True)
class LocalSnapshot:
    owner_id: str | None
    transactions: tuple[Transaction, ...]
    recurring: tuple[RecurringRule, ...]
    settings: UserSettings
    outbox: tuple[OutboxItem, ...] = ()
    last_sync_cursor: str | None = None
    sync_cursors: SyncCursors | None = None


@dataclass(frozen=True)
class DeltaSyncPayload:
    transactions: tuple[Transaction, ...]
    recurring: tuple[RecurringRule, ...]
    settings: UserSettings | None
    next_cursor: str
    has_more: bool
    next_cursors: SyncCursors | None = None
    has_more_transactions: bool = False
    has_more_recurring: bool = False


class StoragePort(Protocol):
    def load(self, owner_id: str | None = None) -> Result[LocalSnapshot | None]: ...

    def save(self, snapshot: LocalSnapshot) -> Result[None]: ...

    def clear(self, owner_id: str | None = None) -> Result[None]: ...


class SyncPort(Protocol):
    def get_current_user_id(self) -> str | None: ...

    def push_transactions(self, items: tuple[Transaction, ...]) -> Result[None]: ...

    def push_recurring(self, items: tuple[RecurringRule, ...]) -> Result[None]: ...

    def push_settings(self, settings: UserSettings) -> Result[None]: ...

    def pull_delta(
        self,
        cursor: str | None = None,
        cursors: SyncCursors | None = None,
    ) -> Result[DeltaSyncPayload]: ...


class ScannerPort(Protocol):
    def extract_pdf_text(self, file_bytes: bytes) -> Result[str]: ...

    def extract_image_text(self, image_bytes: bytes) -> Result[str]: ...
