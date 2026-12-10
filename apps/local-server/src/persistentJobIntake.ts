import type {
  ChatgptUsageStatus,
  CreateJobRequest,
  EditableStudioSettings,
  GenerationTaskSpec,
  Job,
  JobLibraryContext,
  CodexExecutionTransport,
} from '../../../packages/shared/src';
import {
  CODEX_HTTP_EXECUTION_DEFAULTS,
  resolveCodexExecutionPolicy,
  resolveChatgptExecutionPolicy,
} from '../../../packages/shared/src/codexExecutionContract';
import { parseLibraryOrganization } from '../../../packages/shared/src/catalogCollections';
import {
  deriveBatchCollectionName,
  deriveLibraryTags,
} from '../../../packages/shared/src/autoLibraryOrganization';
import { collectGrokImagineJobIssues } from '../../../packages/shared/src/grokImagineContract';
import { collectDirectGifJobIssues } from '../../../packages/shared/src/openaiImageContract';
import { createDefaultEditableStudioSettings } from '../../../packages/shared/src/studioSettings';
import { findWorkflowModuleForRecipe } from '../../../packages/shared/src/workflowModules';
import { validateWorkflowSpec } from '../../../lib/recipeModules/taskSpec';
import { validateGenerationTaskSpec } from '../../../packages/shared/src/generationContracts';
import { readAntigravityRuntimeDoctor } from './providers/antigravity/antigravityRuntimeDoctor';
import { readGrokRuntimeDoctor } from './providers/grok/grokRuntimeDoctor';
import {
  ANTIGRAVITY_REASONING_EFFORTS,
  isAntigravityReasoningEffort,
} from '../../../packages/shared/src/antigravityUsage';
import {
  normalizeWorkspaceId,
  readWorkspaceIdFromSourceSpecMetadata,
  withWorkspaceMetadata,
} from '../../../packages/shared/src/workspaceContracts';
import type { publishEvent } from './events';
import type { WorkflowRunReconciler } from './workflowRunReconciler';
import { validateManagedGenerationAssets } from './managedAssetPolicy';
import { resolveEffectiveJobExecutionOptions } from './providerExecutionPolicy';
import { resolveBootstrapProviderExecutionOptions } from './providers/providerExecutionDefaults';
import { isRecord } from '../../../packages/shared/src/types';
import { checkChatgptCreditSpend } from './providers/chatgpt/chatgptCreditPolicy';
import {
  GOOGLE_NANO_BANANA_3_MODEL,
  GOOGLE_EXTENDED_IMAGE_RATIOS,
  isGoogleImageModel,
  isGoogleImageSizeSupported,
  normalizeGoogleImageSizeTier,
  resolveGoogleMaxReferenceImages,
  supportsGoogleExtendedImageRatios,
} from '../../../packages/shared/src/googleImageContract';

interface ProcessReferencesResult {
  augmentedPrompt: string;
  persistedRefs: unknown[];
}

export interface ReferenceProcessingErrorLike {
  message: string;
  referenceName: string | null;
  reason: string;
}

export interface PersistentJobIntakeDependencies {
  ensureDefaultWorkspaceId?: () => string;
  createJobId: () => string;
  createJob: (input: {
    id: string;
    workspaceId?: string | null;
    kind: Job['kind'];
    providerId: Job['providerId'];
    sourceSpec: GenerationTaskSpec | null;
    prompt: string;
    execution: Job['execution'];
    libraryContext?: JobLibraryContext | null;
  }) => Job;
  updateJobFinalPrompt: (jobId: string, finalPrompt: string) => Job | null;
  processReferences: (
    prompt: string,
    references: CreateJobRequest['references'],
    libraryDir: string,
    options?: { preserveOriginals: boolean; maxCount?: number },
  ) => Promise<ProcessReferencesResult>;
  hydrateSourceSpecAssetPaths: (
    sourceSpec: GenerationTaskSpec | null,
    references: CreateJobRequest['references'],
    persistedRefs: unknown[],
    libraryDir: string,
    libraryContext?: JobLibraryContext,
  ) => GenerationTaskSpec | null;
  readLibraryDir: () => string;
  readLibraryContext?: (workspaceId?: string) => JobLibraryContext;
  readEditableSettings?: () => EditableStudioSettings;
  /** Existing tag names of a workspace, for the free prompt tags of automatic filing. */
  readWorkspaceTagNames?: (workspaceId: string) => readonly string[];
  resolveBootstrapExecution?: typeof resolveBootstrapProviderExecutionOptions;
  readCodexTransportAvailability?: () => Partial<Record<CodexExecutionTransport, boolean>>;
  validateManagedAssets?: typeof validateManagedGenerationAssets;
  resolveProviderExecutionBlocker: (
    providerId: string,
  ) => Record<string, unknown> | null | Promise<Record<string, unknown> | null>;
  readGrokAvailableModels?: () => string[];
  readAntigravityAvailableModels?: () => string[];
  /** A fresh read of the ChatGPT usage state, for the credits policy. */
  readChatgptUsageStatus?: () => Promise<ChatgptUsageStatus>;
  isReferenceProcessingError: (error: unknown) => error is ReferenceProcessingErrorLike;
  publishEvent: typeof publishEvent;
  logJobCreated: (kind: string, jobId: string) => void;
  enqueueJob: (job: Job) => void;
  /** Checks a workflow job against its run before the job is committed. */
  validateDispatch?: WorkflowRunReconciler['validateDispatch'];
  /** Records accepted jobs on their workflow runs before the worker sees them. */
  onJobsAccepted?: (jobs: Job[]) => Promise<void>;
}

export type PersistentJobIntakeError = {
  status: 400 | 409;
  body: Record<string, unknown>;
};

export type PersistentJobIntakeResult =
  | { ok: true; status: 201; job: Job }
  | { ok: false; error: PersistentJobIntakeError };

export interface PreparedPersistentJob {
  input: Parameters<PersistentJobIntakeDependencies['createJob']>[0];
  finalPrompt: string;
}
type PreparedResult =
  | { ok: true; prepared: PreparedPersistentJob }
  | { ok: false; error: PersistentJobIntakeError };

function shouldRequireLocalRunIds(sourceSpec: GenerationTaskSpec | null) {
  const metadata =
    sourceSpec?.metadata &&
    typeof sourceSpec.metadata === 'object' &&
    !Array.isArray(sourceSpec.metadata)
      ? sourceSpec.metadata
      : {};
  // Workspace id is always dual-written for durable authority. Only batch runs
  // require the local queued id/batchId contract.
  return Boolean(sourceSpec && typeof metadata.batchId === 'string' && metadata.batchId.trim());
}

function readSourceSpecPrompt(sourceSpec: unknown) {
  return isRecord(sourceSpec) && typeof sourceSpec.prompt === 'string' ? sourceSpec.prompt : '';
}

function readSourceSpecProviderId(sourceSpec: unknown): Job['providerId'] | null {
  if (!isRecord(sourceSpec)) return null;
  return typeof sourceSpec.providerId === 'string'
    ? (sourceSpec.providerId as Job['providerId'])
    : null;
}

function createValidationErrorResponse(
  sourceSpec: GenerationTaskSpec,
  providerId: Job['providerId'],
  { requireHydratedAssets = true } = {},
) {
  const issues = validateGenerationTaskSpec(sourceSpec, {
    requireLocalRunIds: shouldRequireLocalRunIds(sourceSpec),
    requireHydratedAssets,
    expectedProviderId: providerId,
  });
  if (issues.length === 0) return null;

  return {
    error: 'Invalid Generation Task Spec',
    code: issues[0].code,
    field: issues[0].field,
    reason: issues[0].message,
    issues,
  };
}

function createSourceSpecDraft(sourceSpec: unknown, providerId: Job['providerId']) {
  if (sourceSpec == null) return null;
  const draft = isRecord(sourceSpec) ? sourceSpec : {};
  return {
    ...draft,
    providerId: draft.providerId == null ? providerId : draft.providerId,
  } as GenerationTaskSpec;
}

function cloneValidatedSourceSpec(sourceSpec: GenerationTaskSpec) {
  return {
    ...sourceSpec,
    assets: sourceSpec.assets.map((asset) => ({ ...asset })),
  };
}

export function resolvePersistentJobIntakeKind(
  requestKind: CreateJobRequest['kind'],
  sourceSpec: GenerationTaskSpec | null | undefined,
): Job['kind'] {
  if (requestKind === 'codex_imagegen') {
    return sourceSpec?.task ?? 'image_generate';
  }
  return requestKind;
}

/**
 * Organize while generating: the jobs of a batch of two or more go into one collection, unless a
 * job brings its own filing (an agent sets it, even when it asks for none).
 */
export function fileBatchInOneCollection(
  requests: CreateJobRequest[],
  now = new Date(),
  automaticTags: (request: CreateJobRequest) => string[] = (request) => deriveLibraryTags(request),
) {
  if (requests.length < 2) return requests;
  const collection = deriveBatchCollectionName(requests[0], now);
  return requests.map((request) => {
    const spec = request.sourceSpec;
    if (!spec || Object.hasOwn(spec.metadata ?? {}, 'libraryOrganization')) return request;
    return {
      ...request,
      sourceSpec: {
        ...spec,
        metadata: {
          ...spec.metadata,
          libraryOrganization: { tags: automaticTags(request), collection },
        },
      },
    };
  });
}

export function createPersistentJobIntake({
  ensureDefaultWorkspaceId = () => normalizeWorkspaceId(undefined),
  createJobId,
  createJob,
  updateJobFinalPrompt,
  processReferences,
  hydrateSourceSpecAssetPaths,
  readLibraryDir,
  readLibraryContext,
  readEditableSettings = createDefaultEditableStudioSettings,
  readWorkspaceTagNames = () => [],
  resolveBootstrapExecution = resolveBootstrapProviderExecutionOptions,
  readCodexTransportAvailability,
  validateManagedAssets = validateManagedGenerationAssets,
  resolveProviderExecutionBlocker,
  readGrokAvailableModels = () => readGrokRuntimeDoctor().availableModels,
  readAntigravityAvailableModels = () => readAntigravityRuntimeDoctor().availableModels,
  readChatgptUsageStatus,
  isReferenceProcessingError,
  publishEvent,
  logJobCreated,
  enqueueJob,
  validateDispatch = async () => null,
  onJobsAccepted = async () => {},
}: PersistentJobIntakeDependencies) {
  /** Applies the credits policy before a ChatGPT job is queued. */
  async function checkCreditSpend(confirmed: boolean): Promise<PersistentJobIntakeError | null> {
    if (!readChatgptUsageStatus) return null;
    const block = checkChatgptCreditSpend({
      usage: await readChatgptUsageStatus(),
      policy: readEditableSettings().chatgptCreditSpend,
      confirmed,
    });
    return block ? { status: 409, body: { ...block } } : null;
  }

  function resolveWorkspaceId(request: CreateJobRequest) {
    return normalizeWorkspaceId(
      request.workspaceId ||
        readWorkspaceIdFromSourceSpecMetadata(
          request.sourceSpec &&
            typeof request.sourceSpec === 'object' &&
            !Array.isArray(request.sourceSpec)
            ? (request.sourceSpec as GenerationTaskSpec).metadata
            : null,
        ) ||
        ensureDefaultWorkspaceId(),
    );
  }

  /**
   * Free automatic tags (`autoTagGenerated`): workflow, task and styles, plus the existing
   * workspace tags that the prompt names. No model call. A failed tag read only drops the prompt
   * tags, never the job.
   */
  function automaticTags(
    facts: Parameters<typeof deriveLibraryTags>[0],
    workspaceId: string,
    prompt: string,
  ): string[] {
    if (!readEditableSettings().autoTagGenerated) return [];
    let workspaceTags: readonly string[] = [];
    try {
      workspaceTags = readWorkspaceTagNames(workspaceId);
    } catch (error) {
      console.warn(
        `Prompt tags skipped: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    return deriveLibraryTags(facts, { prompt, workspaceTags });
  }

  async function prepareJob(request: CreateJobRequest): Promise<PreparedResult> {
    const workspaceId = resolveWorkspaceId(request);
    const prompt = (request.prompt || readSourceSpecPrompt(request.sourceSpec) || '').trim();
    if (!prompt)
      return { ok: false, error: { status: 400, body: { error: 'Prompt is required' } } };
    const jobId = createJobId();

    const providerId: Job['providerId'] =
      request.kind === 'dry_run'
        ? 'dry_run'
        : (request.providerId ?? readSourceSpecProviderId(request.sourceSpec) ?? 'codex');

    let sourceSpec = createSourceSpecDraft(request.sourceSpec, providerId);
    if (sourceSpec) {
      sourceSpec = withWorkspaceMetadata(sourceSpec, workspaceId) ?? sourceSpec;
      // Metadata keys are not checked by the task spec validator, so filing is checked here.
      if (Object.hasOwn(sourceSpec.metadata, 'libraryOrganization')) {
        try {
          const libraryOrganization = parseLibraryOrganization(
            sourceSpec.metadata.libraryOrganization,
          );
          sourceSpec = { ...sourceSpec, metadata: { ...sourceSpec.metadata, libraryOrganization } };
        } catch (error) {
          return {
            ok: false,
            error: {
              status: 400,
              body: {
                error: error instanceof Error ? error.message : 'Invalid library organization',
                code: 'invalid_library_organization',
                field: 'sourceSpec.metadata.libraryOrganization',
              },
            },
          };
        }
      } else {
        // Organize while generating: a job without its own filing gets tags from its facts.
        const tags = automaticTags({ kind: request.kind, sourceSpec }, workspaceId, prompt);
        if (tags.length)
          sourceSpec = {
            ...sourceSpec,
            metadata: { ...sourceSpec.metadata, libraryOrganization: { tags, collection: null } },
          };
      }
    }
    if (sourceSpec) {
      const structuralValidationError = createValidationErrorResponse(sourceSpec, providerId, {
        requireHydratedAssets: false,
      });
      if (structuralValidationError) {
        return { ok: false, error: { status: 400, body: structuralValidationError } };
      }
      sourceSpec = cloneValidatedSourceSpec(sourceSpec);
    }

    // A turned-off workflow module accepts no new jobs (ADR 0011).
    const workflowModule = findWorkflowModuleForRecipe(sourceSpec?.recipeId);
    if (
      workflowModule &&
      readEditableSettings().disabledWorkflowModules.includes(workflowModule.id)
    ) {
      return {
        ok: false,
        error: {
          status: 400,
          body: {
            error: `${workflowModule.title} is turned off. Turn it on in Settings > Extensions > Workflow modules.`,
            code: 'workflow_module_disabled',
            moduleId: workflowModule.id,
          },
        },
      };
    }

    // The same workflow check every client runs, for callers that skip the Studio UI.
    const workflowIssue = sourceSpec ? validateWorkflowSpec(sourceSpec) : null;
    if (workflowIssue) {
      return {
        ok: false,
        error: {
          status: 400,
          body: {
            error: workflowIssue.message,
            code: workflowIssue.code,
            field: workflowIssue.field,
          },
        },
      };
    }

    const dispatchIssue = sourceSpec ? await validateDispatch(sourceSpec) : null;
    if (dispatchIssue) {
      return {
        ok: false,
        error: { status: 400, body: { error: dispatchIssue.message, code: dispatchIssue.code } },
      };
    }

    const providerBlocker = await resolveProviderExecutionBlocker(providerId);
    if (providerBlocker) {
      return {
        ok: false,
        error: { status: 400, body: providerBlocker as Record<string, unknown> },
      };
    }
    const execution = resolveEffectiveJobExecutionOptions({
      providerId,
      explicit: request.execution,
      settings: readEditableSettings(),
      bootstrap:
        providerId === 'chatgpt'
          ? CODEX_HTTP_EXECUTION_DEFAULTS
          : resolveBootstrapExecution(providerId),
    });
    const googleOptions = execution.providerOptions?.google;
    const isNanoBanana3 = providerId === 'google' && execution.model === GOOGLE_NANO_BANANA_3_MODEL;
    const output = sourceSpec?.output;
    const assets = sourceSpec?.assets ?? [];
    const googleIssue = (() => {
      if (providerId !== 'google')
        return request.execution?.providerOptions?.google !== undefined
          ? 'Google image options require the Google provider.'
          : null;
      if (!isGoogleImageModel(execution.model))
        return `Unsupported Google image model: ${execution.model}.`;
      if (googleOptions !== undefined) {
        if (!isNanoBanana3) return 'Native Google image options require Nano Banana 3.';
        if (
          !isRecord(googleOptions) ||
          Object.keys(googleOptions).some(
            (key) => !['thinkingLevel', 'operation', 'previousInteractionId'].includes(key),
          )
        )
          return 'Invalid Google image options.';
        if (
          googleOptions.thinkingLevel !== undefined &&
          (typeof googleOptions.thinkingLevel !== 'string' ||
            !['minimal', 'medium', 'high'].includes(googleOptions.thinkingLevel))
        )
          return 'Invalid Google thinking level.';
        if (
          googleOptions.operation !== undefined &&
          (typeof googleOptions.operation !== 'string' ||
            !['upscale', 'svg_layering'].includes(googleOptions.operation))
        )
          return 'Invalid Google image operation.';
        if (
          googleOptions.previousInteractionId !== undefined &&
          (typeof googleOptions.previousInteractionId !== 'string' ||
            !/^[A-Za-z0-9._~=-]{1,512}$/.test(googleOptions.previousInteractionId))
        )
          return 'Invalid previous Google interaction ID.';
      }
      const size = normalizeGoogleImageSizeTier(output?.imageSize);
      if (size && !isGoogleImageSizeSupported(execution.model, size))
        return `Google image model ${execution.model} does not support ${size}.`;
      if (
        output?.aspectRatio &&
        (GOOGLE_EXTENDED_IMAGE_RATIOS as readonly string[]).includes(output.aspectRatio) &&
        !supportsGoogleExtendedImageRatios(execution.model)
      )
        return 'The selected Google model does not support that aspect ratio.';
      if (assets.length > resolveGoogleMaxReferenceImages(execution.model))
        return 'Too many source images for the selected Google model.';
      const masks = assets.filter((asset) => asset.role === 'mask');
      if (
        googleOptions?.previousInteractionId &&
        (masks.length > 0 ||
          googleOptions.operation === 'svg_layering' ||
          (googleOptions.operation === 'upscale' && assets.length > 0))
      )
        return 'Previous Google interactions cannot be combined with hard masks, SVG layering or explicit upscaling sources.';
      if (
        masks.length > 0 &&
        (!isNanoBanana3 ||
          masks.length !== 1 ||
          sourceSpec?.task !== 'image_edit' ||
          assets.length !== 2 ||
          !assets.some((asset) => asset.role === 'input' || asset.role === 'external_output'))
      )
        return 'Hard-mask editing requires Nano Banana 3, one base image, and one matching PNG mask.';
      if (
        googleOptions?.operation === 'upscale' &&
        ((assets.length === 0 && !googleOptions.previousInteractionId) ||
          masks.length > 0 ||
          sourceSpec?.task !== 'image_edit' ||
          !size ||
          !['2K', '4K', '8K'].includes(size) ||
          googleOptions.thinkingLevel !== undefined)
      )
        return 'Native upscaling requires source images, an image edit task, 2K/4K/8K, and no thinking option.';
      if (googleOptions?.operation === 'svg_layering' && masks.length > 0)
        return 'Layered SVG and hard-mask editing are separate operations.';
      return null;
    })();
    if (googleIssue)
      return {
        ok: false,
        error: { status: 400, body: { error: googleIssue, code: 'google_execution_unsupported' } },
      };
    if (output?.background === 'transparent' && providerId !== 'chatgpt' && !isNanoBanana3) {
      return {
        ok: false,
        error: {
          status: 400,
          body: {
            error: 'Native transparent output requires ChatGPT or Google Nano Banana 3.',
            code: 'transparent_background_unavailable',
          },
        },
      };
    }
    // Before references are saved, so a stopped job leaves nothing behind.
    if (providerId === 'chatgpt') {
      const creditBlock = await checkCreditSpend(request.confirmCreditSpend === true);
      if (creditBlock) return { ok: false, error: creditBlock };
    }

    let finalPrompt = prompt;
    const libraryContext = readLibraryContext?.(workspaceId) ?? {
      libraryId: 'legacy-default',
      rootPath: readLibraryDir(),
    };
    try {
      const libraryDir = libraryContext.rootPath;
      const processedReferences = isNanoBanana3
        ? await processReferences(prompt, request.references || [], libraryDir, {
            preserveOriginals: true,
            maxCount: resolveGoogleMaxReferenceImages(execution.model),
          })
        : await processReferences(prompt, request.references || [], libraryDir);
      finalPrompt = processedReferences.augmentedPrompt;
      sourceSpec = hydrateSourceSpecAssetPaths(
        sourceSpec,
        request.references || [],
        processedReferences.persistedRefs,
        libraryDir,
        libraryContext,
      );
    } catch (error) {
      if (isReferenceProcessingError(error)) {
        return {
          ok: false,
          error: {
            status: 400,
            body: {
              error: error.message,
              referenceName: error.referenceName,
              reason: error.reason,
            },
          },
        };
      }
      throw error;
    }

    if (sourceSpec) {
      const validationError = createValidationErrorResponse(sourceSpec, providerId);
      if (validationError) {
        return { ok: false, error: { status: 400, body: validationError } };
      }
      const managedAssetIssues = validateManagedAssets(sourceSpec, libraryContext);
      if (managedAssetIssues.length > 0) {
        return {
          ok: false,
          error: {
            status: 400,
            body: {
              error: 'Unmanaged Generation Task asset',
              code: managedAssetIssues[0].code,
              field: managedAssetIssues[0].field,
              reason: managedAssetIssues[0].message,
              issues: managedAssetIssues,
            },
          },
        };
      }
    }

    if (providerId === 'codex' || providerId === 'chatgpt') {
      const transport = providerId === 'chatgpt' ? 'subscription_http' : 'codex_app_server';
      if (
        providerId === 'codex' &&
        request.execution?.providerOptions?.codex?.transport === 'subscription_http'
      ) {
        return {
          ok: false,
          error: {
            status: 400,
            body: {
              error: 'Select the ChatGPT provider for direct HTTP generation.',
              code: 'codex_transport_unavailable',
            },
          },
        };
      }
      const availability = readCodexTransportAvailability?.();
      if (availability && availability[transport] !== true) {
        return {
          ok: false,
          error: {
            status: 400,
            body: {
              error: `${providerId === 'chatgpt' ? 'ChatGPT Sign in' : 'Codex app-server'} is not ready. Open Studio Settings and complete its setup before generating.`,
              code: `${providerId}_transport_unavailable`,
              transport,
            },
          },
        };
      }
      try {
        execution.providerOptions =
          providerId === 'chatgpt'
            ? {
                chatgpt: resolveChatgptExecutionPolicy(execution, sourceSpec),
              }
            : { codex: resolveCodexExecutionPolicy(execution, sourceSpec, 'codex_app_server') };
      } catch (error) {
        return {
          ok: false,
          error: {
            status: 400,
            body: {
              error: error instanceof Error ? error.message : 'Invalid execution options.',
              code: `${providerId}_execution_unsupported`,
            },
          },
        };
      }
    }
    const gifIssues = collectDirectGifJobIssues({
      providerId,
      imageModel: execution.model,
      sourceSpec,
    });
    if (gifIssues.length > 0) {
      return {
        ok: false,
        error: {
          status: 400,
          body: { error: gifIssues[0]!.message, ...gifIssues[0], issues: gifIssues },
        },
      };
    }
    if (providerId === 'grok') {
      const grokIssues = collectGrokImagineJobIssues({
        sourceSpec,
        execution,
        availableModels: readGrokAvailableModels(),
      });
      if (grokIssues.length > 0) {
        return {
          ok: false,
          error: {
            status: 400,
            body: {
              error: grokIssues[0]!.message,
              code: grokIssues[0]!.code,
              field: grokIssues[0]!.field,
              reason: grokIssues[0]!.message,
              issues: grokIssues,
            },
          },
        };
      }
    }

    if (providerId === 'antigravity') {
      const availableAntigravityModels = readAntigravityAvailableModels();
      if (
        execution.model &&
        availableAntigravityModels.length > 0 &&
        !availableAntigravityModels.includes(execution.model)
      ) {
        return {
          ok: false,
          error: {
            status: 400,
            body: {
              error: `Antigravity model "${execution.model}" is unavailable. Available models: ${availableAntigravityModels.join(', ')}.`,
              code: 'antigravity_execution_unsupported',
            },
          },
        };
      }
      if (execution.reasoningEffort && !isAntigravityReasoningEffort(execution.reasoningEffort)) {
        return {
          ok: false,
          error: {
            status: 400,
            body: {
              error: `Antigravity reasoning effort must be one of: ${ANTIGRAVITY_REASONING_EFFORTS.join(', ')}.`,
              code: 'antigravity_execution_unsupported',
            },
          },
        };
      }
    }

    return {
      ok: true,
      prepared: {
        input: {
          id: jobId,
          workspaceId,
          kind: resolvePersistentJobIntakeKind(request.kind, sourceSpec),
          providerId,
          sourceSpec,
          prompt,
          execution,
          libraryContext,
        },
        finalPrompt,
      },
    };
  }
  async function dispatchJobs(jobs: Job[]) {
    // Runs record their jobs before a worker can settle them. A run, notification,
    // or log failure cannot strand already accepted members.
    try {
      await onJobsAccepted(jobs);
    } catch {
      console.warn('Accepted jobs were queued, but their workflow runs could not record them.');
    }
    for (const job of jobs) enqueueJob(job);
    for (const job of jobs) {
      try {
        publishEvent('job.created', job);
        logJobCreated(job.kind, job.id);
      } catch {
        console.warn(
          'An accepted job was queued, but its intake notification could not be delivered.',
        );
      }
    }
  }
  return {
    prepareJob,
    checkCreditSpend,
    dispatchJobs,
    /** The automatic tags of a job without its own filing, as `prepareJob` would set them. */
    automaticTagsFor(request: CreateJobRequest) {
      const spec = isRecord(request.sourceSpec) ? (request.sourceSpec as GenerationTaskSpec) : null;
      return automaticTags(
        { kind: request.kind, sourceSpec: spec },
        resolveWorkspaceId(request),
        (request.prompt || readSourceSpecPrompt(request.sourceSpec) || '').trim(),
      );
    },
    async createJob(request: CreateJobRequest): Promise<PersistentJobIntakeResult> {
      const prepared = await prepareJob(request);
      if (!prepared.ok) return prepared;
      const { input, finalPrompt } = prepared.prepared;
      const job = createJob(input);
      const queuedJob =
        finalPrompt === input.prompt ? job : (updateJobFinalPrompt(job.id, finalPrompt) ?? job);
      await dispatchJobs([queuedJob]);
      return { ok: true, status: 201, job: queuedJob };
    },
  };
}
