import type { TrashItem, Workspace } from '../types';
import { t } from '../../../lib/i18n';
import { erasePromptWizardData } from '../../../services/studio-api/promptWizard';
import {
  createStudioEventStream,
  type StudioEventStream,
} from '../../../services/studioEventSource';
import { LIBRARY_CLIENT_MS, wizardRequest } from './visualAnalysisClient';

export const MAX_LIBRARY_BACKUP_BYTES = 384 * 1024 * 1024;

const READ_OPERATIONS = new Set([
  'status',
  'revision',
  'workspace.list',
  'workspace.read',
  'trash.list',
  'settings.read',
  'backup.export',
  'chat.list',
  'chat.read',
  'prompt.list',
  'catalog.source',
]);
/** Own writes that put something in the trash. Only these reload the trash list. */
const TRASH_WRITES = new Set(['workspace.trash', 'session.trash']);

// The library revision this tab already shows. Every write that changes the library raises
// it by one, so an own write never reloads; a larger jump, or an event above it, is a change
// from another tab or an agent.
let seenRevision: number | null = null;
let writesInFlight = 0;
let deferredRevision: number | null = null;
let foreignWrite = false;
const changeListeners = new Set<() => void>();
const trashListeners = new Set<() => void>();

function announceChange(): void {
  for (const listener of changeListeners) listener();
}

/** Runs after another tab, an agent or an erase changed the library. Returns the unsubscribe. */
export function onLibraryChanged(listener: () => void): () => void {
  changeListeners.add(listener);
  return () => changeListeners.delete(listener);
}

/** Runs after this tab moved a project or a session to the trash. */
export function onOwnTrashWrite(listener: () => void): () => void {
  trashListeners.add(listener);
  return () => trashListeners.delete(listener);
}

function acceptEventRevision(revision: number): void {
  if (!Number.isSafeInteger(revision) || revision < 0) return;
  if (seenRevision !== null && revision < seenRevision) {
    // Inside one library revisions never fall, so a lower one means another tab erased or
    // replaced the library and the numbering started again. It is never the echo of an own
    // write, so it reaches the tab even while a write is in flight.
    seenRevision = revision;
    announceChange();
    return;
  }
  if (writesInFlight > 0) {
    // The reply of the write in flight decides whether this event was our own.
    deferredRevision = Math.max(deferredRevision ?? revision, revision);
    return;
  }
  if (seenRevision !== null && revision === seenRevision) return;
  seenRevision = revision;
  announceChange();
}

function settleWrites(): void {
  if (writesInFlight > 0) return;
  const deferred = deferredRevision;
  const foreign = foreignWrite;
  deferredRevision = null;
  foreignWrite = false;
  if (deferred !== null && (seenRevision === null || deferred > seenRevision)) {
    seenRevision = deferred;
    announceChange();
  } else if (foreign) {
    announceChange();
  }
}

function noteReplyRevision(operation: string, revision: number, floor: number | null): void {
  if (seenRevision === null) {
    seenRevision = revision;
    return;
  }
  if (floor !== null && revision < floor) {
    // A reply below what this tab had seen when it sent the request answers from a replaced
    // library: an erase or an import restarted the numbering. Replies carry no event, so the
    // tab learns it here.
    seenRevision = revision;
    announceChange();
    return;
  }
  if (READ_OPERATIONS.has(operation)) return;
  if (revision > seenRevision + 1) foreignWrite = true;
  seenRevision = Math.max(seenRevision, revision);
}

export async function callLibrary<T>(
  operation: string,
  input: unknown = {},
  signal?: AbortSignal,
): Promise<T> {
  const write = !READ_OPERATIONS.has(operation);
  if (write) writesInFlight += 1;
  try {
    const floor = seenRevision;
    const body = await wizardRequest('/v1/library', {
      body: { operation, input },
      signal,
      timeoutMs: LIBRARY_CLIENT_MS,
    });
    if (
      body.schemaVersion !== 1 ||
      typeof body.revision !== 'number' ||
      !Number.isSafeInteger(body.revision)
    ) {
      throw new Error(t('promptWizard.client.invalid'));
    }
    noteReplyRevision(operation, body.revision, floor);
    if (TRASH_WRITES.has(operation)) for (const listener of trashListeners) listener();
    return body.result as T;
  } finally {
    if (write) {
      writesInFlight -= 1;
      settleWrites();
    }
  }
}

let watchers = 0;
let stream: StudioEventStream | null = null;
let unsubscribe: Array<() => void> = [];

/**
 * Listens to `prompt_wizard.library_changed` on Cozy's event stream while a caller needs it.
 * The tab and Settings share one subscription. Returns the release.
 */
export function watchLibraryRevision(): () => void {
  watchers += 1;
  if (!stream) {
    stream = createStudioEventStream();
    unsubscribe = [
      stream.onPromptWizardLibraryChanged?.(({ revision }) => acceptEventRevision(revision)),
      // Missed events may hide a change: read the library again.
      stream.onRevisionGap?.(() => announceChange()),
    ].filter((item): item is () => void => Boolean(item));
  }
  let released = false;
  return () => {
    if (released) return;
    released = true;
    watchers -= 1;
    if (watchers > 0) return;
    for (const off of unsubscribe) off();
    unsubscribe = [];
    stream?.close();
    stream = null;
  };
}

export const getWorkspacesFromDB = async (): Promise<Workspace[]> => {
  const workspaces = await callLibrary<Workspace[]>('workspace.list');
  return (workspaces ?? [])
    .filter((workspace) => workspace && !workspace.isDeleted)
    .sort((left, right) => (right.updatedAt || 0) - (left.updatedAt || 0));
};

export const getTrashItemsFromDB = async (): Promise<TrashItem[]> =>
  (await callLibrary<TrashItem[]>('trash.list')) ?? [];

export const deleteFromTrash = async (id: string): Promise<void> => {
  await callLibrary('trash.delete', { id });
};

export const clearTrashStore = async (): Promise<void> => {
  await callLibrary('trash.clear', {});
};

export const readLibrarySettings = async (): Promise<Record<string, unknown> | null> =>
  callLibrary<Record<string, unknown> | null>('settings.read');

export const saveLibrarySettings = async (settings: unknown): Promise<Record<string, unknown>> =>
  callLibrary<Record<string, unknown>>('settings.save', settings);

export const exportDatabase = async (): Promise<string> =>
  JSON.stringify(await callLibrary('backup.export'));

export const importDatabase = async (json: string): Promise<void> => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    throw new Error(t('promptWizard.settings.data.invalid'));
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
    throw new Error(t('promptWizard.settings.data.invalid'));
  await callLibrary('backup.import', parsed);
  // The import replaced everything, also what this tab shows.
  announceChange();
};

/**
 * Backs up the library, checks the copy and deletes the file, through Cozy's route that also
 * works with the module off. The server sends no event, so this tab reloads here and the next reply
 * sets the new revision.
 */
export async function eraseWizardLibrary(): Promise<{
  erased: boolean;
  backupPath: string | null;
}> {
  const body = await erasePromptWizardData();
  if (typeof body.erased !== 'boolean') throw new Error(t('promptWizard.client.invalid'));
  seenRevision = null;
  announceChange();
  return {
    erased: body.erased,
    backupPath: typeof body.backupPath === 'string' ? body.backupPath : null,
  };
}
