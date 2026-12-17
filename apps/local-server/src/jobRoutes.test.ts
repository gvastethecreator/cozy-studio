import { describe, expect, it, vi } from 'vitest';
import {
  createGenerationTaskSpec,
  type GenerationTaskSpec,
  type Job,
  type JobDetailResponse,
  type StudioEvent,
  type UnknownStudioEvent,
} from '../../../packages/shared/src';
import { createDefaultEditableStudioSettings } from '../../../packages/shared/src/studioSettings';
import { createJobRoutes } from './jobRoutes';

function isReferenceProcessingError(
  _error: unknown,
): _error is { message: string; referenceName: string | null; reason: string } {
  return false;
}

function publishEvent(type: string, payload: unknown): StudioEvent | UnknownStudioEvent {
  return {
    type,
    payload,
    createdAt: '2026-05-29T00:00:00.000Z',
  };
}

function createJob(overrides: Partial<Job> = {}): Job {
  return {
    id: overrides.id ?? 'job-1',
    workspaceId: overrides.workspaceId ?? 'default',
    kind: overrides.kind ?? 'codex_imagegen',
    providerId: overrides.providerId ?? 'codex',
    sourceSpec: overrides.sourceSpec ?? null,
    status: overrides.status ?? 'queued',
    execution: overrides.execution ?? {
      model: 'gpt-5.4',
      reasoningEffort: 'low',
      providerOptions: { codex: { transport: 'codex_app_server' } },
    },
    originalPrompt: overrides.originalPrompt ?? 'orig',
    expandedPrompt: overrides.expandedPrompt ?? null,
    finalPromptUsed: overrides.finalPromptUsed ?? 'orig',
    error: overrides.error ?? null,
    createdAt: overrides.createdAt ?? '2026-05-29T00:00:00.000Z',
    updatedAt: overrides.updatedAt ?? '2026-05-29T00:00:00.000Z',
    completedAt: overrides.completedAt ?? null,
    ...(overrides.remoteExecution && { remoteExecution: overrides.remoteExecution }),
  };
}

type CreateJobInput = {
  id: string;
  workspaceId?: string | null;
  kind: Job['kind'];
  providerId: Job['providerId'];
  sourceSpec: GenerationTaskSpec | null;
  prompt: string;
  execution: Job['execution'];
};

function createSourceSpec(
  overrides: Partial<Parameters<typeof createGenerationTaskSpec>[0]> = {},
): GenerationTaskSpec {
  return createGenerationTaskSpec({
    id: overrides.id ?? 'spec-1',
    task: overrides.task ?? 'image_generate',
    providerId: overrides.providerId ?? 'codex',
    prompt: overrides.prompt ?? 'draw a lighthouse',
    negativePrompt: overrides.negativePrompt,
    recipeId: overrides.recipeId,
    recipeParams: overrides.recipeParams,
    stylePresetId: overrides.stylePresetId,
    assets: overrides.assets,
    output: overrides.output,
    metadata: overrides.metadata,
  });
}

function createJobDetail(job: Job): JobDetailResponse {
  return {
    job,
    events: [],
    turn: null,
    transcriptEntries: [],
    catalogImages: [],
    metrics: {
      timings: [],
      tokenUsage: null,
      estimatedPromptTokens: 0,
    },
    traceSummary: {
      providerId: job.providerId,
      model: job.execution?.model ?? null,
      task: job.kind,
      status: job.status,
      durationMs: null,
      assetCount: 0,
      tokenUsage: null,
      transcriptPath: null,
      completedAt: job.completedAt,
    },
  };
}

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

describe('jobRoutes', () => {
  it('lists jobs and returns detail when found', async () => {
    const job = createJob({ id: 'job-1' });
    const page = {
      ...emptyJobPage,
      open: [{ ...job, recipeId: null, aspectRatio: null, promptPreview: 'orig' }],
    };
    const listJobs = vi.fn(() => page);
    const routes = createJobRoutes({
      listJobs,
      getJob: () => null,
      getJobDetail: async (jobId) => (jobId === 'job-1' ? createJobDetail(job) : null),
      cancelQueuedOrRunningJob: () => null,
      createJobId: () => 'job-new',
      createJob: () => job,
      updateJobFinalPrompt: () => null,
      processReferences: async () => ({ augmentedPrompt: 'x', persistedRefs: [] }),
      hydrateSourceSpecAssetPaths: (sourceSpec) => sourceSpec,

      readLibraryDir: () => 'D:/library',
      resolveProviderExecutionBlocker: () => null,
      isReferenceProcessingError,
      publishEvent,
      logJobCreated: () => {},
      enqueueJob: () => {},
    });

    const listResponse = await routes.request('/');
    expect(listResponse.status).toBe(200);
    await expect(listResponse.json()).resolves.toEqual(page);

    await routes.request('/?workspaceId=space-a&status=failed&limit=2&cursor=next');
    expect(listJobs).toHaveBeenLastCalledWith({
      workspaceId: 'space-a',
      status: 'failed',
      limit: 2,
      cursor: 'next',
    });
    await routes.request('/?status=active');
    expect(listJobs).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'active' }));
    await routes.request('/?status=needs_review');
    expect(listJobs).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'needs_review' }));
    for (const query of ['status=stuck', 'limit=0', 'limit=101', 'limit=no']) {
      expect((await routes.request(`/?${query}`)).status).toBe(400);
    }

    const detailResponse = await routes.request('/job-1');
    expect(detailResponse.status).toBe(200);
    await expect(detailResponse.json()).resolves.toEqual(expect.objectContaining({ job }));

    const missingResponse = await routes.request('/missing');
    expect(missingResponse.status).toBe(404);
  });

  it('cancels queued jobs and keeps terminal jobs unchanged', async () => {
    const queued = createJob({ id: 'job-q', status: 'queued' });
    const cancelled = createJob({ id: 'job-q', status: 'cancelled' });
    const completed = createJob({ id: 'job-done', status: 'completed' });

    const getJob = vi.fn<(...args: [string]) => Job | null>().mockImplementation((jobId) => {
      if (jobId === 'job-q') return queued;
      if (jobId === 'job-done') return completed;
      return null;
    });

    const cancelQueuedOrRunningJob = vi
      .fn<(...args: [string]) => Job | null>()
      .mockImplementation((jobId) => (jobId === 'job-q' ? cancelled : null));

    const routes = createJobRoutes({
      listJobs: () => emptyJobPage,
      getJob,
      getJobDetail: async () => null,
      cancelQueuedOrRunningJob,
      createJobId: () => 'job-new',
      createJob: () => queued,
      updateJobFinalPrompt: () => null,
      processReferences: async () => ({ augmentedPrompt: 'x', persistedRefs: [] }),
      hydrateSourceSpecAssetPaths: (sourceSpec) => sourceSpec,

      readLibraryDir: () => 'D:/library',
      resolveProviderExecutionBlocker: () => null,
      isReferenceProcessingError,
      publishEvent,
      logJobCreated: () => {},
      enqueueJob: () => {},
    });

    const cancelledResponse = await routes.request('/job-q/cancel', { method: 'POST' });
    expect(cancelledResponse.status).toBe(200);
    await expect(cancelledResponse.json()).resolves.toEqual(cancelled);

    const terminalResponse = await routes.request('/job-done/cancel', { method: 'POST' });
    expect(terminalResponse.status).toBe(200);
    await expect(terminalResponse.json()).resolves.toEqual(completed);

    const missingResponse = await routes.request('/missing/cancel', { method: 'POST' });
    expect(missingResponse.status).toBe(404);
  });

  it('requeues failed jobs in place without creating a duplicate job', async () => {
    const failed = createJob({
      id: 'job-failed',
      status: 'failed',
      error: 'Unable to connect to ws://127.0.0.1:17224',
      completedAt: '2026-05-29T00:01:00.000Z',
    });
    const requeued = createJob({
      id: 'job-failed',
      status: 'queued',
      error: null,
      completedAt: null,
      updatedAt: '2026-05-29T00:02:00.000Z',
    });
    const createJobFn = vi.fn(() => createJob({ id: 'job-new' }));
    const requeueJob = vi.fn<(...args: [string]) => Job | null>().mockReturnValue(requeued);
    const enqueueJob = vi.fn();
    const publishEvent = vi.fn();

    const routes = createJobRoutes({
      listJobs: () => emptyJobPage,
      getJob: (jobId) => (jobId === 'job-failed' ? failed : null),
      getJobDetail: async () => null,
      requeueJob,
      cancelQueuedOrRunningJob: () => null,
      createJobId: () => 'job-new',
      createJob: createJobFn,
      updateJobFinalPrompt: () => null,
      processReferences: async () => ({ augmentedPrompt: 'x', persistedRefs: [] }),
      hydrateSourceSpecAssetPaths: (sourceSpec) => sourceSpec,

      readLibraryDir: () => 'D:/library',
      resolveProviderExecutionBlocker: () => null,
      isReferenceProcessingError,
      publishEvent,
      logJobCreated: () => {},
      enqueueJob,
    });

    const response = await routes.request('/job-failed/retry', { method: 'POST' });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual(requeued);
    expect(createJobFn).not.toHaveBeenCalled();
    expect(requeueJob).toHaveBeenCalledWith('job-failed', { attempt: 1, status: 'failed' });
    expect(publishEvent).toHaveBeenCalledWith('job.progress', requeued);
    expect(enqueueJob).toHaveBeenCalledWith(requeued);
  });

  it('marks a non-resumable Review job as failed and refuses a job Studio can resume', async () => {
    const review = createJob({
      id: 'job-review',
      providerId: 'chatgpt',
      status: 'needs_review',
      remoteExecution: { providerId: 'chatgpt', phase: 'submitting', startedAt: 1 },
    });
    const resumable = createJob({
      id: 'job-comfy',
      providerId: 'comfy',
      status: 'needs_review',
      remoteExecution: {
        providerId: 'comfy',
        runtimeIdentity: 'local',
        promptId: 'prompt-1',
        phase: 'accepted',
        startedAt: 1,
      },
    });
    const customResumable = createJob({
      id: 'job-custom-comfy',
      providerId: 'custom.comfy-1',
      status: 'needs_review',
      remoteExecution: {
        providerId: 'custom.comfy-1',
        runtimeIdentity: 'local',
        promptId: 'prompt-2',
        phase: 'accepted',
        startedAt: 1,
      },
    });
    const failed = createJob({ id: 'job-review', providerId: 'chatgpt', status: 'failed' });
    const markReviewJobFailed = vi.fn(() => failed);
    const publishEvent = vi.fn();
    const jobs: Record<string, Job> = {
      'job-review': review,
      'job-comfy': resumable,
      'job-custom-comfy': customResumable,
    };
    const routes = createJobRoutes({
      listJobs: () => emptyJobPage,
      getJob: (jobId) => jobs[jobId] ?? null,
      getJobDetail: async () => null,
      markReviewJobFailed,
      cancelQueuedOrRunningJob: () => null,
      createJobId: () => 'job-new',
      createJob: () => createJob({ id: 'job-new' }),
      updateJobFinalPrompt: () => null,
      processReferences: async () => ({ augmentedPrompt: 'x', persistedRefs: [] }),
      hydrateSourceSpecAssetPaths: (sourceSpec) => sourceSpec,
      readLibraryDir: () => 'D:/library',
      resolveProviderExecutionBlocker: () => null,
      isReferenceProcessingError,
      publishEvent,
      logJobCreated: () => {},
      enqueueJob: vi.fn(),
    });

    const marked = await routes.request('/job-review/mark-failed', { method: 'POST' });
    expect(marked.status).toBe(200);
    await expect(marked.json()).resolves.toEqual(failed);
    expect(markReviewJobFailed).toHaveBeenCalledWith('job-review');
    expect(publishEvent).toHaveBeenCalledWith('job.failed', failed);

    const refused = await routes.request('/job-comfy/mark-failed', { method: 'POST' });
    expect(refused.status).toBe(409);
    await expect(refused.json()).resolves.toMatchObject({ code: 'invalid_mark_failed_status' });
    const refusedCustom = await routes.request('/job-custom-comfy/mark-failed', { method: 'POST' });
    expect(refusedCustom.status).toBe(409);
    await expect(refusedCustom.json()).resolves.toMatchObject({
      code: 'invalid_mark_failed_status',
    });
    expect(markReviewJobFailed).toHaveBeenCalledTimes(1);
  });

  it('rejects retry for completed jobs so regeneration does not copy finished work', async () => {
    const completed = createJob({ id: 'job-done', status: 'completed' });
    const enqueueJob = vi.fn();

    const routes = createJobRoutes({
      listJobs: () => emptyJobPage,
      getJob: (jobId) => (jobId === 'job-done' ? completed : null),
      getJobDetail: async () => null,
      requeueJob: () => createJob(),
      cancelQueuedOrRunningJob: () => null,
      createJobId: () => 'job-new',
      createJob: () => createJob({ id: 'job-new' }),
      updateJobFinalPrompt: () => null,
      processReferences: async () => ({ augmentedPrompt: 'x', persistedRefs: [] }),
      hydrateSourceSpecAssetPaths: (sourceSpec) => sourceSpec,

      readLibraryDir: () => 'D:/library',
      resolveProviderExecutionBlocker: () => null,
      isReferenceProcessingError,
      publishEvent,
      logJobCreated: () => {},
      enqueueJob,
    });

    const response = await routes.request('/job-done/retry', { method: 'POST' });

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({
      code: 'invalid_retry_status',
      status: 'completed',
    });
    expect(enqueueJob).not.toHaveBeenCalled();
  });

  it('blocks retry before requeue when provider runtime preflight fails', async () => {
    const failed = createJob({ id: 'job-failed', status: 'failed', providerId: 'codex' });
    const requeueJob = vi.fn();
    const enqueueJob = vi.fn();

    const routes = createJobRoutes({
      listJobs: () => emptyJobPage,
      getJob: (jobId) => (jobId === 'job-failed' ? failed : null),
      getJobDetail: async () => null,
      requeueJob,
      cancelQueuedOrRunningJob: () => null,
      createJobId: () => 'job-new',
      createJob: () => createJob({ id: 'job-new' }),
      updateJobFinalPrompt: () => null,
      processReferences: async () => ({ augmentedPrompt: 'x', persistedRefs: [] }),
      hydrateSourceSpecAssetPaths: (sourceSpec) => sourceSpec,

      readLibraryDir: () => 'D:/library',
      resolveProviderExecutionBlocker: () => ({
        error: 'Provider cannot execute jobs yet.',
        code: 'provider_runtime_blocked',
        providerId: 'codex',
        status: 'not_configured',
        detail: 'Use the OpenAI Codex desktop CLI binary.',
      }),
      isReferenceProcessingError,
      publishEvent,
      logJobCreated: () => {},
      enqueueJob,
    });

    const response = await routes.request('/job-failed/retry', { method: 'POST' });

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: 'Provider cannot execute jobs yet.',
      providerId: 'codex',
    });
    expect(requeueJob).not.toHaveBeenCalled();
    expect(enqueueJob).not.toHaveBeenCalled();
  });

  it('blocks Grok retry when the stored job uses an unsupported ratio', async () => {
    const failed = createJob({
      id: 'job-grok-failed',
      status: 'failed',
      providerId: 'grok',
      sourceSpec: createSourceSpec({
        providerId: 'grok',
        output: { count: 1, aspectRatio: '2:3' },
      }),
      execution: { model: 'grok-4.6', reasoningEffort: 'low', serviceTier: null },
    });
    const requeueJob = vi.fn();
    const enqueueJob = vi.fn();

    const routes = createJobRoutes({
      listJobs: () => emptyJobPage,
      getJob: (jobId) => (jobId === 'job-grok-failed' ? failed : null),
      getJobDetail: async () => null,
      requeueJob,
      cancelQueuedOrRunningJob: () => null,
      createJobId: () => 'job-new',
      createJob: () => createJob({ id: 'job-new' }),
      updateJobFinalPrompt: () => null,
      processReferences: async () => ({ augmentedPrompt: 'x', persistedRefs: [] }),
      hydrateSourceSpecAssetPaths: (sourceSpec) => sourceSpec,

      readLibraryDir: () => 'D:/library',
      readGrokAvailableModels: () => ['grok-4.6'],
      resolveProviderExecutionBlocker: () => null,
      isReferenceProcessingError,
      publishEvent,
      logJobCreated: () => {},
      enqueueJob,
    });

    const response = await routes.request('/job-grok-failed/retry', { method: 'POST' });

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      code: 'invalid_grok_aspect_ratio',
    });
    expect(requeueJob).not.toHaveBeenCalled();
    expect(enqueueJob).not.toHaveBeenCalled();
  });

  it('creates jobs with reference processing and provider blocker checks', async () => {
    const publishEvent = vi.fn();
    const enqueueJob = vi.fn();
    const logJobCreated = vi.fn();
    const createJobFn = vi.fn((input: CreateJobInput) =>
      createJob({
        id: input.id,
        kind: input.kind,
        providerId: input.providerId,
        sourceSpec: input.sourceSpec,
        originalPrompt: input.prompt,
        finalPromptUsed: input.prompt,
      }),
    );
    const created = createJob({ id: 'job-new', kind: 'image_generate' });

    const routes = createJobRoutes({
      listJobs: () => emptyJobPage,
      getJob: () => null,
      getJobDetail: async () => null,
      cancelQueuedOrRunningJob: () => null,
      createJobId: () => 'job-new',
      createJob: createJobFn,
      updateJobFinalPrompt: () => created,
      processReferences: async () => ({
        augmentedPrompt: 'draw a lighthouse with refs',
        persistedRefs: [{ id: 'ref-1' }],
      }),
      hydrateSourceSpecAssetPaths: (sourceSpec) => sourceSpec,

      readLibraryDir: () => 'D:/library',
      resolveProviderExecutionBlocker: (providerId) =>
        providerId === 'blocked' ? { error: 'provider_blocked' } : null,
      isReferenceProcessingError: (
        error,
      ): error is { message: string; referenceName: string | null; reason: string } =>
        typeof error === 'object' && error !== null && 'reason' in error,
      publishEvent,
      logJobCreated,
      enqueueJob,
      readEditableSettings: () => ({
        ...createDefaultEditableStudioSettings(),
        chatgptCreditSpend: 'ask',
      }),
      readChatgptUsageStatus: async () => ({
        state: 'credits',
        windowPercentLeft: 0,
        windowLabel: 'Weekly',
        resetsAt: null,
        creditBalance: 12,
        creditsUnlimited: false,
      }),
    });

    // The route passes the user's confirmation to the credits check; without it Studio asks.
    const chatgptJob = { kind: 'image_generate', providerId: 'chatgpt', prompt: 'draw' };
    const asked = await routes.request('/', {
      method: 'POST',
      body: JSON.stringify(chatgptJob),
      headers: { 'Content-Type': 'application/json' },
    });
    expect(asked.status).toBe(409);
    expect(await asked.json()).toMatchObject({ code: 'chatgpt_credits_confirmation_required' });
    const confirmed = await routes.request('/', {
      method: 'POST',
      body: JSON.stringify({ ...chatgptJob, confirmCreditSpend: true }),
      headers: { 'Content-Type': 'application/json' },
    });
    expect(confirmed.status).toBe(201);
    expect(createJobFn).toHaveBeenLastCalledWith(
      expect.objectContaining({ providerId: 'chatgpt' }),
    );

    const blockedResponse = await routes.request('/', {
      method: 'POST',
      body: JSON.stringify({ kind: 'codex_imagegen', prompt: 'x', providerId: 'blocked' }),
      headers: { 'Content-Type': 'application/json' },
    });
    expect(blockedResponse.status).toBe(400);

    const createResponse = await routes.request('/', {
      method: 'POST',
      body: JSON.stringify({
        kind: 'codex_imagegen',
        prompt: 'draw a lighthouse',
        sourceSpec: createSourceSpec(),
      }),
      headers: { 'Content-Type': 'application/json' },
    });

    expect(createResponse.status).toBe(201);
    await expect(createResponse.json()).resolves.toEqual(created);
    expect(createJobFn).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'image_generate', providerId: 'codex' }),
    );
    expect(publishEvent).toHaveBeenCalledWith('job.created', created);
    expect(logJobCreated).toHaveBeenCalledWith('image_generate', 'job-new');
    expect(enqueueJob).toHaveBeenCalledWith(created);

    const invalidPromptResponse = await routes.request('/', {
      method: 'POST',
      body: JSON.stringify({ kind: 'codex_imagegen', prompt: '   ' }),
      headers: { 'Content-Type': 'application/json' },
    });
    expect(invalidPromptResponse.status).toBe(400);
  });

  it('rejects invalid local queued batch ids before enqueue', async () => {
    const enqueueJob = vi.fn();
    const routes = createJobRoutes({
      listJobs: () => emptyJobPage,
      getJob: () => null,
      getJobDetail: async () => null,
      cancelQueuedOrRunningJob: () => null,
      createJobId: () => 'job-new',
      createJob: () => createJob({ id: 'job-new' }),
      updateJobFinalPrompt: () => null,
      processReferences: async () => ({
        augmentedPrompt: 'draw a lighthouse',
        persistedRefs: [],
      }),
      hydrateSourceSpecAssetPaths: (sourceSpec) => sourceSpec,

      readLibraryDir: () => 'D:/library',
      resolveProviderExecutionBlocker: () => null,
      isReferenceProcessingError,
      publishEvent,
      logJobCreated: () => {},
      enqueueJob,
    });

    const response = await routes.request('/', {
      method: 'POST',
      body: JSON.stringify({
        kind: 'image_generate',
        prompt: 'draw a lighthouse',
        sourceSpec: createSourceSpec({
          id: 'spec-legacy',
          metadata: { workspaceId: 'workspace-1', batchId: '1234-invalid' },
        }),
      }),
      headers: { 'Content-Type': 'application/json' },
    });

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      code: 'invalid_spec_id',
      error: 'Invalid Generation Task Spec',
      issues: expect.arrayContaining([expect.objectContaining({ code: 'invalid_batch_id' })]),
    });
    expect(enqueueJob).not.toHaveBeenCalled();
  });

  it('rejects provider mismatch between job request and source spec', async () => {
    const enqueueJob = vi.fn();
    const routes = createJobRoutes({
      listJobs: () => emptyJobPage,
      getJob: () => null,
      getJobDetail: async () => null,
      cancelQueuedOrRunningJob: () => null,
      createJobId: () => 'job-new',
      createJob: () => createJob({ id: 'job-new' }),
      updateJobFinalPrompt: () => null,
      processReferences: async () => ({
        augmentedPrompt: 'draw a lighthouse',
        persistedRefs: [],
      }),
      hydrateSourceSpecAssetPaths: (sourceSpec) => sourceSpec,

      readLibraryDir: () => 'D:/library',
      resolveProviderExecutionBlocker: () => null,
      isReferenceProcessingError,
      publishEvent,
      logJobCreated: () => {},
      enqueueJob,
    });

    const response = await routes.request('/', {
      method: 'POST',
      body: JSON.stringify({
        kind: 'image_generate',
        providerId: 'google',
        prompt: 'draw a lighthouse',
        sourceSpec: createSourceSpec({ providerId: 'codex' }),
      }),
      headers: { 'Content-Type': 'application/json' },
    });

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      code: 'invalid_provider',
      field: 'sourceSpec.providerId',
    });
    expect(enqueueJob).not.toHaveBeenCalled();
  });

  it('rejects malformed JSON and invalid boundary payloads', async () => {
    const enqueueJob = vi.fn();
    const routes = createJobRoutes({
      listJobs: () => emptyJobPage,
      getJob: () => null,
      getJobDetail: async () => null,
      cancelQueuedOrRunningJob: () => null,
      createJobId: () => 'job-new',
      createJob: () => createJob({ id: 'job-new' }),
      updateJobFinalPrompt: () => null,
      processReferences: async () => ({
        augmentedPrompt: 'draw a lighthouse',
        persistedRefs: [],
      }),
      hydrateSourceSpecAssetPaths: (sourceSpec) => sourceSpec,

      readLibraryDir: () => 'D:/library',
      resolveProviderExecutionBlocker: () => null,
      isReferenceProcessingError,
      publishEvent,
      logJobCreated: () => {},
      enqueueJob,
    });

    const malformedJson = await routes.request('/', {
      method: 'POST',
      body: '{"kind":"codex_imagegen",',
      headers: { 'Content-Type': 'application/json' },
    });
    expect(malformedJson.status).toBe(400);
    await expect(malformedJson.json()).resolves.toMatchObject({
      code: 'invalid_json',
    });

    const invalidPayload = await routes.request('/', {
      method: 'POST',
      body: JSON.stringify({ kind: 123, prompt: 'draw a lighthouse' }),
      headers: { 'Content-Type': 'application/json' },
    });
    expect(invalidPayload.status).toBe(400);
    await expect(invalidPayload.json()).resolves.toMatchObject({
      code: 'invalid_request_body',
    });
    expect(enqueueJob).not.toHaveBeenCalled();
  });

  it('returns structured 400 for malformed source specs without enqueue', async () => {
    const enqueueJob = vi.fn();
    const processReferences = vi.fn(async () => ({
      augmentedPrompt: 'draw',
      persistedRefs: [],
    }));
    const routes = createJobRoutes({
      listJobs: () => emptyJobPage,
      getJob: () => null,
      getJobDetail: async () => null,
      cancelQueuedOrRunningJob: () => null,
      createJobId: () => 'job-new',
      createJob: () => createJob({ id: 'job-new' }),
      updateJobFinalPrompt: () => null,
      processReferences,
      hydrateSourceSpecAssetPaths: (sourceSpec) => sourceSpec,

      readLibraryDir: () => 'D:/library',
      resolveProviderExecutionBlocker: () => null,
      isReferenceProcessingError,
      publishEvent,
      logJobCreated: () => {},
      enqueueJob,
    });

    const response = await routes.request('/', {
      method: 'POST',
      body: JSON.stringify({
        kind: 'image_generate',
        prompt: 'draw a lighthouse',
        sourceSpec: {},
      }),
      headers: { 'Content-Type': 'application/json' },
    });

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: 'Invalid Generation Task Spec',
      code: 'invalid_task_spec',
    });
    expect(processReferences).not.toHaveBeenCalled();
    expect(enqueueJob).not.toHaveBeenCalled();
  });
});
