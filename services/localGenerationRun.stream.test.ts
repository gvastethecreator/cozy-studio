import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import { DEFAULT_GENERATION_CONFIG } from '../constants';
import type { Job } from '../packages/shared/src';
import { StudioApiError } from './studio-api/http';
import { registerWildcardCombinationConfirmer } from './wildcardConfirmation';
import {
  getBuiltInProviderManifest,
  setExtensionProviderManifests,
} from '../packages/shared/src/providers/registry';
import { t } from '../lib/i18n';
import {
  observeAcceptedGenerationJob,
  runLocalGeneration,
  runLocalGenerationWithLifecycle,
} from './localGenerationRun';

const mocks = vi.hoisted(() => {
  const stream = {
    onJobUpdate: vi.fn(),
    onAssetAdded: vi.fn(),
    onCatalogChanged: vi.fn(),
    onWorkflowRunUpdated: vi.fn(),
    onLogAdded: vi.fn(),
    onOnboardingStage: vi.fn(),
    onOnboardingProbe: vi.fn(),
    onAuthUpdated: vi.fn(),
    onConnectionChange: vi.fn(),
    close: vi.fn(),
  };

  return {
    stream,
    createStudioEventStream: vi.fn(() => stream),
    watchJob: vi.fn(async () => ({
      id: 'job-1',
      workspaceId: 'default',
      kind: 'image_generate',
      providerId: 'codex',
      sourceSpec: null,
      status: 'completed',
      execution: null,
      originalPrompt: 'prompt',
      expandedPrompt: null,
      finalPromptUsed: 'prompt',
      error: null,
      createdAt: '2026-06-19T00:00:00.000Z',
      updatedAt: '2026-06-19T00:00:00.000Z',
      completedAt: '2026-06-19T00:00:01.000Z',
    })),
    createJobFixture: vi.fn(async (): Promise<Job> => ({
      id: 'job-1',
      workspaceId: 'default',
      kind: 'image_generate',
      providerId: 'codex',
      sourceSpec: null,
      status: 'queued',
      execution: null,
      originalPrompt: 'prompt',
      expandedPrompt: null,
      finalPromptUsed: 'prompt',
      error: null,
      createdAt: '2026-06-19T00:00:00.000Z',
      updatedAt: '2026-06-19T00:00:00.000Z',
      completedAt: null,
    })),
    createStudioJobBatch: vi.fn(),
    resolveWildcardPrompt: vi.fn(),
    getStudioJobBatchSummary: vi.fn(),
    cancelStudioJob: vi.fn(async (_jobId: string) => ({ status: 'cancelled' })),
    queryCatalog: vi.fn(async () => ({
      images: [
        {
          id: 'asset-1',
          libraryId: 'library-1',
          filePath: 'outputs/asset-1.webp',
          thumbnailPath: 'outputs/thumbs/asset-1.webp',
          publicUrl: '/library/asset-1.webp',
          thumbnailUrl: '/library/thumbs/asset-1.webp',
          prompt: 'prompt',
          negativePrompt: null,
          aspectRatio: '1:1',
          imageSize: '1K',
          width: 1024,
          height: 1024,
          mimeType: 'image/webp',
          fileSizeBytes: 1024,
          jobId: 'job-1',
          workspaceId: 'workspace-1',
          batchId: 'batch-1',
          recipeId: null,
          isFavorite: false,
          isDeleted: false,
          deletedAt: null,
          tags: [],
          generationConfig: null,
          createdAt: '2026-06-19T00:00:01.000Z',
        },
      ],
      total: 1,
      hasMore: false,
    })),
  };
});

vi.mock('./studioEventSource', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./studioEventSource')>()),
  createStudioEventStream: mocks.createStudioEventStream,
  watchJob: mocks.watchJob,
}));

vi.mock('./studio-api/jobs', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./studio-api/jobs')>()),
  cancelStudioJob: mocks.cancelStudioJob,
  createStudioJobBatch: mocks.createStudioJobBatch,
  getStudioJobBatchSummary: mocks.getStudioJobBatchSummary,
}));

vi.mock('./studio-api/settings', () => ({
  getEditableStudioSettings: vi.fn(async () => ({
    defaultProviderId: 'codex',
    providerDefaults: {},
  })),
}));

vi.mock('./studio-api/wildcards', () => ({
  resolveWildcardPrompt: mocks.resolveWildcardPrompt,
}));

vi.mock('./studio-api/catalog', () => ({
  queryCatalog: mocks.queryCatalog,
}));

vi.mock('../lib/recipeModules', () => ({
  buildGenerationTaskSpecFromRecipe: vi.fn(({ id, providerId, task, config }) => ({
    id,
    providerId,
    task: task ?? 'image_generate',
    config,
    metadata: {},
  })),
  resolveRecipeAttachmentRole: vi.fn(() => 'reference'),
  resolveRecipeVariationScope: vi.fn(() => 'open'),
}));

describe('accepted batch observation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('closes an owned stream and leaves an injected stream open', async () => {
    const job = await mocks.createJobFixture();
    await observeAcceptedGenerationJob({ job, batchId: 'batch-1' });
    expect(mocks.createStudioEventStream).toHaveBeenCalledTimes(1);
    expect(mocks.stream.close).toHaveBeenCalledTimes(1);
    mocks.stream.close.mockClear();
    await observeAcceptedGenerationJob({ job, batchId: 'batch-1', stream: mocks.stream });
    expect(mocks.createStudioEventStream).toHaveBeenCalledTimes(1);
    expect(mocks.stream.close).not.toHaveBeenCalled();
  });

  it('cancels every accepted member when the acknowledgement arrives after abort', async () => {
    const job = await mocks.createJobFixture();
    let accept!: (value: unknown) => void;
    mocks.createStudioJobBatch.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          accept = resolve;
        }),
    );
    const controller = new AbortController();
    const run = runLocalGeneration({
      config: { ...DEFAULT_GENERATION_CONFIG, batchCount: 2 },
      workspaceId: 'default',
      signal: controller.signal,
    });
    await vi.waitFor(() => expect(mocks.createStudioJobBatch).toHaveBeenCalledTimes(1));
    controller.abort();
    accept({ id: 'batch-late', jobs: [job, { ...job, id: 'job-2' }] });
    await expect(run).rejects.toMatchObject({ name: 'AbortError' });
    expect(mocks.cancelStudioJob.mock.calls.map(([id]) => id)).toEqual(['job-1', 'job-2']);
    expect(mocks.watchJob).not.toHaveBeenCalled();
  });

  it('keeps a fully successful batch complete when its counts cannot be read', async () => {
    const job = await mocks.createJobFixture();
    mocks.createStudioJobBatch.mockResolvedValueOnce({ id: 'batch-full', jobs: [job] });
    mocks.getStudioJobBatchSummary.mockRejectedValueOnce(new Error('Network hiccup'));
    const outcome = await runLocalGenerationWithLifecycle({
      config: DEFAULT_GENERATION_CONFIG,
      workspaceId: 'default',
    });
    expect(outcome).toMatchObject({ status: 'completed', result: { batch: null, partial: false } });
  });

  it('keeps every batch member in the requested workspace and retains partial success', async () => {
    const job = await mocks.createJobFixture();
    mocks.createStudioJobBatch.mockResolvedValueOnce({
      id: 'batch-partial',
      jobs: [job, { ...job, id: 'job-2' }],
    });
    mocks.watchJob.mockRejectedValueOnce(new Error('Provider rejected one item'));
    mocks.getStudioJobBatchSummary.mockResolvedValueOnce({
      id: 'batch-partial',
      requestedCount: 2,
      status: 'partial',
      counts: { completed: 1, failed: 1, queued: 0, running: 0, cancelled: 0, needs_review: 0 },
    });
    const outcome = await runLocalGenerationWithLifecycle({
      config: { ...DEFAULT_GENERATION_CONFIG, batchCount: 2 },
      workspaceId: 'workspace-selected',
    });
    expect(outcome).toMatchObject({
      status: 'partial',
      result: {
        batchId: 'batch-partial',
        generatedCount: 1,
        batch: { requestedCount: 2, counts: { completed: 1, failed: 1 } },
        images: [{ id: 'asset-1' }],
      },
    });
    const request = mocks.createStudioJobBatch.mock.calls[0][0];
    expect(request.items).toHaveLength(2);
    for (const item of request.items) {
      expect(item.workspaceId).toBe('workspace-selected');
      expect(item).not.toHaveProperty('projectId');
    }
    expect(request.requestId).toMatch(/^batch-/);
    expect(mocks.createStudioJobBatch).toHaveBeenCalledTimes(1);

    // A short name can resolve to a different list without the selected style. Reconfirm
    // if that list has grown while the user was reading the estimate.
    mocks.resolveWildcardPrompt.mockResolvedValueOnce({
      seed: 0,
      issues: [],
      combinations: { count: 2, tooMany: false, limit: 16 },
    });
    const confirm = vi.fn().mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    onTestFinished(registerWildcardCombinationConfirmer(confirm));
    mocks.createStudioJobBatch.mockRejectedValueOnce(
      new StudioApiError('Count changed', {
        status: 400,
        code: 'wildcard_combinations',
        payload: { combinations: 3 },
      }),
    );
    const declined = await runLocalGenerationWithLifecycle({
      config: {
        ...DEFAULT_GENERATION_CONFIG,
        prompt: '@{subject}',
        wildcardMode: 'everyCombination',
        codexImageModel: 'gpt-image-2',
        recipeParams: {
          selectedStyleDraft: [
            { packId: 'example.a', preset: { id: 'print' }, enabled: false },
            { packId: 'example.b', preset: { id: 'print', category: 'Ink' } },
          ],
        },
      },
      providerId: 'chatgpt',
      workspaceId: 'workspace-selected',
    });
    expect(mocks.resolveWildcardPrompt).toHaveBeenCalledWith({
      prompt: '@{subject}',
      mode: 'everyCombination',
      context: { packIds: ['example.b'], presetIds: ['example.b/print'], categories: ['ink'] },
    });
    expect(confirm.mock.calls.map(([plan]) => plan)).toMatchObject([
      { jobs: 2, providerId: 'chatgpt', model: 'gpt-image-2' },
      { jobs: 3, providerId: 'chatgpt', model: 'gpt-image-2' },
    ]);
    expect(declined.status).toBe('cancelled');
    expect(mocks.createStudioJobBatch).toHaveBeenCalledTimes(2);
    const wildcards = { mode: 'everyCombination', seed: 0, confirmJobs: 2 };
    expect(mocks.createStudioJobBatch.mock.calls[1][0].items).toMatchObject([
      { wildcards },
      { wildcards },
    ]);

    // The destination changed under an open estimate. Neither the new policy nor the
    // default provider in Settings may take over the batch that was just confirmed.
    const providerId = 'example.vendor/image';
    const extension = {
      ...getBuiltInProviderManifest('fal'),
      origin: 'extension' as const,
      id: providerId,
      approvalId: 'a'.repeat(64),
    };
    setExtensionProviderManifests([extension]);
    onTestFinished(() => setExtensionProviderManifests([]));
    mocks.resolveWildcardPrompt.mockResolvedValueOnce({
      seed: 1,
      issues: [],
      combinations: { count: 2, tooMany: false, limit: 16 },
    });
    confirm.mockImplementationOnce(async () => {
      setExtensionProviderManifests([{ ...extension, approvalId: 'b'.repeat(64) }]);
      return true;
    });
    await expect(
      runLocalGeneration({
        workspaceId: 'workspace-selected',
        providerId,
        expectedProviderApprovalId: extension.approvalId,
        config: {
          ...DEFAULT_GENERATION_CONFIG,
          prompt: '@{subject}',
          wildcardMode: 'everyCombination',
        },
      }),
    ).rejects.toThrow(t('extensions.provider.changed'));
    expect(confirm.mock.calls[2]?.[0]).toMatchObject({ providerId, jobs: 2 });
    expect(mocks.createStudioJobBatch).toHaveBeenCalledTimes(2);
  });
});
