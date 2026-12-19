import { afterEach, describe, expect, it, vi } from 'vitest';

import type { GenerationInput } from '../../packages/shared/src/extensionApi/generation';
import { createExtensionGeneration } from './extensionGeneration';
import { registerCreditSpendConfirmer } from '../creditSpendConfirmation';
import { buildCatalogQuery, openCatalogImageFolder } from './catalog';
import { createStudioJobBatch, retryStudioJobById } from './jobs';
import { downloadConvertedCatalogImage } from './imageConversion';
import { DEFAULT_IMAGE_CONVERSION_OPTIONS } from '../../packages/shared/src/imageConversion';
import { readLocalStudioErrorMessage, request } from './http';
import { getStudioRuntimeSnapshot, refreshStudioReadiness, runOnboardingSetup } from './runtime';
import { loadDurableWorkspacesFromApi, mapStudioWorkspaceToUi } from './workspaces';
import { get as getIdb } from '../../utils/idb';

vi.mock('../../utils/idb', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../utils/idb')>()),
  get: vi.fn(),
}));

function jsonResponse(value: unknown) {
  return new Response(JSON.stringify(value), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('buildCatalogQuery', () => {
  it('returns an empty string when no filters are provided', () => {
    expect(buildCatalogQuery()).toBe('');
  });

  it('serializes supported filters in a stable order', () => {
    expect(
      buildCatalogQuery({
        workspaceId: 'ws-main',
        libraryId: 'library-default',
        q: 'neo noir',
        favorite: true,
        sort: 'asc',
        offset: 40,
        limit: 20,
      }),
    ).toBe(
      '?workspace_id=ws-main&library_id=library-default&favorite=true&q=neo+noir&sort=asc&offset=40&limit=20',
    );
  });

  it('keeps explicit false flags instead of dropping them', () => {
    expect(buildCatalogQuery({ favorite: false, deleted: false })).toBe(
      '?favorite=false&deleted=false',
    );
  });
});

describe('readLocalStudioErrorMessage', () => {
  it('extracts readable backend errors from JSON responses', () => {
    expect(readLocalStudioErrorMessage('{"error":"Prompt fixture failed"}', 500)).toBe(
      'Prompt fixture failed',
    );
    expect(readLocalStudioErrorMessage('{"message":"Run not found"}', 404)).toBe('Run not found');
  });

  it('preserves plain text and supplies a status fallback', () => {
    expect(readLocalStudioErrorMessage('Export failed', 409)).toBe('Export failed');
    expect(readLocalStudioErrorMessage('', 503)).toBe('Local studio request failed: 503');
    expect(readLocalStudioErrorMessage('null', 503)).toBe('Local studio request failed: 503');
  });
});

describe('local studio request headers', () => {
  it('opens a catalog folder by encoded ID with an explicit local action header', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({ ok: true }));
    vi.stubGlobal('fetch', fetchMock);
    await openCatalogImageFolder('image/id');
    expect(fetchMock.mock.calls[0][0]).toContain('/api/catalog/image%2Fid/open-folder');
    expect(fetchMock.mock.calls[0][1]?.method).toBe('POST');
    expect(new Headers(fetchMock.mock.calls[0][1]?.headers).get('X-Requested-With')).toBe(
      'CozyStudio',
    );
    expect(fetchMock.mock.calls[0][1]?.body).toBeUndefined();
  });

  it('keeps GET requests simple and sends JSON content type only when there is a body', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockImplementation(async () => jsonResponse({ ok: true }));
    vi.stubGlobal('fetch', fetchMock);

    await request('/api/health');
    await request('/api/settings', { method: 'PATCH', body: JSON.stringify({}) });

    const getHeaders = fetchMock.mock.calls[0]?.[1]?.headers as Headers;
    const patchHeaders = fetchMock.mock.calls[1]?.[1]?.headers as Headers;
    expect(getHeaders.has('Content-Type')).toBe(false);
    expect(patchHeaders.get('Content-Type')).toBe('application/json');
  });
});

describe('runtime snapshot cache', () => {
  it('does not let an older snapshot overwrite the result of a forced readiness refresh', async () => {
    const staleSnapshot = { marker: 'stale' };
    const freshSnapshot = { marker: 'fresh' };
    const readiness = { marker: 'readiness-refreshed' };
    const staleResponse = createDeferred<Response>();
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockReturnValueOnce(staleResponse.promise)
      .mockResolvedValueOnce(jsonResponse(readiness))
      .mockResolvedValueOnce(jsonResponse(freshSnapshot));
    vi.stubGlobal('fetch', fetchMock);

    const staleRead = getStudioRuntimeSnapshot({ bypassCache: true });
    await refreshStudioReadiness({ reason: 'manual', force: true });
    const freshRead = getStudioRuntimeSnapshot();
    await expect(freshRead).resolves.toEqual(freshSnapshot);

    staleResponse.resolve(jsonResponse(staleSnapshot));
    await expect(staleRead).resolves.toEqual(staleSnapshot);
    await expect(getStudioRuntimeSnapshot()).resolves.toEqual(freshSnapshot);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('queues a forced readiness refresh behind a passive one instead of overlapping it', async () => {
    const passiveResponse = createDeferred<Response>();
    const forcedResponse = createDeferred<Response>();
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockImplementationOnce(() => passiveResponse.promise)
      .mockImplementationOnce(() => forcedResponse.promise);
    vi.stubGlobal('fetch', fetchMock);

    const passive = refreshStudioReadiness({ reason: 'passive', force: false });
    const forced = refreshStudioReadiness({ reason: 'manual', force: true });
    const laterPassive = refreshStudioReadiness();
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

    passiveResponse.resolve(jsonResponse({ refreshed: 'passive' }));
    await passive;
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    forcedResponse.resolve(jsonResponse({ refreshed: 'forced' }));
    await expect(forced).resolves.toEqual({ refreshed: 'forced' });
    await expect(laterPassive).resolves.toEqual({ refreshed: 'forced' });
    fetchMock
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(jsonResponse({ refreshed: 'retry' }));
    await expect(refreshStudioReadiness({ force: true })).rejects.toThrow();
    await expect(refreshStudioReadiness({ force: true })).resolves.toEqual({ refreshed: 'retry' });
  });
});

describe('runOnboardingSetup', () => {
  it('posts Setup and invalidates the runtime snapshot cache', async () => {
    const setupResponse = {
      ok: true,
      libraryPath: 'D:/Cozy Studio',
      wroteEnv: true,
      initializedLibrary: true,
      installedDeps: false,
      skippedDepInstall: true,
      cloudSyncProvider: null,
      probe: { primaryCta: 'start_app_server' },
    };
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ health: { ok: true } }))
      .mockResolvedValueOnce(jsonResponse(setupResponse))
      .mockResolvedValueOnce(jsonResponse({ health: { ok: true, refreshed: true } }));
    vi.stubGlobal('fetch', fetchMock);

    await getStudioRuntimeSnapshot({ bypassCache: true });
    await expect(
      runOnboardingSetup({
        consent: true,
        libraryPath: 'D:/Cozy Studio',
        confirmCloudSync: false,
        initLibrary: true,
        installDeps: true,
      }),
    ).resolves.toMatchObject({ ok: true, libraryPath: 'D:/Cozy Studio' });
    await getStudioRuntimeSnapshot();

    const setupCall = fetchMock.mock.calls[1];
    expect(String(setupCall?.[0] as string)).toContain('/api/onboarding/setup');
    expect(setupCall?.[1]).toMatchObject({ method: 'POST' });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});

describe('image conversion download', () => {
  it('reads converted bytes, saved filename and size, and surfaces server failures', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response('converted pixels', {
          headers: {
            'Content-Type': 'image/webp',
            'Content-Disposition':
              "attachment; filename*=UTF-8''2026-10-03_000001_b%C3%BAho-converted.webp",
            'X-Source-Bytes': '42',
          },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: 'Image file is missing.' }), { status: 404 }),
      );
    vi.stubGlobal('fetch', fetchMock);
    const result = await downloadConvertedCatalogImage(
      'image/one',
      DEFAULT_IMAGE_CONVERSION_OPTIONS,
    );
    expect(result.filename).toBe('2026-10-03_000001_búho-converted.webp');
    expect(result.sourceBytes).toBe(42);
    expect(result.outputBytes).toBe(16);
    expect(await result.blob.text()).toBe('converted pixels');
    expect(fetchMock.mock.calls[0][0]).toContain('/api/catalog/image%2Fone/convert');
    const body = fetchMock.mock.calls[0][1]?.body;
    if (typeof body !== 'string') throw new Error('Expected a JSON request body');
    expect(JSON.parse(body)).toMatchObject({
      format: 'webp',
      preserveMetadata: true,
      destination: 'download',
    });
    await expect(
      downloadConvertedCatalogImage('missing', DEFAULT_IMAGE_CONVERSION_OPTIONS),
    ).rejects.toThrow('Image file is missing.');
  });
});

describe('durable workspaces', () => {
  it('restores the saved active workspace and keeps Default first', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>().mockResolvedValue(
        jsonResponse([
          {
            id: 'current',
            name: 'Current',
            filter: {},
            sortOrder: 'newest',
            styleScope: [],
            createdAt: '2026-01-01T00:00:00.000Z',
            updatedAt: '2026-01-01T00:00:00.000Z',
          },
        ]),
      ),
    );
    vi.mocked(getIdb).mockResolvedValueOnce('current');

    const result = await loadDurableWorkspacesFromApi();

    expect(result.activeWorkspaceId).toBe('current');
    expect(result.workspaces.map((workspace) => workspace.id)).toEqual(['default', 'current']);
  });

  it('maps server workspace DTOs into UI workspace rows', () => {
    const mapped = mapStudioWorkspaceToUi({
      id: 'ws-1',
      name: 'Concept',
      filter: {},
      sortOrder: 'newest',
      styleScope: [{ packId: 'fixture_ac' }],
      createdAt: '2026-01-02T00:00:00.000Z',
      updatedAt: '2026-01-02T00:00:00.000Z',
    });
    expect(mapped).toEqual({
      id: 'ws-1',
      name: 'Concept',
      accent: null,
      emoji: null,
      createdAt: Date.parse('2026-01-02T00:00:00.000Z'),
      updatedAt: '2026-01-02T00:00:00.000Z',
      styleScope: [{ packId: 'fixture_ac' }],
    });
  });

  it('sends the caller attempt on retry without rereading job detail first', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({ id: 'job-1' }));
    vi.stubGlobal('fetch', fetchMock);

    await retryStudioJobById('job-1', true, 2);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toContain('/api/jobs/job-1/retry');
    expect(fetchMock.mock.calls[0]?.[1]?.method).toBe('POST');
    const requestBody = fetchMock.mock.calls[0]?.[1]?.body;
    expect(typeof requestBody).toBe('string');
    expect(JSON.parse(requestBody as string)).toEqual({
      attempt: 2,
      confirmCreditSpend: true,
    });
  });

  it('reviews one filed image batch and reconciles a lost credit acknowledgement by its saved id', async () => {
    const extension = {
      id: 'example.images',
      title: 'Images',
      state: 'enabled',
      version: '1.0.0',
      permissions: ['generation.submit', 'catalog.read'],
    } as const;
    let enabled = true;
    const workspaceId = 'ws-test';
    let accepted: unknown = null;
    const sent: { requestId: string; items: { confirmCreditSpend?: boolean }[] }[] = [];
    const challenge = () =>
      new Response(
        JSON.stringify({ code: 'chatgpt_credits_confirmation_required', error: 'Confirm' }),
        { status: 409 },
      );
    const submit = vi.fn(async () => true);
    const credits = vi.fn(async () => true);
    const unregister = registerCreditSpendConfirmer(credits);
    const planned = vi.fn();
    const cancel = vi.fn();
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      const path = new URL(url, 'http://localhost').pathname;
      if (path === '/api/ext-host/extensions')
        return jsonResponse({ extensions: enabled ? [extension] : [] });
      if (path === '/api/settings')
        return jsonResponse({ defaultProviderId: 'chatgpt', providerDefaults: {} });
      if (path === '/api/workspaces') return jsonResponse([{ id: workspaceId, name: 'Sketches' }]);
      if (path === '/api/providers')
        return jsonResponse({
          providers: ['chatgpt', 'codex'].map((providerId) => ({
            providerId,
            label: providerId,
            canExecute: true,
            hasAdapter: true,
          })),
        });
      if (path === '/api/catalog/ref')
        return jsonResponse({ id: 'ref', publicUrl: '/library/example.webp' });
      if (path === '/api/jobs/batches/plan') {
        if (typeof init.body !== 'string') throw new Error('Missing batch body');
        const body = JSON.parse(init.body);
        planned(body);
        return jsonResponse({
          items: body.items.map(() => ({
            kind: 'image_edit',
            providerId: 'chatgpt',
            prompt: 'A lake',
            model: 'example',
          })),
        });
      }
      if (path === '/api/jobs/batches') {
        if (typeof init.body !== 'string') throw new Error('Missing batch body');
        const body = JSON.parse(init.body);
        sent.push(body);
        if (!body.items[0].confirmCreditSpend) return challenge();
        accepted = {
          id: body.requestId,
          workspaceId,
          status: 'running',
          jobs: ['completed', 'running'].map((status, i) => ({
            id: 'job-' + i,
            batchId: body.requestId,
            workspaceId,
            providerId: 'chatgpt',
            status,
          })),
        };
        throw new TypeError('Lost reply');
      }
      if (path.startsWith('/api/jobs/batches/'))
        return accepted ? jsonResponse(accepted) : new Response('', { status: 404 });
      if (path.endsWith('/cancel')) {
        cancel(path);
        return jsonResponse({});
      }
      if (path === '/api/catalog')
        return jsonResponse({
          images: [
            {
              id: 'out',
              workspaceId,
              batchId: sent[0]!.requestId,
              publicUrl: '/library/out.webp',
              filePath: 'private',
            },
            { id: 'other', workspaceId, batchId: 'other' },
          ],
          hasMore: false,
        });
      throw new Error(path);
    });
    try {
      const host = await createExtensionGeneration(
        { ...extension, permissions: [...extension.permissions] },
        submit,
        () => {},
      );
      const input: GenerationInput = {
        workspaceId,
        providerId: 'chatgpt',
        prompt: 'A lake',
        task: 'image_edit',
        referenceIds: ['ref'],
        aspectRatio: '1:1',
        imageSize: '1K',
        count: 2,
        tags: ['lake'],
        collection: 'Landscapes',
      };
      expect((await host.providers()).providers.map((p) => p.providerId)).toEqual(['chatgpt']);
      await expect(host.plan({ ...input, providerId: 'codex' })).rejects.toMatchObject({
        code: 'provider_unavailable',
      });
      const { request: saved } = await host.plan(input);
      expect(sent).toHaveLength(0);
      expect(planned).toHaveBeenCalledWith(
        expect.objectContaining({
          requestId: saved.requestId,
          items: Array.from({ length: 2 }, () =>
            expect.objectContaining({
              workspaceId,
              sourceSpec: expect.objectContaining({
                metadata: expect.objectContaining({
                  libraryOrganization: { tags: ['lake'], collection: 'Landscapes' },
                }),
              }),
            }),
          ),
        }),
      );
      await expect(host.submit({ ...saved, prompt: 'Changed' })).rejects.toMatchObject({
        code: 'conflict',
      });
      submit.mockResolvedValueOnce(false);
      expect(await host.submit(saved)).toBeNull();
      expect(sent).toHaveLength(0);
      const first = await host.submit(saved);
      expect(first?.id).toBe(saved.requestId);
      expect(await host.submit(structuredClone(saved))).toEqual(first);
      expect(credits).toHaveBeenCalledTimes(1);
      expect(sent.map((b) => b.requestId)).toEqual(Array(3).fill(saved.requestId));
      expect(sent.map((b) => b.items[0]?.confirmCreditSpend)).toEqual([undefined, true, true]);
      expect((await host.results(saved)).images).toEqual([
        { id: 'out', publicUrl: '/library/out.webp', thumbnailUrl: null },
      ]);
      await expect(
        host.cancel({}, { ...saved, requestId: 'batch-someone-else' }),
      ).rejects.toMatchObject({ code: 'invalid_receipt' });
      await host.cancel({}, saved);
      expect(cancel.mock.calls).toEqual([['/api/jobs/job-1/cancel']]);
      enabled = false;
      await expect(host.batch(saved)).rejects.toMatchObject({ code: 'permission_denied' });
    } finally {
      unregister();
    }
  });

  it('does not retry a batch submission when the caller aborts it', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(
      (input, init) =>
        new Promise<Response>((resolve, reject) => {
          if (
            init?.method !== 'POST' &&
            (input instanceof Request ? input.url : String(input as string)).includes(
              '/api/jobs/batches/batch-abort',
            )
          ) {
            resolve(new Response('not found', { status: 404 }));
            return;
          }
          const timer = setTimeout(
            () => resolve(new Response('server error', { status: 500 })),
            25,
          );
          init?.signal?.addEventListener('abort', () => {
            clearTimeout(timer);
            reject(new DOMException('The operation was aborted.', 'AbortError'));
          });
        }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const controller = new AbortController();
    const submission = createStudioJobBatch(
      { requestId: 'batch-abort', items: [] },
      controller.signal,
    );
    const expectation = expect(submission).rejects.toMatchObject({ name: 'AbortError' });
    controller.abort();
    await expectation;
    const posts = fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST');
    expect(posts).toHaveLength(1);
    const retry = new AbortController();
    fetchMock
      .mockResolvedValueOnce(new Response('lost', { status: 500 }))
      .mockImplementationOnce(async () => {
        retry.abort('stop');
        throw retry.signal.reason;
      });
    await expect(
      createStudioJobBatch({ requestId: 'batch-abort', items: [] }, retry.signal),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(3);
  });
});
