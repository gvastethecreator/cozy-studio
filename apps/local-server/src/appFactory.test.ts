import { UNKNOWN_CHATGPT_USAGE } from '../../../packages/shared/src/chatgptUsage';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  createGenerationTaskSpec,
  type CodexRuntimeDoctorReport,
  type CodexModelCatalogResponse,
  type Job,
  type LocalCodexSessionResponse,
} from '../../../packages/shared/src';
import type { StudioCatalogStore } from './catalogStore';
import type { SemanticSearch } from './semantic';
import { createExtensionRuns } from './extensions/host/workflowRuns';
import { publishEvent } from './events';
import { readAntigravityRuntimeDoctor } from './providers/antigravity/antigravityRuntimeDoctor';
import { readGrokRuntimeDoctor } from './providers/grok/grokRuntimeDoctor';
import {
  createStudioApp,
  type StudioAssetStore,
  type StudioJobStore,
  type StudioLogStore,
} from './appFactory';
import type { WorkerController } from './worker';

const resetStudioDataOverride = vi.hoisted(() => ({
  implementation: undefined as typeof import('./reset').resetStudioData | undefined,
}));
vi.mock('./reset', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./reset')>();
  return {
    ...actual,
    resetStudioData: vi.fn((...args: Parameters<typeof actual.resetStudioData>) =>
      (resetStudioDataOverride.implementation ?? actual.resetStudioData)(...args),
    ),
  };
});

const emptyJobPage = {
  open: [],
  history: [],
  nextCursor: null,
  globalOpenCount: 0,
  workspaces: [],
  counts: {
    queued: 0,
    running: 0,
    needs_review: 0,
    completed: 0,
    failed: 0,
    cancelled: 0,
    open: 0,
    history: 0,
    total: 0,
  },
};

vi.mock('./db/settings', () => ({
  getSettingValue: vi.fn(() => null),
  setSettingValue: vi.fn(() => null),
}));

vi.mock('./db/workspaces', () => {
  const workspace = {
    id: 'default',
    name: 'Default',
    filter: {},
    sortOrder: 'newest',
    createdAt: '2026-05-31T00:00:00.000Z',
    updatedAt: '2026-05-31T00:00:00.000Z',
  };
  return {
    ensureDefaultWorkspace: vi.fn(() => workspace),
    getWorkspace: vi.fn((id: string) => (id === workspace.id ? workspace : null)),
  };
});

vi.mock('./logger', () => ({
  log: vi.fn(),
}));

vi.mock('./extensions/host/workflowRuns', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./extensions/host/workflowRuns')>();
  return { ...actual, createExtensionRuns: vi.fn(actual.createExtensionRuns) };
});

vi.mock('./providers/grok/grokRuntimeDoctor', () => {
  const report = {
    status: 'ready',
    canRunJobs: true,
    checkedAt: '2026-08-08T00:00:00.000Z',
    selectedExecutable: 'grok',
    selectedVersion: 'grok 1.0.0',
    selectedVersionNumber: '1.0.0',
    defaultModel: 'grok-4.5',
    availableModels: ['grok-4.5'],
    headlessSupported: true,
    imagineAvailable: true,
    recommendedAction: 'Grok Imagine is ready.',
    issues: [],
    candidates: [],
  };
  return {
    readGrokRuntimeDoctor: vi.fn(() => report),
    loadGrokRuntimeDoctor: vi.fn(async () => report),
  };
});

vi.mock('./providers/antigravity/antigravityRuntimeDoctor', () => {
  const report = {
    status: 'blocked',
    canRunJobs: false,
    checkedAt: '2026-09-02T00:00:00.000Z',
    selectedExecutable: 'agy',
    selectedVersion: null,
    selectedVersionNumber: null,
    defaultModel: null,
    availableModels: [],
    headlessSupported: false,
    generateImageSupported: false,
    recommendedAction: 'Install Antigravity CLI.',
    issues: [
      {
        code: 'antigravity_cli_unavailable',
        message: 'Antigravity CLI is missing.',
        action: 'Install Antigravity CLI.',
      },
    ],
    candidates: [],
  };
  return {
    readAntigravityRuntimeDoctor: vi.fn(() => report),
    loadAntigravityRuntimeDoctor: vi.fn(async () => report),
  };
});

type StudioStoreOverrides = Partial<StudioJobStore & StudioAssetStore & StudioLogStore>;

function createFakeStores(overrides?: StudioStoreOverrides) {
  const jobStore: StudioJobStore = {
    createJob: vi.fn(() => {
      throw new Error('not used in appFactory composition test');
    }),
    updateJobFinalPrompt: vi.fn(() => null),
    requeueJob: vi.fn(() => null),
    markReviewJobFailed: vi.fn(() => null),
    getJob: vi.fn(() => null),
    getJobStatus: vi.fn(() => null),
    listJobSummaries: vi.fn(() => emptyJobPage),
    readJobsSummary: vi.fn(() => ({
      counts: { queued: 0, running: 0, needs_review: 0 },
      active: [],
      recentFailures: [],
      reviewGroups: 0,
      longRunning: { count: 0, jobId: null, since: null },
    })),
    ...overrides,
  };
  const assetStore: StudioAssetStore = {
    listAssets: vi.fn(() => []),
    ...overrides,
  };
  const logStore: StudioLogStore = {
    listLogs: vi.fn(() => []),
    ...overrides,
  };

  return { jobStore, assetStore, logStore };
}

function createFakeCatalogStore(overrides?: Partial<StudioCatalogStore>): StudioCatalogStore {
  const image = {
    id: 'catalog-image-1',
    libraryId: 'library-1',
    filePath: 'D:/library/outputs/image.png',
    thumbnailPath: null,
    publicUrl: '/library/outputs/image.png',
    thumbnailUrl: null,
    prompt: 'Prompt',
    negativePrompt: null,
    aspectRatio: '1:1',
    imageSize: '1K',
    width: null,
    height: null,
    mimeType: 'image/png',
    fileSizeBytes: null,
    jobId: null,
    workspaceId: 'default',
    batchId: 'batch-1',
    recipeId: null,
    isFavorite: false,
    isDeleted: false,
    deletedAt: null,
    origin: 'generated' as const,
    tags: [],
    generationConfig: null,
    createdAt: '2026-05-31T00:00:00.000Z',
  };

  const store: StudioCatalogStore = {
    getCatalogImage: vi.fn((id: string) => (id === image.id ? image : null)),
    queryCatalog: vi.fn(() => ({ images: [image], total: 1, hasMore: false })),
    querySemanticCatalog: vi.fn(async () => ({ images: [image], total: 1, hasMore: false })),
    queryCatalogIds: vi.fn(() => ({ ids: [image.id], total: 1, truncated: false })),
    queryWorkspaceSummaries: vi.fn(() => [
      {
        workspaceId: image.workspaceId ?? 'default',
        imageCount: 1,
        totalFileSizeBytes: 0,
        knownFileSizeCount: 0,
        firstCreatedAt: image.createdAt,
        latestCreatedAt: image.createdAt,
        sampleFilePath: image.filePath,
        lastImage: image,
      },
    ]),
    listCatalogImageIds: vi.fn(() => [image.id]),
    listLiveFolderImages: vi.fn(() => [image]),
    registerCatalogImage: vi.fn(() => image),
    updateCatalogImage: vi.fn(() => image),
    softDeleteCatalogImage: vi.fn((id: string) => (id === image.id ? image : null)),
    restoreCatalogImage: vi.fn(() => image),
    prepareRestoreHashes: vi.fn(async () => {}),
    findRestoreDuplicate: vi.fn(() => null),
    purgeCatalogImage: vi.fn((id: string) => (id === image.id ? image : null)),
    listCollections: vi.fn(() => []),
    listFacets: vi.fn((_workspaceId: string | null) => ({
      providers: [],
      recipes: [],
      styles: [],
    })),
    countUnorganized: vi.fn(() => []),
    listCollectionSelection: vi.fn(() => []),
    listTags: vi.fn(() => []),
    createTag: vi.fn((workspaceId, name, color) => ({
      workspaceId,
      name,
      color,
      imageCount: 0,
      lastUsedAt: null,
    })),
    updateTag: vi.fn(() => null),
    createCollection: vi.fn(() => ({
      id: 'collection-1',
      kind: 'manual' as const,
      workspaceId: 'default',
      name: 'Collection',
      imageCount: 0,
      createdAt: image.createdAt,
      updatedAt: image.createdAt,
    })),
    updateCollection: vi.fn(() => null),
    deleteCollection: vi.fn(() => false),
    organizeImages: vi.fn(() => {
      throw new Error('Not used.');
    }),
    undoOrganize: vi.fn(() => null),
    listOrganizeHistory: vi.fn(() => []),
    suggestOrganization: vi.fn(() => ({
      total: 0,
      scanned: 0,
      ungrouped: 0,
      moreGroups: 0,
      references: 0,
      groups: [],
    })),
    suggestReferences: vi.fn(async () => ({
      total: 0,
      scanned: 0,
      ungrouped: 0,
      moreGroups: 0,
      references: 0,
      groups: [],
    })),
  };

  return { ...store, ...overrides };
}

function createWorkerDependency(): Pick<
  WorkerController,
  'cancelQueuedOrRunningJob' | 'enqueueJob' | 'getWorkerStatus' | 'resetWorkerState' | 'shutdown'
> {
  return {
    cancelQueuedOrRunningJob: vi.fn(() => null),
    enqueueJob: vi.fn(),
    getWorkerStatus: vi.fn(() => ({
      maxConcurrentJobs: 2,
      activeWorkerCount: 0,
      queuedJobs: 0,
      trackedJobs: 0,
      providerLimits: {},
      activeByProvider: {},
      waiting: [],
      stopping: false,
    })),
    resetWorkerState: vi.fn(async () => {}),
    shutdown: vi.fn(async () => {}),
  };
}

function createFakeSemanticSearch(close?: ReturnType<typeof vi.fn>): SemanticSearch {
  return {
    status: vi.fn(() => ({
      supported: false,
      phase: 'unavailable',
      downloadBytes: 0,
      downloadedBytes: 0,
      installedBytes: 0,
      total: 0,
      indexed: 0,
      failed: 0,
      error: null,
    })),
    act: vi.fn(),
    rank: vi.fn(),
    groups: vi.fn(),
    close: close ?? vi.fn(async () => {}),
  } as unknown as SemanticSearch;
}

function createCodexRuntimeReport(
  overrides: Partial<CodexRuntimeDoctorReport> = {},
): CodexRuntimeDoctorReport {
  return {
    status: 'ready',
    canRunJobs: true,
    checkedAt: '2026-05-31T00:00:00.000Z',
    selectedExecutable: 'codex',
    selectedCommand: 'codex --version',
    selectedVersion: 'codex-cli 1.0.0',
    selectedVersionNumber: '1.0.0',
    appServerSupported: true,
    recommendedAction: 'Codex Product Runtime is ready.',
    issues: [],
    candidates: [],
    ...overrides,
  };
}

afterEach(() => {
  vi.unstubAllEnvs();
  resetStudioDataOverride.implementation = undefined;
});

describe('createStudioApp', () => {
  it('wires injected codex and project adapters through mounted routes', async () => {
    const stores = createFakeStores();
    const catalogStore = createFakeCatalogStore();
    const worker = createWorkerDependency();
    const logger = vi.fn();

    const codexCatalogFixture: CodexModelCatalogResponse = {
      models: [
        {
          id: 'gpt-image-1',
          model: 'gpt-image-1',
          displayName: 'GPT Image',
          description: null,
          hidden: false,
          defaultReasoningEffort: null,
          supportedReasoningEfforts: [],
          additionalSpeedTiers: [],
          inputModalities: ['text'],
          supportsPersonality: false,
          isDefault: true,
        },
      ],
      authMode: 'chatgpt',
      planType: 'pro',
      recommendedDefaultModel: 'gpt-image-1',
      source: 'fallback',
      fetchedAt: '2026-05-31T00:00:00.000Z',
      error: null,
    };

    const localSessionFixture: LocalCodexSessionResponse = {
      authMode: 'chatgpt',
      planType: 'pro',
      usage: null,
      source: 'fallback',
      fetchedAt: '2026-05-31T00:00:00.000Z',
      error: null,
      authLabel: 'ChatGPT',
      state: 'ready',
      reason: null,
      isChatgptLogin: true,
      isSupportedAuthMode: true,
      canRunLocalJobs: true,
      usageStatus: UNKNOWN_CHATGPT_USAGE,
    };

    const readCodexModelCatalog = vi.fn(async () => codexCatalogFixture);
    const readLocalCodexSession = vi.fn(async () => localSessionFixture);

    const studio = await createStudioApp({
      runInit: false,
      dependencies: {
        ...stores,
        catalogStore,
        worker,
        logger,
        readCodexModelCatalog,
        readLocalCodexSession,
      },
    });

    const modelsResponse = await studio.app.request('/api/codex/models');
    expect(modelsResponse.status).toBe(200);
    await expect(modelsResponse.json()).resolves.toEqual(codexCatalogFixture);
    expect(readCodexModelCatalog).toHaveBeenCalledTimes(1);

    const sessionResponse = await studio.app.request('/api/codex/session');
    expect(sessionResponse.status).toBe(200);
    await expect(sessionResponse.json()).resolves.toEqual(localSessionFixture);
    expect(readLocalCodexSession).toHaveBeenCalledTimes(1);

    const removedProjectsResponse = await studio.app.request('/api/projects');
    expect(removedProjectsResponse.status).toBe(404);
  });

  it('refuses other routes and a second reset while a reset runs', async () => {
    const worker = createWorkerDependency();
    const gate = Promise.withResolvers<void>();
    // The reset fails here, before it deletes anything, so no Library is touched.
    worker.resetWorkerState = vi.fn(async () => {
      await gate.promise;
      throw new Error('reset stopped by the test');
    });
    const studio = await createStudioApp({
      runInit: false,
      dependencies: {
        ...createFakeStores(),
        catalogStore: createFakeCatalogStore(),
        worker,
      },
    });
    const post = () =>
      studio.app.request('/api/studio/reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirm: 'reset-studio' }),
      });

    const first = post();
    await vi.waitFor(() => expect(worker.resetWorkerState).toHaveBeenCalledTimes(1));
    const read = await studio.app.request('/api/settings');
    expect(read.status).toBe(503);
    await expect(read.json()).resolves.toMatchObject({ code: 'studio_resetting' });
    const second = await post();
    expect(second.status).toBe(409);
    await expect(second.json()).resolves.toMatchObject({ task: 'resetting' });

    // Update status reads stay up for the recovery UI; update actions do not.
    const showcase = await studio.app.request('/api/updates/showcase');
    expect(showcase.status).toBe(200);
    const updateAction = await studio.app.request('/api/updates/check', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    });
    expect(updateAction.status).toBe(503);
    await expect(updateAction.json()).resolves.toMatchObject({ code: 'studio_resetting' });

    gate.resolve();
    expect((await first).status).toBe(500);
    expect((await studio.app.request('/api/health')).status).toBe(200);
  });

  it('allows configured local UI origins through the local API guard', async () => {
    const studio = await createStudioApp({
      runInit: false,
      dependencies: {
        ...createFakeStores(),
        catalogStore: createFakeCatalogStore(),
        worker: createWorkerDependency(),
      },
    });

    const response = await studio.app.request('/api/health', {
      headers: { Origin: 'http://localhost:17222' },
    });

    expect(response.status).toBe(200);
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe('http://localhost:17222');
  });

  it('starts without writing retired workflow defaults or mounting run and depth endpoints', async () => {
    const settingsStorage = { getSetting: () => null, setSetting: vi.fn() };
    const worker = createWorkerDependency();
    const studio = await createStudioApp({
      runInit: false,
      dependencies: {
        ...createFakeStores(),
        catalogStore: createFakeCatalogStore(),
        worker,
        settingsStorage,
      },
    });
    try {
      expect(settingsStorage.setSetting).not.toHaveBeenCalled();
      for (const prefix of ['/api/animation-sequence', '/api/sprite-atlas', '/api/depth-model']) {
        expect(studio.app.routes.filter(({ path }) => path.startsWith(prefix))).toEqual([]);
        const depth = prefix === '/api/depth-model';
        expect((await studio.app.request(depth ? prefix : prefix + '/runs')).status).toBe(404);
        const start = await studio.app.request(prefix + (depth ? '/download' : '/runs'), {
          method: 'POST',
        });
        expect(start.status).toBe(404);
      }
      expect(worker.enqueueJob).not.toHaveBeenCalled();
      expect((await studio.app.request('/api/health')).status).toBe(200);
    } finally {
      await studio.shutdown();
    }
  });

  it('drops semantic search before closing it so shutdown cannot reuse the closing instance', async () => {
    let studio!: Awaited<ReturnType<typeof createStudioApp>>;
    const firstClose = vi.fn(async () => {
      const duringClose = await studio.app.request('/api/catalog/semantic?workspace_id=default');
      expect(duringClose.status).toBe(409);
    });
    const createSemantic = vi.fn(() => createFakeSemanticSearch(firstClose));

    studio = await createStudioApp({
      runInit: false,
      dependencies: {
        ...createFakeStores(),
        catalogStore: createFakeCatalogStore(),
        worker: createWorkerDependency(),
        semanticSearch: createSemantic,
      },
    });
    const initial = await studio.app.request('/api/catalog/semantic?workspace_id=default');
    expect(initial.status).toBe(200);
    expect(createSemantic).toHaveBeenCalledTimes(1);

    await studio.shutdown();

    expect(firstClose).toHaveBeenCalledTimes(1);
    expect(createSemantic).toHaveBeenCalledTimes(1);
  });

  it('does not cache a semantic replacement built while reset closes the old index', async () => {
    let studio!: Awaited<ReturnType<typeof createStudioApp>>;
    const closeStarted = Promise.withResolvers<void>();
    const closeGate = Promise.withResolvers<void>();
    const firstClose = vi.fn(async () => {
      closeStarted.resolve();
      await closeGate.promise;
    });
    const createSemantic = vi.fn(() => createFakeSemanticSearch(firstClose));
    resetStudioDataOverride.implementation = async (_worker, closeSemanticSearch) => {
      await closeSemanticSearch();
      return {
        ok: true,
        resetAt: '2026-12-18T00:00:00.000Z',
        libraryDir: 'D:/reset-test',
        defaultWorkspaceId: 'default',
      };
    };

    studio = await createStudioApp({
      runInit: false,
      dependencies: {
        ...createFakeStores(),
        catalogStore: createFakeCatalogStore(),
        worker: createWorkerDependency(),
        semanticSearch: createSemantic,
      },
    });
    const initial = await studio.app.request('/api/catalog/semantic?workspace_id=default');
    expect(initial.status).toBe(200);
    expect(createSemantic).toHaveBeenCalledTimes(1);

    const body = new TransformStream<Uint8Array, Uint8Array>();
    const writer = body.writable.getWriter();
    const inFlight = studio.app.request(
      new Request('http://localhost/api/catalog/semantic?workspace_id=default', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: body.readable,
        // A request already admitted before reset can still be reading its body.
        duplex: 'half',
      } as RequestInit & { duplex: 'half' }),
    );
    const reset = studio.app.request('/api/studio/reset', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirm: 'reset-studio' }),
    });
    await closeStarted.promise;

    await writer.write(new TextEncoder().encode(JSON.stringify({ text: 'cup' })));
    await writer.close();
    const duringClose = await inFlight;
    expect(duringClose.status).toBe(409);
    closeGate.resolve();
    expect((await reset).status).toBe(200);
    expect(firstClose).toHaveBeenCalledTimes(1);
    expect(createSemantic).toHaveBeenCalledTimes(1);

    const afterReset = await studio.app.request('/api/catalog/semantic?workspace_id=default');
    expect(afterReset.status).toBe(200);
    expect(createSemantic).toHaveBeenCalledTimes(2);
  });

  it('rejects browser requests from foreign origins before mounted routes run', async () => {
    const listJobSummaries = vi.fn(() => emptyJobPage);
    const studio = await createStudioApp({
      runInit: false,
      dependencies: {
        ...createFakeStores({
          listJobSummaries,
        }),
        catalogStore: createFakeCatalogStore(),
        worker: createWorkerDependency(),
      },
    });

    const listResponse = await studio.app.request('/api/jobs', {
      headers: { Origin: 'https://example.test' },
    });
    expect(listResponse.status).toBe(403);
    await expect(listResponse.json()).resolves.toEqual({
      error: 'Forbidden origin',
      code: 'forbidden_origin',
    });
    expect(listJobSummaries).not.toHaveBeenCalled();
  });

  it('wires library and workspace route dependencies through the factory seam', async () => {
    const injectedLibrary = {
      id: 'library-injected',
      name: 'Injected Library',
      path: 'D:/studio/library',
      isDefault: true,
      createdAt: '2026-05-31T00:00:00.000Z',
    };
    const injectedWorkspace = {
      id: 'workspace-injected',
      name: 'Injected Workspace',
      filter: { favorite: true },
      sortOrder: 'newest' as const,
      styleScope: [],
      createdAt: '2026-05-31T00:00:00.000Z',
      updatedAt: '2026-05-31T00:00:00.000Z',
    };
    const listLibrariesRoute = vi.fn(() => [injectedLibrary]);
    const listWorkspacesRoute = vi.fn(() => [injectedWorkspace]);

    const studio = await createStudioApp({
      runInit: false,
      dependencies: {
        ...createFakeStores(),
        catalogStore: createFakeCatalogStore(),
        worker: createWorkerDependency(),
        libraryRoutes: {
          listLibraries: listLibrariesRoute,
        },
        workspaceRoutes: {
          listCatalogWorkspaces: listWorkspacesRoute,
        },
      },
    });

    const librariesResponse = await studio.app.request('/api/libraries');
    expect(librariesResponse.status).toBe(200);
    await expect(librariesResponse.json()).resolves.toEqual([injectedLibrary]);
    expect(listLibrariesRoute).toHaveBeenCalledTimes(1);

    const workspacesResponse = await studio.app.request('/api/workspaces');
    expect(workspacesResponse.status).toBe(200);
    await expect(workspacesResponse.json()).resolves.toEqual([injectedWorkspace]);
    expect(listWorkspacesRoute).toHaveBeenCalledTimes(1);
  });

  it('wires catalog command routes through the injected Catalog Entry store', async () => {
    const softDeleteCatalogImage = vi.fn((id: string) =>
      id === 'catalog-image-1'
        ? {
            id: 'catalog-image-1',
            libraryId: 'library-1',
            filePath: 'D:/library/outputs/image.png',
            thumbnailPath: null,
            publicUrl: '/library/outputs/image.png',
            thumbnailUrl: null,
            prompt: 'Prompt',
            negativePrompt: null,
            aspectRatio: '1:1',
            imageSize: '1K',
            width: null,
            height: null,
            mimeType: 'image/png',
            fileSizeBytes: null,
            jobId: null,
            workspaceId: 'default',
            batchId: 'batch-1',
            recipeId: null,
            isFavorite: false,
            isDeleted: true,
            deletedAt: '2026-05-31T00:00:00.000Z',
            origin: 'generated' as const,
            tags: [],
            generationConfig: null,
            createdAt: '2026-05-31T00:00:00.000Z',
          }
        : null,
    );

    const catalogStore = createFakeCatalogStore({
      softDeleteCatalogImage,
    });

    const studio = await createStudioApp({
      runInit: false,
      dependencies: {
        ...createFakeStores(),
        catalogStore,
        worker: createWorkerDependency(),
      },
    });

    const response = await studio.app.request('/api/catalog/catalog-image-1', {
      method: 'DELETE',
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual(
      expect.objectContaining({ id: 'catalog-image-1', isDeleted: true }),
    );
    expect(softDeleteCatalogImage).toHaveBeenCalledWith('catalog-image-1');
  });

  it('surfaces codex route failures through the composition seam', async () => {
    const readCodexModelCatalog = vi.fn(async () => {
      throw new Error('catalog unavailable');
    });

    const studio = await createStudioApp({
      runInit: false,
      dependencies: {
        ...createFakeStores(),
        catalogStore: createFakeCatalogStore(),
        worker: createWorkerDependency(),
        readCodexModelCatalog,
      },
    });

    const modelsResponse = await studio.app.request('/api/codex/models');

    expect(modelsResponse.status).toBeGreaterThanOrEqual(500);
    expect(readCodexModelCatalog).toHaveBeenCalledTimes(1);
  });

  it('wires app-server start route to injected runtime dependencies', async () => {
    const ensureAppServer = vi.fn();
    const isAppServerRunning = vi.fn(() => true);
    const getAppServerDiagnostics = vi.fn(() => ({
      pid: 4242,
      lastStartError: null,
      lastEnsureAt: null,
      lastEnsureReason: null,
      lastExitCode: null,
      lastExitAt: null,
      lastInvocation: null,
      lastStartAt: null,
    }));

    const studio = await createStudioApp({
      runInit: false,
      dependencies: {
        ...createFakeStores(),
        catalogStore: createFakeCatalogStore(),
        worker: createWorkerDependency(),
        ensureAppServer,
        isAppServerRunning,
        getAppServerDiagnostics,
        readCodexRuntimeDoctor: () => createCodexRuntimeReport(),
      },
    });

    const response = await studio.app.request('/api/app-server/start', {
      method: 'POST',
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      running: true,
      wsUrl: expect.any(String),
      pid: 4242,
      lastStartError: null,
      codexRuntime: expect.objectContaining({ canRunJobs: true }),
    });
    expect(ensureAppServer).toHaveBeenCalledWith('user');
    expect(isAppServerRunning).toHaveBeenCalled();
    expect(getAppServerDiagnostics).toHaveBeenCalled();
  }, 20_000);

  it('wires runtime health worker status through the injected worker dependency', async () => {
    const workerStatus = {
      maxConcurrentJobs: 9,
      activeWorkerCount: 3,
      queuedJobs: 4,
      trackedJobs: 7,
      providerLimits: {},
      activeByProvider: {},
      waiting: [],
      stopping: false,
    };
    const worker = createWorkerDependency();
    worker.getWorkerStatus = vi.fn(() => workerStatus);
    // The health route reads the dispatch hold from the environment; keep the local .env out.
    vi.stubEnv('STUDIO_HOLD_PROVIDER_DISPATCH', '');

    const studio = await createStudioApp({
      runInit: false,
      dependencies: {
        ...createFakeStores(),
        catalogStore: createFakeCatalogStore(),
        worker,
      },
    });

    const response = await studio.app.request('/api/health');
    expect(response.status).toBe(200);

    const payload = (await response.json()) as {
      worker: typeof workerStatus;
      providerDispatch: { hold: boolean };
      subscriptionHttp: { revision: string };
    };
    expect(payload.worker).toEqual(workerStatus);
    expect(payload.providerDispatch).toEqual({ hold: false });
    expect(payload.subscriptionHttp).toEqual({ revision: 'named_seconds_v1' });
    expect(worker.getWorkerStatus).toHaveBeenCalledTimes(2);
  });

  it('blocks Codex job creation before persistence when Runtime Doctor fails', async () => {
    const createJob = vi.fn(() => {
      throw new Error('job should not be persisted');
    });
    const stores = createFakeStores({
      createJob: createJob as unknown as StudioJobStore['createJob'],
    });
    const worker = createWorkerDependency();

    const studio = await createStudioApp({
      runInit: false,
      dependencies: {
        ...stores,
        catalogStore: createFakeCatalogStore(),
        worker,
        readCodexRuntimeDoctor: () =>
          createCodexRuntimeReport({
            status: 'blocked',
            canRunJobs: false,
            appServerSupported: false,
            recommendedAction: 'Use the OpenAI Codex desktop CLI binary.',
            issues: [
              {
                code: 'codex_cli_legacy',
                severity: 'error',
                message: 'Selected Codex CLI looks legacy.',
                action: 'Use the OpenAI Codex desktop CLI binary.',
              },
            ],
          }),
      },
    });

    const grokReadsBeforeJob = vi.mocked(readGrokRuntimeDoctor).mock.calls.length;
    const antigravityReadsBeforeJob = vi.mocked(readAntigravityRuntimeDoctor).mock.calls.length;

    const response = await studio.app.request('/api/jobs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: 'codex_imagegen', prompt: 'draw a lighthouse' }),
    });

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      code: 'provider_runtime_blocked',
      providerId: 'codex',
      diagnostics: expect.arrayContaining([expect.stringContaining('legacy')]),
    });
    expect(createJob).not.toHaveBeenCalled();
    expect(worker.enqueueJob).not.toHaveBeenCalled();
    expect(vi.mocked(readGrokRuntimeDoctor).mock.calls.length - grokReadsBeforeJob).toBe(1);
    expect(
      vi.mocked(readAntigravityRuntimeDoctor).mock.calls.length - antigravityReadsBeforeJob,
    ).toBe(1);
  });

  it('surfaces runtime start failures through the composition seam', async () => {
    const ensureAppServer = vi.fn(() => {
      throw new Error('unable to start app-server');
    });

    const studio = await createStudioApp({
      runInit: false,
      dependencies: {
        ...createFakeStores(),
        catalogStore: createFakeCatalogStore(),
        worker: createWorkerDependency(),
        ensureAppServer,
        readCodexRuntimeDoctor: () => createCodexRuntimeReport(),
      },
    });

    const response = await studio.app.request('/api/app-server/start', {
      method: 'POST',
    });

    expect(response.status).toBeGreaterThanOrEqual(500);
    expect(ensureAppServer).toHaveBeenCalledWith('user');
  });

  it('wires cancel conflict path through injected worker dependency', async () => {
    const activeJob = {
      id: 'job-active',
      workspaceId: 'default',
      kind: 'dry_run' as const,
      providerId: null,
      sourceSpec: null,
      status: 'running' as const,
      execution: null,
      originalPrompt: 'hello',
      expandedPrompt: null,
      finalPromptUsed: 'hello',
      error: null,
      createdAt: '2026-05-31T00:00:00.000Z',
      updatedAt: '2026-05-31T00:00:00.000Z',
      completedAt: null,
    };

    const getJobSpy = vi.fn((id: string) => (id === activeJob.id ? activeJob : null));
    const getJobMock: StudioJobStore['getJob'] = (id: string) => getJobSpy(id);
    const stores = createFakeStores({ getJob: getJobMock });
    const worker = createWorkerDependency();
    const cancelQueuedOrRunningJobMock = vi.fn(() => null);
    worker.cancelQueuedOrRunningJob = cancelQueuedOrRunningJobMock;

    const studio = await createStudioApp({
      runInit: false,
      dependencies: {
        ...stores,
        catalogStore: createFakeCatalogStore(),
        worker,
      },
    });

    const response = await studio.app.request(`/api/jobs/${activeJob.id}/cancel`, {
      method: 'POST',
    });

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toEqual({
      error: 'Job cannot be cancelled right now',
      errorText: { code: 'job.cancel' },
    });
    expect(getJobSpy).toHaveBeenCalledWith(activeJob.id);
    expect(cancelQueuedOrRunningJobMock).toHaveBeenCalledWith(activeJob.id);
  });

  it('serves provider snapshots without triggering another Runtime Doctor probe', async () => {
    const readCodexRuntimeDoctor = vi.fn(() => createCodexRuntimeReport());
    const studio = await createStudioApp({
      runInit: false,
      dependencies: {
        ...createFakeStores(),
        catalogStore: createFakeCatalogStore(),
        worker: createWorkerDependency(),
        readCodexRuntimeDoctor,
      },
    });

    await vi.waitFor(() => expect(readCodexRuntimeDoctor).toHaveBeenCalledTimes(1));
    const probeCountAfterStartup = readCodexRuntimeDoctor.mock.calls.length;

    expect((await studio.app.request('/api/providers')).status).toBe(200);
    expect((await studio.app.request('/api/providers/preflight')).status).toBe(200);
    const auth = await studio.app.request('/api/auth/codex');
    expect(auth.status).toBe(200);
    const authBody = await auth.json();
    expect(JSON.stringify(authBody)).not.toMatch(
      /accessToken|refreshToken|access_token|refresh_token/,
    );
    expect(readCodexRuntimeDoctor).toHaveBeenCalledTimes(probeCountAfterStartup);
    await studio.shutdown();
  });

  it('stops observing jobs on shutdown and drains run settles after the worker stops', async () => {
    let releaseSettle!: () => void;
    const settle = vi.fn(
      () =>
        new Promise<boolean>((resolve) => {
          releaseSettle = () => resolve(false);
        }),
    );
    const recipeId = 'example.fixture-workflow/poster';
    const job: Job = {
      id: 'poster-job',
      workspaceId: 'default',
      kind: 'image_generate',
      providerId: 'chatgpt',
      sourceSpec: createGenerationTaskSpec({
        id: 'poster-spec',
        task: 'image_generate',
        prompt: 'walk cycle row',
        recipeId,
        metadata: {
          extensionRun: {
            recipeId,
            runId: 'run-1',
            extensionId: 'example.fixture-workflow',
            ownerKey: 'owner-1',
            workspaceId: 'default',
          },
        },
        recipeParams: { runId: 'run-1' },
      }),
      status: 'completed',
      execution: null,
      originalPrompt: 'walk cycle row',
      expandedPrompt: null,
      finalPromptUsed: 'walk cycle row',
      error: null,
      createdAt: '2026-10-02T00:00:00.000Z',
      updatedAt: '2026-10-02T00:00:00.000Z',
      completedAt: '2026-10-02T00:00:00.000Z',
    };

    const worker = createWorkerDependency();
    const studio = await createStudioApp({
      runInit: false,
      dependencies: {
        ...createFakeStores({ getJob: (id) => ({ ...job, id }) }),
        catalogStore: createFakeCatalogStore(),
        worker,
      },
    });
    const runs = vi.mocked(createExtensionRuns).mock.results.at(-1)!.value;
    vi.spyOn(runs.participant, 'settle').mockImplementation(settle);

    publishEvent('job.completed', job);
    await vi.waitFor(() => expect(settle).toHaveBeenCalledTimes(1));
    let stopped = false;
    const shutdown = studio.shutdown().then(() => {
      stopped = true;
    });
    publishEvent('job.completed', { ...job, id: 'late-job' });
    await vi.waitFor(() => expect(worker.shutdown).toHaveBeenCalledTimes(1));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(stopped).toBe(false);

    releaseSettle();
    await shutdown;
    expect(settle).toHaveBeenCalledTimes(1);
  });

  it('stops the managed app-server once when shutdown is requested repeatedly', async () => {
    const stopAppServer = vi.fn(async () => {});
    const worker = createWorkerDependency();
    const studio = await createStudioApp({
      runInit: false,
      dependencies: {
        ...createFakeStores(),
        catalogStore: createFakeCatalogStore(),
        worker,
        stopAppServer,
      },
    });

    await Promise.all([studio.shutdown(), studio.shutdown()]);

    expect(worker.shutdown).toHaveBeenCalledTimes(1);
    expect(stopAppServer).toHaveBeenCalledTimes(1);
  });

  it('still stops the managed app-server when worker shutdown rejects', async () => {
    const stopAppServer = vi.fn(async () => {});
    const worker = createWorkerDependency();
    worker.shutdown = vi.fn(async () => {
      throw new Error('worker shutdown failed');
    });
    const studio = await createStudioApp({
      runInit: false,
      dependencies: {
        ...createFakeStores(),
        catalogStore: createFakeCatalogStore(),
        worker,
        stopAppServer,
      },
    });

    await expect(studio.shutdown()).rejects.toThrow('Studio shutdown did not complete cleanly');
    expect(stopAppServer).toHaveBeenCalledTimes(1);
  });

  it('serves the built UI and health from one origin when dist is present', async () => {
    const uiDistDir = mkdtempSync(path.join(os.tmpdir(), 'studio-app-ui-'));
    writeFileSync(path.join(uiDistDir, 'index.html'), '<html>one-origin</html>', 'utf8');
    mkdirSync(path.join(uiDistDir, 'assets'), { recursive: true });
    writeFileSync(path.join(uiDistDir, 'assets', 'app.js'), 'export {}', 'utf8');

    try {
      const studio = await createStudioApp({
        runInit: false,
        dependencies: {
          ...createFakeStores(),
          catalogStore: createFakeCatalogStore(),
          worker: createWorkerDependency(),
          uiDistDir,
          readCodexRuntimeDoctor: () => createCodexRuntimeReport(),
        },
      });

      const health = await studio.app.request('/api/health');
      expect(health.status).toBe(200);

      const ui = await studio.app.request('/');
      expect(ui.status).toBe(200);
      expect(await ui.text()).toContain('one-origin');

      const asset = await studio.app.request('/assets/app.js');
      expect(asset.status).toBe(200);

      const fileOrigin = await studio.app.request('/', {
        headers: { Origin: 'file://' },
      });
      expect(fileOrigin.status).toBe(403);

      await studio.shutdown();
    } finally {
      rmSync(uiDistDir, { recursive: true, force: true });
    }
  });
});
