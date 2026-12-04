import { logger } from '../lib/logger';
/** IndexedDB access for the one-time browser migration. Normal storage uses the local service. */
import type { CozyAssetProvenance, CozyAssetRecord } from '../domain/integrations/cozyAssets';
import { mergeWorkspaceSnapshot } from '../domain/storage/workspaceMerge';
import { Workspace, TrashItem } from '../types';

const DB_NAME = 'VPA_DB_V2';
const DB_VERSION = 6;
const WORKSPACE_STORE = 'workspaces';
const TRASH_STORE = 'trash';
const COZY_ASSET_STORE = 'cozyAssets';
const WORKSPACE_CHANNEL = 'vpa-workspace-writes';

let dbPromise: Promise<IDBDatabase> | null = null;

const _openDB = (): Promise<IDBDatabase> => {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event) => {
      const db = (event.target as IDBOpenDBRequest).result;
      if (!db.objectStoreNames.contains(WORKSPACE_STORE)) {
        db.createObjectStore(WORKSPACE_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(TRASH_STORE)) {
        db.createObjectStore(TRASH_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(COZY_ASSET_STORE)) {
        db.createObjectStore(COZY_ASSET_STORE, { keyPath: 'sha256' });
      }
    };

    request.onblocked = () => {
      logger.warn('[Storage] DB blocked. Close other tabs.');
    };

    request.onsuccess = (event) => {
      const db = (event.target as IDBOpenDBRequest).result;

      db.onversionchange = () => {
        db.close();
        dbPromise = null;
        logger.warn('[Storage] Version change detected, reloading...');
        window.location.reload();
      };

      // Handle generic errors
      db.onerror = (e) => {
        logger.error('[Storage] Generic DB Error:', e);
      };

      resolve(db);
    };

    request.onerror = (event) => {
      dbPromise = null;
      logger.error('[Storage] Open Error:', (event.target as IDBOpenDBRequest).error);
      reject((event.target as IDBOpenDBRequest).error);
    };
  });

  return dbPromise;
};

export const getDB = _openDB;

// Helper para reintentar operaciones si la conexión está cerrada/corrupta
async function performTransaction<T>(
  storeName: string,
  mode: IDBTransactionMode,
  callback: (store: IDBObjectStore) => IDBRequest<any> | void,
  signal?: AbortSignal,
): Promise<T> {
  const runOp = async () => {
    signal?.throwIfAborted();
    const db = await getDB();
    signal?.throwIfAborted();
    return new Promise<T>((resolve, reject) => {
      let transaction: IDBTransaction | undefined;
      const cancel = () => {
        try {
          transaction?.abort();
        } catch {
          /* Already settled. */
        }
      };
      const cleanup = () => signal?.removeEventListener('abort', cancel);
      try {
        transaction = db.transaction(storeName, mode);
        const store = transaction.objectStore(storeName);
        transaction.oncomplete = () => {
          cleanup();
          resolve(request ? (request as IDBRequest).result : undefined);
        };
        transaction.onerror = () => {
          cleanup();
          reject(transaction?.error ?? new Error('No se pudo guardar en la base local.'));
        };
        transaction.onabort = () => {
          cleanup();
          reject(
            signal?.aborted
              ? signal.reason
              : (transaction?.error ?? new Error('La operación local fue cancelada.')),
          );
        };
        signal?.addEventListener('abort', cancel, { once: true });
        const request = callback(store);
      } catch (e) {
        cleanup();
        cancel();
        reject(e);
      }
    });
  };

  try {
    return await runOp();
  } catch (e: any) {
    // Si el error sugiere conexión cerrada, reseteamos y reintentamos UNA vez
    if (
      e &&
      (e.name === 'InvalidStateError' || e.name === 'ClosureError' || e.message?.includes('closed'))
    ) {
      logger.warn('[Storage] DB connection lost. Retrying...', e);
      dbPromise = null;
      return await runOp();
    }
    throw e;
  }
}

export const saveWorkspaceToDB = async (
  workspace: Workspace,
  isDirty: boolean = false,
  silent: boolean = false,
  signal?: AbortSignal,
): Promise<void> => {
  const now = Date.now();

  const finalWorkspace: Workspace = structuredClone(workspace);
  finalWorkspace.updatedAt = workspace.updatedAt || now;
  finalWorkspace.isDirty = isDirty;
  finalWorkspace.createdAt = workspace.createdAt || now;
  finalWorkspace.version = (workspace.version || 0) + 1;

  await performTransaction(
    WORKSPACE_STORE,
    'readwrite',
    (store) => {
      const read = store.get(finalWorkspace.id);
      read.onsuccess = () => {
        const stored = read.result as Workspace | undefined;
        const merged = stored
          ? mergeWorkspaceSnapshot(structuredClone(stored), finalWorkspace)
          : finalWorkspace;
        merged.version = finalWorkspace.version;
        store.put(merged);
      };
      return read;
    },
    signal,
  );
  publishWorkspaceWrite(workspace.id);

  if (!silent) {
    window.dispatchEvent(
      new CustomEvent('vpa-storage-update', {
        detail: {
          type: 'WRITE',
          id: workspace.id,
          source: isDirty ? 'user' : 'draft',
        },
      }),
    );
  }
};

export const saveWorkspacesBatch = async (
  workspaces: Workspace[],
  forceIsDirty: boolean = false,
  silent: boolean = false,
): Promise<void> => {
  if (workspaces.length === 0) return;
  const now = Date.now();

  const db = await getDB(); // Usamos directo para batch manual
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(WORKSPACE_STORE, 'readwrite');
    const store = transaction.objectStore(WORKSPACE_STORE);

    workspaces.forEach((ws) => {
      const finalWs = structuredClone(ws);
      if (!finalWs.createdAt) finalWs.createdAt = now;
      if (forceIsDirty) finalWs.isDirty = true;
      // Si es batch refresh de URLs, no tocamos updatedAt para no disparar conflicto de sync
      // A menos que sea dirty
      store.put(finalWs);
    });

    transaction.oncomplete = () => {
      if (!silent) {
        window.dispatchEvent(
          new CustomEvent('vpa-storage-update', {
            detail: { type: 'BATCH_WRITE', count: workspaces.length, source: 'sync' },
          }),
        );
      }
      resolve();
    };

    transaction.onerror = () =>
      reject(transaction.error ?? new Error('No se pudo guardar el lote local.'));
    transaction.onabort = () =>
      reject(transaction.error ?? new Error('El lote local fue cancelado.'));
  });
};

export const getWorkspacesFromDB = async (): Promise<Workspace[]> => {
  const workspaces = await performTransaction<Workspace[]>(WORKSPACE_STORE, 'readonly', (store) =>
    store.getAll(),
  );
  const activeWorkspaces = (workspaces || []).filter((w) => !w.isDeleted);
  return activeWorkspaces.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
};

export const permanentlyRemoveWorkspaceFromDB = async (id: string): Promise<void> => {
  await performTransaction(WORKSPACE_STORE, 'readwrite', (store) => store.delete(id));
};

export const saveToTrash = async (item: TrashItem): Promise<void> => {
  await performTransaction(TRASH_STORE, 'readwrite', (store) => store.put(item));
};

export const getTrashItemsFromDB = async (): Promise<TrashItem[]> => {
  return (
    (await performTransaction<TrashItem[]>(TRASH_STORE, 'readonly', (store) => store.getAll())) ||
    []
  );
};

export const deleteFromTrash = async (id: string): Promise<void> => {
  await performTransaction(TRASH_STORE, 'readwrite', (store) => store.delete(id));
};

export const clearTrashStore = async (): Promise<void> => {
  await performTransaction(TRASH_STORE, 'readwrite', (store) => store.clear());
};

export const listCozyAssetIndex = async (): Promise<
  readonly { sha256: string; byteLength: number }[]
> => {
  const records = await performTransaction<CozyAssetRecord[]>(
    COZY_ASSET_STORE,
    'readonly',
    (store) => store.getAll(),
  );
  return (records ?? []).map((record) => ({
    sha256: record.sha256,
    byteLength: record.byteLength,
  }));
};

export const readCozyAsset = async (sha256: string): Promise<CozyAssetRecord | null> => {
  const record = await performTransaction<CozyAssetRecord | undefined>(
    COZY_ASSET_STORE,
    'readonly',
    (store) => store.get(sha256),
  );
  return record ?? null;
};

/** One stored copy per digest. A repeat keeps the first provenance and bytes. */
export const saveCozyAsset = async (record: CozyAssetRecord): Promise<CozyAssetProvenance> => {
  const existing = await readCozyAsset(record.sha256);
  if (existing) return existing.provenance;
  await performTransaction(COZY_ASSET_STORE, 'readwrite', (store) =>
    store.put({
      sha256: record.sha256,
      byteLength: record.byteLength,
      mimeType: record.mimeType,
      bytes: record.bytes,
      provenance: record.provenance,
    }),
  );
  return record.provenance;
};

function publishWorkspaceWrite(id: string) {
  if (typeof BroadcastChannel === 'undefined') return;
  const channel = new BroadcastChannel(WORKSPACE_CHANNEL);
  channel.postMessage({ id, source: 'sync' });
  channel.close();
}

export const exportDatabase = async (): Promise<string> => {
  const workspaces = await getWorkspacesFromDB();
  const trash = await getTrashItemsFromDB();
  return JSON.stringify({ workspaces, trash });
};

export interface LegacyMigrationSource {
  workspaces: unknown[];
  trash: unknown[];
  cozyAssets: CozyAssetRecord[];
}

/** Read-only snapshot. Failure leaves IndexedDB unchanged because nothing is written. */
export async function readLegacyMigrationSource(): Promise<LegacyMigrationSource> {
  if (typeof indexedDB === 'undefined') return { workspaces: [], trash: [], cozyAssets: [] };
  const db = await getDB();
  return await new Promise((resolve, reject) => {
    const transaction = db.transaction(
      [WORKSPACE_STORE, TRASH_STORE, COZY_ASSET_STORE],
      'readonly',
    );
    const workspacesRequest = transaction.objectStore(WORKSPACE_STORE).getAll();
    const trashRequest = transaction.objectStore(TRASH_STORE).getAll();
    const assetsRequest = transaction.objectStore(COZY_ASSET_STORE).getAll();
    transaction.oncomplete = () =>
      resolve({
        workspaces: workspacesRequest.result ?? [],
        trash: trashRequest.result ?? [],
        cozyAssets: (assetsRequest.result ?? []) as CozyAssetRecord[],
      });
    transaction.onerror = () =>
      reject(transaction.error ?? new Error('No se pudo leer la biblioteca del navegador.'));
    transaction.onabort = () =>
      reject(transaction.error ?? new Error('No se pudo leer la biblioteca del navegador.'));
  });
}

export const importDatabase = async (json: string): Promise<void> => {
  let data: { workspaces?: unknown[]; trash?: unknown[] };
  try {
    const parsed: unknown = JSON.parse(json);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new Error();
    data = parsed;
    if (
      (!Array.isArray(data.workspaces) && !Array.isArray(data.trash)) ||
      (data.workspaces !== undefined && !Array.isArray(data.workspaces)) ||
      (data.trash !== undefined && !Array.isArray(data.trash))
    )
      throw new Error();
    for (const items of [data.workspaces ?? [], data.trash ?? []]) {
      const ids = new Set<string>();
      for (const item of items) {
        if (
          typeof item !== 'object' ||
          item === null ||
          Array.isArray(item) ||
          !('id' in item) ||
          typeof item.id !== 'string' ||
          !item.id ||
          ids.has(item.id)
        )
          throw new Error();
        ids.add(item.id);
      }
    }
  } catch {
    throw new Error('Formato de backup inválido.');
  }
  const db = await getDB();
  // Both stores commit together. A quota failure or abort must not report success
  // or leave half of a backup imported.
  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction([WORKSPACE_STORE, TRASH_STORE], 'readwrite');
    transaction.oncomplete = () => resolve();
    transaction.onerror = () =>
      reject(transaction.error ?? new Error('No se pudo importar el backup.'));
    transaction.onabort = () =>
      reject(transaction.error ?? new Error('La importación del backup fue cancelada.'));
    try {
      for (const workspace of data.workspaces ?? [])
        transaction.objectStore(WORKSPACE_STORE).put(workspace);
      for (const item of data.trash ?? []) transaction.objectStore(TRASH_STORE).put(item);
    } catch (error) {
      transaction.abort();
      reject(error);
    }
  });
  window.dispatchEvent(
    new CustomEvent('vpa-storage-update', {
      detail: { type: 'BATCH_WRITE', source: 'import' },
    }),
  );
};
