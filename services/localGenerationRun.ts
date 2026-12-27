import { withEditInput } from '../packages/shared/src/providerImageInputs';
import { enabledExtensionWorkflow } from '../lib/recipeIds';
import type { GeneratedImage, ImageGenerationConfig } from '../types';
import type {
  EditableStudioSettings,
  GenerationProviderId,
  GenerationTaskAssetRef,
  Job as StudioJob,
  CreateJobRequest,
  JobBatchSummary,
} from '../packages/shared/src';
import {
  resolveCodexHttpImageModel,
  resolveGenerationExecutionOverride,
} from '../packages/shared/src/codexExecutionContract';
import { draftInstructions } from '../lib/workflowControls';
import { requestRankContext } from '../packages/shared/src/wildcards/rank';
import { isCustomProviderId } from '../packages/shared/src/customProviders';
import {
  GOOGLE_NANO_BANANA_3_MODEL,
  resolveGoogleImageModel,
} from '../packages/shared/src/googleImageContract';
import { createThumbnail } from '../utils/imageUtils';
import {
  buildGenerationVariationBrief,
  createGenerationVariationKey,
} from '../lib/generationVariation';
import { materializeCatalogEntryImage } from '../lib/studioCatalogImageAdapter';
import {
  buildGenerationTaskSpecFromRecipe,
  resolveRecipeAttachmentRole,
  resolveRecipeVariationScope,
} from '../lib/recipeModules';
import { getRecipeBehavior } from '../lib/recipeModules/registry';
import { currentCodeExtensions } from '../lib/codeExtensionState';
import { reviewedEdit, type EditConfig } from '../lib/workflowEdit';
import { applyWorkflowContribution } from '../packages/shared/src/extensionApi/workflows';
import { applyExtensionWorkflowSpec, findExtensionWorkflow } from '../lib/workflowExtensions';
import {
  cancelStudioJob,
  createStudioJobBatch,
  getStudioJobBatchSummary,
  BatchSubmissionUncertainError,
} from './studio-api/jobs';
import { getEditableStudioSettings } from './studio-api/settings';
import { getGenerationProviderCapabilities, listCustomProviders } from './studio-api/providers';
import {
  getProviderManifest,
  isExtensionProviderId,
} from '../packages/shared/src/providers/registry';
import { t } from '../lib/i18n';
import { withCreditSpendConfirmation } from './creditSpendConfirmation';
import { withWildcardConfirmation } from './wildcardConfirmation';
import { resolveWildcardPrompt } from './studio-api/wildcards';
import { queryCatalog } from './studio-api/catalog';
import { resolveStudioApiBase } from './studioRuntime';
import {
  createStudioEventStream,
  type StudioEventStream,
  watchJob,
  JobNeedsReviewError,
  JobObservationError,
} from './studioEventSource';
import {
  isGenerationCancellationError,
  throwIfGenerationAborted,
  toGenerationDataUrl,
} from './localGenerationRuntimeAdapters';

interface RunLocalGenerationOptions {
  config: ImageGenerationConfig;
  workspaceId: string;
  providerId?: GenerationProviderId | null;
  expectedProviderApprovalId?: string;
  inputImage?: {
    src: string;
    prompt?: string;
    name?: string;
    localPath?: string | null;
    catalogImageId?: string;
  };
  signal?: AbortSignal;
  onJobCreated?: (job: StudioJob) => void;
  onProgress?: (message: string) => void;
}

export type LocalGenerationLifecycleOutcome =
  | {
      status: 'completed' | 'partial';
      result: LocalGenerationRunResult;
      durationMs: number;
    }
  | {
      status: 'cancelled';
      reason: 'cancelled';
      message: string;
      durationMs: number;
    }
  | {
      status: 'needs_review' | 'disconnected';
      reason: 'needs_review' | 'disconnected';
      message: string;
      durationMs: number;
    }
  | {
      status: 'failed';
      reason: 'timeout' | 'failed';
      message: string;
      durationMs: number;
    };

export type LocalGenerationFailureReason =
  | 'cancelled'
  | 'timeout'
  | 'failed'
  | 'needs_review'
  | 'disconnected';

export interface LocalGenerationRunResult {
  batch?: JobBatchSummary | null;
  partial?: boolean;
  batchId: string;
  workspaceId: string;
  config: ImageGenerationConfig;
  images: GeneratedImage[];
  createdAt: number;
  generatedCount: number;
}

export function classifyLocalGenerationFailureReason(error: unknown): LocalGenerationFailureReason {
  if (error instanceof BatchSubmissionUncertainError) return 'disconnected';
  if (error instanceof JobNeedsReviewError) return 'needs_review';
  if (error instanceof JobObservationError) return 'disconnected';
  if (isGenerationCancellationError(error)) {
    return 'cancelled';
  }

  const message = error instanceof Error ? error.message : String(error);
  return /timed?\s*out|timeout/i.test(message) ? 'timeout' : 'failed';
}

export function buildLocalGenerationFailureOutcome({
  error,
  durationMs,
}: {
  error: unknown;
  durationMs: number;
}): Exclude<LocalGenerationLifecycleOutcome, { status: 'completed' | 'partial' }> {
  const reason = classifyLocalGenerationFailureReason(error);
  const message = error instanceof Error ? error.message : String(error);

  if (reason === 'needs_review' || reason === 'disconnected') {
    return { status: reason, reason, message, durationMs };
  }

  if (reason === 'cancelled') {
    return {
      status: 'cancelled',
      reason,
      message,
      durationMs,
    };
  }

  return {
    status: 'failed',
    reason,
    message,
    durationMs,
  };
}

export function resolveLocalGenerationProviderId({
  providerId,
  settings,
}: {
  providerId?: GenerationProviderId | null;
  settings?: Pick<EditableStudioSettings, 'defaultProviderId'> | null;
}): GenerationProviderId {
  return providerId ?? settings?.defaultProviderId ?? 'chatgpt';
}

export function createLocalRunBatchId(now = Date.now, random = Math.random) {
  return `batch-${now()}-${random().toString(36).slice(2, 10)}`;
}

export function createLocalRunTaskSpecId({
  batchId,
  batchIndex,
  now = Date.now,
}: {
  batchId: string;
  batchIndex: number;
  now?: () => number;
}) {
  return `spec-${batchId}-${batchIndex}-${now()}`;
}

export function listQueuedGenerationAttachments({
  config,
  inputImage,
  providerId,
}: {
  config: ImageGenerationConfig;
  inputImage?: RunLocalGenerationOptions['inputImage'];
  providerId?: GenerationProviderId | null;
}) {
  if (!inputImage) return config.attachments;
  if (providerId === 'grok' || providerId === 'antigravity') return [];
  if (
    providerId === 'google' &&
    resolveGoogleImageModel(config.googleImageModel) !== GOOGLE_NANO_BANANA_3_MODEL
  ) {
    return [];
  }
  return config.attachments.filter((attachment) => attachment.id.startsWith('mask-'));
}

// The host resolves an entry in the job's workspace. Never derive a catalog id
// from a file name or turn an old path into a browser upload.
function extensionReference(
  catalogId: string | undefined,
  src: string,
  strength: number,
  role: GenerationTaskAssetRef['role'],
) {
  // 0.5 is Studio's default for an unweighted upload, 1 for an original source.
  if ((role !== 'input' && role !== 'reference') || (strength !== 0.5 && strength !== 1))
    throw new Error(t('extensions.provider.referenceUnsupported'));
  if (catalogId) return { catalogId, strength: 1 };
  if (isInlineAttachmentDataUrl(src)) return { dataUrl: src, strength: 1 };
  throw new Error(t('extensions.provider.reattach'));
}

export async function buildJobAssets({
  config,
  inputImage,
  providerId,
}: {
  config: ImageGenerationConfig;
  inputImage?: RunLocalGenerationOptions['inputImage'];
  providerId?: GenerationProviderId | null;
}): Promise<GenerationTaskAssetRef[]> {
  const assets: GenerationTaskAssetRef[] = [];

  if (inputImage) {
    const localPath = inputImage.localPath?.trim();
    assets.push({
      role: 'input',
      name: inputImage.name?.trim() || 'input-image.png',
      ...(inputImage.catalogImageId && { sourceCatalogId: inputImage.catalogImageId }),
      ...(isExtensionProviderId(providerId)
        ? extensionReference(inputImage.catalogImageId, inputImage.src, 1, 'input')
        : {
            ...(localPath ? { localPath } : { dataUrl: await toGenerationDataUrl(inputImage.src) }),
            strength: 1,
          }),
    });
  }

  const queuedAttachments = listQueuedGenerationAttachments({
    config,
    inputImage,
    providerId,
  });

  for (const [index, attachment] of queuedAttachments.entries()) {
    if (attachment.isProcessing) {
      throw new Error(t('generation.refsLoading'));
    }
    const role =
      providerId === 'google' && config.googleImageOptions?.operation === 'upscale'
        ? 'input'
        : getQueuedAttachmentAssetRole({ config, attachment, index });
    assets.push({
      role,
      name: attachment.name,
      ...(isExtensionProviderId(providerId)
        ? extensionReference(
            attachment.catalogImageId,
            attachment.dataUrl,
            attachment.strength,
            role,
          )
        : { ...resolveAttachmentAssetLocation(attachment), strength: attachment.strength }),
    });
  }

  return assets;
}

function isInlineAttachmentDataUrl(value: string | null | undefined) {
  return /^data:image\/[^;]+;base64,/i.test(value?.trim() ?? '');
}

function resolveAttachmentAssetLocation(
  attachment: ImageGenerationConfig['attachments'][number],
): Pick<GenerationTaskAssetRef, 'dataUrl' | 'localPath' | 'sourceUrl'> {
  const localPath = attachment.localPath?.trim();
  if (localPath) return { localPath };

  const explicitSourceUrl = attachment.sourceUrl?.trim();
  if (explicitSourceUrl) return { sourceUrl: explicitSourceUrl };

  const attachmentSource = attachment.dataUrl.trim();
  if (isInlineAttachmentDataUrl(attachmentSource)) return { dataUrl: attachmentSource };

  if (/^https?:\/\//i.test(attachmentSource)) return { sourceUrl: attachmentSource };
  if (attachmentSource.startsWith('/')) {
    return { sourceUrl: `${resolveStudioApiBase()}${attachmentSource}` };
  }

  return { dataUrl: attachmentSource };
}

function getQueuedAttachmentAssetRole({
  config,
  attachment,
  index,
}: {
  config: Pick<ImageGenerationConfig, 'recipeId' | 'recipeParams'>;
  attachment: ImageGenerationConfig['attachments'][number];
  index: number;
}): GenerationTaskAssetRef['role'] {
  if (attachment.id.startsWith('mask-')) return 'mask';
  return resolveRecipeAttachmentRole(config, index);
}

export function buildLocalGenerationTaskPrompt({
  config,
  inputImage,
  referencePromptFallback,
}: {
  config: Pick<ImageGenerationConfig, 'prompt' | 'attachments' | 'recipeId'>;
  inputImage?: RunLocalGenerationOptions['inputImage'];
  referencePromptFallback?: string;
}) {
  const editPrompt = inputImage?.prompt?.trim();
  if (editPrompt) return editPrompt;

  const prompt = config.prompt?.trim();
  if (prompt) return prompt;

  if (config.attachments.length > 0) {
    return (
      referencePromptFallback ??
      getRecipeBehavior(config.recipeId)?.referencePromptFallback ??
      'Generate from the provided reference image.'
    );
  }

  return 'Generate a high-quality image.';
}

/**
 * Run a single persistent local generation backend job and materialize its assets
 * into the UI image shape consumed by the visual batch cache.
 */
interface LocalJobRequestOptions {
  config: ImageGenerationConfig;
  batchId: string;
  batchIndex: number;
  batchCount: number;
  workspaceId: string;
  providerId: GenerationProviderId;
  inputImage?: RunLocalGenerationOptions['inputImage'];
}
// The resolver words its reasons in English; known ones map to catalog keys.
function localizeWildcardReason(reason: string): string {
  const rules: [RegExp, (m: RegExpMatchArray) => string][] = [
    [
      /^The prompt uses more than (\d+) wildcard tokens\.$/,
      (m) => t('wildcards.reason.tokens', { limit: m[1]! }),
    ],
    [
      /^Wildcard lists nest deeper than (\d+) levels at (.+)\.$/,
      (m) => t('wildcards.reason.depth', { limit: m[1]!, list: m[2]! }),
    ],
    [
      /^The variable \$(.+) is used before .* defines it\.$/,
      (m) => t('wildcards.reason.variable', { name: m[1]! }),
    ],
    [
      /^The wildcard list (.+) has no entries\.$/,
      (m) => t('wildcards.reason.empty', { list: m[1]! }),
    ],
    [
      /^Wildcard lists call each other: (.+)\.$/,
      (m) => t('wildcards.reason.cycle', { chain: m[1]! }),
    ],
    [/^Unknown wildcard list: (.+)\.$/, (m) => t('wildcards.reason.unknown', { list: m[1]! })],
    [
      /^The resolved prompt is longer than (\d+) characters\.$/,
      (m) => t('wildcards.reason.long', { limit: m[1]! }),
    ],
  ];
  for (const [pattern, build] of rules) {
    const match = reason.match(pattern);
    if (match) return build(match);
  }
  return reason;
}

async function buildLocalJobRequest({
  config: requestConfig,
  batchId,
  batchIndex,
  batchCount,
  workspaceId,
  providerId,
  inputImage,
}: LocalJobRequestOptions): Promise<CreateJobRequest> {
  // A workflow extension that owns the recipe id builds on a Default spec (ADR 0019). An edit of
  // one image from the viewer is not the workflow's job and keeps the plain edit spec.
  const claim =
    !inputImage && requestConfig.recipeId
      ? findExtensionWorkflow(await currentCodeExtensions(), requestConfig.recipeId)
      : null;
  const config = claim ? { ...requestConfig, recipeId: null } : requestConfig;
  const taskPrompt = buildLocalGenerationTaskPrompt({
    config,
    inputImage,
    referencePromptFallback: claim?.workflow.referencePromptFallback,
  });
  const requestAssets = await buildJobAssets({ config, inputImage, providerId });
  const variationKey = createGenerationVariationKey(batchId);
  const variationBrief = inputImage
    ? null
    : buildGenerationVariationBrief({
        batchIndex,
        batchCount,
        variationKey,
        scope: claim?.workflow.variation ?? resolveRecipeVariationScope(config),
      });
  const sourceSpec = buildGenerationTaskSpecFromRecipe({
    id: createLocalRunTaskSpecId({ batchId, batchIndex }),
    providerId,
    task:
      inputImage || (providerId === 'google' && config.googleImageOptions?.operation === 'upscale')
        ? 'image_edit'
        : undefined,
    config: {
      ...config,
      prompt: taskPrompt,
      batchCount: 1,
    },
  });
  const requestSpec = {
    ...sourceSpec,
    assets: requestAssets,
    metadata: {
      ...(sourceSpec.metadata ?? {}),
      workspaceId,
      batchId,
      variationKey,
      variationBrief,
    },
  };
  const approval = (requestConfig as EditConfig)[reviewedEdit];
  if (approval) {
    if (
      !approval.current() ||
      claim?.workflow !== approval.workflow ||
      providerId !== approval.provider ||
      workspaceId !== approval.workspaceId ||
      batchCount !== approval.variants ||
      config.aspectRatio !== approval.aspectRatio ||
      config.outputMimeType !== 'image/png' ||
      config.attachments.length !== approval.attachments.length ||
      config.attachments.some((item, index) => {
        const reviewed = approval.attachments[index];
        return (
          item.id !== reviewed.id ||
          item.dataUrl !== reviewed.dataUrl ||
          item.localPath ||
          item.sourceUrl ||
          item.catalogImageId
        );
      })
    )
      throw new Error(t('extensions.run.badEdit'));
    if (approval.sourceCatalogId && requestAssets[0]) {
      requestAssets[0].sourceCatalogId = approval.sourceCatalogId;
      requestAssets[0].sourceExtensionId = claim.extension.id;
    }
    applyWorkflowContribution(
      requestSpec,
      approval.workflow,
      approval.params,
      approval.contribution,
      approval.background,
    );
    const mask = requestSpec.quality?.referenceRoles[1];
    if (mask && requestAssets[1]?.role === 'mask') {
      mask.role = 'mask';
      mask.instruction = 'Edit the white area. Preserve the black area.';
    }
  } else if (claim)
    await applyExtensionWorkflowSpec(requestSpec, claim, {
      prompt:
        claim.workflow.tasks.default === 'model_generate'
          ? (requestConfig.prompt?.trim() ?? '')
          : taskPrompt,
      params: requestConfig.recipeParams,
      outputBackground: config.outputBackground,
      attachments: config.attachments,
    });
  return {
    workspaceId,
    kind: requestSpec.task,
    providerId,
    sourceSpec: withEditInput(requestSpec),
    prompt: claim ? requestSpec.prompt : taskPrompt,
    execution: resolveGenerationExecutionOverride(providerId, config),
    ...(config.wildcardMode && {
      // An edit runs one job, so it takes one new pick instead of every combination.
      wildcards: {
        mode:
          inputImage && config.wildcardMode === 'everyCombination'
            ? 'perImage'
            : config.wildcardMode,
      },
    }),
    references: requestAssets.flatMap((asset) =>
      asset.dataUrl && isInlineAttachmentDataUrl(asset.dataUrl)
        ? [
            {
              name: asset.name,
              dataUrl: asset.dataUrl,
              strength: asset.strength ?? 0,
            },
          ]
        : [],
    ),
  };
}

export async function observeAcceptedGenerationJob(options: {
  job: StudioJob;
  batchId: string;
  stream?: StudioEventStream;
  signal?: AbortSignal;
  onProgress?: (message: string) => void;
  cancelJob?: typeof cancelStudioJob;
}) {
  const { job: createdJob, batchId, signal, onProgress, cancelJob = cancelStudioJob } = options;
  const providerId = createdJob.providerId;

  let cancellationRequest: Promise<void> | null = null;
  const requestBackendCancellation = () => {
    cancellationRequest ??= cancelJob(createdJob.id)
      .then(() => undefined)
      .catch((error) => {
        onProgress?.(
          `Unable to cancel ${providerId} job ${createdJob.id}: ${error instanceof Error ? error.message : String(error)}`,
        );
      });
    return cancellationRequest;
  };
  const handleAbort = () => {
    void requestBackendCancellation();
  };
  signal?.addEventListener('abort', handleAbort, { once: true });

  if (signal?.aborted) {
    await requestBackendCancellation();
    throwIfGenerationAborted(signal);
  }

  onProgress?.(`${providerId} job queued: ${createdJob.id}`);
  const stream = options.stream ?? createStudioEventStream();
  const shouldCloseStream = !options.stream;
  try {
    const completedJob = await watchJob(stream, createdJob.id, signal);
    const catalogPage = await queryCatalog({ jobId: completedJob.id, limit: 20 });
    const jobAssets = catalogPage.images;

    if (jobAssets.length === 0) {
      throw new Error(
        `${providerId} job ${completedJob.id} completed without an imported image asset.`,
      );
    }

    const images = await Promise.all(
      jobAssets.map(async (asset) => {
        const fallbackThumbnail = asset.thumbnailUrl
          ? undefined
          : await createThumbnail(materializeCatalogEntryImage(asset, { batchId }).src);
        return materializeCatalogEntryImage(asset, {
          batchId,
          createdAt: Date.now(),
          thumbnail: fallbackThumbnail,
        });
      }),
    );

    return images;
  } finally {
    signal?.removeEventListener('abort', handleAbort);
    if (signal?.aborted) await requestBackendCancellation();
    if (shouldCloseStream) stream.close();
  }
}

/**
 * Resolve recipe context, enqueue backend jobs, and return catalog-derived
 * images. Catalog refresh and presentation stay outside this service.
 */
export async function runLocalGeneration({
  config,
  workspaceId,
  providerId: requestedProviderId,
  expectedProviderApprovalId,
  inputImage,
  signal,
  onJobCreated,
  onProgress,
}: RunLocalGenerationOptions): Promise<LocalGenerationRunResult> {
  const stream = createStudioEventStream();
  try {
    throwIfGenerationAborted(signal);
    const settings = await getEditableStudioSettings();
    const providerId = resolveLocalGenerationProviderId({
      providerId: requestedProviderId,
      settings,
    });
    const dispatchId = enabledExtensionWorkflow(config.recipeId)?.runs?.singleDispatch
      ? config.recipeParams?.dispatchId
      : null;
    const batchId = typeof dispatchId === 'string' ? dispatchId : createLocalRunBatchId();
    const everyCombination = !inputImage && config.wildcardMode === 'everyCombination';
    const instructions = everyCombination
      ? draftInstructions(enabledExtensionWorkflow(config.recipeId), config)
      : [];
    const plan = everyCombination
      ? await resolveWildcardPrompt({
          prompt: buildLocalGenerationTaskPrompt({ config }),
          mode: 'everyCombination',
          ...(instructions.length && { instructions }),
          context: requestRankContext(config),
        })
      : null;
    if (plan?.combinations.tooMany)
      throw new Error(
        t('wildcards.combinations.tooMany', {
          count: plan.combinations.count,
          limit: plan.combinations.limit,
        }),
      );
    if (plan?.issues.length) throw new Error(localizeWildcardReason(plan.issues[0]!.reason));
    throwIfGenerationAborted(signal);
    const defaults = plan ? settings.providerDefaults[providerId] : undefined;
    const imageModel =
      plan && providerId === 'chatgpt'
        ? resolveCodexHttpImageModel(config.codexImageModel ?? defaults?.imageModel)
        : undefined;
    const cost =
      plan && isCustomProviderId(providerId)
        ? await listCustomProviders()
            .then(
              ({ providers }) =>
                providers.find(({ descriptor }) => descriptor.id === providerId)?.descriptor.cost,
            )
            .catch(() => undefined)
        : undefined;

    const sendBatch = async (batchCount: number) => {
      throwIfGenerationAborted(signal);
      const items = await Promise.all(
        Array.from({ length: batchCount }, (_, index) =>
          buildLocalJobRequest({
            config: imageModel ? { ...config, codexImageModel: imageModel } : config,
            batchId,
            batchIndex: index + 1,
            batchCount,
            workspaceId,
            providerId,
            inputImage,
          }),
        ),
      );
      const creditSpend = {
        images: batchCount,
        imageModel: resolveCodexHttpImageModel(
          config.codexImageModel ?? settings.providerDefaults[providerId]?.imageModel,
        ),
      };
      return withCreditSpendConfirmation(async (confirmCreditSpend) => {
        throwIfGenerationAborted(signal);
        // A wildcard preview or spend confirmation can outlive an approval or key.
        // Keep the reviewed identity. A fresh status may veto it, never replace it.
        if (isExtensionProviderId(providerId)) {
          const matches = () =>
            expectedProviderApprovalId &&
            getProviderManifest(providerId)?.approvalId === expectedProviderApprovalId;
          if (!matches()) throw new Error(t('extensions.provider.changed'));
          const status = await getGenerationProviderCapabilities();
          if (
            !matches() ||
            !status.providers.some((p) => p.providerId === providerId && p.canExecute)
          )
            throw new Error(t('extensions.provider.notReady'));
          throwIfGenerationAborted(signal);
        }
        const edit = (config as EditConfig)[reviewedEdit];
        if (
          edit &&
          (!edit.current() || enabledExtensionWorkflow(config.recipeId) !== edit.workflow)
        )
          throw new Error(t('extensions.run.badEdit'));
        return createStudioJobBatch(
          {
            requestId: batchId,
            items: items.map((item) => ({
              ...item,
              ...(expectedProviderApprovalId && { expectedProviderApprovalId }),
              ...(confirmCreditSpend && { confirmCreditSpend }),
              ...(plan && {
                wildcards: { ...item.wildcards, seed: plan.seed, confirmJobs: batchCount },
              }),
            })),
          },
          signal,
        );
      }, creditSpend);
    };
    const accepted = plan
      ? await withWildcardConfirmation(
          {
            jobs: plan.combinations.count,
            providerId,
            cost,
            model:
              imageModel ??
              resolveGenerationExecutionOverride(providerId, config)?.model ??
              defaults?.model ??
              undefined,
          },
          sendBatch,
        )
      : await sendBatch(inputImage ? 1 : config.batchCount || 1);
    for (const job of accepted.jobs) onJobCreated?.(job);
    const settledRuns = await Promise.allSettled(
      accepted.jobs.map((job) =>
        observeAcceptedGenerationJob({
          job,
          batchId: accepted.id,
          signal,
          onProgress,
          stream,
        }),
      ),
    );
    const batchImages = settledRuns.flatMap((result) =>
      result.status === 'fulfilled' ? result.value : [],
    );
    const firstFailure = settledRuns.find(
      (result): result is PromiseRejectedResult => result.status === 'rejected',
    );
    if (firstFailure) {
      const failure =
        firstFailure.reason instanceof Error
          ? firstFailure.reason
          : new Error(String(firstFailure.reason));
      onProgress?.(`Generation Error during batch: ${failure.message}`);
      if (batchImages.length === 0) throw failure;
    }

    if (batchImages.length === 0) {
      throw new Error(t('generation.noImages'));
    }

    const batch = await getStudioJobBatchSummary(accepted.id).catch((error) => {
      onProgress?.(
        `Batch counts are unavailable. Open Jobs to reconcile: ${error instanceof Error ? error.message : String(error)}`,
      );
      return null;
    });
    const edit = (config as EditConfig)[reviewedEdit];
    if (
      edit?.onResult &&
      edit.current() &&
      edit.workflow.reviewedEdit?.steps &&
      accepted.jobs.length === 1 &&
      batchImages.length === 1 &&
      !firstFailure &&
      (!batch || batch.status === 'completed') &&
      batchImages[0].workspaceId === workspaceId
    ) {
      edit.onResult(accepted.jobs[0].id, batchImages[0].id);
    }
    return {
      generatedCount: batchImages.length,
      batch,
      partial: Boolean(firstFailure) || (batch !== null && batch.status !== 'completed'),
      batchId: accepted.id,
      workspaceId,
      config,
      images: batchImages,
      createdAt: Date.now(),
    };
  } finally {
    stream.close();
  }
}

export async function runLocalGenerationWithLifecycle(
  options: RunLocalGenerationOptions,
): Promise<LocalGenerationLifecycleOutcome> {
  const startedAt = Date.now();
  try {
    const result = await runLocalGeneration(options);
    return {
      status: result.partial ? 'partial' : 'completed',
      result,
      durationMs: Date.now() - startedAt,
    };
  } catch (error) {
    return buildLocalGenerationFailureOutcome({
      error,
      durationMs: Date.now() - startedAt,
    });
  }
}
