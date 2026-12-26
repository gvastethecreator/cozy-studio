import { Effect, Result } from 'effect';
import { serverText, withServerText } from '../../../packages/shared/src/serverMessages';
import { providerOperation, providerPromise } from './providers/providerEffect';
import { readFileSync, rmSync, statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { prepareImageDHash } from './catalogDHash';
import { sha256Hex } from './contentIdentity';
import { authoringSharp, readImageSize } from './sharpAuthoringAdapter';
import path from 'node:path';
import type {
  getCatalogImageByJobId,
  registerCatalogImage,
  updateCatalogImageFileSize,
} from './catalog';
import type { addAsset, getAssetByJobId } from './db/assets';
import type { addJobEvent } from './db/events';
import type { getJob, updateJobFinalization, updateJobStatus } from './db/jobs';
import type { publishEvent } from './events';
import type { toPublicAssetUrl } from './library';
import { ensureThumbnailVariant as ensureThumbnailVariantDefault } from './libraryAssetVariants';
import type { log } from './logger';
import type { embedMetadata } from './metadataEmbedder';
import type { parsePromptTransport } from '../../../packages/shared/src/promptTransport';
import type { Job, JobFinalization } from '../../../packages/shared/src/types';
import { buildJobRecipe, emptyRecipeContext, type ResolveRecipeContext } from './cozyRecipeBuilder';
import type { resolveJobCatalogContext } from './workerCatalogContext';
import type { CatalogModelInput } from './catalogModels';
import { checkGlb } from './models/glbCheck';
import { modelStorePath, storeModel } from './models/modelStore';

interface WorkerAssetFinalizerDependencies {
  registerCatalogImage: typeof registerCatalogImage;
  getCatalogImageByJobId: typeof getCatalogImageByJobId;
  updateCatalogImageFileSize: typeof updateCatalogImageFileSize;
  addAsset: typeof addAsset;
  getAssetByJobId: typeof getAssetByJobId;
  addJobEvent: typeof addJobEvent;
  updateJobStatus: typeof updateJobStatus;
  updateJobFinalization: typeof updateJobFinalization;
  publishEvent: typeof publishEvent;
  getJob: typeof getJob;
  toPublicAssetUrl: typeof toPublicAssetUrl;
  logger: typeof log;
  embedMetadata: typeof embedMetadata;
  parsePromptTransport: typeof parsePromptTransport;
  resolveCatalogGenerationConfig: (job: Job) => Record<string, unknown>;
  resolveGeneratedAssetTargetPath: (
    job: Job,
    providerId: string | null,
    extension: string,
    outputIndex?: number,
  ) => string;
  moveGeneratedAssetToPath: (filePath: string, targetPath: string) => string;
  inferGeneratedAssetMimeType: (filePath: string) => string;
  ensureThumbnailVariant?: typeof ensureThumbnailVariantDefault;
  /** Workspace name and pack versions for the embedded recipe (ADR 0015). */
  resolveRecipeContext?: ResolveRecipeContext;
}

interface FinalizeWorkerAssetOptions {
  logPrefix: string;
  width?: number | null;
  height?: number | null;
}

/** Jobs and their local derivatives share the Catalog write, never the worker's job checkpoint.
 * Keep the write synchronous so a derivative can commit its receipt in the same transaction.
 */
export async function prepareGeneratedOutput(bytes: Buffer, expectedSha256?: string) {
  const contentSha256 = sha256Hex(bytes);
  if (expectedSha256 !== undefined && contentSha256 !== expectedSha256)
    throw new Error('The output changed before it could be saved.');
  const dhash = await prepareImageDHash(bytes);
  const fileSizeBytes = bytes.length;
  return (
    insert: typeof registerCatalogImage,
    entry: Omit<
      Parameters<typeof registerCatalogImage>[0],
      'origin' | 'contentSha256' | 'dhash' | 'fileSizeBytes'
    >,
  ) => insert({ ...entry, origin: 'generated', contentSha256, dhash, fileSizeBytes });
}

export function createWorkerAssetFinalizer({
  registerCatalogImage,
  getCatalogImageByJobId,
  updateCatalogImageFileSize,
  addAsset,
  getAssetByJobId,
  addJobEvent,
  updateJobStatus,
  updateJobFinalization,
  publishEvent,
  getJob,
  toPublicAssetUrl,
  logger,
  embedMetadata,
  parsePromptTransport,
  resolveCatalogGenerationConfig,
  resolveGeneratedAssetTargetPath,
  moveGeneratedAssetToPath,
  inferGeneratedAssetMimeType,
  ensureThumbnailVariant = ensureThumbnailVariantDefault,
  resolveRecipeContext = emptyRecipeContext,
}: WorkerAssetFinalizerDependencies) {
  function finalizeJobAsset({
    job,
    catalogContext,
    discoveredImagePath,
    providerId,
    options,
  }: {
    job: Job;
    catalogContext: ReturnType<typeof resolveJobCatalogContext>;
    discoveredImagePath: string;
    providerId: string;
    options: FinalizeWorkerAssetOptions;
  }) {
    return Effect.uninterruptible(
      providerOperation(
        Effect.gen(function* () {
          let checkpoint = job.finalization ?? null;
          let currentPath = discoveredImagePath;
          for (;;) {
            addJobEvent(job.id, 'asset.import.started', 'Asset import started.');
            const assetLibrary = job.libraryContext?.output ?? job.libraryContext;
            const sourcePath = checkpoint?.sourcePath ?? currentPath;
            const multiOutput =
              checkpoint?.outputIndex !== undefined
                ? {
                    outputIndex: checkpoint.outputIndex,
                    pendingSourcePaths: checkpoint.pendingSourcePaths ?? [],
                  }
                : {};
            // The models of a `model_generate` result travel with every checkpoint (ADR 0023).
            const models = checkpoint?.models;
            let modelSha256 = checkpoint?.modelSha256;
            const carriedModel = () => ({
              ...(checkpoint?.imageOutputCost && { imageOutputCost: checkpoint.imageOutputCost }),
              ...(models?.length ? { models } : {}),
              ...(modelSha256 ? { modelSha256 } : {}),
            });
            const targetPath =
              checkpoint?.filePath ??
              resolveGeneratedAssetTargetPath(
                job,
                providerId,
                path.extname(currentPath).toLowerCase() || '.png',
                checkpoint?.outputIndex ?? 0,
              );
            updateJobFinalization(job.id, {
              ...multiOutput,
              ...carriedModel(),
              state: 'moving_asset',
              sourcePath,
              filePath: targetPath,
              assetId: checkpoint?.assetId ?? null,
              catalogId: checkpoint?.catalogId ?? null,
            });
            const organizedImagePath = moveGeneratedAssetToPath(sourcePath, targetPath);
            const mimeType = inferGeneratedAssetMimeType(organizedImagePath);
            const httpImage =
              job.execution?.providerOptions?.chatgpt?.image ??
              (job.execution?.providerOptions?.codex?.transport === 'subscription_http'
                ? job.execution.providerOptions.codex.image
                : undefined);
            let width = options.width ?? null;
            let height = options.height ?? null;
            let dimensionNote: string | null = null;
            if (httpImage) {
              const metadata = yield* providerPromise(() =>
                authoringSharp(readFileSync(organizedImagePath)).metadata(),
              );
              width = metadata.width ?? null;
              height = metadata.height ?? null;
              if (!width || !height) throw new Error('Could not read generated image dimensions.');
              const [requestedWidth, requestedHeight] = httpImage.size.split('x').map(Number);
              // Accept provider scaling and up to one pixel of aspect-ratio rounding.
              if (
                Math.abs(width * requestedHeight - height * requestedWidth) >
                Math.max(requestedWidth, requestedHeight)
              ) {
                dimensionNote = `Requested image size ${httpImage.size}; provider returned ${width}x${height}. Original dimensions preserved.`;
              }
            }
            if (width === null || height === null) {
              const size = yield* providerPromise(() => readImageSize(organizedImagePath));
              width = size?.width ?? null;
              height = size?.height ?? null;
            }
            if (job.sourceSpec?.output.background === 'transparent') {
              const stats = Result.getOrThrowWith(
                yield* Effect.result(
                  providerPromise(() => authoringSharp(readFileSync(organizedImagePath)).stats()),
                ),
                (error) => error,
              );
              if (stats.isOpaque)
                addJobEvent(
                  job.id,
                  'asset.transparency.warning',
                  'Transparent output was requested, but this image is opaque. The original result was preserved.',
                );
            }
            updateJobFinalization(job.id, {
              ...multiOutput,
              ...carriedModel(),
              state: 'asset_moved',
              sourcePath,
              filePath: organizedImagePath,
              assetId: checkpoint?.assetId ?? null,
              catalogId: checkpoint?.catalogId ?? null,
            });
            let thumbnailPath: string | null = null;

            try {
              thumbnailPath = Result.getOrThrowWith(
                yield* Effect.result(
                  providerPromise(() =>
                    ensureThumbnailVariant(organizedImagePath, {
                      libraryDir: job.libraryContext?.rootPath,
                    }),
                  ),
                ),
                (error) => error,
              );
            } catch (error) {
              // A thumbnail write can fail for a good image. Check the pixels before
              // registering an output that might only have a valid file signature.
              yield* providerPromise(async () => {
                const bytes = await readFile(organizedImagePath);
                try {
                  await authoringSharp(bytes).resize(1, 1).raw().toBuffer();
                } catch {
                  throw withServerText(
                    new Error('Could not decode the image returned by the provider.'),
                    serverText('job.imageBytes'),
                  );
                }
              });
              logger(
                'warn',
                'thumbnail',
                `Thumbnail generation failed: ${error instanceof Error ? error.message : String(error)}`,
                job.id,
              );
            }

            const existingAsset = getAssetByJobId(job.id, organizedImagePath);
            const asset =
              existingAsset ??
              addAsset({
                jobId: job.id,
                filePath: organizedImagePath,
                thumbnailPath,
                publicUrl: assetLibrary
                  ? toPublicAssetUrl(organizedImagePath, assetLibrary)
                  : toPublicAssetUrl(organizedImagePath),
                prompt: job.finalPromptUsed,
                width,
                height,
                mimeType,
              });
            updateJobFinalization(job.id, {
              ...multiOutput,
              ...carriedModel(),
              state: 'asset_recorded',
              sourcePath,
              filePath: organizedImagePath,
              assetId: asset.id,
              catalogId: checkpoint?.catalogId ?? null,
            });

            const model: CatalogModelInput | null = yield* providerPromise(async () => {
              const pending = models?.find(
                (item) => item.previewIndex === (multiOutput.outputIndex ?? 0),
              );
              if (!pending) return null;
              const reject = (message: string, reason: string) => {
                addJobEvent(job.id, 'asset.model.rejected', `3D model not saved: ${message}`, {
                  reason,
                });
                logger('warn', 'worker', `3D model not saved: ${message}`, job.id);
                rmSync(pending.sourcePath, { force: true });
                return null;
              };
              const libraryDir = job.libraryContext?.rootPath;
              if (!libraryDir) return reject('the job has no Studio Data Folder.', 'not_stored');
              const stored = modelSha256
                ? await readFile(modelStorePath(libraryDir, modelSha256)).catch(() => null)
                : null;
              const bytes = stored ?? (await readFile(pending.sourcePath).catch(() => null));
              if (!bytes) return reject('the model file is missing.', 'missing');
              const check = checkGlb(bytes);
              if (!check.ok) return reject(check.message, check.reason);
              const saved = storeModel(libraryDir, bytes);
              modelSha256 = saved.sha256;
              updateJobFinalization(job.id, {
                ...multiOutput,
                ...carriedModel(),
                state: 'asset_recorded',
                sourcePath,
                filePath: organizedImagePath,
                assetId: asset.id,
                catalogId: checkpoint?.catalogId ?? null,
              });
              rmSync(pending.sourcePath, { force: true });
              return {
                sha256: saved.sha256,
                sizeBytes: saved.sizeBytes,
                stats: check.stats,
                sourceCatalogId:
                  job.sourceSpec?.assets.find((item) => item.role === 'input')?.catalogId ?? null,
                jobId: job.id,
                recipeId: job.sourceSpec?.recipeId ?? null,
              };
            });

            const parsedPrompt = job.sourceSpec
              ? {
                  prompt: job.sourceSpec.prompt,
                  negativePrompt: job.sourceSpec.negativePrompt,
                  aspectRatio: job.sourceSpec.output.aspectRatio,
                  imageSize: job.sourceSpec.output.imageSize,
                  recipeId: job.sourceSpec.recipeId,
                }
              : parsePromptTransport(job.finalPromptUsed);

            const existingCatalogImage = getCatalogImageByJobId(job.id, asset.filePath);
            let metadataEmbedded = false;
            if (
              ['.png', '.jpg', '.jpeg', '.webp'].includes(
                path.extname(asset.filePath).toLowerCase(),
              )
            ) {
              yield* providerPromise(async () => {
                try {
                  await embedMetadata(
                    asset.filePath,
                    buildJobRecipe(job, {
                      prompt: parsedPrompt.prompt,
                      negativePrompt: parsedPrompt.negativePrompt || null,
                      aspectRatio: parsedPrompt.aspectRatio,
                      imageSize: parsedPrompt.imageSize,
                      recipeId: parsedPrompt.recipeId,
                      batchId: catalogContext.batchId ?? job.id,
                      generatedAt: asset.createdAt,
                      libraryId: assetLibrary?.libraryId ?? null,
                      organization: catalogContext.organization,
                      context: await resolveRecipeContext(job, catalogContext),
                      modelSha256: model?.sha256 ?? null,
                    }),
                  );
                  metadataEmbedded = true;
                } catch (error) {
                  logger(
                    'warn',
                    'metadata',
                    `Metadata embed failed: ${error instanceof Error ? error.message : String(error)}`,
                    job.id,
                  );
                }
              });
            }
            const fileSizeBytes = statSync(asset.filePath).size;
            if (
              existingCatalogImage &&
              metadataEmbedded &&
              existingCatalogImage.fileSizeBytes !== fileSizeBytes
            ) {
              const updated = updateCatalogImageFileSize(existingCatalogImage.id, fileSizeBytes);
              if (updated) publishEvent('catalog.updated', updated);
            }
            const catalogImage =
              existingCatalogImage ??
              (yield* providerPromise(async () =>
                prepareGeneratedOutput(await readFile(asset.filePath)),
              ))(registerCatalogImage, {
                libraryId: assetLibrary?.libraryId ?? null,
                filePath: asset.filePath,
                thumbnailPath: asset.thumbnailPath,
                prompt: asset.prompt,
                negativePrompt: parsedPrompt.negativePrompt || null,
                aspectRatio: parsedPrompt.aspectRatio,
                imageSize: parsedPrompt.imageSize,
                width: width ?? asset.width,
                height: height ?? asset.height,
                mimeType: asset.mimeType,
                jobId: asset.jobId,
                workspaceId: catalogContext.workspaceId,
                batchId: catalogContext.batchId,
                recipeId: parsedPrompt.recipeId,
                tags: catalogContext.organization?.tags,
                collectionName: catalogContext.organization?.collection ?? null,
                collectionFolder: job.libraryContext?.collectionFolder ?? null,
                model,
                generationConfig: {
                  ...resolveCatalogGenerationConfig(job),
                  ...(checkpoint?.imageOutputCost && {
                    imageOutputCost: checkpoint.imageOutputCost,
                  }),
                  ...(multiOutput.outputIndex !== undefined
                    ? {
                        providerOutputIndex: multiOutput.outputIndex,
                        providerOutputCount:
                          multiOutput.outputIndex +
                          (multiOutput.pendingSourcePaths?.length ?? 0) +
                          1,
                      }
                    : {}),
                },
              });
            updateJobFinalization(job.id, {
              ...multiOutput,
              ...carriedModel(),
              state: 'catalog_recorded',
              sourcePath,
              filePath: organizedImagePath,
              assetId: asset.id,
              catalogId: catalogImage.id,
            });

            if (!existingAsset) {
              addJobEvent(job.id, 'asset.created', `${options.logPrefix} asset imported.`, {
                assetId: asset.id,
              });
              publishEvent('asset.created', asset);
            }
            if (!existingCatalogImage) {
              publishEvent('catalog.created', catalogImage);
            }
            addJobEvent(job.id, 'asset.import.completed', 'Asset import completed.');
            if (dimensionNote) {
              addJobEvent(job.id, 'asset.dimensions.info', dimensionNote, {
                requestedSize: httpImage?.size,
                actualSize: `${width}x${height}`,
                catalogId: catalogImage.id,
              });
            }
            const [nextPath, ...remaining] = multiOutput.pendingSourcePaths ?? [];
            if (nextPath !== undefined && multiOutput.outputIndex !== undefined) {
              const next: JobFinalization = {
                state: 'moving_asset',
                sourcePath: nextPath,
                filePath: null,
                assetId: null,
                catalogId: null,
                outputIndex: multiOutput.outputIndex + 1,
                pendingSourcePaths: remaining,
                ...(models?.length ? { models } : {}),
              };
              updateJobFinalization(job.id, next);
              checkpoint = next;
              currentPath = nextPath;
              continue;
            }
            updateJobFinalization(job.id, {
              ...multiOutput,
              ...carriedModel(),
              state: 'completed',
              sourcePath,
              filePath: organizedImagePath,
              assetId: asset.id,
              catalogId: catalogImage.id,
            });
            updateJobStatus(job.id, 'completed');
            publishEvent('job.completed', getJob(job.id));
            logger(
              'info',
              'worker',
              `${options.logPrefix} job completed. Asset: ${path.basename(asset.filePath)}`,
              job.id,
            );
            break;
          }
        }),
      ),
    );
  }

  return {
    finalizeJobAsset,
  };
}
