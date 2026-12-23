// Real offline cache: full track blobs live in IndexedDB, metadata in the same record.

const DB_NAME = 'lumi-cache';
const STORE = 'tracks';

export interface CacheMeta {
  key: string;
  size: number;
  savedAt: number;
  title: string;
  artist: string;
}

interface CacheRecord extends CacheMeta {
  blob: Blob;
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is not available in this environment.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'key' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Could not open the offline cache.'));
  }).catch((error) => {
    dbPromise = null;
    throw error;
  });
  return dbPromise;
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Cache transaction failed.'));
    tx.onabort = () => reject(tx.error || new Error('Cache transaction aborted.'));
  });
}

function reqResult<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Cache request failed.'));
  });
}

const metaOf = (rec: CacheRecord): CacheMeta => ({ key: rec.key, size: rec.size, savedAt: rec.savedAt, title: rec.title, artist: rec.artist });

export async function cacheGet(key: string): Promise<Blob | null> {
  try {
    const db = await openDb();
    const tx = db.transaction(STORE, 'readonly');
    const rec = await reqResult<CacheRecord | undefined>(tx.objectStore(STORE).get(key));
    return rec?.blob ?? null;
  } catch {
    return null;
  }
}

export async function cachePut(key: string, blob: Blob, meta: { title: string; artist: string }): Promise<CacheMeta> {
  const db = await openDb();
  const record: CacheRecord = { key, blob, size: blob.size, savedAt: Date.now(), title: meta.title, artist: meta.artist };
  const tx = db.transaction(STORE, 'readwrite');
  tx.objectStore(STORE).put(record);
  await txDone(tx);
  return metaOf(record);
}

export async function cacheDelete(key: string): Promise<void> {
  try {
    const db = await openDb();
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).delete(key);
    await txDone(tx);
  } catch {
    /* ignore */
  }
}

export async function cacheList(): Promise<CacheMeta[]> {
  try {
    const db = await openDb();
    const tx = db.transaction(STORE, 'readonly');
    const all = await reqResult<CacheRecord[]>(tx.objectStore(STORE).getAll());
    return all.map(metaOf).sort((a, b) => b.savedAt - a.savedAt);
  } catch {
    return [];
  }
}

export async function cacheClear(): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(STORE, 'readwrite');
  tx.objectStore(STORE).clear();
  await txDone(tx);
}

/** Removes the oldest downloads until the cache fits under `maxBytes`. */
export async function cacheEnforceCap(maxBytes: number): Promise<CacheMeta[]> {
  const list = await cacheList();
  let total = list.reduce((sum, item) => sum + item.size, 0);
  const newestFirst = [...list].sort((a, b) => b.savedAt - a.savedAt);
  for (const item of newestFirst) {
    if (total <= maxBytes) break;
    // Keep the most recent download even when it alone is bigger than the cap.
    if (item.savedAt === newestFirst[0].savedAt) continue;
    await cacheDelete(item.key);
    total -= item.size;
  }
  return cacheList();
}
