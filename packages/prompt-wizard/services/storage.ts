import type { CozyAssetProvenance, CozyAssetRecord } from '../domain/integrations/cozyAssets';
import type { TrashItem, Workspace } from '../types';
import { hasVisualConnection, visualJson } from './visualAnalysisClient';

export const MAX_LIBRARY_BACKUP_BYTES = 384 * 1024 * 1024;
const WORKSPACE_CHANNEL = 'vpa-workspace-writes';

let resolveReady: (() => void) | undefined;
let readyPromise: Promise<void> | undefined;
let seenRevision: number | null = null;

function libraryReady(): Promise<void> {
  readyPromise ??= new Promise<void>((resolve) => {
    resolveReady = resolve;
  });
  return readyPromise;
}

/** Releases workspace loading after pairing and the migration decision. */
export function markLibraryReady(): void {
  void libraryReady();
  resolveReady?.();
  resolveReady = undefined;
}

export function whenLibraryReady(): Promise<void> {
  return libraryReady();
}

export function noteRevision(revision: number): void {
  if (Number.isInteger(revision) && revision >= 0) seenRevision = revision;
}

/** IndexedDB is migration-only. Normal callers use the local service. */
export const getDB = async (): Promise<never> => {
  throw new Error('IndexedDB ya no es la biblioteca activa. La migración usa el módulo legado.');
};

export async function callLibrary<T>(
  operation: string,
  input: unknown = {},
  signal?: AbortSignal,
): Promise<T> {
  const body = await visualJson(
    '/v1/library',
    { operation, input },
    signal,
    MAX_LIBRARY_BACKUP_BYTES,
  );
  if (
    body.schemaVersion !== 1 ||
    typeof body.revision !== 'number' ||
    !Number.isInteger(body.revision)
  ) {
    throw new Error('La biblioteca local devolvió una respuesta inválida.');
  }
  return body.result as T;
}

export function watchLibraryRevision(): () => void {
  let stopped = false;
  const timer = setInterval(() => {
    if (stopped || !hasVisualConnection()) return;
    void visualJson('/v1/library/revision', undefined, undefined, 65_536)
      .then((body) => {
        if (stopped || body.schemaVersion !== 1 || typeof body.revision !== 'number') return;
        if (seenRevision === null) {
          seenRevision = body.revision;
          window.dispatchEvent(
            new CustomEvent('vpa-storage-update', { detail: { type: 'WRITE', source: 'sync' } }),
          );
          return;
        }
        if (body.revision === seenRevision) return;
        seenRevision = body.revision;
        window.dispatchEvent(
          new CustomEvent('vpa-storage-update', { detail: { type: 'WRITE', source: 'sync' } }),
        );
      })
      .catch(() => undefined);
  }, 2_000);
  return () => {
    stopped = true;
    clearInterval(timer);
  };
}

function publishWorkspaceWrite(id: string) {
  if (typeof BroadcastChannel === 'undefined') return;
  const channel = new BroadcastChannel(WORKSPACE_CHANNEL);
  channel.postMessage({ id, source: 'sync' });
  channel.close();
}

export const saveWorkspaceToDB = async (
  workspace: Workspace,
  isDirty = false,
  silent = false,
  signal?: AbortSignal,
): Promise<Workspace> => {
  await whenLibraryReady();
  signal?.throwIfAborted();
  const now = Date.now();
  const finalWorkspace = structuredClone(workspace);
  finalWorkspace.updatedAt = workspace.updatedAt || now;
  finalWorkspace.isDirty = isDirty;
  finalWorkspace.createdAt = workspace.createdAt || now;
  const saved = await callLibrary<Workspace>('workspace.save', finalWorkspace, signal);
  signal?.throwIfAborted();
  publishWorkspaceWrite(workspace.id);
  if (!silent && typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('vpa-storage-update', {
        detail: { type: 'WRITE', id: workspace.id, source: isDirty ? 'user' : 'draft' },
      }),
    );
  }
  return saved;
};

export const saveWorkspacesBatch = async (
  workspaces: Workspace[],
  forceIsDirty = false,
  silent = false,
): Promise<void> => {
  if (workspaces.length === 0) return;
  await whenLibraryReady();
  for (const workspace of workspaces) {
    const finalWorkspace = structuredClone(workspace);
    if (forceIsDirty) finalWorkspace.isDirty = true;
    await callLibrary('workspace.save', finalWorkspace);
  }
  if (!silent && typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('vpa-storage-update', {
        detail: { type: 'BATCH_WRITE', count: workspaces.length, source: 'sync' },
      }),
    );
  }
};

export const getWorkspacesFromDB = async (): Promise<Workspace[]> => {
  await whenLibraryReady();
  const workspaces = await callLibrary<Workspace[]>('workspace.list');
  return (workspaces ?? [])
    .filter((workspace) => workspace && !workspace.isDeleted)
    .sort((left, right) => (right.updatedAt || 0) - (left.updatedAt || 0));
};

export const permanentlyRemoveWorkspaceFromDB = async (id: string): Promise<void> => {
  await whenLibraryReady();
  await callLibrary('workspace.delete', { id });
};

export const saveToTrash = async (item: TrashItem): Promise<void> => {
  await whenLibraryReady();
  await callLibrary('trash.save', item);
};

export const getTrashItemsFromDB = async (): Promise<TrashItem[]> => {
  await whenLibraryReady();
  return (await callLibrary<TrashItem[]>('trash.list')) ?? [];
};

export const deleteFromTrash = async (id: string): Promise<void> => {
  await whenLibraryReady();
  await callLibrary('trash.delete', { id });
};

export const clearTrashStore = async (): Promise<void> => {
  await whenLibraryReady();
  await callLibrary('trash.clear', {});
};

export const listCozyAssetIndex = async (): Promise<
  readonly { sha256: string; byteLength: number }[]
> => {
  await whenLibraryReady();
  return await callLibrary<{ sha256: string; byteLength: number }[]>('cozy.list');
};

export const readCozyAsset = async (sha256: string): Promise<CozyAssetRecord | null> => {
  await whenLibraryReady();
  try {
    const asset = await callLibrary<{
      sha256: string;
      byteLength: number;
      mimeType: string;
      bytesBase64: string;
      provenance: CozyAssetProvenance;
    }>('cozy.read', { sha256 });
    return {
      sha256: asset.sha256,
      byteLength: asset.byteLength,
      mimeType: asset.mimeType,
      bytes: base64ToBytes(asset.bytesBase64),
      provenance: asset.provenance,
    };
  } catch (error) {
    if (error instanceof Error && error.message.includes('No se encontró')) return null;
    throw error;
  }
};

export const saveCozyAsset = async (record: CozyAssetRecord): Promise<CozyAssetProvenance> => {
  await whenLibraryReady();
  return callLibrary<CozyAssetProvenance>('cozy.save', legacyAssetPayload(record));
};

export const readLibrarySettings = async (): Promise<Record<string, unknown> | null> => {
  return callLibrary<Record<string, unknown> | null>('settings.read');
};

export const saveLibrarySettings = async (settings: unknown): Promise<Record<string, unknown>> => {
  return callLibrary<Record<string, unknown>>('settings.save', settings);
};

export const exportDatabase = async (): Promise<string> => {
  await whenLibraryReady();
  return JSON.stringify(await callLibrary('backup.export'));
};

export const importDatabase = async (json: string): Promise<void> => {
  await whenLibraryReady();
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    throw new Error('Formato de backup inválido.');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
    throw new Error('Formato de backup inválido.');
  await callLibrary('backup.import', parsed);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('vpa-storage-update', { detail: { type: 'BATCH_WRITE', source: 'import' } }),
    );
  }
};

function byId(left: unknown, right: unknown): number {
  const leftId = left && typeof left === 'object' && 'id' in left ? String(left.id) : '';
  const rightId = right && typeof right === 'object' && 'id' in right ? String(right.id) : '';
  return leftId < rightId ? -1 : leftId > rightId ? 1 : 0;
}

function sortValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortValue);
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    return Object.fromEntries(
      Object.keys(record)
        .sort()
        .map((key) => [key, sortValue(record[key])]),
    );
  }
  return value;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk));
  }
  return btoa(binary);
}

function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

function asBytes(value: unknown): Uint8Array {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  throw new Error('La copia de Cozy del navegador no tiene bytes válidos.');
}

export function legacyAssetPayload(record: CozyAssetRecord): {
  sha256: string;
  byteLength: number;
  mimeType: string;
  bytesBase64: string;
  provenance: CozyAssetProvenance;
} {
  return {
    sha256: record.sha256,
    byteLength: record.byteLength,
    mimeType: record.mimeType,
    bytesBase64: bytesToBase64(asBytes(record.bytes)),
    provenance: record.provenance,
  };
}

/** Stable id for one browser snapshot. The same source does not migrate twice. */
export async function browserMigrationId(source: {
  workspaces: unknown[];
  trash: unknown[];
  cozyAssets: CozyAssetRecord[];
}): Promise<string> {
  const payload = {
    workspaces: [...source.workspaces].sort(byId).map(sortValue),
    trash: [...source.trash].sort(byId).map(sortValue),
    cozyAssets: source.cozyAssets
      .map((asset) => sortValue(legacyAssetPayload(asset)))
      .sort((left, right) =>
        String((left as { sha256?: string }).sha256).localeCompare(
          String((right as { sha256?: string }).sha256),
        ),
      ),
  };
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(JSON.stringify(payload)),
  );
  const hex = [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
  return `browser-${hex}`;
}
