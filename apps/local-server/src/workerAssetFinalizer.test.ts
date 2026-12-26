import { Effect } from 'effect';
import { describe, expect, it, vi } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { createGenerationTaskSpec, type Job } from '../../../packages/shared/src';
import type { PromptTransportSnapshot } from '../../../packages/shared/src/promptTransport';
import type { CozyRecipeInput, EmbedResult } from './metadataEmbedder';
import { createWorkerAssetFinalizer } from './workerAssetFinalizer';
import { jobImageMetadata } from './providers/jobImageMetadata';
import { moveGeneratedAssetToPath } from './workerAssetPathing';

function createJob(overrides: Partial<Job> = {}): Job {
  return {
    id: overrides.id ?? 'job-finalizer-1',
    workspaceId: overrides.workspaceId ?? 'default',
    kind: overrides.kind ?? 'image_generate',
    providerId: overrides.providerId ?? 'codex',
    sourceSpec: overrides.sourceSpec ?? null,
    status: overrides.status ?? 'running',
    execution: overrides.execution ?? null,
    finalization: overrides.finalization ?? null,
    libraryContext: overrides.libraryContext ?? null,
    originalPrompt: overrides.originalPrompt ?? 'prompt',
    expandedPrompt: overrides.expandedPrompt ?? null,
    finalPromptUsed: overrides.finalPromptUsed ?? 'prompt',
    error: overrides.error ?? null,
    createdAt: overrides.createdAt ?? new Date().toISOString(),
    updatedAt: overrides.updatedAt ?? new Date().toISOString(),
    completedAt: overrides.completedAt ?? null,
  };
}

describe('workerAssetFinalizer', () => {
  it('uses the compiled Codex prompt without calling the coordinator an image model', () => {
    const result = jobImageMetadata(
      createJob({
        providerId: 'codex',
        execution: { model: 'gpt-5.5', reasoningEffort: 'medium' },
        sourceSpec: createGenerationTaskSpec({
          id: 'job-codex',
          providerId: 'codex',
          task: 'image_generate',
          prompt: 'A brass key',
          negativePrompt: 'text',
        }),
      }),
    );
    expect(result.prompt).toContain('A brass key');
    expect(result.prompt).toContain('Avoid:\ntext');
    expect(result.model).toBe('unknown');
    const reported = jobImageMetadata({
      ...createJob({
        providerId: 'chatgpt',
        execution: {
          model: 'gpt-6-sol',
          reasoningEffort: 'provider_default',
          providerOptions: {
            chatgpt: {
              image: {
                model: 'gpt-image-2.6-flare',
                size: '1024x1024',
                quality: 'medium',
              },
            },
          },
        },
      }),
      remoteExecution: {
        providerId: 'chatgpt',
        phase: 'completed',
        startedAt: 1,
        reportedImageModel: 'gpt-image-2-codex',
        reportedImageModelSource: 'response.tools',
      },
    });
    expect(reported).toMatchObject({
      model: 'gpt-image-2.6-flare',
      reportedImageModel: 'gpt-image-2-codex',
    });
  });

  it.each([
    { requestedSize: '1024x1536', width: 1024, height: 1536, ratioMismatch: false },
    { requestedSize: '2048x1536', width: 1024, height: 1536, ratioMismatch: true },
    { requestedSize: '1024x1024', width: 1254, height: 1254, ratioMismatch: false },
    { requestedSize: '1024x1536', width: 1254, height: 1881, ratioMismatch: false },
    { requestedSize: '1536x864', width: 1672, height: 941, ratioMismatch: false },
    { requestedSize: '1536x864', width: 1672, height: 960, ratioMismatch: true },
    { requestedSize: '1280x1024', width: 1447, height: 1087, ratioMismatch: true },
  ])(
    'completes and preserves $width x $height against $requestedSize (mismatch: $ratioMismatch)',
    async ({ requestedSize, width, height, ratioMismatch }) => {
      const tempRoot = mkdtempSync(path.join(os.tmpdir(), 'worker-asset-finalizer-'));
      const organizedPath = path.join(tempRoot, 'outputs', 'final.png');
      mkdirSync(path.dirname(organizedPath), { recursive: true });
      const original = await sharp({
        create: { width, height, channels: 3, background: '#345678' },
      })
        .png()
        .toBuffer();
      writeFileSync(organizedPath, original);

      const addAsset = vi.fn(() => ({
        id: 'asset-1',
        workspaceId: 'default',
        jobId: 'job-finalizer-1',
        filePath: organizedPath,
        thumbnailPath: `${organizedPath}.thumb.webp`,
        publicUrl: '/library/outputs/final.png',
        prompt: 'prompt',
        width,
        height,
        mimeType: 'image/png',
        createdAt: new Date().toISOString(),
        deletedAt: null,
      }));
      const registerCatalogImage = vi.fn(() => ({
        id: 'catalog-1',
        libraryId: 'library-1',
        filePath: organizedPath,
        thumbnailPath: `${organizedPath}.thumb.webp`,
        publicUrl: '/library/outputs/final.png',
        thumbnailUrl: '/library/outputs/final.thumb.webp',
        prompt: 'prompt',
        negativePrompt: null,
        aspectRatio: null,
        imageSize: null,
        width: null,
        height: null,
        mimeType: 'image/png',
        fileSizeBytes: 3,
        jobId: 'job-finalizer-1',
        workspaceId: 'workspace-1',
        batchId: 'batch-1',
        recipeId: null,
        isFavorite: false,
        isDeleted: false,
        deletedAt: null,
        origin: 'generated' as const,
        tags: [],
        generationConfig: null,
        createdAt: new Date().toISOString(),
      }));
      const publishEvent = vi.fn();
      const updateJobStatus = vi.fn();
      const updateJobFinalization = vi.fn();
      const getJob = vi.fn(() => createJob());
      const toPublicAssetUrl = vi.fn(() => '/library/outputs/final.png');
      const addJobEvent = vi.fn();
      const logger = vi.fn();
      const embedMetadataMock = vi.fn<
        (filePath: string, metadata: CozyRecipeInput) => Promise<EmbedResult>
      >(async () => {
        writeFileSync(organizedPath, Buffer.concat([original, Buffer.from('png with metadata')]));
        return { filePath: organizedPath, bytesWritten: original.length + 17, format: 'png' };
      });
      const parsePromptTransportMock = vi.fn<
        (prompt: string | null | undefined) => PromptTransportSnapshot
      >(() => ({
        prompt: 'prompt',
        negativePrompt: '',
        aspectRatio: '1:1',
        imageSize: '1024x1024',
        recipeId: null,
        recipeContext: '',
      }));

      const finalizer = createWorkerAssetFinalizer({
        registerCatalogImage,
        getCatalogImageByJobId: vi.fn(() => null),
        updateCatalogImageFileSize: vi.fn(),
        addAsset,
        getAssetByJobId: vi.fn(() => null),
        addJobEvent,
        updateJobStatus,
        updateJobFinalization,
        publishEvent,
        getJob,
        toPublicAssetUrl,
        logger,
        embedMetadata: embedMetadataMock,
        parsePromptTransport: parsePromptTransportMock,
        resolveCatalogGenerationConfig: vi.fn(() => ({
          prompt: 'prompt',
        })),
        resolveGeneratedAssetTargetPath: vi.fn(() => organizedPath),
        moveGeneratedAssetToPath: vi.fn(() => organizedPath),
        inferGeneratedAssetMimeType: vi.fn(() => 'image/png'),
        ensureThumbnailVariant: vi.fn(async () => `${organizedPath}.thumb.webp`),
      });

      try {
        await Effect.runPromise(
          Effect.scoped(
            finalizer.finalizeJobAsset({
              job: createJob({
                providerId: 'chatgpt',
                finalPromptUsed: 'Un faro al amanecer',
                sourceSpec: createGenerationTaskSpec({
                  id: 'job-finalizer-1',
                  task: 'image_generate',
                  providerId: 'chatgpt',
                  prompt: 'Un faro al amanecer',
                  negativePrompt: 'sin texto',
                }),
                execution: {
                  model: 'gpt-5.5',
                  reasoningEffort: 'medium',
                  providerOptions: {
                    chatgpt: {
                      image: {
                        model: 'gpt-image-2.5-sunburst',
                        size: requestedSize,
                        quality: 'medium',
                      },
                    },
                  },
                },
                libraryContext: { libraryId: 'library-1', rootPath: tempRoot },
              }),
              catalogContext: {
                workspaceId: 'workspace-1',
                batchId: 'batch-1',
                organization: { tags: ['cover'], collection: 'Covers' },
              },
              discoveredImagePath: 'D:/tmp/discovered.png',
              providerId: 'chatgpt',
              options: {
                logPrefix: 'External provider',
              },
            }),
          ),
        );

        expect(toPublicAssetUrl).toHaveBeenCalledWith(organizedPath, {
          libraryId: 'library-1',
          rootPath: tempRoot,
        });
        expect(addAsset).toHaveBeenCalledWith(
          expect.objectContaining({
            filePath: organizedPath,
            thumbnailPath: `${organizedPath}.thumb.webp`,
            publicUrl: '/library/outputs/final.png',
            width,
            height,
          }),
        );
        expect(registerCatalogImage).toHaveBeenCalledExactlyOnceWith(
          expect.objectContaining({
            libraryId: 'library-1',
            filePath: organizedPath,
            thumbnailPath: `${organizedPath}.thumb.webp`,
            fileSizeBytes: original.length + 17,
            width,
            height,
            tags: ['cover'],
            collectionName: 'Covers',
          }),
        );
        expect(embedMetadataMock).toHaveBeenCalledWith(
          organizedPath,
          expect.objectContaining({
            prompt: expect.stringContaining('Un faro al amanecer'),
            model: 'gpt-image-2.5-sunburst',
          }),
        );
        expect(embedMetadataMock.mock.calls[0][1].providerPrompt).toContain('Avoid:\nsin texto');
        expect(readFileSync(organizedPath).subarray(0, original.length)).toEqual(original);
        if (ratioMismatch) {
          expect(addJobEvent).toHaveBeenCalledWith(
            'job-finalizer-1',
            'asset.dimensions.info',
            expect.stringContaining(`provider returned ${width}x${height}`),
            expect.objectContaining({
              requestedSize,
              actualSize: `${width}x${height}`,
              catalogId: 'catalog-1',
            }),
          );
        } else {
          expect(addJobEvent).not.toHaveBeenCalledWith(
            'job-finalizer-1',
            'asset.dimensions.info',
            expect.anything(),
            expect.anything(),
          );
        }
        expect(updateJobStatus).toHaveBeenCalledExactlyOnceWith('job-finalizer-1', 'completed');
        expect(publishEvent).toHaveBeenCalledWith('job.completed', expect.anything());
        expect(publishEvent).not.toHaveBeenCalledWith('job.needs_review', expect.anything());
        expect(logger).toHaveBeenCalledWith(
          'info',
          'worker',
          expect.stringContaining('job completed.'),
          'job-finalizer-1',
        );
        expect(updateJobFinalization.mock.calls.map((call) => call[1].state)).toEqual([
          'moving_asset',
          'asset_moved',
          'asset_recorded',
          'catalog_recorded',
          'completed',
        ]);
      } finally {
        rmSync(tempRoot, { recursive: true, force: true });
      }
    },
  );

  it.each([false, true])(
    'resumes after an Asset checkpoint without duplicating rows (multiple outputs: %s)',
    async (multiOutput) => {
      const tempRoot = mkdtempSync(path.join(os.tmpdir(), 'worker-asset-resume-'));
      const organizedPath = path.join(tempRoot, 'outputs', 'final.png');
      mkdirSync(path.dirname(organizedPath), { recursive: true });
      writeFileSync(organizedPath, 'png', 'utf8');
      const svgSource = path.join(tempRoot, 'provider.svg');
      const svgTarget = path.join(tempRoot, 'outputs', 'final.svg');
      writeFileSync(
        svgSource,
        '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="4"/>',
        'utf8',
      );
      const existingAsset = {
        id: 'asset-existing',
        workspaceId: 'default',
        jobId: 'job-finalizer-1',
        filePath: organizedPath,
        thumbnailPath: null,
        publicUrl: '/library/library-1/outputs/final.png',
        prompt: 'prompt',
        width: null,
        height: null,
        mimeType: 'image/png',
        createdAt: new Date().toISOString(),
        deletedAt: null,
      };
      const existingCatalog = {
        id: 'catalog-existing',
        libraryId: 'library-1',
        filePath: organizedPath,
        thumbnailPath: null,
        publicUrl: existingAsset.publicUrl,
        thumbnailUrl: null,
        prompt: 'prompt',
        negativePrompt: null,
        aspectRatio: null,
        imageSize: null,
        width: null,
        height: null,
        mimeType: 'image/png',
        fileSizeBytes: 3,
        jobId: 'job-finalizer-1',
        workspaceId: null,
        batchId: null,
        recipeId: null,
        isFavorite: false,
        isDeleted: false,
        deletedAt: null,
        origin: 'generated' as const,
        tags: [],
        generationConfig: null,
        createdAt: new Date().toISOString(),
      };
      const addAsset = vi.fn((input) => ({ ...existingAsset, ...input, id: 'asset-svg' }));
      const registerCatalogImage = vi.fn((input) => ({
        ...existingCatalog,
        ...input,
        id: 'catalog-svg',
      }));
      const publishEvent = vi.fn();
      const updateJobStatus = vi.fn();
      const updateJobFinalization = vi.fn();
      const job = createJob({
        providerId: 'google',
        execution: { model: 'gemini-image', reasoningEffort: 'medium' },
        sourceSpec: createGenerationTaskSpec({
          id: 'job-finalizer-1',
          providerId: 'google',
          task: 'image_generate',
          prompt: 'prompt',
          metadata: { variationBrief: 'Warm light' },
          negativePrompt: 'text',
        }),
        libraryContext: { libraryId: 'library-1', rootPath: tempRoot },
        finalization: {
          state: 'asset_recorded',
          sourcePath: 'D:/provider/result.png',
          filePath: organizedPath,
          assetId: existingAsset.id,
          catalogId: null,
          ...(multiOutput ? { outputIndex: 0, pendingSourcePaths: [svgSource] } : {}),
        },
      });
      const embedMetadata = vi.fn(async () => {
        writeFileSync(organizedPath, 'png with metadata', 'utf8');
        return { filePath: organizedPath, bytesWritten: 17, format: 'png' as const };
      });
      const updateCatalogImageFileSize = vi.fn(() => ({ ...existingCatalog, fileSizeBytes: 17 }));
      const finalizer = createWorkerAssetFinalizer({
        registerCatalogImage,
        getCatalogImageByJobId: vi.fn((_jobId, filePath) =>
          filePath === organizedPath ? existingCatalog : null,
        ),
        updateCatalogImageFileSize,
        addAsset,
        getAssetByJobId: vi.fn((_jobId, filePath) =>
          filePath === organizedPath ? existingAsset : null,
        ),
        addJobEvent: vi.fn(),
        updateJobStatus,
        updateJobFinalization,
        publishEvent,
        getJob: vi.fn(() => job),
        toPublicAssetUrl: vi.fn(() => existingAsset.publicUrl),
        logger: vi.fn(),
        embedMetadata,
        parsePromptTransport: vi.fn(() => ({
          prompt: 'prompt',
          negativePrompt: '',
          aspectRatio: null,
          imageSize: null,
          recipeId: null,
          recipeContext: '',
        })),
        resolveCatalogGenerationConfig: vi.fn(() => ({})),
        resolveGeneratedAssetTargetPath: vi.fn(() => svgTarget),
        moveGeneratedAssetToPath: vi.fn((source, target) => {
          if (target === organizedPath) return organizedPath;
          if (!resumeSvg) throw new Error('Output destination unavailable');
          return moveGeneratedAssetToPath(source, target);
        }),
        inferGeneratedAssetMimeType: vi.fn((filePath) =>
          filePath === svgTarget ? 'image/svg+xml' : 'image/png',
        ),
        ensureThumbnailVariant: vi.fn(async () => {
          throw new Error('No thumbnail');
        }),
      });

      let resumeSvg = false;
      try {
        const run = (currentJob: Job, discoveredImagePath: string) =>
          Effect.runPromise(
            Effect.scoped(
              finalizer.finalizeJobAsset({
                job: currentJob,
                catalogContext: {
                  workspaceId: 'project-1',
                  batchId: null,
                  organization: { tags: ['cover'], collection: 'Covers' },
                },
                discoveredImagePath,
                providerId: 'google',
                options: { logPrefix: 'Recovered' },
              }),
            ),
          );

        await expect(run(job, organizedPath)).rejects.toThrow('Could not decode the image');
        expect(updateJobStatus).not.toHaveBeenCalled();
        expect(embedMetadata).not.toHaveBeenCalled();
        writeFileSync(
          organizedPath,
          await sharp({ create: { width: 8, height: 4, channels: 3, background: '#887766' } })
            .png()
            .toBuffer(),
        );
        if (multiOutput) {
          await expect(run(job, organizedPath)).rejects.toThrow('Output destination unavailable');
          expect(updateJobStatus).not.toHaveBeenCalled();
          expect(addAsset).not.toHaveBeenCalled();
          expect(registerCatalogImage).not.toHaveBeenCalled();
          const checkpoint = updateJobFinalization.mock.lastCall?.[1];
          expect(checkpoint).toMatchObject({
            state: 'moving_asset',
            sourcePath: svgSource,
            filePath: svgTarget,
            outputIndex: 1,
            pendingSourcePaths: [],
          });
          resumeSvg = true;
          await run({ ...job, finalization: checkpoint }, svgSource);
          expect(addAsset).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({
              filePath: svgTarget,
              mimeType: 'image/svg+xml',
            }),
          );
          expect(registerCatalogImage).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({
              filePath: svgTarget,
              // No provider size, as for a ComfyUI job: the size comes from the file.
              width: 8,
              height: 4,
              generationConfig: { providerOutputIndex: 1, providerOutputCount: 2 },
            }),
          );
          expect(readFileSync(svgTarget, 'utf8')).toContain('<svg');
        } else {
          await run(job, organizedPath);
          expect(addAsset).not.toHaveBeenCalled();
          expect(registerCatalogImage).not.toHaveBeenCalled();
          expect(publishEvent).not.toHaveBeenCalledWith('asset.created', expect.anything());
          expect(publishEvent).not.toHaveBeenCalledWith('catalog.created', expect.anything());
        }

        expect(embedMetadata).toHaveBeenCalledWith(
          organizedPath,
          expect.objectContaining({
            prompt: 'prompt',
            providerPrompt: 'prompt\n\nVariation brief:\nWarm light\n\nAvoid: text',
            model: 'gemini-image',
          }),
        );
        expect(updateCatalogImageFileSize).toHaveBeenCalledWith('catalog-existing', 17);
        expect(publishEvent).toHaveBeenCalledWith(
          'catalog.updated',
          expect.objectContaining({ fileSizeBytes: 17 }),
        );
        expect(updateJobFinalization).toHaveBeenLastCalledWith(
          'job-finalizer-1',
          expect.objectContaining({
            state: 'completed',
            assetId: multiOutput ? 'asset-svg' : 'asset-existing',
            catalogId: multiOutput ? 'catalog-svg' : 'catalog-existing',
          }),
        );
        expect(updateJobStatus).toHaveBeenCalledWith('job-finalizer-1', 'completed');
      } finally {
        rmSync(tempRoot, { recursive: true, force: true });
      }
    },
  );
});

describe('workerAssetFinalizer models (ADR 0023)', () => {
  it.each([
    { name: 'a checked GLB', valid: true },
    { name: 'a GLB that fails the check', valid: false },
  ])('saves the preview with $name', async ({ valid }) => {
    const { buildFixtureCubeGlb } = await import('./models/fixtureGlb');
    const tempRoot = mkdtempSync(path.join(os.tmpdir(), 'worker-asset-model-'));
    const preview = path.join(tempRoot, 'outputs', 'chair.png');
    const modelSource = path.join(tempRoot, 'state', 'chair.glb');
    mkdirSync(path.dirname(preview), { recursive: true });
    mkdirSync(path.dirname(modelSource), { recursive: true });
    writeFileSync(
      preview,
      await sharp({ create: { width: 8, height: 8, channels: 3, background: '#887766' } })
        .png()
        .toBuffer(),
    );
    const glb = valid ? buildFixtureCubeGlb() : buildFixtureCubeGlb().subarray(0, 40);
    writeFileSync(modelSource, glb);
    const registerCatalogImage = vi.fn((entry: { model?: unknown }) => ({
      id: 'catalog-model',
      filePath: preview,
      ...entry,
    }));
    const addJobEvent = vi.fn();
    const embedMetadata = vi.fn(async () => ({
      filePath: preview,
      bytesWritten: 1,
      format: 'png' as const,
    }));
    const finalizer = createWorkerAssetFinalizer({
      registerCatalogImage: registerCatalogImage as never,
      getCatalogImageByJobId: vi.fn(() => null),
      updateCatalogImageFileSize: vi.fn(),
      addAsset: vi.fn(() => ({
        id: 'asset-model',
        jobId: 'job-model',
        filePath: preview,
      })) as never,
      getAssetByJobId: vi.fn(() => null),
      addJobEvent,
      updateJobStatus: vi.fn(),
      updateJobFinalization: vi.fn(),
      publishEvent: vi.fn(),
      getJob: vi.fn(() => createJob()),
      toPublicAssetUrl: vi.fn(() => '/library/outputs/chair.png'),
      logger: vi.fn(),
      embedMetadata: embedMetadata as never,
      parsePromptTransport: vi.fn() as never,
      resolveCatalogGenerationConfig: vi.fn(() => ({})),
      resolveGeneratedAssetTargetPath: vi.fn(() => preview),
      moveGeneratedAssetToPath: vi.fn(() => preview),
      inferGeneratedAssetMimeType: vi.fn(() => 'image/png'),
      ensureThumbnailVariant: vi.fn(async () => `${preview}.thumb.webp`),
    });
    const spec = createGenerationTaskSpec({
      id: 'job-model',
      task: 'model_generate',
      providerId: 'dry_run',
      prompt: '',
      assets: [{ role: 'input', name: 'chair.png', catalogId: 'source-1', localPath: preview }],
    });
    try {
      await Effect.runPromise(
        Effect.scoped(
          finalizer.finalizeJobAsset({
            job: createJob({
              id: 'job-model',
              providerId: 'dry_run',
              sourceSpec: spec,
              libraryContext: { libraryId: 'library-1', rootPath: tempRoot },
              finalization: {
                state: 'moving_asset',
                sourcePath: preview,
                filePath: preview,
                assetId: null,
                catalogId: null,
                models: [{ previewIndex: 0, sourcePath: modelSource }],
              },
            }),
            catalogContext: { workspaceId: 'default', batchId: 'batch-1', organization: undefined },
            discoveredImagePath: preview,
            providerId: 'dry_run',
            options: { logPrefix: 'Dry run', width: 8, height: 8 },
          }),
        ),
      );
      const saved = registerCatalogImage.mock.calls[0]![0].model as { sha256: string } | null;
      if (valid) {
        expect(saved).toMatchObject({ sizeBytes: glb.length, sourceCatalogId: 'source-1' });
        expect(
          readFileSync(path.join(tempRoot, '.studio', 'models', `${saved!.sha256}.glb`)),
        ).toEqual(Buffer.from(glb));
        expect(embedMetadata.mock.calls[0]).toEqual([
          preview,
          expect.objectContaining({ modelFile: { format: 'glb', sha256: saved!.sha256 } }),
        ]);
      } else {
        expect(saved).toBeNull();
        expect(addJobEvent).toHaveBeenCalledWith(
          'job-model',
          'asset.model.rejected',
          expect.stringContaining('3D model not saved'),
          { reason: 'not_glb' },
        );
      }
      expect(() => readFileSync(modelSource)).toThrow();
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });
});
