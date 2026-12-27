import {
  trackImageWriter,
  releaseImageWriter,
  imageWritesBlocked,
  imageWriteBlocked,
  waitingForSpace,
} from './imageSaveWait';
import { isOutputDimensions } from '../../../packages/shared/src/generationContracts';
import {
  errorServerText,
  serverText,
  withServerText,
} from '../../../packages/shared/src/serverMessages';
import { Cause, Context, Effect, Exit, Fiber, Layer, ManagedRuntime } from 'effect';
import { providerOperation } from './providers/providerEffect';
import { mkdirSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { getSettings } from './config';
import {
  getCatalogImageByJobId,
  registerCatalogImage,
  updateCatalogImageFileSize,
} from './catalog';
import { addAsset, getAssetByJobId } from './db/assets';
import { upsertCodexTurn } from './db/codexTurns';
import { addJobEvent } from './db/events';
import {
  getJob,
  returnRejectedJobToQueue,
  updateJobFinalization,
  updateJobStatus,
  updateJobRemoteExecution,
} from './db/jobs';
import { getSettingValue, setSettingValue } from './db/settings';
import { getWorkspace, listWorkspaces } from './db/workspaces';
import { publishEvent, subscribeEvents } from './events';
import { resolveLibraryPath, toPublicAssetUrl } from './library';
import { stageModelResult } from './models/modelStore';
import type { TurnResult } from './codex/turn';
import { buildFixtureCubeGlb } from './models/fixtureGlb';
import { ensureThumbnailVariant as ensureThumbnailVariantDefault } from './libraryAssetVariants';
import { log } from './logger';
import { createCodexTurn } from './codex/turn';
import type { CodexTurn } from './codex/turn';
import { resolveJobExecutionOptions } from './codex/executionOptions';
import { createCodexGenerationProvider } from './providers/codex/codexProvider';
import { createExternalGenerationProvider } from './providers/externalProvider';
import type { GenerationProvider } from './providers/types';
import { embedMetadata } from './metadataEmbedder';
import type { ResolveRecipeContext } from './cozyRecipeBuilder';
import { parsePromptTransport } from '../../../packages/shared/src/promptTransport';
import type { CodexTurnStatus, Job } from '../../../packages/shared/src/types';
import {
  subscriptionProviderIdForGeneration,
  type SubscriptionAuthUpdatedEventPayload,
  type SubscriptionProviderId,
} from '../../../packages/shared/src/subscriptionAuth';
import {
  validateWorkerLimits,
  type ProviderCredentialsUpdatedEventPayload,
  type ProviderPause,
  type WorkerStatus,
} from '../../../packages/shared/src/workerContracts';
import { readEditableStudioSettings } from './studioSettingsStore';
import { resolveJobCatalogContext } from './workerCatalogContext';
import { SubscriptionHttpError, isAbortError } from './providers/subscriptionHttpError';
import { subscriptionHttpFailureMetadata } from './providers/subscriptionHttpDiagnostic';
import { resolveWorkerRuntimeTarget } from './workerRouting';
import { getProviderAdapter } from './providers/registry';
import {
  getProviderManifest,
  isExtensionProviderId,
} from '../../../packages/shared/src/providers/registry';
import { createWorkerAssetPathing, inferGeneratedAssetMimeType } from './workerAssetPathing';
import { createWorkerAssetFinalizer } from './workerAssetFinalizer';
import {
  createAbortWorkerError,
  createUnsupportedRuntimeTargetError,
  formatWorkerErrorMessage,
  ProviderExecutionUncertainError,
} from './workerErrors';

export type { WorkerStatus } from '../../../packages/shared/src/workerContracts';

class WorkerProviders extends Context.Service<
  WorkerProviders,
  {
    codex: GenerationProvider;
    external: GenerationProvider;
  }
>()('cozy-studio/WorkerProviders') {}

export interface WorkerController {
  enqueueJob(job: Job): void;
  cancelQueuedOrRunningJob(jobId: string): ReturnType<typeof getJob>;
  getWorkerStatus(): WorkerStatus;
  resetWorkerState(): Promise<void>;
  shutdown(): Promise<void>;
}

export interface CreateWorkerControllerDependencies {
  createTurn?: () => CodexTurn;
  getSettings?: typeof getSettings;
  registerCatalogImage?: typeof registerCatalogImage;
  getCatalogImageByJobId?: typeof getCatalogImageByJobId;
  updateCatalogImageFileSize?: typeof updateCatalogImageFileSize;
  addAsset?: typeof addAsset;
  getAssetByJobId?: typeof getAssetByJobId;
  addJobEvent?: typeof addJobEvent;
  getJob?: typeof getJob;
  updateJobStatus?: typeof updateJobStatus;
  updateJobFinalization?: typeof updateJobFinalization;
  updateJobRemoteExecution?: typeof updateJobRemoteExecution;
  returnRejectedJobToQueue?: typeof returnRejectedJobToQueue;
  upsertCodexTurn?: typeof upsertCodexTurn;
  publishEvent?: typeof publishEvent;
  subscribeEvents?: typeof subscribeEvents;
  resolveLibraryPath?: typeof resolveLibraryPath;
  toPublicAssetUrl?: typeof toPublicAssetUrl;
  logger?: typeof log;
  resolveExecutionOptions?: typeof resolveJobExecutionOptions;
  embedMetadata?: typeof embedMetadata;
  parsePromptTransport?: typeof parsePromptTransport;
  createGenerationProvider?: () => GenerationProvider;
  createExternalProvider?: () => GenerationProvider;
  readEditableStudioSettings?: typeof readEditableStudioSettings;
  resolveJobCatalogContext?: typeof resolveJobCatalogContext;
  resolveWorkerRuntimeTarget?: typeof resolveWorkerRuntimeTarget;
  ensureThumbnailVariant?: typeof ensureThumbnailVariantDefault;
  resolveRecipeContext?: ResolveRecipeContext;
}

const EXTENSION_SUBMISSION_REVIEW =
  'The extension may already have submitted this job. Review the result before creating a new request.';

/** The sign-in a provider's HTTP jobs use, or null when Studio has no sign-in to wait for. */
function sessionProviderFor(providerId: string): SubscriptionProviderId | null {
  return (
    subscriptionProviderIdForGeneration(providerId) ?? (providerId === 'codex' ? 'codex' : null)
  );
}

/** The provider refused the signed-in session, so every queued job for it would fail the same way. */
function isSessionRejection(error: unknown): error is SubscriptionHttpError {
  return (
    error instanceof SubscriptionHttpError &&
    (error.code === 'invalid_grant' || error.code === 'not_signed_in')
  );
}

function throwIfAborted(signal?: AbortSignal) {
  if (signal?.aborted) {
    throw createAbortWorkerError();
  }
}

function wrapPromptLines(text: string, width: number) {
  const lines: string[] = [];
  let current = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    if (current && current.length + word.length + 1 > width) {
      lines.push(current);
      current = word;
    } else {
      current = current ? `${current} ${word}` : word;
    }
  }
  if (current) lines.push(current);
  return lines.slice(0, 5);
}

function svgForPrompt(prompt: string, width: number, height: number) {
  const safePrompt = prompt
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .slice(0, 180);
  const promptLines = wrapPromptLines(safePrompt, 52);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 1200 800">
  <rect width="1200" height="800" fill="#101113"/>
  <rect x="48" y="48" width="1104" height="704" rx="24" fill="#181b20" stroke="#3b3f46" stroke-width="2"/>
  <text x="88" y="130" fill="#f4f4f5" font-family="Arial, sans-serif" font-size="44" font-weight="700">Cozy Studio Dry Run</text>
  <text x="88" y="205" fill="#a1a1aa" font-family="Arial, sans-serif" font-size="24">Local pipeline verified: DB, assets, logs and SSE.</text>
${promptLines.map((line, i) => `  <text x="88" y="${300 + i * 42}" fill="#e4e4e7" font-family="Arial, sans-serif" font-size="30">${line}</text>`).join('\n')}
  <circle cx="1000" cy="590" r="80" fill="#f59e0b"/>
  <rect x="800" y="550" width="340" height="120" rx="18" fill="#27272a"/>
  <text x="835" y="625" fill="#fafafa" font-family="Arial, sans-serif" font-size="28">asset placeholder</text>
</svg>`;
}

export function createWorkerController({
  createTurn = createCodexTurn,
  getSettings: getSettingsFn = getSettings,
  registerCatalogImage: registerCatalogImageFn = registerCatalogImage,
  getCatalogImageByJobId: getCatalogImageByJobIdFn = getCatalogImageByJobId,
  updateCatalogImageFileSize: updateCatalogImageFileSizeFn = updateCatalogImageFileSize,
  addAsset: addAssetFn = addAsset,
  getAssetByJobId: getAssetByJobIdFn = getAssetByJobId,
  addJobEvent: addJobEventFn = addJobEvent,
  getJob: getJobFn = getJob,
  updateJobStatus: updateJobStatusFn = updateJobStatus,
  updateJobFinalization: updateJobFinalizationFn = updateJobFinalization,
  updateJobRemoteExecution: updateJobRemoteExecutionFn = updateJobRemoteExecution,
  returnRejectedJobToQueue: returnRejectedJobToQueueFn = returnRejectedJobToQueue,
  upsertCodexTurn: upsertCodexTurnFn = upsertCodexTurn,
  publishEvent: publishEventFn = publishEvent,
  subscribeEvents: subscribeEventsFn = subscribeEvents,
  resolveLibraryPath: resolveLibraryPathFn = resolveLibraryPath,
  toPublicAssetUrl: toPublicAssetUrlFn = toPublicAssetUrl,
  logger = log,
  resolveExecutionOptions = resolveJobExecutionOptions,
  embedMetadata: embedMetadataFn = embedMetadata,
  parsePromptTransport: parsePromptTransportFn = parsePromptTransport,
  createGenerationProvider,
  createExternalProvider,
  readEditableStudioSettings: readEditableStudioSettingsFn = readEditableStudioSettings,
  resolveJobCatalogContext: resolveJobCatalogContextFn = resolveJobCatalogContext,
  resolveWorkerRuntimeTarget: resolveWorkerRuntimeTargetFn = resolveWorkerRuntimeTarget,
  ensureThumbnailVariant: ensureThumbnailVariantFn = ensureThumbnailVariantDefault,
  resolveRecipeContext,
}: CreateWorkerControllerDependencies = {}): WorkerController {
  type WorkerPhase = 'running' | 'resetting' | 'shutting_down' | 'disposed';
  type JobAbortReason = 'user' | 'reset' | 'shutdown';
  type ExecutionSpan = { attempt: number; executionId: string; transport: string };
  type WorkerJobEntry =
    | { status: 'queued'; job: Job }
    | {
        status: 'running';
        job: Job;
        provider: string;
        controller: AbortController;
        fiber: Fiber.Fiber<void, never> | null;
        span: ExecutionSpan | null;
        abortReason: JobAbortReason | null;
        requeueOnSettle: Job | null;
      };

  const limits = validateWorkerLimits(structuredClone(getSettingsFn().workerLimits));
  let lastStartedProvider: string | null = null;
  const providerFor = (job: Job) =>
    job.kind === 'dry_run' ? 'dry_run' : (job.providerId ?? job.sourceSpec?.providerId ?? 'codex');
  const providerLimit = (provider: string) =>
    limits.providers[provider] ?? getProviderAdapter(provider)?.maxConcurrentJobs ?? 1;
  const entries = new Map<string, WorkerJobEntry>();
  const jobQueue: string[] = [];
  // A rejected session pauses its provider: its jobs stay queued instead of failing one by one.
  const pausedProviders = new Map<string, ProviderPause>();
  // Silent refresh may unpause a provider once; a repeat 401 keeps it paused until user action.
  const refreshResumedProviders = new Set<string>();
  let phase: WorkerPhase = 'running';
  let resetPromise: Promise<void> | null = null;
  let shutdownPromise: Promise<void> | null = null;
  const isStopping = () => phase === 'shutting_down' || phase === 'disposed';
  const countActiveWorkers = () => {
    let count = 0;
    for (const entry of entries.values()) {
      if (entry.status === 'running') count += 1;
    }
    return count;
  };
  const countActiveByProvider = () => {
    const counts = new Map<string, number>();
    for (const entry of entries.values()) {
      if (entry.status === 'running') {
        counts.set(entry.provider, (counts.get(entry.provider) ?? 0) + 1);
      }
    }
    return counts;
  };
  const recordJobEvent: typeof addJobEvent = (jobId, type, message, metadata) => {
    const entry = entries.get(jobId);
    const span = entry?.status === 'running' ? entry.span : null;
    const fields =
      metadata && typeof metadata === 'object' && !Array.isArray(metadata) ? metadata : {};
    try {
      addJobEventFn(jobId, type, message, span ? { ...fields, ...span } : metadata);
    } catch (error) {
      // A failed audit write must not prevent cancellation or the status write.
      if (type !== 'job.cancel.requested' && type !== 'job.needs_review') throw error;
    }
  };
  const codexGenerationProvider =
    createGenerationProvider?.() ?? createCodexGenerationProvider({ turn: createTurn() });
  const externalGenerationProvider =
    createExternalProvider?.() ?? createExternalGenerationProvider();
  const runtime = ManagedRuntime.make(
    Layer.succeed(WorkerProviders, {
      codex: codexGenerationProvider,
      external: externalGenerationProvider,
    }),
  );
  const assetPathing = createWorkerAssetPathing({
    resolveExecutionOptions,
    readEditableStudioSettings: readEditableStudioSettingsFn,
    getSetting: getSettingValue,
    setSetting: setSettingValue,
    resolveLibraryPath: resolveLibraryPathFn,
    getWorkspace,
    listWorkspaces,
  });

  function getMaxConcurrentJobs() {
    return limits.global;
  }

  function buildCatalogGenerationConfigFromJob(job: Job) {
    const remote = job.remoteExecution;
    const reportedImageModel =
      remote && 'reportedImageModel' in remote ? remote.reportedImageModel : undefined;
    const imageModelMetadata = {
      ...(job.providerId ? getProviderAdapter(job.providerId)?.catalogMetadata?.(job) : {}),
      ...(reportedImageModel ? { reportedImageModel } : {}),
    };
    if (job.sourceSpec) {
      const executionOptions = resolveExecutionOptions(job.execution);

      return {
        prompt: job.sourceSpec.prompt,
        recipeId: job.sourceSpec.recipeId,
        recipeParams: job.sourceSpec.recipeParams,
        attachments: job.sourceSpec.assets,
        aspectRatio: job.sourceSpec.output.aspectRatio,
        imageSize: job.sourceSpec.output.imageSize,
        outputMimeType: job.sourceSpec.output.mimeType,
        outputBackground:
          job.sourceSpec.output.background === 'transparent' ? 'transparent' : 'workflow',
        negativePrompt: job.sourceSpec.negativePrompt,
        temperature: 0.8,
        model: 'codex-imagegen',
        ...imageModelMetadata,
        executionModel: executionOptions.model,
        executionReasoningEffort: executionOptions.reasoningEffort,
        executionSpeed: executionOptions.serviceTier ?? 'standard',
        batchCount: job.sourceSpec.output.count,
        useThinkingAndSearch: false,
      };
    }

    const parsedPrompt = parsePromptTransportFn(job.finalPromptUsed);
    const executionOptions = resolveExecutionOptions(job.execution);

    return {
      prompt: parsedPrompt.prompt,
      recipeId: parsedPrompt.recipeId,
      recipeParams: null,
      attachments: [],
      aspectRatio: parsedPrompt.aspectRatio,
      imageSize: parsedPrompt.imageSize,
      negativePrompt: parsedPrompt.negativePrompt,
      temperature: 0.8,
      model: 'codex-imagegen',
      ...imageModelMetadata,
      executionModel: executionOptions.model,
      executionReasoningEffort: executionOptions.reasoningEffort,
      executionSpeed: executionOptions.serviceTier ?? 'standard',
      batchCount: 1,
      useThinkingAndSearch: false,
    };
  }

  const assetFinalizer = createWorkerAssetFinalizer({
    registerCatalogImage: registerCatalogImageFn,
    getCatalogImageByJobId: getCatalogImageByJobIdFn,
    updateCatalogImageFileSize: updateCatalogImageFileSizeFn,
    addAsset: addAssetFn,
    getAssetByJobId: getAssetByJobIdFn,
    addJobEvent: recordJobEvent,
    updateJobStatus: updateJobStatusFn,
    updateJobFinalization: updateJobFinalizationFn,
    publishEvent: publishEventFn,
    getJob: getJobFn,
    toPublicAssetUrl: toPublicAssetUrlFn,
    logger,
    embedMetadata: embedMetadataFn,
    parsePromptTransport: parsePromptTransportFn,
    resolveCatalogGenerationConfig: buildCatalogGenerationConfigFromJob,
    resolveGeneratedAssetTargetPath: assetPathing.resolveGeneratedAssetTargetPath,
    moveGeneratedAssetToPath: assetPathing.moveGeneratedAssetToPath,
    inferGeneratedAssetMimeType,
    ensureThumbnailVariant: ensureThumbnailVariantFn,
    resolveRecipeContext,
  });

  function runDryJob(job: Job, signal?: AbortSignal) {
    return providerOperation(
      Effect.gen(function* () {
        const startedAt = Date.now();
        recordJobEvent(job.id, 'dry_run.started', 'Dry run asset creation started.');
        logger('info', 'worker', 'Dry run job started.', job.id);
        yield* Effect.sleep(500);
        throwIfAborted(signal);

        const filePath = assetPathing.resolveGeneratedAssetTargetPath(job, 'dry_run', '.svg');
        mkdirSync(path.dirname(filePath), { recursive: true });
        const size = job.sourceSpec?.output?.dimensions;
        const { width, height } = isOutputDimensions(size) ? size : { width: 1200, height: 800 };
        writeFileSync(filePath, svgForPrompt(job.finalPromptUsed, width, height), 'utf8');
        // `model_generate`: a small cube beside the preview, so the 3D path runs without a GPU.
        const model =
          job.sourceSpec?.task === 'model_generate' && job.libraryContext
            ? stageModelResult(job.libraryContext.rootPath, job.id, buildFixtureCubeGlb())
            : null;
        const checkpoint = {
          state: 'moving_asset' as const,
          sourcePath: filePath,
          filePath,
          assetId: null,
          catalogId: null,
          ...(model ? { models: [model] } : {}),
        };
        updateJobFinalizationFn(job.id, checkpoint);
        yield* assetFinalizer.finalizeJobAsset({
          job: { ...job, finalization: checkpoint },
          catalogContext: resolveJobCatalogContextFn(job),
          discoveredImagePath: filePath,
          providerId: 'dry_run',
          options: { logPrefix: 'Dry run', width, height },
        });
        recordJobEvent(job.id, 'dry_run.completed', 'Dry run asset creation completed.', {
          durationMs: Date.now() - startedAt,
          assetCount: 1,
        });
      }),
    );
  }

  const UNCERTAIN_REMOTE_PHASES = new Set(['submitting', 'accepted', 'completed']);

  function hasUncertainRemoteExecution(remote: Job['remoteExecution'] | null | undefined) {
    return Boolean(remote && UNCERTAIN_REMOTE_PHASES.has(remote.phase));
  }

  function persistProviderCheckpoint(job: Job, checkpoint: NonNullable<Job['remoteExecution']>) {
    updateJobRemoteExecutionFn(job.id, checkpoint);
    job.remoteExecution = checkpoint;
    recordJobEvent(job.id, 'provider.checkpoint', `Remote execution ${checkpoint.phase}.`, {
      ...checkpoint,
    });
  }

  function captureFinalizationOutputs(
    job: Job,
    sourcePaths: string[],
    {
      models = [],
      modelRejection,
      imageOutputCost,
    }: Pick<TurnResult, 'models' | 'modelRejection' | 'imageOutputCost'>,
  ): Job {
    if (modelRejection) {
      const message = `3D model not saved: ${modelRejection}`;
      recordJobEvent(job.id, 'asset.model.rejected', message, { reason: modelRejection });
      logger('warn', 'worker', message, job.id);
    } else if (job.sourceSpec?.task === 'model_generate' && !models.length)
      throw new Error('model_missing: The provider returned no 3D model.');
    // Save the complete list before importing the first result. Only the next local asset
    // is processed on recovery, so the provider is never asked to generate it again.
    if (sourcePaths.length <= 1 && !models.length && !imageOutputCost) return job;
    const checkpoint: NonNullable<Job['finalization']> = {
      state: 'moving_asset',
      sourcePath: sourcePaths[0]!,
      filePath: null,
      assetId: null,
      catalogId: null,
      ...(sourcePaths.length > 1
        ? { outputIndex: 0, pendingSourcePaths: sourcePaths.slice(1) }
        : {}),
      ...(models.length ? { models } : {}),
      ...(imageOutputCost && { imageOutputCost }),
    };
    updateJobFinalizationFn(job.id, checkpoint);
    return { ...job, finalization: checkpoint };
  }

  function runCodexJob(job: Job, signal?: AbortSignal) {
    return providerOperation(
      Effect.gen(function* () {
        logger('info', 'worker', 'Codex imagegen job started.', job.id);
        const turnRecordId = upsertCodexTurnFn({ jobId: job.id, status: 'running' });
        recordJobEvent(job.id, 'codex.started', 'Codex image generation started.', {
          turnRecordId,
        });
        const catalogContext = resolveJobCatalogContextFn(job);
        const executionOptions = resolveExecutionOptions(job.execution);
        const { codex } = yield* WorkerProviders;
        const result = yield* Effect.gen(function* () {
          const turnResult = yield* codex.run({
            id: job.id,
            workspaceId: job.workspaceId,
            libraryContext: job.libraryContext,
            prompt: job.finalPromptUsed,
            execution: job.execution,
            providerId: job.providerId ?? job.sourceSpec?.providerId ?? 'codex',
            sourceSpec: job.sourceSpec,
            remoteExecution: job.remoteExecution,
            checkpointRemoteExecution: (checkpoint) => persistProviderCheckpoint(job, checkpoint),
            signal,
          });
          throwIfAborted(signal);
          return turnResult;
        }).pipe(
          Effect.onExit((exit) =>
            Effect.sync(() => {
              if (!Exit.isFailure(exit)) return;
              const entry = entries.get(job.id);
              const abortReason = entry?.status === 'running' ? entry.abortReason : null;
              const interrupted =
                Cause.hasInterruptsOnly(exit.cause) || isAbortError(Cause.squash(exit.cause));
              const turnStatus: CodexTurnStatus = interrupted
                ? abortReason === 'shutdown'
                  ? 'interrupted'
                  : 'cancelled'
                : 'failed';
              upsertCodexTurnFn({ id: turnRecordId, jobId: job.id, status: turnStatus });
            }),
          ),
        );
        recordJobEvent(job.id, 'codex.completed', 'Codex image generation completed.', {
          durationMs: result.durationMs,
          assetCount: result.assets.length,
          threadId: result.threadId,
          turnId: result.turnId,
        });

        upsertCodexTurnFn({
          id: turnRecordId,
          jobId: job.id,
          codexThreadId: result.threadId,
          codexTurnId: result.turnId,
          transcriptPath: result.transcript,
          status: result.assets.length > 0 ? 'completed' : 'needs_review',
        });

        const discoveredImagePath = result.assets[0]?.sourcePath ?? null;
        if (!discoveredImagePath) {
          updateJobStatusFn(job.id, 'needs_review');
          publishEventFn('job.progress', getJobFn(job.id));
          logger(
            'warn',
            'worker',
            `Codex turn completed but no image file was discovered. Transcript: ${result.transcript}`,
            job.id,
          );
          return;
        }

        yield* assetFinalizer.finalizeJobAsset({
          job: captureFinalizationOutputs(
            job,
            result.assets.map((asset) => asset.sourcePath),
            result,
          ),
          catalogContext,
          discoveredImagePath,
          providerId: 'codex',
          options: {
            logPrefix: 'Codex',
          },
        });
      }),
    );
  }

  function runExternalJob(job: Job, signal?: AbortSignal) {
    return providerOperation(
      Effect.gen(function* () {
        const providerId = job.providerId ?? job.sourceSpec?.providerId ?? 'unknown';
        recordJobEvent(job.id, 'external.started', `External provider job started: ${providerId}.`);
        logger('info', 'worker', `External provider job started: ${providerId}.`, job.id);
        const catalogContext = resolveJobCatalogContextFn(job);

        const { external } = yield* WorkerProviders;
        const result = yield* external.run({
          id: job.id,
          attempt: job.attempt ?? 1,
          workspaceId: job.workspaceId,
          libraryContext: job.libraryContext,
          prompt: job.finalPromptUsed,
          execution: job.execution,
          providerId: job.providerId ?? job.sourceSpec?.providerId ?? null,
          sourceSpec: job.sourceSpec,
          remoteExecution: job.remoteExecution,
          checkpointRemoteExecution: (checkpoint) => persistProviderCheckpoint(job, checkpoint),
          signal,
        });

        throwIfAborted(signal);

        recordJobEvent(job.id, 'external.completed', 'External provider execution completed.', {
          transcript: result.transcript,
          durationMs: result.durationMs,
          assetCount: result.assets.length,
          ...getProviderAdapter(providerId)?.completedEventFields?.(result),
        });

        const discoveredImagePath = result.assets[0]?.sourcePath ?? null;
        if (!discoveredImagePath) {
          updateJobStatusFn(job.id, 'needs_review');
          publishEventFn('job.progress', getJobFn(job.id));
          logger(
            'warn',
            'worker',
            `External provider completed but no image file was discovered. Transcript: ${result.transcript}`,
            job.id,
          );
          return;
        }

        yield* assetFinalizer.finalizeJobAsset({
          job: captureFinalizationOutputs(
            job,
            result.assets.map((asset) => asset.sourcePath),
            result,
          ),
          catalogContext,
          discoveredImagePath,
          providerId,
          options: {
            logPrefix: 'External provider',
          },
        });
        getProviderAdapter(providerId)?.onJobSucceeded?.(job);
      }),
    );
  }

  function processJob(job: Job, controller: AbortController) {
    return providerOperation(
      Effect.gen(function* () {
        const entry = entries.get(job.id);
        if (entry?.status === 'running') {
          entry.span = {
            attempt: job.attempt ?? 1,
            executionId: randomUUID(),
            transport:
              job.execution?.providerOptions?.codex?.transport ?? job.providerId ?? 'unknown',
          };
        }
        throwIfAborted(controller.signal);
        recordJobEvent(job.id, 'job.started', 'Job execution started.', {
          startedAt: new Date().toISOString(),
        });
        updateJobStatusFn(job.id, 'running');
        publishEventFn('job.running', getJobFn(job.id));
        if (job.finalization) {
          const resumePath = job.finalization.filePath ?? job.finalization.sourcePath;
          if (!resumePath) {
            throw new Error(`Job ${job.id} has an incomplete finalization checkpoint.`);
          }
          const providerId = job.providerId ?? job.sourceSpec?.providerId ?? 'recovered';
          yield* assetFinalizer.finalizeJobAsset({
            job,
            catalogContext: resolveJobCatalogContextFn(job),
            discoveredImagePath: resumePath,
            providerId,
            options: { logPrefix: 'Recovered' },
          });
          return;
        }
        if (isExtensionProviderId(job.remoteExecution?.providerId))
          throw withServerText(
            new ProviderExecutionUncertainError(EXTENSION_SUBMISSION_REVIEW),
            serverText('job.extensionReview'),
          );
        const runtimeTarget = resolveWorkerRuntimeTargetFn(job);

        if (runtimeTarget === 'dry_run') {
          yield* runDryJob(job, controller.signal);
        } else if (runtimeTarget === 'codex') {
          yield* runCodexJob(job, controller.signal);
        } else if (runtimeTarget === 'external') {
          yield* runExternalJob(job, controller.signal);
        } else {
          throw createUnsupportedRuntimeTargetError(
            {
              kind: job.kind,
              providerId: job.providerId ?? job.sourceSpec?.providerId ?? null,
              sourceTask: job.sourceSpec?.task ?? null,
            },
            { jobId: job.id },
          );
        }
      }),
    );
  }

  function handleJobFailure(job: Job, error: unknown) {
    if (getJobFn(job.id)?.finalization?.outputIndex !== undefined) {
      const prefix = `Could not import every provider output. Resume this job to finish the saved result without another provider request. `;
      const message = prefix + formatWorkerErrorMessage(error);
      recordJobEvent(job.id, 'job.needs_review', message, {
        errorText: serverText('job.import', { detailStart: prefix.length }),
      });
      updateJobStatusFn(job.id, 'needs_review', message);
      publishEventFn('job.progress', getJobFn(job.id));
      logger('warn', 'worker', message, job.id);
      return;
    }
    const entry = entries.get(job.id);
    const stopReason = entry?.status === 'running' ? entry.abortReason : null;
    const unsaved = imageWriteBlocked(job.id);
    if (unsaved && stopReason) {
      error = withServerText(
        new ProviderExecutionUncertainError(
          'Save unconfirmed. Check the provider’s history before retrying.',
        ),
        serverText('job.reviewUnsaved'),
      );
    }
    const remote = job.remoteExecution;
    if (
      !unsaved &&
      (stopReason === 'user' || stopReason === 'reset') &&
      remote &&
      job.execution?.providerOptions?.codex?.transport !== 'codex_app_server' &&
      getProviderAdapter(remote.providerId)?.stopClosesSubmission === true &&
      remote.phase === 'submitting'
    ) {
      // An HTTP request has no remote job to cancel or read back, so Review could only repeat
      // the user's decision. Closing the submission lets a later retry send a new request.
      const closed = { ...remote, phase: 'failed' as const };
      updateJobRemoteExecutionFn(job.id, closed);
      job.remoteExecution = closed;
      const message = `${stopReason === 'reset' ? 'Job cancelled by Studio reset.' : 'Job cancelled by user.'} The request was already sent, so ${getProviderManifest(remote.providerId)?.shortLabel ?? remote.providerId} may have counted it toward your usage.`;
      recordJobEvent(job.id, 'job.cancelled', message);
      updateJobStatusFn(job.id, 'cancelled');
      publishEventFn('job.cancelled', getJobFn(job.id));
      logger('info', 'worker', message, job.id);
      return;
    }
    if (
      error instanceof ProviderExecutionUncertainError ||
      (isExtensionProviderId(remote?.providerId) && remote?.phase !== 'failed') ||
      (!isAbortError(error) && hasUncertainRemoteExecution(job.remoteExecution))
    ) {
      // An unusable response can still have been charged. Explain why it needs review
      // without making the job eligible for an automatic retry.
      const reason = errorServerText(error);
      let message =
        'Provider execution was recorded, but local completion could not be confirmed. Review this job before creating another request.';
      let errorText: typeof reason = serverText('job.reviewRemote');
      if (error instanceof ProviderExecutionUncertainError) {
        message = error.message;
        errorText = reason;
      } else if (reason?.code === 'job.customImage') {
        message =
          'The provider returned no image. Check the provider’s history before trying again.';
        errorText = serverText('job.reviewNoImage');
      } else if (reason?.code === 'job.imageBytes' || reason?.code === 'job.base64') {
        message =
          'Studio could not read the returned image. Check the original result with the provider before retrying.';
        errorText = serverText('job.reviewUnreadable');
      }
      const cause = error instanceof Error ? error.cause : null;
      recordJobEvent(job.id, 'job.needs_review', message, {
        ...(cause instanceof SubscriptionHttpError ? subscriptionHttpFailureMetadata(cause) : {}),
        errorText,
      });
      updateJobStatusFn(job.id, 'needs_review', message);
      publishEventFn('job.progress', getJobFn(job.id));
      logger('warn', 'worker', message, job.id);
    } else if (isAbortError(error)) {
      const abortReason = stopReason ?? 'user';
      if (abortReason !== 'shutdown' && hasUncertainRemoteExecution(job.remoteExecution)) {
        const message = 'Remote cancellation is not confirmed.';
        recordJobEvent(job.id, 'job.needs_review', message, {
          errorText: serverText('job.cancelRemote'),
        });
        updateJobStatusFn(job.id, 'needs_review', message);
        publishEventFn('job.progress', getJobFn(job.id));
      } else if (abortReason === 'shutdown') {
        recordJobEvent(job.id, 'job.interrupted', 'Studio shutdown interrupted this job.');
        updateJobStatusFn(job.id, 'queued');
        publishEventFn('job.queued', getJobFn(job.id));
        logger('info', 'worker', 'Job requeued for recovery after studio shutdown.', job.id);
      } else {
        const message =
          abortReason === 'reset' ? 'Job cancelled by Studio reset.' : 'Job cancelled by user.';
        recordJobEvent(job.id, 'job.cancelled', message);
        updateJobStatusFn(job.id, 'cancelled');
        publishEventFn('job.cancelled', getJobFn(job.id));
        logger('info', 'worker', message, job.id);
      }
    } else if (
      !stopReason &&
      isSessionRejection(error) &&
      sessionProviderFor(providerFor(job)) &&
      phase === 'running'
    ) {
      pauseProviderAndRequeue(job, error);
    } else {
      const message = formatWorkerErrorMessage(error);
      recordJobEvent(job.id, 'job.failed', message, {
        ...(error instanceof SubscriptionHttpError ? subscriptionHttpFailureMetadata(error) : {}),
        errorText: errorServerText(error),
      });
      updateJobStatusFn(job.id, 'failed', message);
      publishEventFn('job.failed', getJobFn(job.id));
      logger('error', 'worker', message, job.id);
    }
  }

  function pauseProviderAndRequeue(job: Job, error: SubscriptionHttpError) {
    const providerId = providerFor(job);
    if (!pausedProviders.has(providerId)) {
      const label = getProviderManifest(providerId)?.shortLabel ?? providerId;
      const pause: ProviderPause = {
        reason: 'session_rejected',
        messageText: serverText('job.paused', { provider: label }),
        message: `${label} sign-in expired or was rejected. Studio paused the queued ${label} jobs; sign in again in Settings to resume them.`,
        since: new Date().toISOString(),
      };
      pausedProviders.set(providerId, pause);
      publishEventFn('worker.provider_paused', { providerId, ...pause });
      logger('warn', 'worker', pause.message, job.id);
    }
    recordJobEvent(
      job.id,
      'job.paused',
      `${formatWorkerErrorMessage(error)} The job stays queued until sign-in.`,
      subscriptionHttpFailureMetadata(error),
    );
    const queued = returnRejectedJobToQueueFn(job.id);
    // The run settles first; then the job goes back to the front of the queue.
    const entry = entries.get(job.id);
    if (entry?.status === 'running' && !entry.abortReason && phase === 'running') {
      entry.requeueOnSettle = queued ?? { ...job, status: 'queued', remoteExecution: null };
    }
    publishEventFn('job.queued', queued ?? getJobFn(job.id));
  }

  function resumeProvider(providerId: string, logMessage: string) {
    if (!pausedProviders.has(providerId)) return false;
    pausedProviders.delete(providerId);
    publishEventFn('worker.provider_resumed', { providerId });
    logger('info', 'worker', logMessage);
    return true;
  }

  function resumeProviders(
    sessionProviderId: SubscriptionProviderId,
    source: SubscriptionAuthUpdatedEventPayload['source'] = 'sign_in',
  ) {
    let resumed = false;
    for (const providerId of [...pausedProviders.keys()]) {
      if (sessionProviderFor(providerId) !== sessionProviderId) continue;
      if (source === 'refresh') {
        if (refreshResumedProviders.has(providerId)) continue;
        refreshResumedProviders.add(providerId);
        if (
          resumeProvider(providerId, `Session refreshed; resuming queued ${providerId} jobs once.`)
        ) {
          resumed = true;
        }
        continue;
      }
      refreshResumedProviders.delete(providerId);
      if (resumeProvider(providerId, `Sign-in restored; resuming queued ${providerId} jobs.`)) {
        resumed = true;
      }
    }
    if (resumed) queueMicrotask(processQueue);
  }

  const unsubscribeAuth = subscribeEventsFn((event) => {
    if (event.type === 'auth.updated') {
      const payload = event.payload as SubscriptionAuthUpdatedEventPayload | null;
      if (payload?.status === 'logged_in') resumeProviders(payload.providerId, payload.source);
      return;
    }
    if (event.type === 'provider.credentials_updated') {
      const payload = event.payload as ProviderCredentialsUpdatedEventPayload | null;
      if (payload?.ready) {
        refreshResumedProviders.delete(payload.providerId);
        if (
          resumeProvider(
            payload.providerId,
            `Credentials restored; resuming queued ${payload.providerId} jobs.`,
          )
        ) {
          queueMicrotask(processQueue);
        }
      }
    }
  });

  const remoteReviewMessages = {
    'job.cancelQueued':
      'Local observation stopped; remote cancellation is not confirmed. Resume to reconcile the provider result.',
    'job.cancelQueuedComfy':
      'Local observation stopped; the remote Comfy job may still be running. Resume to inspect its result.',
    'job.resetQueued':
      'Studio reset stopped local observation. Resume to reconcile the existing remote execution.',
    'job.extensionReview': EXTENSION_SUBMISSION_REVIEW,
  };

  function cancelOrReviewJob(
    job: Job,
    queuedMessage: string,
    remoteCode: keyof typeof remoteReviewMessages,
  ) {
    if (hasUncertainRemoteExecution(job.remoteExecution)) {
      const code = isExtensionProviderId(job.remoteExecution?.providerId)
        ? 'job.extensionReview'
        : remoteCode;
      const message = remoteReviewMessages[code];
      recordJobEvent(job.id, 'job.needs_review', message, { errorText: serverText(code) });
      const updated = updateJobStatusFn(job.id, 'needs_review', message);
      publishEventFn('job.progress', updated);
      return updated;
    }
    recordJobEvent(job.id, 'job.cancelled', queuedMessage);
    const updated = updateJobStatusFn(job.id, 'cancelled');
    publishEventFn('job.cancelled', updated);
    logger('info', 'worker', queuedMessage, job.id);
    return updated;
  }

  function processQueue() {
    if (phase !== 'running' || imageWritesBlocked()) return;
    while (countActiveWorkers() < getMaxConcurrentJobs() && jobQueue.length > 0) {
      const activeByProvider = countActiveByProvider();
      const queuedJobs = jobQueue
        .map((id) => entries.get(id))
        .filter(
          (entry): entry is Extract<WorkerJobEntry, { status: 'queued' }> =>
            entry?.status === 'queued',
        )
        .map((entry) => entry.job);
      const providers = [
        ...new Set(
          queuedJobs.map(providerFor).filter((provider) => !pausedProviders.has(provider)),
        ),
      ];
      const lastIndex = lastStartedProvider ? providers.indexOf(lastStartedProvider) : -1;
      let selectedProvider: string | undefined;
      for (let offset = 1; offset <= providers.length; offset += 1) {
        const provider = providers[(lastIndex + offset) % providers.length]!;
        if ((activeByProvider.get(provider) ?? 0) < providerLimit(provider)) {
          selectedProvider = provider;
          break;
        }
      }
      if (!selectedProvider) return;
      const selectedIndex = jobQueue.findIndex((id) => {
        const candidate = entries.get(id);
        return candidate?.status === 'queued' && providerFor(candidate.job) === selectedProvider;
      });
      if (selectedIndex < 0) return;
      const selectedId = jobQueue.splice(selectedIndex, 1)[0]!;
      const queuedEntry = entries.get(selectedId);
      if (queuedEntry?.status !== 'queued') continue;
      const job = queuedEntry.job;
      const provider = selectedProvider;
      lastStartedProvider = provider;
      const controller = new AbortController();
      const runningEntry: Extract<WorkerJobEntry, { status: 'running' }> = {
        status: 'running',
        job,
        provider,
        controller,
        fiber: null,
        span: null,
        abortReason: null,
        requeueOnSettle: null,
      };
      entries.set(job.id, runningEntry);
      trackImageWriter(job.id, (updatedAt) => {
        publishEventFn('job.progress', {
          ...job,
          status: 'running',
          waitingForSpace: true,
          updatedAt,
        });
      });

      const work = Effect.uninterruptibleMask((restore) =>
        Effect.gen(function* () {
          const exit = yield* Effect.exit(
            restore(
              Effect.yieldNow.pipe(Effect.andThen(Effect.scoped(processJob(job, controller)))),
            ),
          );
          if (Exit.isSuccess(exit)) {
            refreshResumedProviders.delete(provider);
          } else if (getJobFn(job.id)?.finalization?.state !== 'completed') {
            const error = Cause.hasInterruptsOnly(exit.cause)
              ? createAbortWorkerError()
              : Cause.squash(exit.cause);
            handleJobFailure(job, error);
          } else {
            refreshResumedProviders.delete(provider);
          }
        }),
      ).pipe(
        Effect.ensuring(
          Effect.sync(() => {
            releaseImageWriter(job.id, () => getJobFn(job.id)?.status);
            const settled = entries.get(job.id);
            if (settled?.status === 'running') {
              if (settled.requeueOnSettle && !settled.abortReason && phase === 'running') {
                entries.delete(job.id);
                entries.set(settled.requeueOnSettle.id, {
                  status: 'queued',
                  job: settled.requeueOnSettle,
                });
                jobQueue.unshift(settled.requeueOnSettle.id);
              } else {
                const currentJob = getJobFn(job.id);
                if (settled.abortReason === 'user' && currentJob?.status === 'queued') {
                  cancelOrReviewJob(currentJob, 'Job cancelled by user.', 'job.cancelQueued');
                }
                entries.delete(job.id);
              }
            } else {
              entries.delete(job.id);
            }
            if (phase === 'running') queueMicrotask(processQueue);
          }),
        ),
      );
      const fiber = runtime.runFork(work, { signal: controller.signal });
      if (entries.get(job.id) === runningEntry) {
        runningEntry.fiber = fiber;
      }
    }
  }

  return {
    enqueueJob(job: Job) {
      if (phase !== 'running' || entries.has(job.id)) return;
      entries.set(job.id, { status: 'queued', job });
      jobQueue.push(job.id);
      queueMicrotask(processQueue);
    },
    cancelQueuedOrRunningJob(jobId: string) {
      if (phase !== 'running') return getJobFn(jobId);

      const entry = entries.get(jobId);
      if (entry?.status === 'queued') {
        const queuedIndex = jobQueue.indexOf(jobId);
        if (queuedIndex >= 0) jobQueue.splice(queuedIndex, 1);
        entries.delete(jobId);
        return cancelOrReviewJob(
          entry.job,
          'Queued job cancelled before execution.',
          'job.cancelQueuedComfy',
        );
      }

      if (entry?.status === 'running') {
        if (entry.requeueOnSettle) {
          entry.requeueOnSettle = null;
          if (!entry.abortReason) entry.abortReason = 'user';
          recordJobEvent(jobId, 'job.cancel.requested', 'Cancellation requested for running job.');
          logger('info', 'worker', 'Cancellation requested for running job.', jobId);
          return getJobFn(jobId);
        }
        if (!entry.abortReason) {
          recordJobEvent(jobId, 'job.cancel.requested', 'Cancellation requested for running job.');
          entry.abortReason = 'user';
          entry.controller.abort();
          logger('info', 'worker', 'Cancellation requested for running job.', jobId);
        }
        return getJobFn(jobId);
      }

      // A queued or running job that this worker never picked up, such as one left unscheduled
      // while provider dispatch is held, has nothing to abort: cancel it directly.
      const untracked = getJobFn(jobId);
      if (untracked && (untracked.status === 'queued' || untracked.status === 'running')) {
        return cancelOrReviewJob(
          untracked,
          'Cancelled a job that no worker was running.',
          'job.cancelQueued',
        );
      }

      return untracked;
    },
    getWorkerStatus() {
      const activeByProvider = countActiveByProvider();
      const activeWorkerCount = countActiveWorkers();
      const waiting = waitingForSpace();
      const stopping = isStopping();
      return {
        maxConcurrentJobs: getMaxConcurrentJobs(),
        activeWorkerCount,
        queuedJobs: jobQueue.length,
        trackedJobs: entries.size,
        providerLimits: { ...limits.providers },
        activeByProvider: Object.fromEntries(activeByProvider),
        stopping,
        ...(waiting.length ? { waitingForSpace: waiting } : {}),
        pausedProviders: Object.fromEntries(pausedProviders),
        waiting: jobQueue.flatMap((jobId) => {
          const entry = entries.get(jobId);
          if (entry?.status !== 'queued') return [];
          const providerId = providerFor(entry.job);
          const reason = stopping
            ? 'stopping'
            : imageWritesBlocked()
              ? 'storage'
              : pausedProviders.has(providerId)
                ? 'provider_paused'
                : (activeByProvider.get(providerId) ?? 0) >= providerLimit(providerId)
                  ? 'provider_capacity'
                  : activeWorkerCount >= limits.global
                    ? 'global_capacity'
                    : 'provider_turn';
          return [{ jobId, providerId, reason }];
        }),
      };
    },
    async resetWorkerState() {
      if (isStopping()) {
        await shutdownPromise;
        return;
      }
      if (resetPromise) return resetPromise;
      resetPromise = (async () => {
        phase = 'resetting';
        try {
          const queuedEntries = jobQueue.splice(0, jobQueue.length).map((jobId) => {
            const entry = entries.get(jobId);
            entries.delete(jobId);
            return { jobId, queuedJob: entry?.status === 'queued' ? entry.job : null };
          });
          for (const providerId of [...pausedProviders.keys()]) {
            resumeProvider(providerId, `Studio reset cleared paused ${providerId} jobs.`);
          }
          pausedProviders.clear();
          refreshResumedProviders.clear();

          for (const { jobId, queuedJob } of queuedEntries) {
            if (queuedJob?.remoteExecution) {
              const code = isExtensionProviderId(queuedJob.remoteExecution.providerId)
                ? 'job.extensionReview'
                : 'job.resetQueued';
              const message = remoteReviewMessages[code];
              updateJobStatusFn(queuedJob.id, 'needs_review', message);
              recordJobEvent(queuedJob.id, 'job.needs_review', message, {
                errorText: serverText(code),
              });
              publishEventFn('job.progress', getJobFn(queuedJob.id));
              continue;
            }
            recordJobEvent(jobId, 'job.cancelled', 'Queued job cancelled during studio reset.');
            updateJobStatusFn(jobId, 'cancelled');
            publishEventFn('job.cancelled', getJobFn(jobId));
          }

          const fibers: Fiber.Fiber<void, never>[] = [];
          for (const [jobId, entry] of entries.entries()) {
            if (entry.status !== 'running') continue;
            entry.requeueOnSettle = null;
            if (!entry.abortReason) {
              recordJobEvent(jobId, 'job.cancel.requested', 'Studio reset requested cancellation.');
              entry.abortReason = 'reset';
              entry.controller.abort();
            }
            if (entry.fiber) fibers.push(entry.fiber);
          }

          if (fibers.length > 0) {
            await runtime.runPromise(Fiber.awaitAll(fibers));
          }

          entries.clear();
          jobQueue.length = 0;
          lastStartedProvider = null;
        } finally {
          if (phase === 'resetting') phase = 'running';
          resetPromise = null;
        }
      })();
      return resetPromise;
    },
    shutdown() {
      if (!shutdownPromise) {
        shutdownPromise = (async () => {
          phase = 'shutting_down';
          unsubscribeAuth();
          pausedProviders.clear();
          refreshResumedProviders.clear();

          const queuedIds = jobQueue.splice(0, jobQueue.length);
          for (const jobId of queuedIds) {
            entries.delete(jobId);
          }

          const fibers: Fiber.Fiber<void, never>[] = [];
          try {
            for (const [jobId, entry] of entries.entries()) {
              if (entry.status !== 'running') continue;
              entry.requeueOnSettle = null;
              if (!entry.abortReason) {
                entry.abortReason = 'shutdown';
                entry.controller.abort('studio_shutdown');
                try {
                  recordJobEvent(
                    jobId,
                    'job.interrupt.requested',
                    'Studio shutdown requested a recoverable interruption.',
                  );
                } catch {
                  // Best-effort logging must never block interrupting remaining fibers or disposing.
                }
              }
              if (entry.fiber) fibers.push(entry.fiber);
            }

            if (fibers.length > 0) {
              await runtime.runPromise(Fiber.awaitAll(fibers));
            }
          } finally {
            entries.clear();
            jobQueue.length = 0;
            phase = 'disposed';
            await runtime.dispose();
          }
        })();
      }

      return shutdownPromise;
    },
  };
}
