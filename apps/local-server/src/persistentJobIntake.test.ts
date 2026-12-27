import { describe, expect, it, vi } from 'vitest';

import {
  createDefaultEditableStudioSettings,
  createGenerationTaskSpec,
  type GenerationTaskSpec,
  type Job,
} from '../../../packages/shared/src';
import {
  createPersistentJobIntake,
  fileBatchInOneCollection,
  resolvePersistentJobIntakeKind,
  type ReferenceProcessingErrorLike,
} from './persistentJobIntake';
import { compileWorkflowParamsSchema } from '../../../packages/shared/src/extensionApi/workflows';
import type { ExtensionWorkflowListing } from './extensions/host/extensionHost';
import { checkExtensionWorkflowIntake } from './extensions/host/workflowIntake';
import { createExtensionRuns } from './extensions/host/workflowRuns';
import { hydrateSourceSpecAssetPaths } from './referenceManager';
import type { WildcardList } from '../../../packages/shared/src/wildcards/types';

function createJob(overrides: Partial<Job> = {}): Job {
  return {
    id: overrides.id ?? 'job-1',
    workspaceId: overrides.workspaceId ?? 'default',
    kind: overrides.kind ?? 'image_generate',
    providerId: overrides.providerId ?? 'codex',
    sourceSpec: overrides.sourceSpec ?? null,
    status: overrides.status ?? 'queued',
    execution: overrides.execution ?? null,
    originalPrompt: overrides.originalPrompt ?? 'prompt',
    expandedPrompt: overrides.expandedPrompt ?? null,
    finalPromptUsed: overrides.finalPromptUsed ?? 'prompt',
    error: overrides.error ?? null,
    createdAt: overrides.createdAt ?? '2026-06-28T00:00:00.000Z',
    updatedAt: overrides.updatedAt ?? '2026-06-28T00:00:00.000Z',
    completedAt: overrides.completedAt ?? null,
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

describe('persistentJobIntake', () => {
  it('captures a GIF request and rejects an unsupported model before creating a job', async () => {
    const createJobFn = vi.fn((input: CreateJobInput) =>
      createJob({
        providerId: input.providerId,
        sourceSpec: input.sourceSpec,
        execution: input.execution,
      }),
    );
    const intake = createPersistentJobIntake({
      createJobId: () => 'gif-job',
      createJob: createJobFn,
      updateJobFinalPrompt: () => null,
      processReferences: async () => ({
        augmentedPrompt: 'a blinking lantern loop',
        persistedRefs: [],
      }),
      hydrateSourceSpecAssetPaths: (sourceSpec) => sourceSpec,
      readLibraryDir: () => 'D:/library',
      resolveBootstrapExecution: () => ({
        model: 'gpt-image-2.6-flare',
        reasoningEffort: 'minimal',
        serviceTier: null,
      }),
      resolveProviderExecutionBlocker: () => null,
      isReferenceProcessingError: (_error): _error is ReferenceProcessingErrorLike => false,
      publishEvent: vi.fn(),
      logJobCreated: vi.fn(),
      enqueueJob: vi.fn(),
    });
    const request = {
      kind: 'image_generate' as const,
      providerId: 'openai' as const,
      prompt: 'a blinking lantern loop',
      sourceSpec: createGenerationTaskSpec({
        id: 'gif-spec',
        task: 'image_generate',
        providerId: 'openai',
        prompt: 'a blinking lantern loop',
        output: { mimeType: 'image/gif' },
      }),
    };
    expect(await intake.createJob(request)).toMatchObject({
      ok: true,
      job: {
        sourceSpec: { output: { mimeType: 'image/gif' } },
        execution: { model: 'gpt-image-2.6-flare' },
      },
    });
    expect(
      await intake.createJob({
        ...request,
        execution: { model: 'gpt-image-1', reasoningEffort: 'minimal', serviceTier: null },
      }),
    ).toMatchObject({
      ok: false,
      error: { status: 400, body: { code: 'gif_output_unavailable' } },
    });
    expect(createJobFn).toHaveBeenCalledTimes(1);
    expect(
      await intake.createJob({
        ...request,
        providerId: 'chatgpt' as const,
        sourceSpec: { ...request.sourceSpec, providerId: 'chatgpt' as const },
      }),
    ).toMatchObject({
      ok: false,
      error: { status: 400, body: { code: 'gif_output_unavailable' } },
    });
    expect(createJobFn).toHaveBeenCalledTimes(1);
  });

  it('treats codex_imagegen as a transport alias instead of a durable new-job kind', () => {
    const sourceSpec = createGenerationTaskSpec({
      id: 'spec-1',
      task: 'style_preset_card',
      providerId: 'codex',
      prompt: 'card',
    });

    expect(resolvePersistentJobIntakeKind('codex_imagegen', null)).toBe('image_generate');
    expect(resolvePersistentJobIntakeKind('codex_imagegen', sourceSpec)).toBe('style_preset_card');
    expect(resolvePersistentJobIntakeKind('dry_run', null)).toBe('dry_run');
  });

  it('creates, publishes, and enqueues normalized jobs behind one intake seam', async () => {
    const order: string[] = [];
    const publishEvent = vi.fn();
    const logJobCreated = vi.fn();
    const enqueueJob = vi.fn((job: Job) => order.push(`enqueue:${job.id}`));
    const onJobsAccepted = vi.fn(async (jobs: Job[]) => {
      order.push(`record:${jobs.map((job) => job.id).join(',')}`);
    });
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
    const intake = createPersistentJobIntake({
      createJobId: () => 'job-new',
      createJob: createJobFn,
      updateJobFinalPrompt: () => null,
      processReferences: async () => ({ augmentedPrompt: 'draw', persistedRefs: [] }),
      hydrateSourceSpecAssetPaths: (sourceSpec) => sourceSpec,

      readLibraryDir: () => 'D:/library',
      resolveProviderExecutionBlocker: () => null,
      isReferenceProcessingError: (_error): _error is ReferenceProcessingErrorLike => false,
      publishEvent,
      logJobCreated,
      enqueueJob,
      onJobsAccepted,
    });

    const result = await intake.createJob({ kind: 'codex_imagegen', prompt: 'draw' });

    expect(result.ok).toBe(true);
    expect(createJobFn).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'image_generate',
        providerId: 'codex',
        libraryContext: { libraryId: 'legacy-default', rootPath: 'D:/library' },
      }),
    );
    expect(publishEvent).toHaveBeenCalledWith(
      'job.created',
      expect.objectContaining({ kind: 'image_generate' }),
    );
    expect(logJobCreated).toHaveBeenCalledWith('image_generate', 'job-new');
    expect(enqueueJob).toHaveBeenCalledWith(expect.objectContaining({ id: 'job-new' }));
    expect(order).toEqual(['record:job-new', 'enqueue:job-new']);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      onJobsAccepted.mockRejectedValueOnce(new Error('Run store unavailable'));
      publishEvent.mockImplementationOnce(() => {
        throw new Error('Notification disconnected');
      });
      await intake.dispatchJobs([
        createJob({ id: 'accepted-one' }),
        createJob({ id: 'accepted-two' }),
      ]);
      expect(enqueueJob.mock.calls.slice(-2).map(([job]) => job.id)).toEqual([
        'accepted-one',
        'accepted-two',
      ]);
      expect(warn).toHaveBeenCalledTimes(2);
    } finally {
      warn.mockRestore();
    }
  });

  it('captures the selected execution route and validates its availability', async () => {
    let httpReady = true;
    const createJobFn = vi.fn((input: CreateJobInput) =>
      createJob({
        providerId: input.providerId,
        execution: input.execution,
      }),
    );
    const intake = createPersistentJobIntake({
      createJobId: () => 'job-policy',
      createJob: createJobFn,
      updateJobFinalPrompt: () => null,
      processReferences: async () => ({ augmentedPrompt: 'draw', persistedRefs: [] }),
      hydrateSourceSpecAssetPaths: (sourceSpec) => sourceSpec,

      readCodexTransportAvailability: () => ({
        codex_app_server: true,
        subscription_http: httpReady,
      }),
      readLibraryDir: () => 'D:/library',
      readEditableSettings: () => ({
        ...createDefaultEditableStudioSettings(),
        providerDefaults: {
          codex: {
            providerId: 'codex',
            model: 'provider-model',
            reasoningEffort: 'high',
            serviceTier: 'fast',
          },
        },
      }),
      resolveBootstrapExecution: () => ({
        model: 'bootstrap-model',
        reasoningEffort: 'medium',
        serviceTier: null,
      }),
      resolveProviderExecutionBlocker: () => null,
      isReferenceProcessingError: (_error): _error is ReferenceProcessingErrorLike => false,
      publishEvent: vi.fn(),
      logJobCreated: vi.fn(),
      enqueueJob: vi.fn(),
    });

    await intake.createJob({
      kind: 'codex_imagegen',
      prompt: 'draw',
      execution: {
        model: 'explicit-model',
        reasoningEffort: '',
      },
    });

    expect(createJobFn).toHaveBeenCalledWith(
      expect.objectContaining({
        execution: {
          model: 'explicit-model',
          reasoningEffort: 'high',
          serviceTier: 'fast',
          providerOptions: { codex: { transport: 'codex_app_server' } },
        },
      }),
    );

    const captured = createJobFn.mock.calls[0][0].execution!;
    const changed = await intake.createJob({
      kind: 'image_generate',
      prompt: 'draw',
      execution: captured,
    });
    expect(changed).toMatchObject({
      ok: true,
      job: { execution: { providerOptions: { codex: { transport: 'codex_app_server' } } } },
    });
    const unsupported = await intake.createJob({
      kind: 'image_generate',
      providerId: 'chatgpt',
      prompt: 'draw',
      execution: { model: 'gpt-5.5', reasoningEffort: 'provider_default', serviceTier: null },
    });
    expect(unsupported).toMatchObject({
      ok: false,
      error: { body: { code: 'chatgpt_execution_unsupported' } },
    });
    expect(createJobFn).toHaveBeenCalledTimes(2);
    const accepted = await intake.createJob({
      kind: 'image_generate',
      providerId: 'chatgpt',
      prompt: 'draw',
      execution: {
        model: 'gpt-6-sol',
        reasoningEffort: 'provider_default',
        serviceTier: null,
        providerOptions: {
          chatgpt: { imageModel: 'gpt-image-2.5-sunburst' },
        },
      },
      sourceSpec: createGenerationTaskSpec({
        id: 'http-wide',
        task: 'image_generate',
        providerId: 'chatgpt',
        prompt: 'draw',
        output: { aspectRatio: '16:9' },
      }),
    });
    expect(accepted).toMatchObject({
      ok: true,
      job: {
        execution: {
          providerOptions: {
            chatgpt: {
              image: { model: 'gpt-image-2.5-sunburst', size: '1536x864', quality: 'medium' },
            },
          },
        },
      },
    });
    expect(captured.providerOptions?.codex?.transport).toBe('codex_app_server');

    httpReady = false;
    const unavailable = await intake.createJob({
      kind: 'image_generate',
      providerId: 'chatgpt',
      prompt: 'draw',
      execution: {
        model: 'gpt-6-sol',
        reasoningEffort: 'provider_default',
        serviceTier: null,
        providerOptions: { chatgpt: {} },
      },
      sourceSpec: createGenerationTaskSpec({
        id: 'http-unavailable',
        task: 'image_generate',
        providerId: 'chatgpt',
        prompt: 'draw',
      }),
    });
    expect(unavailable).toMatchObject({
      ok: false,
      error: { body: { code: 'chatgpt_transport_unavailable', transport: 'subscription_http' } },
    });
    expect(createJobFn).toHaveBeenCalledTimes(3);
  });

  it('hydrates Studio Library recipe retry assets before final source spec validation', async () => {
    const publishEvent = vi.fn();
    const logJobCreated = vi.fn();
    const enqueueJob = vi.fn();
    const processReferences = vi.fn(async () => ({
      augmentedPrompt: 'retry image',
      persistedRefs: [],
    }));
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
    const intake = createPersistentJobIntake({
      createJobId: () => 'job-retry',
      createJob: createJobFn,
      updateJobFinalPrompt: () => null,
      processReferences,
      hydrateSourceSpecAssetPaths: (sourceSpec, references, persistedRefs, libraryDir) =>
        hydrateSourceSpecAssetPaths(
          sourceSpec,
          references ?? [],
          persistedRefs as Parameters<typeof hydrateSourceSpecAssetPaths>[2],
          libraryDir,
        ),

      readLibraryDir: () => 'D:/AI-Studio-Library',
      resolveProviderExecutionBlocker: () => null,
      isReferenceProcessingError: (_error): _error is ReferenceProcessingErrorLike => false,
      publishEvent,
      logJobCreated,
      enqueueJob,
    });
    const sourceSpec = createGenerationTaskSpec({
      id: 'spec-batch-retry-1-1-12345',
      task: 'image_generate',
      providerId: 'codex',
      prompt: 'retry image',
      assets: [
        {
          role: 'reference',
          name: 'past-result.webp',
          sourceUrl: 'http://127.0.0.1:17223/library/outputs/past-result.webp',
          strength: 0.5,
        },
      ],
      metadata: {
        workspaceId: 'workspace-1',
        batchId: 'batch-retry-1',
      },
    });

    const result = await intake.createJob({
      kind: 'image_generate',
      providerId: 'codex',
      prompt: 'retry image',
      sourceSpec,
    });

    expect(result.ok).toBe(true);
    expect(processReferences).toHaveBeenCalledWith('retry image', [], 'D:/AI-Studio-Library');
    expect(createJobFn).toHaveBeenCalledWith(
      expect.objectContaining({
        sourceSpec: expect.objectContaining({
          assets: [
            expect.objectContaining({
              sourceUrl: undefined,
              localPath: expect.stringContaining('past-result.webp'),
            }),
          ],
        }),
      }),
    );
    expect(enqueueJob).toHaveBeenCalledWith(expect.objectContaining({ id: 'job-retry' }));
  });

  it('rejects provider blockers before reference persistence', async () => {
    const processReferences = vi.fn(async () => ({ augmentedPrompt: 'x', persistedRefs: [] }));
    const intake = createPersistentJobIntake({
      createJobId: () => 'job-new',
      createJob: () => createJob(),
      updateJobFinalPrompt: () => null,
      processReferences,
      hydrateSourceSpecAssetPaths: (sourceSpec) => sourceSpec,

      readLibraryDir: () => 'D:/library',
      resolveProviderExecutionBlocker: (providerId) =>
        providerId === 'google' ? { error: 'blocked' } : null,
      isReferenceProcessingError: (_error): _error is ReferenceProcessingErrorLike => false,
      publishEvent: () => ({ type: 'job.created', payload: {}, createdAt: '' }),
      logJobCreated: () => {},
      enqueueJob: () => {},
    });

    const result = await intake.createJob({
      kind: 'image_generate',
      providerId: 'google',
      prompt: 'draw',
    });

    expect(result).toEqual({ ok: false, error: { status: 400, body: { error: 'blocked' } } });
    expect(processReferences).not.toHaveBeenCalled();
  });

  it('applies the ChatGPT credits policy before references are saved', async () => {
    const processReferences = vi.fn(async () => ({ augmentedPrompt: 'x', persistedRefs: [] }));
    let policy: 'ask' | 'use' | 'stop' = 'ask';
    let reviewItem = 'b';
    const run = {
      owner: {
        recipeId: 'example',
        runId: 'test',
        extensionId: 'example.workflow',
        workspaceId: 'default',
        ownerKey: 'test',
      },
      singleDispatch: true as const,
      isCurrent: () => true,
    };
    const intake = createPersistentJobIntake({
      createJobId: () => 'job-new',
      createJob: () => createJob({ providerId: 'chatgpt' }),
      updateJobFinalPrompt: () => null,
      processReferences,
      hydrateSourceSpecAssetPaths: (sourceSpec) => sourceSpec,
      readLibraryDir: () => 'D:/library',
      readEditableSettings: () => ({
        ...createDefaultEditableStudioSettings(),
        chatgptCreditSpend: policy,
      }),
      checkExtensionWorkflow: async (spec) =>
        spec.recipeId === 'example' ? { issue: null, run } : null,
      listRunJobs: (owner) => ({
        jobs: [
          {
            ...owner,
            id: 'prior',
            runItemId: reviewItem,
            attempt: 1,
            status: 'needs_review',
            providerId: 'chatgpt',
            catalogId: null,
          },
        ],
        next: null,
      }),
      readChatgptUsageStatus: async () => ({
        state: 'credits',
        windowPercentLeft: 0,
        windowLabel: 'Weekly',
        resetsAt: null,
        creditBalance: 12,
        creditsUnlimited: false,
      }),
      resolveProviderExecutionBlocker: () => null,
      isReferenceProcessingError: (_error): _error is ReferenceProcessingErrorLike => false,
      publishEvent: () => ({ type: 'job.created', payload: {}, createdAt: '' }),
      logJobCreated: () => {},
      enqueueJob: () => {},
    });
    const request = {
      kind: 'image_generate' as const,
      providerId: 'chatgpt' as const,
      prompt: 'draw',
      references: [{ name: 'ref.png', dataUrl: 'data:image/png;base64,AA==', strength: 1 }],
    };

    const asked = await intake.prepareJob(request);
    expect(asked).toMatchObject({
      ok: false,
      error: {
        status: 409,
        body: {
          code: 'chatgpt_credits_confirmation_required',
          creditPolicy: 'ask',
          usage: { state: 'credits', creditBalance: 12 },
        },
      },
    });
    expect(processReferences).not.toHaveBeenCalled();
    expect((await intake.prepareJob({ ...request, confirmCreditSpend: true })).ok).toBe(true);

    policy = 'stop';
    expect(await intake.prepareJob({ ...request, confirmCreditSpend: true })).toMatchObject({
      ok: false,
      error: { status: 409, body: { code: 'chatgpt_credits_stopped' } },
    });
    policy = 'use';
    expect((await intake.prepareJob(request)).ok).toBe(true);
    policy = 'ask';
    const single = {
      ...request,
      sourceSpec: createGenerationTaskSpec({
        id: 'example',
        task: 'image_generate',
        providerId: 'chatgpt',
        recipeId: 'example',
        recipeParams: { runId: 'test', runItemId: 'a', dispatchId: 'batch-example' },
        prompt: 'draw',
      }),
    };
    const batch = { batchSize: 1, requestId: 'batch-example' };
    expect(await intake.prepareJob(single, { ...batch, batchSize: 2 })).toMatchObject({
      ok: false,
      error: { body: { code: 'workflow_single_dispatch' } },
    });
    expect(await intake.prepareJob(single, { ...batch, requestId: 'batch-other' })).toMatchObject({
      ok: false,
      error: { body: { code: 'workflow_single_dispatch' } },
    });
    expect(await intake.prepareJob(single, batch)).toMatchObject({
      ok: false,
      error: { status: 409, body: { code: 'chatgpt_credits_confirmation_required' } },
    });
    expect(processReferences).toHaveBeenCalledTimes(2);
    expect((await intake.prepareJob({ ...single, confirmCreditSpend: true }, batch)).ok).toBe(true);
    reviewItem = 'a';
    expect(await intake.prepareJob({ ...single, confirmCreditSpend: true }, batch)).toMatchObject({
      ok: false,
      error: { status: 409, body: { code: 'workflow_step_needs_review' } },
    });
    expect(processReferences).toHaveBeenCalledTimes(3);
  });

  it('rejects invalid library organization before reference persistence', async () => {
    const processReferences = vi.fn(async () => ({ augmentedPrompt: 'x', persistedRefs: [] }));
    let autoTagGenerated = true;
    const lists: WildcardList[] = [
      { path: 'colors/red', text: 'Rio, sunset', tags: true },
      { path: 'colors/blue', text: 'Private blue', tags: false },
      { path: 'scene', text: 'Light @{colors/blue}', tags: true },
    ].map(({ path, text, tags }) => ({
      id: 'user.demo:' + path,
      source: 'user.demo',
      path,
      title: path,
      description: null,
      kind: 'list',
      entryCount: 1,
      listHash: '0123456789abcdef',
      sourceVersion: null,
      tags,
      entries: [{ text, weight: 1 }],
    }));
    const intake = createPersistentJobIntake({
      createJobId: () => 'job-new',
      createJob: () => createJob(),
      updateJobFinalPrompt: () => null,
      processReferences,
      hydrateSourceSpecAssetPaths: (sourceSpec) => sourceSpec,
      readLibraryDir: () => 'D:/library',
      readEditableSettings: () => ({ ...createDefaultEditableStudioSettings(), autoTagGenerated }),
      readWorkspaceTagNames: () => ['portrait', 'lantern', 'cat'],
      wildcards: {
        lookup: ({ path }) => lists.find((list) => list.path === path) ?? null,
        lookupFolderFor: () => () => lists.slice(0, 2),
        isKnownPath: () => false,
      },
      resolveProviderExecutionBlocker: () => null,
      isReferenceProcessingError: (_error): _error is ReferenceProcessingErrorLike => false,
      publishEvent: () => ({ type: 'job.created', payload: {}, createdAt: '' }),
      logJobCreated: () => {},
      enqueueJob: () => {},
    });

    const result = await intake.createJob({
      kind: 'image_generate',
      prompt: 'draw',
      sourceSpec: createGenerationTaskSpec({
        id: 'filed',
        task: 'image_generate',
        prompt: 'draw',
        metadata: { libraryOrganization: { tags: ['two words'], collection: 'Covers' } },
      }),
    });

    expect(result).toEqual({
      ok: false,
      error: {
        status: 400,
        body: expect.objectContaining({
          code: 'invalid_library_organization',
          field: 'sourceSpec.metadata.libraryOrganization',
        }),
      },
    });
    expect(processReferences).not.toHaveBeenCalled();

    // Organize while generating: without its own filing, a job is tagged from its facts and a
    // batch shares one collection. Filing that the caller set, even none, is kept.
    const styled = {
      kind: 'image_generate' as const,
      prompt: 'draw',
      sourceSpec: createGenerationTaskSpec({
        id: 'styled',
        task: 'image_generate',
        prompt: 'draw',
        recipeId: 'styles',
        recipeParams: {
          presetId: 'SAMPLE-01',
          presetName: 'Example Style',
          selectedStyles: [
            { packId: 'fixture_ac', presetId: 'SAMPLE-01', presetName: 'Example Style' },
          ],
        },
      }),
    };
    const tagged = await intake.prepareJob(styled);
    expect(tagged.ok && tagged.prepared.input.sourceSpec?.metadata.libraryOrganization).toEqual({
      tags: ['fixture_ac', 'sample-01'],
      collection: null,
    });
    const unfiled = {
      ...styled,
      sourceSpec: { ...styled.sourceSpec, metadata: { libraryOrganization: null } },
    };
    const kept = await intake.prepareJob(unfiled);
    expect(kept.ok && kept.prepared.input.sourceSpec?.metadata.libraryOrganization).toBeNull();
    const batch = fileBatchInOneCollection(
      [styled, styled, unfiled],
      new Date(2026, 10, 22, 14, 5),
    );
    expect(batch[0].sourceSpec?.metadata.libraryOrganization).toEqual({
      tags: ['fixture_ac', 'sample-01'],
      collection: 'Example Style · 2026-11-22 14:05',
    });
    expect(batch[2]).toBe(unfiled);
    expect(fileBatchInOneCollection([styled])).toEqual([styled]);
    const plain = { ...styled, sourceSpec: { ...styled.sourceSpec, recipeParams: {} } };
    expect(
      fileBatchInOneCollection([plain, plain], new Date(2026, 10, 22, 14, 5), () => [], 'es')[0]
        .sourceSpec?.metadata.libraryOrganization,
    ).toMatchObject({ collection: 'Imágenes · 2026-11-22 14:05' });

    // The prompt adds only existing workspace tags it names as whole words ("concatenate" is no
    // cat), and the setting turns every automatic tag off.
    const named = await intake.prepareJob({
      ...styled,
      prompt: 'Portraits by lantern, concatenate',
    });
    expect(named.ok && named.prepared.input.sourceSpec?.metadata.libraryOrganization).toEqual({
      tags: ['fixture_ac', 'sample-01', 'portrait', 'lantern'],
      collection: null,
    });
    // A comma inside an entry stays in one pick. The tagged parent cannot relabel a nested
    // private pick, and the negative prompt, overlong tags and excess picks stay out.
    const picked = {
      ...styled,
      prompt:
        '@{colors/*2} @{scene} @{colors/red=' +
        'x'.repeat(65) +
        '} ' +
        ['A', 'B', 'C', 'D', 'E', 'F'].map((letter) => '@{colors/red=' + letter + '}').join(' '),
      sourceSpec: { ...styled.sourceSpec, negativePrompt: '@{colors/red=negative}' },
    };
    const prepared = await intake.prepareJob(picked);
    if (!prepared.ok) throw new Error('Expected a prepared job');
    const metadata = prepared.prepared.input.sourceSpec?.metadata;
    expect(metadata?.libraryOrganization).toEqual({
      tags: ['fixture_ac', 'sample-01', 'rio-sunset', 'a', 'b', 'c', 'd', 'e'],
      collection: null,
    });
    expect(metadata?.wildcards).toMatchObject({
      template: picked.prompt,
      picks: expect.arrayContaining([
        expect.objectContaining({
          selections: expect.arrayContaining([
            expect.objectContaining({ list: 'user.demo:colors/red', value: 'Rio, sunset' }),
            expect.objectContaining({ list: 'user.demo:colors/blue', value: 'Private blue' }),
          ]),
        }),
      ]),
    });
    autoTagGenerated = false;
    const off = await intake.prepareJob(picked);
    expect(off.ok && off.prepared.input.sourceSpec?.metadata).not.toHaveProperty(
      'libraryOrganization',
    );
  });

  it('checks the enabled run owner and provider before persisting references or jobs', async () => {
    const createJobFn = vi.fn(() => createJob());
    const processReferences = vi.fn(async () => ({ augmentedPrompt: 'x', persistedRefs: [] }));
    const recipeId = 'example.fixture-workflow/poster';
    const listing: ExtensionWorkflowListing = {
      extensionId: 'example.fixture-workflow',
      extensionTitle: 'Fixture',
      version: '1.0.0',
      enabled: false,
      reason: null,
      workflow: {
        recipeId,
        labels: { en: { title: 'Poster', description: 'Fixture poster' } },
        paramsVersion: 1,
        parameters: 'params.json',
        mcp: 'ui-only',
        tasks: { default: 'image_generate', supported: ['image_generate'] },
        requires: { features: ['exact_layout'] },
        runs: { paramsKey: 'runId' },
      },
    };
    const json = { type: 'object', properties: { runId: { type: 'string' } } };
    const validate = vi.fn(async () => 'This run no longer accepts frames.');
    const host = {
      findWorkflow: async () => listing,
      workflowSchema: async () => ({ json, schema: compileWorkflowParamsSchema(json)! }),
      runs: { ...createExtensionRuns(async () => null), validate },
    };
    const intake = createPersistentJobIntake({
      createJobId: () => 'job-new',
      createJob: createJobFn,
      updateJobFinalPrompt: () => null,
      processReferences,
      hydrateSourceSpecAssetPaths: (sourceSpec) => sourceSpec,
      readLibraryDir: () => 'D:/library',
      resolveProviderExecutionBlocker: () => null,
      isReferenceProcessingError: (_error): _error is ReferenceProcessingErrorLike => false,
      publishEvent: () => ({ type: 'job.created', payload: {}, createdAt: '' }),
      logJobCreated: () => {},
      enqueueJob: () => {},
      checkExtensionWorkflow: (spec, workspaceId) =>
        checkExtensionWorkflowIntake(host, spec, workspaceId),
    });
    const submit = (providerId: 'chatgpt' | 'fal') =>
      intake.createJob({
        kind: 'image_generate',
        providerId,
        workspaceId: 'fixture-space',
        prompt: 'draw',
        sourceSpec: createGenerationTaskSpec({
          id: 'fixture-frame',
          task: 'image_generate',
          providerId,
          prompt: 'draw the next frame',
          recipeId,
          recipeParams: { runId: 'run-1' },
        }),
      });

    expect(await submit('chatgpt')).toMatchObject({
      ok: false,
      error: { status: 400, body: { code: 'workflow_unavailable' } },
    });
    expect(validate).not.toHaveBeenCalled();
    listing.enabled = true;
    expect(await submit('chatgpt')).toMatchObject({
      ok: false,
      error: {
        status: 400,
        body: { error: 'This run no longer accepts frames.', code: 'workflow_spec_invalid' },
      },
    });
    expect(validate).toHaveBeenCalledWith(
      listing.extensionId,
      expect.objectContaining({ recipeParams: { runId: 'run-1' } }),
      'fixture-space',
    );
    expect(await submit('fal')).toMatchObject({
      ok: false,
      error: {
        status: 400,
        body: { code: 'workflow_spec_invalid', error: 'Poster requires a compatible provider.' },
      },
    });
    expect(validate).toHaveBeenCalledTimes(1);
    expect(processReferences).not.toHaveBeenCalled();
    expect(createJobFn).not.toHaveBeenCalled();
  });

  it.each([
    { prompt: 'draw' } as GenerationTaskSpec,
    createGenerationTaskSpec({
      id: 'missing-source',
      task: 'image_generate',
      prompt: 'preserve the photograph',
      recipeId: 'styles',
      recipeParams: { presetId: 'fixture-style', styleReferenceMode: 'preserve' },
    }),
  ])(
    'rejects invalid input before reference persistence or job creation: %j',
    async (sourceSpec) => {
      const createJobFn = vi.fn(() => createJob());
      const processReferences = vi.fn(async () => ({ augmentedPrompt: 'x', persistedRefs: [] }));
      const intake = createPersistentJobIntake({
        createJobId: () => 'job-new',
        createJob: createJobFn,
        updateJobFinalPrompt: () => null,
        processReferences,
        hydrateSourceSpecAssetPaths: (sourceSpec) => sourceSpec,

        readLibraryDir: () => 'D:/library',
        resolveProviderExecutionBlocker: () => null,
        isReferenceProcessingError: (_error): _error is ReferenceProcessingErrorLike => false,
        publishEvent: () => ({ type: 'job.created', payload: {}, createdAt: '' }),
        logJobCreated: () => {},
        enqueueJob: () => {},
      });

      const result = await intake.createJob({
        kind: 'image_generate',
        prompt: 'draw',
        sourceSpec,
        references: [
          {
            name: 'ref.png',
            dataUrl: `data:image/png;base64,${Buffer.from('abc').toString('base64')}`,
            strength: 0.5,
          },
        ],
      });

      expect(result).toEqual({
        ok: false,
        error: {
          status: 400,
          body: expect.objectContaining({
            error: 'Invalid Generation Task Spec',
            code: 'invalid_task_spec',
          }),
        },
      });
      expect(processReferences).not.toHaveBeenCalled();
      expect(createJobFn).not.toHaveBeenCalled();
    },
  );

  it('rejects hydrated provider assets outside the captured Library Context', async () => {
    const createJobFn = vi.fn();
    const intake = createPersistentJobIntake({
      createJobId: () => 'job-hostile-path',
      createJob: createJobFn,
      updateJobFinalPrompt: () => null,
      processReferences: async () => ({ augmentedPrompt: 'edit', persistedRefs: [] }),
      hydrateSourceSpecAssetPaths: (sourceSpec) => sourceSpec,

      readLibraryDir: () => 'D:/StudioLibrary',
      readLibraryContext: () => ({
        libraryId: 'library-1',
        rootPath: 'D:/StudioLibrary',
      }),
      resolveProviderExecutionBlocker: () => null,
      isReferenceProcessingError: (_error): _error is ReferenceProcessingErrorLike => false,
      publishEvent: () => ({ type: 'job.created', payload: {}, createdAt: '' }),
      logJobCreated: () => {},
      enqueueJob: () => {},
    });

    const result = await intake.createJob({
      kind: 'image_edit',
      providerId: 'google',
      prompt: 'edit',
      sourceSpec: createGenerationTaskSpec({
        id: 'spec-hostile-path',
        task: 'image_edit',
        providerId: 'google',
        prompt: 'edit',
        assets: [{ role: 'input', name: 'secret.png', localPath: 'D:/secrets/secret.png' }],
      }),
    });

    expect(result).toEqual({
      ok: false,
      error: {
        status: 400,
        body: expect.objectContaining({
          code: 'unmanaged_asset_path',
          field: 'sourceSpec.assets.0.localPath',
        }),
      },
    });
    expect(createJobFn).not.toHaveBeenCalled();
  });

  it('rejects a Grok job with an unsupported ratio before enqueue', async () => {
    const createJobFn = vi.fn();
    const enqueueJob = vi.fn();
    const intake = createPersistentJobIntake({
      createJobId: () => 'job-grok-ratio',
      createJob: createJobFn,
      updateJobFinalPrompt: () => null,
      processReferences: async () => ({ augmentedPrompt: 'draw', persistedRefs: [] }),
      hydrateSourceSpecAssetPaths: (sourceSpec) => sourceSpec,

      readLibraryDir: () => 'D:/library',
      resolveBootstrapExecution: () => ({
        model: 'grok-4.6',
        reasoningEffort: 'low',
        serviceTier: null,
      }),
      readGrokAvailableModels: () => ['grok-4.6', 'grok-4.5'],
      resolveProviderExecutionBlocker: () => null,
      isReferenceProcessingError: (_error): _error is ReferenceProcessingErrorLike => false,
      publishEvent: vi.fn(),
      logJobCreated: vi.fn(),
      enqueueJob,
    });

    const result = await intake.createJob({
      kind: 'image_generate',
      providerId: 'grok',
      prompt: 'A red paper boat.',
      sourceSpec: createGenerationTaskSpec({
        id: 'spec-grok-ratio',
        task: 'image_generate',
        providerId: 'grok',
        prompt: 'A red paper boat.',
        output: { count: 1, aspectRatio: '2:3' },
      }),
    });

    expect(result).toEqual({
      ok: false,
      error: {
        status: 400,
        body: expect.objectContaining({
          code: 'invalid_grok_aspect_ratio',
          field: 'sourceSpec.output.aspectRatio',
        }),
      },
    });
    expect(createJobFn).not.toHaveBeenCalled();
    expect(enqueueJob).not.toHaveBeenCalled();
  });

  it('rejects a Grok job that has no Generation Task Spec', async () => {
    const createJobFn = vi.fn();
    const intake = createPersistentJobIntake({
      createJobId: () => 'job-grok-no-spec',
      createJob: createJobFn,
      updateJobFinalPrompt: () => null,
      processReferences: async () => ({ augmentedPrompt: 'draw', persistedRefs: [] }),
      hydrateSourceSpecAssetPaths: (sourceSpec) => sourceSpec,

      readLibraryDir: () => 'D:/library',
      resolveBootstrapExecution: () => ({
        model: 'grok-4.6',
        reasoningEffort: 'low',
        serviceTier: null,
      }),
      readGrokAvailableModels: () => ['grok-4.6'],
      resolveProviderExecutionBlocker: () => null,
      isReferenceProcessingError: (_error): _error is ReferenceProcessingErrorLike => false,
      publishEvent: vi.fn(),
      logJobCreated: vi.fn(),
      enqueueJob: vi.fn(),
    });

    const result = await intake.createJob({
      kind: 'image_generate',
      providerId: 'grok',
      prompt: 'A red paper boat.',
    });

    expect(result).toEqual({
      ok: false,
      error: {
        status: 400,
        body: expect.objectContaining({
          code: 'missing_source_spec',
          field: 'sourceSpec',
        }),
      },
    });
    expect(createJobFn).not.toHaveBeenCalled();
  });

  it('rejects a Grok job whose model is missing from the Runtime Doctor list', async () => {
    const createJobFn = vi.fn();
    const intake = createPersistentJobIntake({
      createJobId: () => 'job-grok-model',
      createJob: createJobFn,
      updateJobFinalPrompt: () => null,
      processReferences: async () => ({ augmentedPrompt: 'draw', persistedRefs: [] }),
      hydrateSourceSpecAssetPaths: (sourceSpec) => sourceSpec,

      readLibraryDir: () => 'D:/library',
      resolveBootstrapExecution: () => ({
        model: 'grok-next-missing',
        reasoningEffort: 'low',
        serviceTier: null,
      }),
      readGrokAvailableModels: () => ['grok-4.6', 'grok-4.5'],
      resolveProviderExecutionBlocker: () => null,
      isReferenceProcessingError: (_error): _error is ReferenceProcessingErrorLike => false,
      publishEvent: vi.fn(),
      logJobCreated: vi.fn(),
      enqueueJob: vi.fn(),
    });

    const result = await intake.createJob({
      kind: 'image_generate',
      providerId: 'grok',
      prompt: 'A red paper boat.',
      sourceSpec: createGenerationTaskSpec({
        id: 'spec-grok-model',
        task: 'image_generate',
        providerId: 'grok',
        prompt: 'A red paper boat.',
      }),
    });

    expect(result).toEqual({
      ok: false,
      error: {
        status: 400,
        body: expect.objectContaining({
          code: 'unavailable_grok_model',
          field: 'execution.model',
        }),
      },
    });
    expect(createJobFn).not.toHaveBeenCalled();
  });
});
