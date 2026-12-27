import { err, ok } from '@core/types';
import type { Result } from '@core/types';
import type { LocalSnapshot, StoragePort } from '@ports/index';

const DB_NAME = 'LedgerAppDB';
const DB_VERSION = 1;
const STORE_NAME = 'kv';
const SNAPSHOT_KEY = 'snapshot_v1';

function snapshotKey(ownerId: string | null): string {
  return ownerId === null ? SNAPSHOT_KEY : `${SNAPSHOT_KEY}:user:${ownerId}`;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Unable to open device storage.'));
  });
}

export class IndexedDbStorageAdapter implements StoragePort {
  async load(ownerId: string | null = null): Promise<Result<LocalSnapshot | null>> {
    try {
      const db = await openDb();
      const value = await new Promise<LocalSnapshot | null>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(snapshotKey(ownerId));
        req.onsuccess = () => {
          const stored = req.result as LocalSnapshot | undefined;
          resolve(stored ? { ...stored, ownerId: stored.ownerId ?? null } : null);
        };
        req.onerror = () => reject(req.error ?? new Error('Read failed.'));
      });
      return ok(value);
    } catch (cause) {
      return err({
        code: 'STORAGE_ERROR',
        message: 'Could not read saved data from this device.',
        cause,
      });
    }
  }

  async save(snapshot: LocalSnapshot): Promise<Result<void>> {
    try {
      const db = await openDb();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(snapshot, snapshotKey(snapshot.ownerId));
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error('Write failed.'));
      });
      return ok(undefined);
    } catch (cause) {
      return err({ code: 'STORAGE_ERROR', message: 'Could not save data on this device.', cause });
    }
  }

  async clear(ownerId?: string | null): Promise<Result<void>> {
    try {
      const db = await openDb();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        if (ownerId !== undefined) {
          store.delete(snapshotKey(ownerId));
        } else {
          store.clear();
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error('Clear failed.'));
      });
      return ok(undefined);
    } catch (cause) {
      return err({ code: 'STORAGE_ERROR', message: 'Could not clear data on this device.', cause });
    }
  }
}
