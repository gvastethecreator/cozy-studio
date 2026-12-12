const DB_NAME = 'AIImageStudioDB';
const DB_VERSION = 1;
const STORE_NAME = 'keyval';

let dbPromise: Promise<IDBDatabase> | null = null;

function getDB(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      if (typeof window === 'undefined' || !window.indexedDB) {
        return reject('IndexedDB is not supported');
      }

      const request = indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = () => {
        request.result.createObjectStore(STORE_NAME);
      };

      request.onsuccess = () => {
        resolve(request.result);
      };

      request.onerror = () => {
        reject(request.error);
        dbPromise = null; // Reset promise on error
      };
    });
  }
  return dbPromise;
}

export async function get<T>(key: IDBValidKey): Promise<T | undefined> {
  const db = await getDB();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, 'readonly');
    const store = transaction.objectStore(STORE_NAME);
    const request = store.get(key);
    transaction.onabort = () => reject(transaction.error ?? new Error('IndexedDB read aborted.'));
    transaction.oncomplete = () => {
      resolve(request.result as T | undefined);
    };
    request.onerror = () => {
      reject(request.error);
    };
  });
}

export async function set(key: IDBValidKey, value: any): Promise<void> {
  const db = await getDB();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, 'readwrite');
    const store = transaction.objectStore(STORE_NAME);
    const request = store.put(value, key);
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error ?? new Error('IndexedDB write aborted.'));
    transaction.onerror = () => reject(transaction.error);
    request.onerror = () => {
      reject(request.error);
    };
  });
}

/** Allocate identities in one read-write transaction across all tabs of this profile. */
export async function nextDraftRevision(hasInputs: boolean) {
  const db = await getDB();
  return new Promise<{ profile: string; revision: number } | null>((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, 'readwrite');
    const store = transaction.objectStore(STORE_NAME);
    const key = 'generation-draft-revision';
    const request = store.get(key);
    let next: { profile: string; revision: number } | null = null;
    request.onsuccess = () => {
      if (!request.result && !hasInputs) return;
      const current = request.result ?? { profile: crypto.randomUUID(), revision: 0 };
      next = { profile: current.profile, revision: current.revision + 1 };
      store.put(next, key);
    };
    transaction.oncomplete = () => resolve(next);
    transaction.onabort = () => reject(transaction.error ?? new Error('Draft revision aborted.'));
  });
}

export async function del(key: IDBValidKey): Promise<void> {
  const db = await getDB();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, 'readwrite');
    const store = transaction.objectStore(STORE_NAME);
    const request = store.delete(key);
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error ?? new Error('IndexedDB delete aborted.'));
    transaction.onerror = () => reject(transaction.error);
    request.onerror = () => {
      reject(request.error);
    };
  });
}

async function getAllKeys(): Promise<IDBValidKey[]> {
  const db = await getDB();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, 'readonly');
    const store = transaction.objectStore(STORE_NAME);
    const request = store.getAllKeys();
    request.onsuccess = () => {
      resolve(request.result);
    };
    request.onerror = () => {
      reject(request.error);
    };
  });
}

async function getAllEntries(): Promise<{ key: IDBValidKey; value: any }[]> {
  const keys = await getAllKeys();
  const entries = await Promise.all(keys.map(async (key) => ({ key, value: await get(key) })));
  return entries;
}

export async function clearAll(): Promise<void> {
  const db = await getDB();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, 'readwrite');
    const store = transaction.objectStore(STORE_NAME);
    const request = store.clear();
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error ?? new Error('IndexedDB clear aborted.'));
    transaction.onerror = () => reject(transaction.error);
    request.onerror = () => {
      reject(request.error);
    };
  });
}
