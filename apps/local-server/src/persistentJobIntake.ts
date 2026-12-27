import type { CatalogImage } from '../../../packages/shared/src/types';
import {
  withEditInput,
  providerImageInputs,
} from '../../../packages/shared/src/providerImageInputs';
import { errorServerText, serverText } from '../../../packages/shared/src/serverMessages';
import type {
  ChatgptUsageStatus,
  CreateJobRequest,
  EditableStudioSettings,
  GenerationTaskAssetRef,
  GenerationTaskSpec,
  Job,
  JobLibraryContext,
  CodexExecutionTransport,
} from '../../../packages/shared/src';
import { CODEX_HTTP_EXECUTION_DEFAULTS } from '../../../packages/shared/src/codexExecutionContract';
import {
  parseLibraryOrganization,
  type LibraryOrganization,
} from '../../../packages/shared/src/catalogCollections';
import {
  deriveBatchCollectionName,
  deriveLibraryTags,
} from '../../../packages/shared/src/autoLibraryOrganization';
import { collectDirectGifJobIssues } from '../../../packages/shared/src/openaiImageContract';
import {
  createDefaultEditableStudioSettings,
  type StudioLanguage,
} from '../../../packages/shared/src/studioSettings';
import { validateWorkflowSpec } from '../../../lib/recipeModules/taskSpec';
import {
  liveEditSource,
  validateGenerationTaskSpec,
} from '../../../packages/shared/src/generationContracts';
import {
  normalizeWorkspaceId,
  readWorkspaceIdFromSourceSpecMetadata,
  withWorkspaceMetadata,
} from '../../../packages/shared/src/workspaceContracts';
import type { publishEvent } from './events';
import { checkUnclaimedWorkflow, type instructionWorkflow } from './extensions/host/workflowIntake';
import type { readRunStep as readStep } from './db/jobs';
import { ownerOf, type RunApproval } from './extensions/host/workflowRuns';
import { validateManagedGenerationAssets } from './managedAssetPolicy';
import { resolveEffectiveJobExecutionOptions } from './providerExecutionPolicy';
import { resolveBootstrapProviderExecutionOptions } from './providers/providerExecutionDefaults';
import { isRecord } from '../../../packages/shared/src/types';
import type { ProviderIntakeError, ProviderIntakeServices } from './providers/adapter';
import { getProviderAdapter, listProviderAdapters } from './providers/registry';
import { isExtensionProviderId } from '../../../packages/shared/src/providers/registry';
import { randomWildcardSeed } from '../../../packages/shared/src/wildcards/rng';
import {
  applyWildcards,
  readJobWildcards,
  wildcardListsUsed,
  wildcardTagValues,
  type WildcardIndexReader,
} from './wildcards/applyWildcards';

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
    /** Inline images with the role of their task asset (masks and guides are stored lossless). */
    references: Array<
      NonNullable<CreateJobRequest['references']>[number] & {
        role?: GenerationTaskAssetRef['role'];
      }
    >,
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
  /** With a collection, a workspace with collection folders files the output under it. */
  readLibraryContext?: (workspaceId?: string, collection?: string | null) => JobLibraryContext;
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
  /**
   * Checks a spec whose recipe id belongs to a workflow extension (ADR 0019). Null when no
   * extension takes the id, so the built-in workflow checks apply.
   */
  checkExtensionWorkflow?: (
    spec: GenerationTaskSpec,
    workspaceId: string,
    model?: string | null,
  ) => Promise<{ issue: { code: string; message: string } | null; run?: RunApproval } | null>;
  readRunStep?: typeof readStep;
  getEditSource?: (id: string) => CatalogImage | null;
  runRetryGuard?: (job: Job) => Promise<(() => boolean) | undefined>;
  /** Records accepted jobs on their workflow runs before the worker sees them. */
  onJobsAccepted?: (jobs: Job[]) => Promise<void>;
  /** The user's wildcard lists; without it, tokens reach the provider as written. */
  wildcards?: WildcardIndexReader;
  instructionsFor?: (
    recipeId: string,
    spec: GenerationTaskSpec,
  ) => ReturnType<typeof instructionWorkflow>;
}

export type PersistentJobIntakeError = ProviderIntakeError;

export type PersistentJobIntakeResult =
  | { ok: true; status: 201; job: Job }
  | { ok: false; error: PersistentJobIntakeError };

export interface PreparedPersistentJob {
  input: Parameters<PersistentJobIntakeDependencies['createJob']>[0];
  finalPrompt: string;
  runIsCurrent?: () => boolean;
  stepConflict?: () => typeof STEP_CHANGED | typeof STEP_REVIEW | undefined;
}
const STEP_CHANGED = {
  code: 'workflow_step_changed',
  error: 'This step already has another request. Check its latest job in Jobs.',
  errorText: serverText('job.stepChanged'),
};
const STEP_REVIEW = {
  code: 'workflow_step_needs_review',
  error: 'Review this step in Jobs before sending it again.',
  errorText: serverText('job.stepReview'),
};
export const RUN_UNAVAILABLE = {
  code: 'workflow_unavailable',
  error: 'The workflow that owns this run is unavailable.',
  errorText: serverText('job.workflow'),
};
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
    errorText: serverText('job.spec'),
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
    metadata: { ...sourceSpec.metadata },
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
  /** The collection's name is written once, in the language of the moment. */
  language: StudioLanguage = 'en',
) {
  if (requests.length < 2) return requests;
  const collection = deriveBatchCollectionName(requests[0], now, language);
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
  readGrokAvailableModels,
  readAntigravityAvailableModels,
  readChatgptUsageStatus,
  isReferenceProcessingError,
  publishEvent,
  logJobCreated,
  enqueueJob,
  checkExtensionWorkflow = async () => null,
  readRunStep,
  getEditSource,
  runRetryGuard,
  onJobsAccepted = async () => {},
  wildcards,
  instructionsFor,
}: PersistentJobIntakeDependencies) {
  const liveModelReaders: Record<string, (() => string[]) | undefined> = {
    grok: readGrokAvailableModels,
    antigravity: readAntigravityAvailableModels,
  };
  const intakeServices: ProviderIntakeServices = {
    readEditableSettings,
    readCodexTransportAvailability,
    readChatgptUsageStatus,
    readLiveModels: (providerId) => liveModelReaders[providerId]?.(),
  };

  function missingSource(id: string | undefined, workspaceId: string | null | undefined) {
    if (!id || (typeof id === 'string' && liveEditSource(getEditSource?.(id) ?? null, workspaceId)))
      return undefined;
    return {
      code: 'workflow_source_unavailable',
      error: 'Restore the original in this workspace or choose another picture in Create.',
      errorText: serverText('job.editSource'),
    };
  }

  function stepConflict(jobs: ReturnType<typeof readStep>, retry?: Job) {
    const latest = jobs[0];
    // A later successful dispatch replaces an old review, never a sibling variant.
    const review = jobs.findIndex((job) => job.status === 'needs_review');
    if (
      review >= 0 &&
      !jobs
        .slice(0, review)
        .some(
          (job) =>
            job.status === 'completed' && (!job.batchId || job.batchId !== jobs[review].batchId),
        )
    )
      return STEP_REVIEW;
    if (retry && latest && (latest.batchId ?? latest.id) !== (retry.batchId ?? retry.id))
      return STEP_CHANGED;
    if (
      jobs.some(
        (job) =>
          (job.status === 'queued' || job.status === 'running') &&
          !(retry?.batchId && retry.batchId === job.batchId && retry.id !== job.id),
      )
    )
      return STEP_CHANGED;
    return undefined;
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
   * Free automatic tags (`autoTagGenerated`): workflow, task, styles, opted-in list picks and existing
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
    const picks = readJobWildcards(facts.sourceSpec);
    const wildcardValues =
      wildcards && picks
        ? wildcardTagValues(picks, wildcards.lookupFor?.() ?? wildcards.lookup)
        : [];
    return deriveLibraryTags(facts, { prompt, workspaceTags, wildcardValues });
  }

  /** Resolves the request's wildcard tokens; item `index` of a batch uses `seed + index`. */
  async function resolveWildcards(
    request: CreateJobRequest,
    seed: number,
    index: number,
    batch: { size?: number; preview?: boolean; proposals?: Map<string, unknown> } = {},
  ) {
    if (!wildcards) return { ok: true as const, request };
    const spec = isRecord(request.sourceSpec) ? request.sourceSpec : null;
    try {
      const owner =
        typeof spec?.recipeId === 'string'
          ? await instructionsFor?.(spec.recipeId, request.sourceSpec as GenerationTaskSpec)
          : null;
      const result = applyWildcards(request, {
        reader: wildcards,
        paths: owner?.paths,
        seed,
        index,
        batchSize: batch.size,
        preview: batch.preview,
      });
      if (!result.ok || !owner) return result;
      const source = structuredClone(result.request.sourceSpec) as GenerationTaskSpec;
      if (!result.wildcards && isRecord(source.metadata)) delete source.metadata.wildcards;
      await owner.rebuild(source, batch.proposals);
      return {
        ...result,
        request: { ...result.request, prompt: source.prompt, sourceSpec: source },
      };
    } catch (error) {
      return {
        ok: false as const,
        error: {
          status: 400 as const,
          body: {
            code: 'workflow_spec_invalid',
            error: error instanceof Error ? error.message : 'Invalid workflow instructions.',
          },
        },
      };
    }
  }

  /** Rereads pack and extension lists before a batch resolves its items. */
  async function refreshWildcards() {
    await wildcards?.refresh?.();
  }

  async function prepareJob(
    input: CreateJobRequest,
    options: {
      wildcardsResolved?: boolean;
      batchSize?: number;
      requestId?: string;
      preview?: boolean;
    } = {},
  ): Promise<PreparedResult> {
    let request = input;
    if (!options.wildcardsResolved) {
      await refreshWildcards();
      const resolved = await resolveWildcards(
        request,
        request.wildcards?.seed ?? randomWildcardSeed(),
        0,
      );
      if (!resolved.ok) return resolved;
      request = resolved.request;
    }
    const workspaceId = resolveWorkspaceId(request);
    const prompt = (request.prompt || readSourceSpecPrompt(request.sourceSpec) || '').trim();
    // A 3D model task reads its input image; its prompt may be empty (ADR 0023).
    if (!prompt && request.kind !== 'model_generate')
      return {
        ok: false,
        error: {
          status: 400,
          body: { error: 'Prompt is required', errorText: serverText('job.prompt') },
        },
      };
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
                errorText: errorServerText(error),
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
      sourceSpec = withEditInput(cloneValidatedSourceSpec(sourceSpec));
      // A restored draft, batch or direct caller cannot bring a prior owner's authority.
      delete sourceSpec.metadata.extensionRun;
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
    // Resolve the extension owner before references are persisted (ADR 0019).
    const extensionWorkflow = sourceSpec
      ? await checkExtensionWorkflow(sourceSpec, workspaceId, execution.model)
      : null;
    // Only Default and Styles can proceed without an enabled owner.
    const ownerIssue = (extensionWorkflow ?? checkUnclaimedWorkflow(sourceSpec?.recipeId))?.issue;
    if (ownerIssue) {
      return {
        ok: false,
        error: {
          status: 400,
          body: {
            error: ownerIssue.message,
            code: ownerIssue.code,
            field: 'sourceSpec',
          },
        },
      };
    }

    const item = sourceSpec?.recipeParams?.runItemId;
    const owner = extensionWorkflow?.run?.owner;
    const readStepJobs =
      owner && typeof item === 'string' && readRunStep ? () => readRunStep(owner, item) : undefined;
    const previous = readStepJobs?.() ?? [];
    const conflict = stepConflict(previous);
    if (conflict) return { ok: false, error: { status: 409, body: conflict } };
    if (extensionWorkflow?.run?.singleDispatch) {
      const params = sourceSpec?.recipeParams;
      if (
        options.batchSize !== 1 ||
        !params?.runItemId ||
        typeof params.dispatchId !== 'string' ||
        !params.dispatchId.startsWith('batch-') ||
        (!options.preview && options.requestId !== params.dispatchId)
      )
        return {
          ok: false,
          error: {
            status: 400,
            body: {
              code: 'workflow_single_dispatch',
              error: 'Send one run item and use its dispatch id as the batch request id.',
            },
          },
        };
    }
    const workflowIssue =
      sourceSpec && !extensionWorkflow ? validateWorkflowSpec(sourceSpec) : null;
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

    if (
      request.execution?.providerOptions?.extension !== undefined ||
      (request.expectedProviderApprovalId !== undefined && !isExtensionProviderId(providerId))
    )
      return {
        ok: false,
        error: {
          status: 400,
          body: {
            code: 'invalid_provider_policy',
            error: 'Provider policies are assigned by Studio.',
          },
        },
      };
    const providerBlocker = await resolveProviderExecutionBlocker(providerId);
    if (providerBlocker) {
      return {
        ok: false,
        error: { status: 400, body: providerBlocker as Record<string, unknown> },
      };
    }
    const adapter = getProviderAdapter(providerId);
    const intake = adapter?.intake;
    if (isExtensionProviderId(providerId) && !adapter)
      return {
        ok: false,
        error: {
          status: 409,
          body: {
            code: 'provider_unavailable',
            error: 'This extension provider is unavailable.',
            errorText: serverText('job.provider'),
          },
        },
      };
    if (
      sourceSpec?.task === 'model_generate' &&
      !adapter?.manifest.facts.features.includes('model_output')
    )
      return {
        ok: false,
        error: {
          status: 400,
          body: {
            code: 'provider_task_unsupported',
            error: 'This provider cannot make 3D models.',
            errorText: serverText('job.modelTask'),
          },
        },
      };
    // The getter hands each hook the task spec as it stands at that step (hydrated after references).
    const preparedInputHashes = new Map<string, string>();
    const intakeInput = {
      workspaceId,
      preparedInputHashes,
      request,
      execution,
      get sourceSpec() {
        return sourceSpec;
      },
      services: intakeServices,
    };
    const output = sourceSpec?.output;
    const requestedOptions = request.execution?.providerOptions as
      | Record<string, unknown>
      | undefined;
    for (const adapter of listProviderAdapters()) {
      const issue = adapter.intake?.foreignOptionsIssue;
      if (
        issue &&
        adapter.manifest.id !== providerId &&
        requestedOptions?.[adapter.manifest.id] !== undefined
      )
        return { ok: false, error: { status: 400, body: { ...issue } } };
    }
    const executionIssue = intake?.checkExecution?.(intakeInput);
    if (executionIssue) return { ok: false, error: executionIssue };
    if (
      output?.background === 'transparent' &&
      !(intake?.supportsTransparentOutput?.(execution) ?? false)
    ) {
      return {
        ok: false,
        error: {
          status: 400,
          body: {
            error: 'Native transparent output requires ChatGPT or Google Nano Banana 3.',
            errorText: serverText('job.transparent'),
            code: 'transparent_background_unavailable',
          },
        },
      };
    }
    // Before references are saved, so a stopped job leaves nothing behind.
    const spendBlock = await intake?.checkSpend?.({
      confirmed: request.confirmCreditSpend === true,
      services: intakeServices,
    });
    if (spendBlock) return { ok: false, error: spendBlock };

    let finalPrompt = prompt;
    const filing = sourceSpec?.metadata?.libraryOrganization as
      | LibraryOrganization
      | null
      | undefined;
    const libraryContext = readLibraryContext?.(workspaceId, filing?.collection) ?? {
      libraryId: 'legacy-default',
      rootPath: readLibraryDir(),
    };
    try {
      const libraryDir = libraryContext.rootPath;
      const referenceOptions = intake?.referenceOptions?.(execution);
      // Each inline image keeps the role of its task asset, so a mask is stored lossless.
      const references = (request.references || []).map((reference) => ({
        ...reference,
        role: sourceSpec?.assets.find((asset) => asset.dataUrl === reference.dataUrl)?.role,
      }));
      const processedReferences = referenceOptions
        ? await processReferences(prompt, references, libraryDir, referenceOptions)
        : await processReferences(prompt, references, libraryDir);
      // A 3D model provider reads its input image, not reference text in the prompt (ADR 0023).
      finalPrompt =
        request.kind === 'model_generate' ? prompt : processedReferences.augmentedPrompt;
      if (isExtensionProviderId(providerId)) {
        for (const ref of processedReferences.persistedRefs)
          if (isRecord(ref) && typeof ref.path === 'string' && typeof ref.sha256 === 'string')
            preparedInputHashes.set(ref.path, ref.sha256);
      }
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
              errorText: errorServerText(error),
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

    const providerOptions = intake?.resolveProviderOptions?.(intakeInput);
    if (providerOptions && !providerOptions.ok) return { ok: false, error: providerOptions.error };
    if (providerOptions) execution.providerOptions = providerOptions.providerOptions;
    const limits = providerImageInputs(providerId, execution.model);
    if (sourceSpec && limits && ['openai', 'replicate', 'fal', 'comfy'].includes(providerId)) {
      const images = sourceSpec.assets.filter((asset) => asset.role !== 'mask').length;
      const masks = sourceSpec.assets.length - images;
      if (images > limits.maxInputImages || masks > 1 || (masks && !images)) {
        const error = limits.maxInputImages
          ? `Use up to ${limits.maxInputImages} images and at most one mask with a base image.`
          : 'This model accepts text only. Remove the images or choose an edit model.';
        return {
          ok: false,
          error: {
            status: 400,
            body: { code: 'unsupported_image_inputs', field: 'sourceSpec.assets', error },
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
    const preparedIssue = intake?.checkPreparedExecution?.(intakeInput);
    if (preparedIssue) return { ok: false, error: preparedIssue };
    if (sourceSpec && extensionWorkflow?.run)
      sourceSpec.metadata.extensionRun = extensionWorkflow.run.owner;

    const runGuard = extensionWorkflow?.run?.isCurrent;
    // A new native edit supplies its pixels, even from All workspaces. Keep
    // the id for later reuse and retry. A reviewed extension guide is bound
    // to its original in the current workspace before the first send too.
    const original = sourceSpec?.assets[0];
    const sourceId = original?.sourceExtensionId ? original.sourceCatalogId : undefined;
    const checkStep = () => {
      const missing = missingSource(sourceId, workspaceId);
      if (missing || !readStepJobs) return missing;
      const jobs = readStepJobs();
      return (
        stepConflict(jobs) ??
        (jobs[0]?.id !== previous[0]?.id || jobs[0]?.attempt !== previous[0]?.attempt
          ? STEP_CHANGED
          : undefined)
      );
    };
    return {
      ok: true,
      prepared: {
        stepConflict: sourceId || readStepJobs ? checkStep : undefined,
        runIsCurrent: isExtensionProviderId(providerId)
          ? () => !!adapter?.envRuntime?.approvedKeysReady?.() && (!runGuard || runGuard())
          : runGuard,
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
    for (const job of jobs)
      wildcards?.recordUses?.(wildcardListsUsed(readJobWildcards(job.sourceSpec)));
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
  /** The provider's spend check, for retries that skip `prepareJob`. */
  async function checkSpend(providerId: string, confirmed: boolean) {
    return (
      (await getProviderAdapter(providerId)?.intake?.checkSpend?.({
        confirmed,
        services: intakeServices,
      })) ?? null
    );
  }
  return {
    prepareJob,
    refreshWildcards,
    resolveWildcards,
    checkSpend,
    retryConflict(jobs: Job[]) {
      for (const job of jobs) {
        const missing = missingSource(job.sourceSpec?.assets[0]?.sourceCatalogId, job.workspaceId);
        if (missing) return missing;
        const owner = ownerOf(job);
        const item = job.sourceSpec?.recipeParams?.runItemId;
        if (!owner || typeof item !== 'string') continue;
        const conflict = stepConflict(readRunStep?.(owner, item) ?? [], job);
        if (conflict) return conflict;
      }
      return undefined;
    },
    async prepareRetry(jobs: Job[]) {
      const bound: Job[] = [];
      for (const job of jobs) {
        const spec = job.sourceSpec;
        if (Object.hasOwn(spec?.metadata ?? {}, 'extensionRun')) bound.push(job);
        else if (spec?.recipeParams?.runId) return () => false;
        // A stored spec without a run replays independently of today's workflow catalog.
      }
      const guards = await Promise.all(
        bound.map((job) => runRetryGuard?.(job) ?? Promise.resolve(undefined)),
      );
      // A disable during another owner's lookup must win. Check all guards at the write.
      return () =>
        guards.every((guard) => guard?.() === true) &&
        jobs.every((job) => {
          const id = job.providerId ?? job.sourceSpec?.providerId;
          if (
            !isExtensionProviderId(id) ||
            job.finalization?.filePath ||
            job.finalization?.sourcePath
          )
            return true;
          return (
            getProviderAdapter(id)?.retry?.checkRetry?.({
              job,
              readLiveModels: intakeServices.readLiveModels ?? (() => undefined),
            }) === null
          );
        });
    },
    dispatchJobs,
    language: () => readEditableSettings().language,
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
      if (prepared.prepared.runIsCurrent?.() === false)
        return { ok: false, error: { status: 409, body: RUN_UNAVAILABLE } };
      const conflict = prepared.prepared.stepConflict?.();
      if (conflict) return { ok: false, error: { status: 409, body: conflict } };
      const job = createJob(input);
      const queuedJob =
        finalPrompt === input.prompt ? job : (updateJobFinalPrompt(job.id, finalPrompt) ?? job);
      await dispatchJobs([queuedJob]);
      return { ok: true, status: 201, job: queuedJob };
    },
  };
}
