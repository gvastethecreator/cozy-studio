import { providerPromise, providerSync } from '../providers/providerEffect';
import { Effect } from 'effect';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSessionPool } from './sessionPool';

vi.mock('../logger', () => ({
  log: vi.fn(),
}));

vi.mock('../library', () => ({
  resolveLibraryPath: (...parts: string[]) => `D:/tmp/${parts.join('/')}`,
}));

const temporaryRegistryRoots: string[] = [];

afterEach(() => {
  for (const directory of temporaryRegistryRoots.splice(0)) {
    rmSync(directory, { force: true, recursive: true });
  }
});

function createRegistryRoot() {
  const directory = mkdtempSync(path.join(tmpdir(), 'cozy-studio-session-pool-'));
  temporaryRegistryRoots.push(directory);
  return directory;
}

describe('createSessionPool.getSessionKey', () => {
  it('prefers explicit SESSION field over PACK field', () => {
    const pool = createSessionPool();

    expect(
      pool.getSessionKey(`PACK: Sample Pack F
CATEGORY: 5. Texture Study
SESSION: sample_pack_f_retry_a`),
    ).toBe('sample_pack_f_retry_a');
  });

  it('falls back to PACK field when SESSION is absent', () => {
    const pool = createSessionPool();

    expect(
      pool.getSessionKey(`PACK: Sample Pack F
CATEGORY: 5. Texture Study`),
    ).toBe('sample_pack_f');
  });
});

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function createTestClient(connect: () => Promise<void>) {
  return {
    connect: vi.fn(() => providerPromise(connect)),
    request: vi.fn((method: string) =>
      providerSync(() =>
        method === 'initialize' ? { codexHome: 'D:/codex-home' } : { thread: { id: 'thread-1' } },
      ),
    ),
    notify: vi.fn(),
    close: vi.fn(),
    isConnected: vi.fn(() => true),
  };
}

describe('createSessionPool concurrency', () => {
  it('shares one in-flight session creation for the same key', async () => {
    const connected = createDeferred<void>();
    const client = createTestClient(() => connected.promise);
    const createClient = vi.fn(() => client as never);
    const registryRoot = createRegistryRoot();
    const pool = createSessionPool({
      createClient,
      resolveLibraryPath: (...parts) => `${registryRoot}/${parts.join('/')}`,
    });

    const first = Effect.runPromise(Effect.scoped(pool.getOrCreateSession('shared')));
    const second = Effect.runPromise(Effect.scoped(pool.getOrCreateSession('shared')));

    expect(createClient).toHaveBeenCalledTimes(1);
    connected.resolve();
    const [firstSession, secondSession] = await Promise.all([first, second]);

    expect(firstSession).toBe(secondSession);
    expect(client.request).toHaveBeenCalledWith('thread/start', expect.any(Object));
  });

  it('clears a failed creation so the same key can be retried', async () => {
    const firstClient = createTestClient(async () => {
      throw new Error('connect failed');
    });
    const secondClient = createTestClient(async () => {});
    const createClient = vi
      .fn()
      .mockReturnValueOnce(firstClient as never)
      .mockReturnValueOnce(secondClient as never);
    const registryRoot = createRegistryRoot();
    const pool = createSessionPool({
      createClient,
      resolveLibraryPath: (...parts) => `${registryRoot}/${parts.join('/')}`,
    });

    await expect(
      Effect.runPromise(Effect.scoped(pool.getOrCreateSession('retryable'))),
    ).rejects.toThrow('connect failed');
    await expect(
      Effect.runPromise(Effect.scoped(pool.getOrCreateSession('retryable'))),
    ).resolves.toMatchObject({
      sessionKey: 'retryable',
      threadId: 'thread-1',
    });

    expect(createClient).toHaveBeenCalledTimes(2);
    expect(firstClient.close).toHaveBeenCalledTimes(1);
  });

  it('replaces a pooled session whose socket is no longer connected', async () => {
    const firstClient = createTestClient(async () => {});
    const secondClient = createTestClient(async () => {});
    const createClient = vi
      .fn()
      .mockReturnValueOnce(firstClient as never)
      .mockReturnValueOnce(secondClient as never);
    const registryRoot = createRegistryRoot();
    const pool = createSessionPool({
      createClient,
      resolveLibraryPath: (...parts) => `${registryRoot}/${parts.join('/')}`,
    });

    const first = await Effect.runPromise(Effect.scoped(pool.getOrCreateSession('droppable')));
    firstClient.isConnected.mockReturnValue(false);

    const second = await Effect.runPromise(Effect.scoped(pool.getOrCreateSession('droppable')));

    expect(second).not.toBe(first);
    expect(second.client).toBe(secondClient);
    pool.closeSession('droppable', { owner: first, invalidatePersistedThread: true });
    expect(await Effect.runPromise(Effect.scoped(pool.getOrCreateSession('droppable')))).toBe(
      second,
    );
    expect(secondClient.close).not.toHaveBeenCalled();
    expect(firstClient.close).toHaveBeenCalledTimes(1);
    expect(createClient).toHaveBeenCalledTimes(2);
  });
});
