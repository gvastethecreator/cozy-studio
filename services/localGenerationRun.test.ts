import { describe, expect, it, vi } from 'vitest';
import { BatchSubmissionUncertainError, createStudioJobBatch } from './studio-api/jobs';

import { createGenerationTaskSpec } from '../packages/shared/src/generationContracts';
import { applyWorkflowContribution } from '../packages/shared/src/extensionApi/workflows';
import { parseCodeExtensionManifest } from '../packages/shared/src/extensionApi/manifest';
import fixture from '../apps/local-server/test-fixtures/extensions/example.fixture-workflow/extension.json';
import { DEFAULT_GENERATION_CONFIG } from '../constants';
import { JobNeedsReviewError, JobObservationError } from './studioEventSource';
import type { ImageGenerationConfig } from '../types';
import {
  buildLocalGenerationFailureOutcome,
  buildJobAssets,
  buildLocalGenerationTaskPrompt,
  classifyLocalGenerationFailureReason,
  createLocalRunBatchId,
  createLocalRunTaskSpecId,
  listQueuedGenerationAttachments,
  resolveLocalGenerationProviderId,
} from './localGenerationRun';
import { resolveGenerationExecutionOverride } from '../packages/shared/src/codexExecutionContract';

describe('localGenerationRun', () => {
  it('keeps the request identity and reports disconnection when both batch acknowledgements are lost', async () => {
    const accepted = new Set<string>();
    const bodies: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url, init?: RequestInit) => {
        if (init?.method === 'POST') {
          if (typeof init.body !== 'string')
            throw new Error('Expected a serialized batch request.');
          bodies.push(init.body);
          accepted.add(JSON.parse(init.body).requestId);
        }
        throw new TypeError('Network disconnected after server acceptance');
      }),
    );
    try {
      let failure: unknown;
      try {
        await createStudioJobBatch({
          requestId: 'batch-lost-ack',
          items: [{ kind: 'dry_run', prompt: 'draw' }],
        });
      } catch (error) {
        failure = error;
      }
      expect(bodies).toHaveLength(2);
      expect(bodies[0]).toBe(bodies[1]);
      expect([...accepted]).toEqual(['batch-lost-ack']);
      expect(failure).toBeInstanceOf(BatchSubmissionUncertainError);
      expect(buildLocalGenerationFailureOutcome({ error: failure, durationMs: 20 })).toMatchObject({
        status: 'disconnected',
        message: expect.stringContaining('batch-lost-ack'),
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it('keeps uncertain execution and lost observation distinct from generation failure', () => {
    expect(
      buildLocalGenerationFailureOutcome({
        error: new JobNeedsReviewError('job-1'),
        durationMs: 12,
      }),
    ).toMatchObject({ status: 'needs_review', reason: 'needs_review' });
    expect(
      buildLocalGenerationFailureOutcome({
        error: new JobObservationError('job-1'),
        durationMs: 12,
      }),
    ).toMatchObject({ status: 'disconnected', reason: 'disconnected' });
  });
  it('uses app-server-safe local generation identifiers', () => {
    const batchId = createLocalRunBatchId(
      () => 1234,
      () => 0.5,
    );
    const specId = createLocalRunTaskSpecId({
      batchId,
      batchIndex: 2,
      now: () => 5678,
    });

    expect(batchId).toMatch(/^batch-\d+-[a-z0-9]+$/);
    expect(batchId).toBe('batch-1234-i');
    expect(specId).toBe('spec-batch-1234-i-2-5678');
  });

  it('uses the explicit provider before Studio Settings defaults', () => {
    expect(
      resolveLocalGenerationProviderId({
        providerId: 'dry_run',
        settings: { defaultProviderId: 'fal' },
      }),
    ).toBe('dry_run');
  });

  it('uses the Studio Settings default provider when no override is provided', () => {
    expect(
      resolveLocalGenerationProviderId({
        settings: { defaultProviderId: 'fal' },
      }),
    ).toBe('fal');
  });

  it('falls back to ChatGPT when settings are unavailable', () => {
    expect(resolveLocalGenerationProviderId({ settings: null })).toBe('chatgpt');
  });

  it('does not send Codex toolbar execution fields to another provider', () => {
    expect(resolveGenerationExecutionOverride('grok', DEFAULT_GENERATION_CONFIG)).toBeUndefined();
    expect(resolveGenerationExecutionOverride('codex', DEFAULT_GENERATION_CONFIG)).toEqual({
      model: DEFAULT_GENERATION_CONFIG.executionModel,
      reasoningEffort: DEFAULT_GENERATION_CONFIG.executionReasoningEffort,
      serviceTier:
        DEFAULT_GENERATION_CONFIG.executionSpeed === 'standard'
          ? null
          : DEFAULT_GENERATION_CONFIG.executionSpeed,
      providerOptions: { codex: { transport: 'codex_app_server' } },
    });
  });

  it('passes all native upscaling sources as input assets and captures the Google operation', async () => {
    const config: ImageGenerationConfig = {
      ...DEFAULT_GENERATION_CONFIG,
      googleImageModel: 'gemini-nano-banana-3',
      googleImageOptions: { operation: 'upscale' },
      imageSize: '8K',
      attachments: [
        { id: 'source-1', name: 'first.png', dataUrl: 'data:image/png;base64,AAA', strength: 1 },
        { id: 'source-2', name: 'second.png', dataUrl: 'data:image/png;base64,BBB', strength: 1 },
      ],
    };
    expect(
      (await buildJobAssets({ config, providerId: 'google' })).map((asset) => asset.role),
    ).toEqual(['input', 'input']);
    expect(resolveGenerationExecutionOverride('google', config)).toMatchObject({
      model: 'gemini-nano-banana-3',
      providerOptions: { google: { operation: 'upscale' } },
    });
  });

  it('uses the fixed HTTP contract while preserving app-server choices in the draft', () => {
    const config: ImageGenerationConfig = {
      ...DEFAULT_GENERATION_CONFIG,
      codexTransport: 'subscription_http',
      executionModel: 'gpt-5.6-luna',
      executionReasoningEffort: 'max',
      executionSpeed: 'fast',
    };
    expect(resolveGenerationExecutionOverride('chatgpt', config)).toEqual({
      model: 'gpt-6-sol',
      reasoningEffort: 'provider_default',
      serviceTier: null,
      providerOptions: {
        chatgpt: {},
      },
    });
    expect(
      resolveGenerationExecutionOverride('chatgpt', {
        ...config,
        codexImageModel: 'gpt-image-2.6-flare',
      }),
    ).toMatchObject({
      providerOptions: { chatgpt: { imageModel: 'gpt-image-2.6-flare' } },
    });
  });

  it('keeps image-guided task prompt compact instead of embedding recipe transport text', () => {
    const config: ImageGenerationConfig = {
      ...DEFAULT_GENERATION_CONFIG,
      prompt: '',
      recipeId: 'styles',
      negativePrompt: 'explicit, harsh',
      attachments: [
        {
          id: 'att-1',
          name: 'download.jpg',
          dataUrl: 'data:image/jpeg;base64,AAA',
          strength: 0.15,
        },
      ],
    };
    const prompt = buildLocalGenerationTaskPrompt({
      config,
    });

    expect(prompt).toBe('Apply the selected style using the provided reference image.');
    expect(prompt).not.toContain('CODEX RECIPE CONTEXT');
    expect(prompt).not.toContain('Avoid:');
  });

  it('keeps a Grok edit on the library image and drops the painted mask', async () => {
    const original = {
      id: 'img-1',
      name: 'base.png',
      dataUrl: 'data:image/png;base64,BBBB',
      localPath: 'D:/AI-Studio-Library/outputs/base.png',
      strength: 1,
    };
    const config: ImageGenerationConfig = {
      ...DEFAULT_GENERATION_CONFIG,
      attachments: [
        {
          id: 'mask-1',
          name: 'base-mask.png',
          dataUrl: 'data:image/png;base64,MASK',
          strength: 1,
        },
      ],
    };

    expect(
      listQueuedGenerationAttachments({
        config,
        inputImage: { src: original.dataUrl, localPath: original.localPath },
        providerId: 'grok',
      }),
    ).toEqual([]);
    expect(
      listQueuedGenerationAttachments({
        config,
        inputImage: { src: original.dataUrl, localPath: original.localPath },
        providerId: 'antigravity',
      }),
    ).toEqual([]);

    await expect(
      buildJobAssets({
        config,
        inputImage: {
          src: original.dataUrl,
          name: original.name,
          localPath: original.localPath,
        },
        providerId: 'grok',
      }),
    ).resolves.toEqual([
      {
        role: 'input',
        name: 'base.png',
        localPath: 'D:/AI-Studio-Library/outputs/base.png',
        strength: 1,
      },
    ]);

    expect(
      listQueuedGenerationAttachments({
        config,
        inputImage: { src: original.dataUrl },
        providerId: 'codex',
      }),
    ).toHaveLength(1);
  });

  it('materializes queued attachments as backend task assets', async () => {
    const assets = await buildJobAssets({
      config: {
        ...DEFAULT_GENERATION_CONFIG,
        attachments: [
          {
            id: 'att-1',
            name: 'download.jpg',
            dataUrl: 'data:image/jpeg;base64,AAA',
            strength: 0.15,
          },
        ],
      },
    });

    expect(assets).toEqual([
      {
        role: 'reference',
        name: 'download.jpg',
        dataUrl: 'data:image/jpeg;base64,AAA',
        strength: 0.15,
      },
    ]);
  });

  it('materializes handoff-backed attachments as local asset refs', async () => {
    const assets = await buildJobAssets({
      config: {
        ...DEFAULT_GENERATION_CONFIG,
        attachments: [
          {
            id: 'att-1',
            name: 'download.jpg',
            dataUrl: 'http://127.0.0.1:4317/library/.studio/references/handoff-1/download.jpg',
            localPath: 'D:/AI-Studio-Library/.studio/references/handoff-1/download.jpg',
            sourceUrl: 'http://127.0.0.1:4317/library/.studio/references/handoff-1/download.jpg',
            strength: 0.15,
          },
        ],
      },
    });

    expect(assets).toEqual([
      {
        role: 'reference',
        name: 'download.jpg',
        localPath: 'D:/AI-Studio-Library/.studio/references/handoff-1/download.jpg',
        strength: 0.15,
      },
    ]);
  });

  it('materializes generated-image URLs as source URL refs instead of inline references', async () => {
    const assets = await buildJobAssets({
      config: {
        ...DEFAULT_GENERATION_CONFIG,
        attachments: [
          {
            id: 'att-1',
            name: 'generated.png',
            dataUrl: 'http://127.0.0.1:4317/library/outputs/generated.png',
            sourceUrl: 'http://127.0.0.1:4317/library/outputs/generated.png',
            strength: 0.5,
          },
        ],
      },
    });

    expect(assets).toEqual([
      {
        role: 'reference',
        name: 'generated.png',
        sourceUrl: 'http://127.0.0.1:4317/library/outputs/generated.png',
        strength: 0.5,
      },
    ]);
  });

  it('preserves workflow source and reference roles for backend task assets', async () => {
    const parsed = parseCodeExtensionManifest(fixture);
    if (!parsed.ok) throw new Error(parsed.issues.join(', '));
    const poster = parsed.manifest.code.contributes!.workflows![0]!;
    const baseAssets = await buildJobAssets({
      config: {
        ...DEFAULT_GENERATION_CONFIG,
        recipeId: poster.recipeId,
        attachments: [
          {
            id: 'source',
            name: 'source.png',
            dataUrl: 'data:image/png;base64,SOURCE',
            strength: 0.8,
          },
          {
            id: 'ref-1',
            name: 'style.png',
            dataUrl: 'data:image/png;base64,REF',
            strength: 0.35,
          },
        ],
      },
    });

    const { assets } = applyWorkflowContribution(
      createGenerationTaskSpec({
        id: 'poster',
        task: 'image_generate',
        prompt: 'A lamp',
        assets: baseAssets,
      }),
      { ...poster, references: { max: 2 } },
      {},
      {
        task: 'image_edit',
        prompt: 'A lamp',
        directives: {
          protocol: 'recipe-provider-directives/v1',
          recipeId: poster.recipeId,
          title: 'Poster',
          sections: [],
        },
        references: [
          { role: 'input', instruction: 'Edit this image.' },
          { role: 'reference', instruction: 'Match this style.' },
        ],
      },
    );
    expect(assets).toEqual([
      {
        role: 'input',
        name: 'source.png',
        dataUrl: 'data:image/png;base64,SOURCE',
        strength: 0.8,
      },
      {
        role: 'reference',
        name: 'style.png',
        dataUrl: 'data:image/png;base64,REF',
        strength: 0.35,
      },
    ]);
  });

  it('keeps edit-mode assets scoped to input image plus mask attachments', async () => {
    const assets = await buildJobAssets({
      config: {
        ...DEFAULT_GENERATION_CONFIG,
        attachments: [
          {
            id: 'att-stale',
            name: 'old-reference.png',
            dataUrl: 'data:image/png;base64,OLD',
            strength: 0.3,
          },
          {
            id: 'mask-123',
            name: 'edit-mask.png',
            dataUrl: 'data:image/png;base64,MASK',
            strength: 1,
          },
        ],
      },
      inputImage: {
        src: 'data:image/png;base64,INPUT',
        prompt: 'Apply edit',
      },
    });

    expect(assets).toEqual([
      {
        role: 'input',
        name: 'input-image.png',
        dataUrl: 'data:image/png;base64,INPUT',
        strength: 1,
      },
      {
        role: 'mask',
        name: 'edit-mask.png',
        dataUrl: 'data:image/png;base64,MASK',
        strength: 1,
      },
    ]);
  });

  it('classifies lifecycle failures as cancelled, timeout, or failed', () => {
    const cancelled = new Error('Operation cancelled by user');
    cancelled.name = 'AbortError';

    expect(classifyLocalGenerationFailureReason(cancelled)).toBe('cancelled');
    expect(
      classifyLocalGenerationFailureReason(new Error('Timed out waiting for job completion')),
    ).toBe('timeout');
    expect(classifyLocalGenerationFailureReason(new Error('provider failed'))).toBe('failed');
  });

  it('builds typed lifecycle failure outcomes', () => {
    const timeoutOutcome = buildLocalGenerationFailureOutcome({
      error: new Error('timeout during watch'),
      durationMs: 1200,
    });

    expect(timeoutOutcome).toMatchObject({
      status: 'failed',
      reason: 'timeout',
      message: 'timeout during watch',
      durationMs: 1200,
    });

    const cancelled = new Error('Operation cancelled by user');
    cancelled.name = 'AbortError';

    const cancelledOutcome = buildLocalGenerationFailureOutcome({
      error: cancelled,
      durationMs: 350,
    });

    expect(cancelledOutcome).toMatchObject({
      status: 'cancelled',
      reason: 'cancelled',
      message: 'Operation cancelled by user',
      durationMs: 350,
    });
  });
});
