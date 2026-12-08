import { describe, expect, it, vi } from 'vitest';
import { BatchSubmissionUncertainError } from '../../../services/studio-api/jobs';
import type { CatalogImage, JobBatchDetail } from '../../../packages/shared/src';
import {
  createCozyGenerateRequest,
  createCozyGenerationLink,
  parseCozyGenerationLink,
} from '../domain/integrations/cozy';
import { createCozyGeneration, type CozyStudioApi } from './cozyGeneration';

function fakeApi(overrides: Partial<CozyStudioApi> = {}) {
  return {
    listProviders: vi.fn(),
    readProviderDefaults: vi.fn(),
    listWorkspaces: vi.fn(async () => []),
    createWorkspace: vi.fn(),
    handoff: vi.fn(),
    createBatch: vi.fn(),
    planBatch: vi.fn(),
    getBatch: vi.fn(),
    cancelJob: vi.fn(),
    queryCatalog: vi.fn(),
    getCatalogImage: vi.fn(
      async (id: string) => ({ id, publicUrl: `/library/images/${id}.png` }) as CatalogImage,
    ),
    ...overrides,
  } satisfies CozyStudioApi;
}

describe('Cozy generation adapter', () => {
  it('captures the configured Nano Banana 3 model and 8K request before a receipt is retried', async () => {
    const request = createCozyGenerateRequest({
      prompt: 'A panoramic landscape',
      providerId: 'google',
      googleImageModel: 'gemini-nano-banana-3',
      workspaceId: 'ws-prompt-wizard',
      imageSize: '8K',
      aspectRatio: '8:1',
    });
    const restored = parseCozyGenerationLink(
      JSON.parse(JSON.stringify(createCozyGenerationLink({ promptId: 'prompt-1', request }))),
    );
    const generation = createCozyGeneration(fakeApi());
    const [item] = await generation.batchItems(restored.request);
    expect(item).toMatchObject({
      providerId: 'google',
      execution: { model: 'gemini-nano-banana-3' },
      sourceSpec: { output: { imageSize: '8K', aspectRatio: '8:1' } },
    });
    expect(() =>
      createCozyGenerateRequest({
        prompt: 'landscape',
        providerId: 'google',
        googleImageModel: 'gemini-nano-banana-2.1',
        workspaceId: 'ws-prompt-wizard',
        imageSize: '8K',
      }),
    ).toThrow();
  });

  it('retries an uncertain submission with the same request identity and items', async () => {
    const request = createCozyGenerateRequest({
      prompt: 'A red fox in falling snow, 35mm lens',
      providerId: 'dry_run',
      workspaceId: 'ws-prompt-wizard',
      referenceIds: ['image-1'],
      referenceUrls: ['/library/references/abc123.webp'],
    });
    const accepted = {
      id: request.requestId,
      workspaceId: 'ws-prompt-wizard',
      status: 'queued',
      jobs: [{ id: 'job-1', status: 'queued', providerId: 'dry_run' }],
    } as unknown as JobBatchDetail;
    const createBatch = vi
      .fn<CozyStudioApi['createBatch']>()
      .mockRejectedValueOnce(new BatchSubmissionUncertainError(request.requestId))
      .mockResolvedValueOnce(accepted);
    const generation = createCozyGeneration(fakeApi({ createBatch }));
    // The panel saves this receipt before it sends anything.
    const stored = JSON.parse(
      JSON.stringify(createCozyGenerationLink({ promptId: 'prompt-1', request })),
    );

    await expect(generation.submit(request)).rejects.toMatchObject({ code: 'uncertain' });
    const restored = parseCozyGenerationLink(stored);
    await expect(generation.submit(restored.request)).resolves.toMatchObject({
      id: request.requestId,
      jobs: [{ id: 'job-1' }],
    });

    const [first, second] = createBatch.mock.calls.map(([body]) => body);
    expect(first?.requestId).toBe(request.requestId);
    expect(second).toEqual(first);
    expect(first?.items[0]?.sourceSpec?.assets.map((asset) => asset.sourceUrl)).toEqual([
      '/library/images/image-1.png',
      '/library/references/abc123.webp',
    ]);
  });

  it('reads a version 1 receipt without its gateway address', () => {
    const request = createCozyGenerateRequest({
      prompt: 'A lighthouse',
      providerId: 'chatgpt',
      workspaceId: 'ws-1',
    });
    const legacy = {
      ...createCozyGenerationLink({ promptId: 'prompt-1', request }),
      schemaVersion: 1,
      baseUrl: 'http://127.0.0.1:17223',
      status: 'unknown',
      lastError: { code: 'timeout', message: 'Cozy no respondió a tiempo.' },
    };
    const link = parseCozyGenerationLink(legacy);
    expect(link).not.toHaveProperty('baseUrl');
    expect(link.schemaVersion).toBe(2);
    expect(link.lastError).toEqual({ code: 'uncertain' });
  });
});
