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
import type { Job } from '../../../packages/shared/src/types';
import {
  subscriptionProviderIdForGeneration,
  type SubscriptionAuthUpdatedEventPayload,
  type SubscriptionProviderId,
} from '../../../packages/shared/src/subscriptionAuth';
import {
  validateWorkerLimits,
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

function svgForPrompt(prompt: string) {
  const safePrompt = prompt
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .slice(0, 180);
  const promptLines = wrapPromptLines(safePrompt, 52);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800" viewBox="0 0 1200 800">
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
  const limits = validateWorkerLimits(structuredClone(getSettingsFn().workerLimits));
  const activeByProvider = new Map<string, number>();
  let lastStartedProvider: string | null = null;
  const providerFor = (job: Job) =>
    job.kind === 'dry_run' ? 'dry_run' : (job.providerId ?? job.sourceSpec?.providerId ?? 'codex');
  const providerLimit = (provider: string) =>
    limits.providers[provider] ?? getProviderAdapter(provider)?.maxConcurrentJobs ?? 1;
  const executionSpans = new Map<
    string,
    { attempt: number; executionId: string; transport: string }
  >();
  const recordJobEvent: typeof addJobEvent = (jobId, type, message, metadata) => {
    const span = executionSpans.get(jobId);
    const fields =
      metadata && typeof metadata === 'object' && !Array.isArray(metadata) ? metadata : {};
    addJobEventFn(jobId, type, message, span ? { ...fields, ...span } : metadata);
  };
  const runningJobs = new Set<string>();
  const jobQueue: Job[] = [];
  const runningJobControllers = new Map<string, AbortController>();
  const runningJobAbortReasons = new Map<string, 'user' | 'reset' | 'shutdown'>();
  const activeJobFibers = new Map<string, Fiber.Fiber<void, never>>();
  // A rejected session pauses its provider: its jobs stay queued instead of failing one by one.
  const pausedProviders = new Map<string, ProviderPause>();
  const jobsToRequeue = new Map<string, Job>();
  let activeWorkerCount = 0;
  let isShuttingDown = false;
  let shutdownPromise: Promise<void> | null = null;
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
        writeFileSync(filePath, svgForPrompt(job.finalPromptUsed), 'utf8');
        const checkpoint = {
          state: 'moving_asset' as const,
          sourcePath: filePath,
          filePath,
          assetId: null,
          catalogId: null,
        };
        updateJobFinalizationFn(job.id, checkpoint);
        yield* assetFinalizer.finalizeJobAsset({
          job: { ...job, finalization: checkpoint },
          catalogContext: resolveJobCatalogContextFn(job),
          discoveredImagePath: filePath,
          providerId: 'dry_run',
          options: { logPrefix: 'Dry run', width: 1200, height: 800 },
        });
        recordJobEvent(job.id, 'dry_run.completed', 'Dry run asset creation completed.', {
          durationMs: Date.now() - startedAt,
          assetCount: 1,
        });
      }),
    );
  }

  function persistProviderCheckpoint(job: Job, checkpoint: NonNullable<Job['remoteExecution']>) {
    updateJobRemoteExecutionFn(job.id, checkpoint);
    job.remoteExecution = checkpoint;
    recordJobEvent(job.id, 'provider.checkpoint', `Remote execution ${checkpoint.phase}.`, {
      ...checkpoint,
    });
  }

  function captureFinalizationOutputs(job: Job, sourcePaths: string[]): Job {
    // Save the complete list before importing the first result. Only the next local asset
    // is processed on recovery, so the provider is never asked to generate it again.
    if (sourcePaths.length <= 1) return job;
    const checkpoint: NonNullable<Job['finalization']> = {
      state: 'moving_asset',
      sourcePath: sourcePaths[0]!,
      filePath: null,
      assetId: null,
      catalogId: null,
      outputIndex: 0,
      pendingSourcePaths: sourcePaths.slice(1),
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
        const result = yield* codex.run({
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
        executionSpans.set(job.id, {
          attempt: job.attempt ?? 1,
          executionId: randomUUID(),
          transport:
            job.execution?.providerOptions?.codex?.transport ?? job.providerId ?? 'unknown',
        });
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
          throw new ProviderExecutionUncertainError(EXTENSION_SUBMISSION_REVIEW);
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
      const message = `Could not import every provider output. Resume this job to finish the saved result without another provider request. ${formatWorkerErrorMessage(error)}`;
      updateJobStatusFn(job.id, 'needs_review', message);
      publishEventFn('job.progress', getJobFn(job.id));
      recordJobEvent(job.id, 'job.needs_review', message);
      logger('warn', 'worker', message, job.id);
      return;
    }
    const stopReason = runningJobAbortReasons.get(job.id);
    const remote = job.remoteExecution;
    if (
      (stopReason === 'user' || stopReason === 'reset') &&
      remote &&
      getProviderAdapter(remote.providerId)?.stopClosesSubmission === true &&
      remote.phase === 'submitting'
    ) {
      // An HTTP request has no remote job to cancel or read back, so Review could only repeat
      // the user's decision. Closing the submission lets a later retry send a new request.
      const closed = { ...remote, phase: 'failed' as const };
      updateJobRemoteExecutionFn(job.id, closed);
      job.remoteExecution = closed;
      const message = `${stopReason === 'reset' ? 'Job cancelled by Studio reset.' : 'Job cancelled by user.'} The request was already sent, so ChatGPT may have used usage for it.`;
      recordJobEvent(job.id, 'job.cancelled', message);
      updateJobStatusFn(job.id, 'cancelled');
      publishEventFn('job.cancelled', getJobFn(job.id));
      logger('info', 'worker', message, job.id);
      return;
    }
    if (
      error instanceof ProviderExecutionUncertainError ||
      isExtensionProviderId(job.remoteExecution?.providerId) ||
      (!isAbortError(error) &&
        job.remoteExecution &&
        ['submitting', 'accepted', 'completed'].includes(job.remoteExecution.phase))
    ) {
      const message =
        error instanceof ProviderExecutionUncertainError
          ? error.message
          : 'Provider execution was recorded, but local completion could not be confirmed. Review this job before creating another request.';
      const cause = error instanceof Error ? error.cause : null;
      recordJobEvent(
        job.id,
        'job.needs_review',
        message,
        cause instanceof SubscriptionHttpError ? subscriptionHttpFailureMetadata(cause) : undefined,
      );
      updateJobStatusFn(job.id, 'needs_review', message);
      publishEventFn('job.progress', getJobFn(job.id));
      logger('warn', 'worker', message, job.id);
    } else if (isAbortError(error)) {
      const abortReason = runningJobAbortReasons.get(job.id) ?? 'user';
      if (
        abortReason !== 'shutdown' &&
        job.remoteExecution &&
        job.remoteExecution.phase !== 'cancelled'
      ) {
        const message =
          'Remote cancellation is not confirmed. Resume this job to reconcile its provider result.';
        updateJobStatusFn(job.id, 'needs_review', message);
        publishEventFn('job.progress', getJobFn(job.id));
        recordJobEvent(job.id, 'job.needs_review', message);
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
      isSessionRejection(error) &&
      sessionProviderFor(providerFor(job)) &&
      !isShuttingDown
    ) {
      pauseProviderAndRequeue(job, error);
    } else {
      const message = formatWorkerErrorMessage(error);
      recordJobEvent(
        job.id,
        'job.failed',
        message,
        error instanceof SubscriptionHttpError ? subscriptionHttpFailureMetadata(error) : undefined,
      );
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
    jobsToRequeue.set(job.id, queued ?? { ...job, status: 'queued', remoteExecution: null });
    publishEventFn('job.queued', queued ?? getJobFn(job.id));
  }

  function resumeProviders(sessionProviderId: SubscriptionProviderId) {
    for (const providerId of [...pausedProviders.keys()]) {
      if (sessionProviderFor(providerId) !== sessionProviderId) continue;
      pausedProviders.delete(providerId);
      publishEventFn('worker.provider_resumed', { providerId });
      logger('info', 'worker', `Sign-in restored; resuming queued ${providerId} jobs.`);
    }
    queueMicrotask(processQueue);
  }

  const unsubscribeAuth = subscribeEventsFn((event) => {
    if (event.type !== 'auth.updated') return;
    const payload = event.payload as SubscriptionAuthUpdatedEventPayload | null;
    if (payload?.status === 'logged_in') resumeProviders(payload.providerId);
  });

  function processQueue() {
    if (isShuttingDown) return;
    while (activeWorkerCount < getMaxConcurrentJobs() && jobQueue.length > 0) {
      const providers = [
        ...new Set(jobQueue.map(providerFor).filter((provider) => !pausedProviders.has(provider))),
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
      const selectedIndex = jobQueue.findIndex(
        (candidate) => providerFor(candidate) === selectedProvider,
      );
      const job = jobQueue.splice(selectedIndex, 1)[0]!;
      const provider = selectedProvider;
      lastStartedProvider = provider;
      activeByProvider.set(provider, (activeByProvider.get(provider) ?? 0) + 1);
      const controller = new AbortController();
      runningJobControllers.set(job.id, controller);

      activeWorkerCount += 1;
      const work = Effect.uninterruptibleMask((restore) =>
        Effect.gen(function* () {
          const exit = yield* Effect.exit(
            restore(
              Effect.yieldNow.pipe(Effect.andThen(Effect.scoped(processJob(job, controller)))),
            ),
          );
          if (Exit.isFailure(exit) && getJobFn(job.id)?.finalization?.state !== 'completed') {
            const error = Cause.hasInterruptsOnly(exit.cause)
              ? createAbortWorkerError()
              : Cause.squash(exit.cause);
            handleJobFailure(job, error);
          }
        }),
      ).pipe(
        Effect.ensuring(
          Effect.sync(() => {
            executionSpans.delete(job.id);
            runningJobControllers.delete(job.id);
            runningJobAbortReasons.delete(job.id);
            runningJobs.delete(job.id);
            const requeued = jobsToRequeue.get(job.id);
            jobsToRequeue.delete(job.id);
            if (requeued && !isShuttingDown) {
              runningJobs.add(requeued.id);
              jobQueue.unshift(requeued);
            }
            activeWorkerCount -= 1;
            const remaining = (activeByProvider.get(provider) ?? 1) - 1;
            if (remaining === 0) activeByProvider.delete(provider);
            else activeByProvider.set(provider, remaining);
            activeJobFibers.delete(job.id);
            queueMicrotask(processQueue);
          }),
        ),
      );
      activeJobFibers.set(job.id, runtime.runFork(work, { signal: controller.signal }));
    }
  }

  return {
    enqueueJob(job: Job) {
      if (isShuttingDown || runningJobs.has(job.id)) return;
      runningJobs.add(job.id);
      jobQueue.push(job);
      queueMicrotask(processQueue);
    },
    cancelQueuedOrRunningJob(jobId: string) {
      const queuedIndex = jobQueue.findIndex((job) => job.id === jobId);
      if (queuedIndex >= 0) {
        const [queuedJob] = jobQueue.splice(queuedIndex, 1);
        runningJobs.delete(jobId);
        if (queuedJob?.remoteExecution) {
          const message = isExtensionProviderId(queuedJob.remoteExecution.providerId)
            ? EXTENSION_SUBMISSION_REVIEW
            : 'Local observation stopped; the remote Comfy job may still be running. Resume to inspect its result.';
          recordJobEvent(jobId, 'job.needs_review', message);
          const job = updateJobStatusFn(jobId, 'needs_review', message);
          publishEventFn('job.progress', job);
          return job;
        }
        recordJobEvent(jobId, 'job.cancelled', 'Queued job cancelled before execution.');
        const job = updateJobStatusFn(jobId, 'cancelled');
        publishEventFn('job.cancelled', job);
        logger('info', 'worker', 'Queued job cancelled before execution.', jobId);
        return job;
      }

      const controller = runningJobControllers.get(jobId);
      if (controller) {
        recordJobEvent(jobId, 'job.cancel.requested', 'Cancellation requested for running job.');
        runningJobAbortReasons.set(jobId, 'user');
        controller.abort();
        logger('info', 'worker', 'Cancellation requested for running job.', jobId);
        return getJobFn(jobId);
      }

      // A queued or running job that this worker never picked up, such as one left unscheduled
      // while provider dispatch is held, has nothing to abort: cancel it directly.
      const untracked = getJobFn(jobId);
      if (
        untracked &&
        !runningJobs.has(jobId) &&
        (untracked.status === 'queued' || untracked.status === 'running')
      ) {
        if (untracked.remoteExecution && untracked.remoteExecution.phase !== 'cancelled') {
          const message = isExtensionProviderId(untracked.remoteExecution.providerId)
            ? EXTENSION_SUBMISSION_REVIEW
            : 'Local observation stopped; remote cancellation is not confirmed. Resume to reconcile the provider result.';
          recordJobEvent(jobId, 'job.needs_review', message);
          const job = updateJobStatusFn(jobId, 'needs_review', message);
          publishEventFn('job.progress', job);
          return job;
        }
        recordJobEvent(jobId, 'job.cancelled', 'Cancelled a job that no worker was running.');
        const job = updateJobStatusFn(jobId, 'cancelled');
        publishEventFn('job.cancelled', job);
        logger('info', 'worker', 'Cancelled a job that no worker was running.', jobId);
        return job;
      }

      return untracked;
    },
    getWorkerStatus() {
      return {
        maxConcurrentJobs: getMaxConcurrentJobs(),
        activeWorkerCount,
        queuedJobs: jobQueue.length,
        trackedJobs: runningJobs.size,
        providerLimits: { ...limits.providers },
        activeByProvider: Object.fromEntries(activeByProvider),
        stopping: isShuttingDown,
        pausedProviders: Object.fromEntries(pausedProviders),
        waiting: jobQueue.map((job) => {
          const providerId = providerFor(job);
          const reason = isShuttingDown
            ? 'stopping'
            : pausedProviders.has(providerId)
              ? 'provider_paused'
              : (activeByProvider.get(providerId) ?? 0) >= providerLimit(providerId)
                ? 'provider_capacity'
                : activeWorkerCount >= limits.global
                  ? 'global_capacity'
                  : 'provider_turn';
          return { jobId: job.id, providerId, reason };
        }),
      };
    },
    async resetWorkerState() {
      const queuedJobs = jobQueue.splice(0, jobQueue.length);
      pausedProviders.clear();

      for (const queuedJob of queuedJobs) {
        runningJobs.delete(queuedJob.id);
        if (queuedJob.remoteExecution) {
          const message = isExtensionProviderId(queuedJob.remoteExecution.providerId)
            ? EXTENSION_SUBMISSION_REVIEW
            : 'Studio reset stopped local observation. Resume to reconcile the existing remote execution.';
          updateJobStatusFn(queuedJob.id, 'needs_review', message);
          publishEventFn('job.progress', getJobFn(queuedJob.id));
          recordJobEvent(queuedJob.id, 'job.needs_review', message);
          continue;
        }
        recordJobEvent(queuedJob.id, 'job.cancelled', 'Queued job cancelled during studio reset.');
        updateJobStatusFn(queuedJob.id, 'cancelled');
        publishEventFn('job.cancelled', getJobFn(queuedJob.id));
      }

      for (const [jobId, controller] of runningJobControllers.entries()) {
        if (!controller.signal.aborted) {
          recordJobEvent(jobId, 'job.cancel.requested', 'Studio reset requested cancellation.');
          runningJobAbortReasons.set(jobId, 'reset');
          controller.abort();
        }
      }

      if (activeJobFibers.size > 0) {
        await runtime.runPromise(Fiber.awaitAll([...activeJobFibers.values()]));
      }

      runningJobs.clear();
    },
    shutdown() {
      if (!shutdownPromise) {
        shutdownPromise = (async () => {
          isShuttingDown = true;
          unsubscribeAuth();

          const queuedJobs = jobQueue.splice(0, jobQueue.length);
          for (const queuedJob of queuedJobs) {
            runningJobs.delete(queuedJob.id);
          }

          for (const [jobId, controller] of runningJobControllers.entries()) {
            if (!controller.signal.aborted) {
              recordJobEvent(
                jobId,
                'job.interrupt.requested',
                'Studio shutdown requested a recoverable interruption.',
              );
              runningJobAbortReasons.set(jobId, 'shutdown');
              controller.abort('studio_shutdown');
            }
          }

          if (activeJobFibers.size > 0) {
            await runtime.runPromise(Fiber.awaitAll([...activeJobFibers.values()]));
          }

          runningJobs.clear();
          await runtime.dispose();
        })();
      }

      return shutdownPromise;
    },
  };
}
