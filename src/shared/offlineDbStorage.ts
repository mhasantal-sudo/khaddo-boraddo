import type { AllocationDatabase, AllocationDbSnapshot } from '../types/allocation';

const IDB_NAME = 'khaddo_boraddo_offline_v1';
const IDB_VERSION = 1;
const STORE_NAME = 'kv';

const KEY_DB_RECORD = 'db_record_v1';
const KEY_SYNC_META = 'sync_meta_v1';
const KEY_SNAPSHOTS = 'snapshots_v1';

export interface DurableDbRecord {
  db: AllocationDatabase;
  revision: number;
  updatedAt: string;
}

export interface DurableSyncMeta {
  pendingPush: boolean;
  syncedRevision: number;
  updatedAt: string;
}

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openOfflineDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (dbPromise) return dbPromise;

  dbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, IDB_VERSION);
      req.onupgradeneeded = () => {
        try {
          const database = req.result;
          if (!database.objectStoreNames.contains(STORE_NAME)) {
            database.createObjectStore(STORE_NAME);
          }
        } catch {
          // ignore upgrade race
        }
      };
      req.onsuccess = () => {
        const database = req.result;
        database.onversionchange = () => {
          database.close();
          dbPromise = null;
        };
        resolve(database);
      };
      req.onerror = () => {
        dbPromise = null;
        resolve(null);
      };
      req.onblocked = () => {
        resolve(null);
      };
    } catch {
      dbPromise = null;
      resolve(null);
    }
  });

  return dbPromise;
}

async function idbGet<T>(key: string): Promise<T | null> {
  const database = await openOfflineDb();
  if (!database) return null;
  return new Promise<T | null>((resolve) => {
    try {
      const tx = database.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(key);
      req.onsuccess = () => resolve((req.result as T) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbSet<T>(key: string, value: T): Promise<boolean> {
  const database = await openOfflineDb();
  if (!database) return false;
  return new Promise<boolean>((resolve) => {
    try {
      const tx = database.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.put(value, key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
      req.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

export async function loadDurableDbRecord(): Promise<DurableDbRecord | null> {
  const raw = await idbGet<DurableDbRecord>(KEY_DB_RECORD);
  if (!raw || typeof raw !== 'object' || !raw.db || typeof raw.db !== 'object') {
    return null;
  }
  return {
    db: raw.db,
    revision: Number.isFinite(Number(raw.revision)) ? Math.max(0, Number(raw.revision)) : 0,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : '',
  };
}

export async function saveDurableDbRecord(
  db: AllocationDatabase,
  revision: number
): Promise<boolean> {
  return idbSet<DurableDbRecord>(KEY_DB_RECORD, {
    db,
    revision: Math.max(0, Math.floor(revision)),
    updatedAt: new Date().toISOString(),
  });
}

export async function loadDurableSyncMeta(): Promise<DurableSyncMeta | null> {
  const raw = await idbGet<DurableSyncMeta>(KEY_SYNC_META);
  if (!raw || typeof raw !== 'object') return null;
  return {
    pendingPush: Boolean(raw.pendingPush),
    syncedRevision: Number.isFinite(Number(raw.syncedRevision))
      ? Math.max(0, Number(raw.syncedRevision))
      : 0,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : '',
  };
}

export async function saveDurableSyncMeta(meta: {
  pendingPush: boolean;
  syncedRevision: number;
}): Promise<boolean> {
  return idbSet<DurableSyncMeta>(KEY_SYNC_META, {
    pendingPush: Boolean(meta.pendingPush),
    syncedRevision: Math.max(0, Math.floor(meta.syncedRevision)),
    updatedAt: new Date().toISOString(),
  });
}

export async function loadDurableSnapshots(): Promise<AllocationDbSnapshot[]> {
  const raw = await idbGet<AllocationDbSnapshot[]>(KEY_SNAPSHOTS);
  return Array.isArray(raw) ? raw.slice(0, 12) : [];
}

export async function saveDurableSnapshots(
  snapshots: AllocationDbSnapshot[]
): Promise<boolean> {
  return idbSet<AllocationDbSnapshot[]>(KEY_SNAPSHOTS, snapshots.slice(0, 12));
}
