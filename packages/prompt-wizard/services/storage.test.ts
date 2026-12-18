import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const requestQueue: Array<{
  revision: number;
  result?: unknown;
  hold?: { promise: Promise<void>; release: () => void };
}> = [];

vi.mock('./visualAnalysisClient', () => ({
  LIBRARY_CLIENT_MS: 1000,
  wizardRequest: vi.fn(async () => {
    const next = requestQueue.shift();
    if (!next) throw new Error('No mocked library reply.');
    if (next.hold) await next.hold.promise;
    return { schemaVersion: 1, revision: next.revision, result: next.result ?? null };
  }),
}));

const eventHandlers: Array<(event: { revision: number }) => void> = [];
vi.mock('../../../services/studioEventSource', () => ({
  createStudioEventStream: () => ({
    onPromptWizardLibraryChanged: (handler: (event: { revision: number }) => void) => {
      eventHandlers.push(handler);
      return () => undefined;
    },
    onRevisionGap: () => () => undefined,
    close: () => undefined,
  }),
}));

vi.mock('../../../services/studio-api/promptWizard', () => ({
  erasePromptWizardData: vi.fn(async () => ({ erased: true, backupPath: null })),
}));

function reply(revision: number, result: unknown = null) {
  requestQueue.push({ revision, result });
}

function heldReply(revision: number) {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  requestQueue.push({ revision, hold: { promise, release } });
  return release;
}

function emitEvent(revision: number) {
  for (const handler of eventHandlers) handler({ revision });
}

async function loadStorage() {
  return await import('./storage');
}

beforeEach(() => {
  vi.resetModules();
  requestQueue.length = 0;
  eventHandlers.length = 0;
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('library revision sync across tabs', () => {
  it('announces when a write reply reveals the library was erased mid-flight', async () => {
    const storage = await loadStorage();
    // The tab is in sync at revision 10 of the original library.
    reply(10, []);
    await storage.callLibrary('workspace.list');
    // Another tab erases the library; numbering starts again. This tab writes afterwards and
    // the reply carries the low revision of the replaced library.
    const changes: number[] = [];
    const off = storage.onLibraryChanged(() => changes.push(1));
    reply(2);
    await storage.callLibrary('workspace.create', { name: 'x' });
    off();
    expect(changes.length).toBe(1);
  });

  it('announces an erase event even while a write is in flight', async () => {
    const storage = await loadStorage();
    reply(10, []);
    await storage.callLibrary('workspace.list');
    const changes: number[] = [];
    const off = storage.onLibraryChanged(() => changes.push(1));
    // A slow write of the replaced library stays in flight…
    const releaseWatch = storage.watchLibraryRevision();
    const release = heldReply(1);
    const pending = storage.callLibrary('settings.save', {});
    // …when the event of a foreign write in the erased library arrives, below anything seen.
    emitEvent(1);
    off();
    releaseWatch();
    release();
    await pending;
    expect(changes.length).toBeGreaterThanOrEqual(1);
  });

  it('announces when a read reply reveals the library was replaced', async () => {
    const storage = await loadStorage();
    reply(10, []);
    await storage.callLibrary('workspace.list');
    const changes: number[] = [];
    const off = storage.onLibraryChanged(() => changes.push(1));
    reply(1, []);
    await storage.callLibrary('workspace.list');
    off();
    expect(changes.length).toBe(1);
  });

  it('keeps own writes and same-revision events silent', async () => {
    const storage = await loadStorage();
    reply(10, []);
    await storage.callLibrary('workspace.list');
    const changes: number[] = [];
    const off = storage.onLibraryChanged(() => changes.push(1));
    // An own write bumps the revision by one: not a foreign change.
    reply(11);
    await storage.callLibrary('settings.save', {});
    const releaseWatch = storage.watchLibraryRevision();
    // The echo of that write, then a duplicate, stay silent.
    emitEvent(11);
    emitEvent(11);
    off();
    releaseWatch();
    expect(changes.length).toBe(0);
  });

  it('announces a foreign write event above the seen revision', async () => {
    const storage = await loadStorage();
    reply(10, []);
    await storage.callLibrary('workspace.list');
    const changes: number[] = [];
    const off = storage.onLibraryChanged(() => changes.push(1));
    const releaseWatch = storage.watchLibraryRevision();
    emitEvent(11);
    off();
    releaseWatch();
    expect(changes.length).toBe(1);
  });
});
