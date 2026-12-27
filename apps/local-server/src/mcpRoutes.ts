import { usableRunImage } from '../../../packages/shared/src/workflowRunReferences';
import { workflowOperation } from './mcpWorkflowRun';
import { readImageOutputCost } from '../../../packages/shared/src/types';
import { readNeonCatalog } from './providers/neon/catalog';
import {
  neonCost,
  neonPixelSize,
  selectedNeonModel,
} from '../../../packages/shared/src/providers/neon';
import {
  providerImageInputs,
  withEditInput,
} from '../../../packages/shared/src/providerImageInputs';
import { createHash } from 'node:crypto';
import { Hono } from 'hono';
import type { ComfyStartEnv } from './comfyStatusRoutes';
import { bodyLimit } from 'hono/body-limit';
import { HTTPException } from 'hono/http-exception';
import { RECIPE_DISCOVERY_CATALOG, searchRecipeCatalog } from '../../../lib/recipeCatalog';
import { getRecipeOutputFidelity, isRecipeUiOnly } from '../../../lib/recipeModules/registry';
import {
  buildFiledSourceSpec,
  filedBatchItems,
  type FiledSourceSpec,
} from '../../../lib/filedBatchItems';
import {
  CODEX_HTTP_IMAGE_MODELS,
  isCodexHttpImageModel,
  resolveGenerationExecutionOverride,
} from '../../../packages/shared/src/codexExecutionContract';
import {
  GOOGLE_NANO_BANANA_3_MODEL,
  GOOGLE_EXTENDED_IMAGE_RATIOS,
  GOOGLE_IMAGE_MODELS,
  describeGoogleImageModelCapabilities,
  isGoogleImageModel,
  listGoogleImageModelCapabilities,
} from '../../../packages/shared/src/googleImageContract';
import type {
  ChatgptUsageDetail,
  ProviderUsageStatus,
} from '../../../packages/shared/src/providerUsage';
import {
  BUILT_IN_PROVIDER_MANIFESTS,
  workflowProvidersFor,
  getProviderManifest,
  isExtensionProviderId,
} from '../../../packages/shared/src/providers/registry';
import { providerMeetsRequirements } from '../../../packages/shared/src/providers/manifest';
import {
  checkComfyControlValues,
  customProviderHost,
} from '../../../packages/shared/src/customProviders';
import { getCustomProviderRecord } from './providers/custom/customProviderStore';
import {
  withComfyServerState,
  type GenerationProviderCapabilitiesResponse,
  type GenerationProviderRuntimePreflightResponse,
} from '../../../packages/shared/src/providerCapabilities';
import type { ComfyServerState } from '../../../packages/shared/src/comfyServer';
import { buildGenerationBackgroundInstruction } from '../../../packages/shared/src/generationContracts';
import {
  createDefaultOnboardingProgress,
  deriveOnboardingStepStates,
  isComfyConnected,
  isOnboardingProviderReady,
  ONBOARDING_SETUP_STEP_IDS,
  type OnboardingProbe,
} from '../../../packages/shared/src/onboardingContracts';
import {
  studioMcpTools,
  catalogFileTools,
  STUDIO_MCP_ACCESS_LABELS,
  STUDIO_REFERENCE_IMPORT_MAX_BASE64_CHARS,
  canCallStudioMcpTool,
  hasStudioMcpAccess,
  type StudioGenerationInput,
  type StudioMcpToolAccess,
  type StudioMcpToolName,
  type StudioReferenceImportInput,
  type StudioReferenceFileImportInput,
  type StudioReferenceImportResult,
} from '../../../packages/shared/src/studioMcp';
import {
  parseLibraryOrganization,
  parseCatalogSmartRule,
  validateCatalogCollectionName,
  refuseCatalogCollectionIdAsName,
  type CatalogCollection,
  type CatalogOrganizeSuggestion,
  type LibraryOrganization,
} from '../../../packages/shared/src/catalogCollections';
import { normalizeImageHashtag, type CatalogTag } from '../../../packages/shared/src/catalogTags';
import type {
  ExternalOutputSourcesResponse,
  ImportExternalOutputSourceResult,
} from '../../../packages/shared/src/outputSources';
import { roundCredits } from '../../../packages/shared/src/chatgptUsage';
import { showcaseText, type UpdateShowcase } from '../../../packages/shared/src/updateShowcase';
import type { EditableStudioSettings } from '../../../packages/shared/src/studioSettings';
import { workflowCategoryId } from '../../../packages/shared/src/workflowCatalog';
import type {
  WorkflowBuildInput,
  WorkflowSpecContribution,
} from '../../../packages/shared/src/extensionApi/api';
import {
  applyWorkflowContribution,
  checkWorkflowContribution,
  checkWorkflowParams,
  workflowOutputBackground,
  workflowReferences,
} from '../../../packages/shared/src/extensionApi/workflows';
import { workflowRouteIds } from '../../../packages/shared/src/extensionApi/manifest';
import type { ExtensionHost, ExtensionWorkflowListing } from './extensions/host/extensionHost';
import { ExtensionHostError } from './extensions/host/supervisor';
import { subscriptionProviderIdForGeneration } from '../../../packages/shared/src/subscriptionAuth';
import type {
  JobBatchDetail,
  JobBatchSummary,
  RetryJobBatchResponse,
} from '../../../packages/shared/src/jobBatches';
import {
  JOB_NOTICE_EVENT_TYPES,
  type CatalogImage,
  type CatalogUnorganizedCount,
  type JobDetailResponse,
  type JobExecutionOptions,
  type JobListPage,
  type JobSummary,
  type JobsSummary,
} from '../../../packages/shared/src/types';
import {
  normalizeWorkspaceStyleScope,
  type StudioWorkspace,
  type WorkspaceStyleRef,
} from '../../../packages/shared/src/workspaceContracts';
import { requestRankContext } from '../../../packages/shared/src/wildcards/rank';
import { randomWildcardSeed } from '../../../packages/shared/src/wildcards/rng';
import { parsePrompt } from '../../../packages/shared/src/wildcards/syntax';
import { HELPER_HINT_COUNT } from '../../../packages/shared/src/helpers/limits';
import type { HelperMatchSummary } from '../../../packages/shared/src/helpers/types';
import type { Attachment } from '../../../types';
import { compileMcpStyles, findStyles, loadInstalledStylePacks } from './mcpStyles';
import { jobImageMetadata } from './providers/jobImageMetadata';
import { instructionTexts, STYLE_TEXT } from '../../../packages/shared/src/wildcards/fields';
import { needsResolution } from './wildcards/applyWildcards';
import { ReferenceImportConflictError, readAllowedReference } from './referenceImport';
import type { StoreAgentDoor } from './store/agent';
import { StoreError, STORE_ERROR_STATUS } from './store/errors';

type HttpCall = (path: string, payload?: unknown) => Promise<Response>;

/** Each studio_status read gets this long; together they stay well inside the MCP 30 s limit. */
const STATUS_READ_TIMEOUT_MS = 8_000;

/** Resolves null when a read takes longer than `STATUS_READ_TIMEOUT_MS`. */
async function withinReadLimit<T>(read: Promise<T | null>): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), STATUS_READ_TIMEOUT_MS);
  });
  const value = await Promise.race([read, timedOut]);
  clearTimeout(timer);
  return value;
}
// lib/recipeModules/styles.ts trusts these recipeParams as an already compiled style plan.
const COMPILED_STYLE_FIELDS = [
  'compilerVersion',
  'styleRequestHash',
  'effectivePrompt',
  'describedStyle',
  'selectedStyles',
  'selectedStyleDraft',
];

/** The catalog image with this id, or null. Ids such as `workspaces` reach other catalog routes. */
async function getCatalogImage(get: HttpCall, imageId: string) {
  const response = await get(`/api/catalog/${imageId}`);
  const image = response.ok ? ((await response.json()) as CatalogImage) : null;
  return image?.id === imageId ? image : null;
}

function namedWorkspace(workspaces: StudioWorkspace[], name: string, replayId?: string) {
  const key = name.toLowerCase();
  const existing = workspaces.find((entry) => entry.name.trim().toLowerCase() === key);
  const byId = new Map(workspaces.map((entry) => [entry.id, entry]));
  // Renaming a workspace keeps its id. Only a replay of its accepted batch can use
  // that id for the old name. A fresh request needs a different, deterministic id.
  for (let index = 0; ; index++) {
    const source = index ? `${key}\0${index}` : key;
    const id = `ws-${createHash('sha256').update(source).digest('hex').slice(0, 12)}`;
    const owner = byId.get(id);
    if (!owner) return { existing, id: existing?.id ?? id };
    if (owner.id === replayId || owner === existing) return { existing: owner, id };
  }
}

type WorkflowDoor = Pick<
  ExtensionHost,
  'listWorkflows' | 'findWorkflow' | 'workflowSchema' | 'buildWorkflowSpec'
> &
  Partial<Pick<ExtensionHost, 'workflowLabel' | 'runs'>>;

// Resolve once per request, with the same preference as ExtensionHost.findWorkflow. A disabled
// installation still owns its entry. Neither it nor a view alias may invoke a legacy definition.
async function mcpRecipeCatalog(host: WorkflowDoor | undefined) {
  const owners = new Map<string, ExtensionWorkflowListing>();
  for (const listing of (await host?.listWorkflows()) ?? []) {
    const id = listing.workflow.recipeId;
    const current = owners.get(id);
    if (!current || (listing.enabled && !current.enabled)) owners.set(id, listing);
  }
  const reserved = new Set(
    [...owners.values()].flatMap(({ workflow }) => workflowRouteIds(workflow)),
  );
  const builtIns = RECIPE_DISCOVERY_CATALOG.filter(
    ({ id, targetRecipeId }) => !reserved.has(id) && !reserved.has(targetRecipeId),
  );
  return { owners, builtIns };
}

function missingWorkflowMessage(workflows: WorkflowDoor | undefined, recipeId: string) {
  const label = workflows?.workflowLabel?.(recipeId);
  return label
    ? `Workflow "${label.title.en}" (${recipeId}) is not installed; it comes from the extension "${label.extensionTitle}". Ask the user to get it in Settings > Extensions if a source publishes it. Check studio_recipes for installed alternatives and studio_available_extensions for the download size. Only the user installs code.`
    : `Workflow "${recipeId}" is not available: no installed extension declares it. Use studio_recipes for the workflows that are available; the user can look for an extension in Settings > Extensions.`;
}

/**
 * The `workflow` note of studio_image: present only when the image's workflow is an extension's
 * and load recipe could not restore everything (not installed, turned off, or another params
 * version). It names the workflow and what the user can do.
 */
async function imageWorkflowNote(
  workflows: WorkflowDoor | undefined,
  recipe:
    | {
        recipeId?: string | null;
        workflow?: { extensionId?: string; paramsVersion?: number } | null;
      }
    | null
    | undefined,
) {
  const recipeId = recipe?.recipeId;
  if (!recipeId || !workflows) return null;
  const listing = await workflows.findWorkflow(recipeId);
  if (!listing) {
    if (RECIPE_DISCOVERY_CATALOG.some((entry) => entry.id === recipeId)) return null;
    const label = workflows.workflowLabel?.(recipeId);
    return {
      recipeId,
      title: label?.title.en ?? null,
      extensionId: recipe.workflow?.extensionId ?? label?.extensionId ?? null,
      state: 'not_installed',
      hint: missingWorkflowMessage(workflows, recipeId),
    };
  }
  const title = listing.workflow.labels.en.title;
  if (!listing.enabled)
    return {
      recipeId,
      title,
      extensionId: listing.extensionId,
      state: 'off',
      hint: `Workflow "${title}" is turned off. Ask the user to enable ${listing.extensionTitle} in Settings > Extensions. Agents cannot enable extensions. Until then its settings do not apply.`,
    };
  const saved = recipe.workflow?.paramsVersion ?? 1;
  const current = listing.workflow.paramsVersion;
  if (saved === current) return null;
  return {
    recipeId,
    title,
    extensionId: listing.extensionId,
    state: saved < current ? 'older_settings' : 'newer_settings',
    paramsVersion: { saved, current },
    hint:
      saved < current
        ? `This image was made with an older version of "${title}". Check the controls against studio_recipes {id} before you reuse them.`
        : `This image was made with a newer version of "${title}". Controls that do not fit its current schema must be left out.`,
  };
}

/**
 * Checks the params against the workflow's schema, runs its `buildSpec` in the extension's process
 * and checks the answer (ADR 0019). Errors carry the code agents act on.
 */
async function buildExtensionContribution(
  workflows: WorkflowDoor,
  listing: ExtensionWorkflowListing,
  input: StudioGenerationInput,
  attachments: Attachment[],
): Promise<
  | { params: Record<string, unknown>; value: WorkflowSpecContribution }
  | { error: string; code: string }
> {
  const { workflow, extensionTitle } = listing;
  const schema = await workflows.workflowSchema(listing);
  if (!schema)
    return {
      error: `${extensionTitle} has no readable parameter schema for ${workflow.recipeId}.`,
      code: 'workflow_unavailable',
    };
  const params = checkWorkflowParams(schema.schema, input.recipeParams ?? {});
  if (!params.ok) return { error: params.message, code: 'workflow_params_invalid' };
  const buildInput: WorkflowBuildInput = {
    recipeId: workflow.recipeId,
    task: input.task ?? null,
    prompt: input.prompt,
    negativePrompt: input.negativePrompt ?? null,
    outputBackground:
      input.outputBackground ?? workflowOutputBackground(workflow, 'auto', params.value),
    params: params.value,
    references: workflowReferences(workflow, attachments),
  };
  let answer: unknown;
  try {
    answer = await workflows.buildWorkflowSpec(workflow.recipeId, buildInput);
  } catch (error) {
    const known = error instanceof ExtensionHostError ? error : null;
    return {
      error: `${extensionTitle} could not build the spec: ${error instanceof Error ? error.message : String(error)}`,
      // A workflow's own error code reaches the agent; a crash or timeout keeps the host's code.
      code:
        known?.reason ??
        (known && known.code !== 'tool_failed' ? known.code : 'workflow_spec_invalid'),
    };
  }
  const checked = checkWorkflowContribution(workflow, buildInput, answer);
  if (!checked.ok)
    return {
      error: `${extensionTitle} answered a spec Studio refuses: ${checked.message}`,
      code: 'workflow_spec_invalid',
    };
  // The proposal chooses a task. Intake builds the final text from the original inputs.
  return {
    params: params.value,
    value: workflow.instructionFields
      ? { ...checked.value, prompt: buildInput.prompt, negativePrompt: buildInput.negativePrompt }
      : checked.value,
  };
}

/**
 * Checks a studio_generate input and returns its batch items, or the 400 body. Without `create`
 * (a plan), a workspace that does not exist yet is reported, not created.
 */
async function buildGenerationRequest(
  input: StudioGenerationInput & { expectedProviderApprovalId?: string },
  requestId: string,
  {
    get,
    post,
    settings,
    create,
    workflows,
    explicit,
    runOwner,
  }: {
    get: HttpCall;
    post: HttpCall;
    settings: EditableStudioSettings;
    create: boolean;
    workflows?: WorkflowDoor;
    explicit: unknown;
    runOwner?: string;
  },
): Promise<
  | {
      error: string;
      code?: string;
      imageId?: string;
      issues?: unknown[];
      jobs?: number;
      combinations?: number;
    }
  | {
      items: Record<string, unknown>[];
      outputBackground?: StudioGenerationInput['outputBackground'];
      usesWildcards: boolean;
      workspace: { id: string; name: string; willCreate: boolean };
      libraryOrganization: LibraryOrganization | null;
      styles?: object;
    }
> {
  if (!input.workspaceId === !input.workspaceName)
    return {
      error:
        'Set workspaceId (an existing workspace) or workspaceName (find or create by name), not both.',
    };
  // providerOptions is the generic form of googleOptions and antigravityOptions.
  for (const [key, options] of Object.entries(input.providerOptions ?? {}))
    if (options !== undefined && key !== input.providerId)
      return { error: `providerOptions.${key} requires providerId ${key}.` };
  if (
    (input.providerOptions?.google && input.googleOptions) ||
    (input.providerOptions?.antigravity && input.antigravityOptions)
  )
    return {
      error: 'Pass providerOptions or googleOptions/antigravityOptions for a provider, not both.',
    };
  input = {
    ...input,
    googleOptions: input.googleOptions ?? input.providerOptions?.google,
    antigravityOptions: input.antigravityOptions ?? input.providerOptions?.antigravity,
  };
  const catalog = input.recipeId ? await mcpRecipeCatalog(workflows) : null;
  const workflow = input.recipeId ? catalog?.owners.get(input.recipeId) : undefined;
  const recipe = catalog?.builtIns.find((entry) => entry.id === input.recipeId);
  if (input.recipeId && !recipe && !workflow)
    return {
      error: missingWorkflowMessage(workflows, input.recipeId),
      code: 'workflow_unavailable',
    };
  if (workflow && !workflow.enabled)
    return {
      error: `Workflow "${workflow.workflow.labels.en.title}" (${workflow.extensionTitle}) ${workflow.reason ?? 'is turned off'}. Ask the user to enable it in Settings > Extensions. Agents cannot enable extensions.`,
      code: 'workflow_unavailable',
    };
  if (workflow && input.referenceIds.length > (workflow.workflow.references?.max ?? 0))
    return {
      error: `${workflow.workflow.labels.en.title} takes at most ${workflow.workflow.references?.max ?? 0} referenceIds.`,
    };
  // Built-in workflows check their provider when Studio builds the spec.
  const workflowProviderId = input.providerId ?? settings.defaultProviderId;
  const workflowProvider = getProviderManifest(workflowProviderId);
  const custom = getCustomProviderRecord(workflowProviderId)?.descriptor;
  if (custom && input.referenceIds.length > custom.capabilities.maxInputImages)
    return {
      error: `This provider accepts at most ${custom.capabilities.maxInputImages} images in referenceIds. Choose fewer images or another provider.`,
    };
  const maskedApi =
    ['openai', 'replicate', 'fal'].includes(workflowProviderId) || custom?.kind === 'openai-images';
  const modelTask = (input.task ?? workflow?.workflow.tasks.default) === 'model_generate';
  const modelWorkflow = modelTask && workflow?.workflow.tasks.supported.includes('model_generate');
  const extension = workflowProvider?.origin === 'extension' ? workflowProvider : null;
  if (!extension && input.expectedProviderApprovalId !== undefined)
    return { error: 'Provider approval applies only to the planned extension provider.' };
  if (isExtensionProviderId(workflowProviderId)) {
    if (!extension?.approvalId)
      return { error: 'This extension provider is unavailable. Check studio_providers.' };
    if (create && input.expectedProviderApprovalId !== extension.approvalId)
      return {
        code: 'provider_approval_changed',
        error: 'Run studio_plan_generation and review the current provider before submitting.',
      };
    const controls = extension.facts.controls;
    if (
      (input.model && input.model !== 'default') ||
      input.outputFormat ||
      input.maskReferenceId ||
      (input.negativePrompt && !controls.includes('negative')) ||
      (Object.hasOwn(explicit ?? {}, 'aspectRatio') && !controls.includes('ratio')) ||
      (Object.hasOwn(explicit ?? {}, 'imageSize') && !controls.includes('size')) ||
      (input.recipeId && input.recipeId !== 'default' && !modelWorkflow) ||
      input.styles
    )
      return {
        error:
          'Unsupported extension provider controls. Check studio_providers and studio_recipes.',
      };
  }
  if (
    workflow?.workflow.requires &&
    !(workflowProvider && providerMeetsRequirements(workflowProvider, workflow.workflow.requires))
  )
    return {
      error: `${workflow.workflow.labels.en.title} does not run on ${workflowProviderId}. Use a provider from supportedProviders in studio_recipes {id}.`,
      code: 'unsupported_recipe_provider',
    };
  if (runOwner && (!workflow?.workflow.runs?.agent || workflow.extensionId !== runOwner))
    return { error: 'Workflow changed. Plan again.' };
  if (
    !runOwner &&
    (workflow?.workflow.mcp === 'ui-only' || (recipe && isRecipeUiOnly(recipe.targetRecipeId)))
  )
    return {
      error: workflow?.workflow.runs?.agent
        ? 'Use studio_plan_run with workspaceId and recipeId to find saved runs. See studio_guide topic workflows-and-recipes before starting a new one.'
        : 'Open this workflow in Create. It does not support studio_plan_generation or studio_generate.',
    };
  if (COMPILED_STYLE_FIELDS.some((key) => Object.hasOwn(input.recipeParams ?? {}, key)))
    return { error: 'Pass styles instead of compiled style fields.' };
  if (input.styles && (workflow || (recipe && recipe.targetRecipeId !== 'styles')))
    return { error: 'styles uses the styles workflow. Leave recipeId out.' };
  // Same scope as the Studio toolbar; MCP never falls back silently to another image model.
  let execution: Partial<JobExecutionOptions> | undefined;
  if (input.model && input.providerId === 'chatgpt') {
    if (!isCodexHttpImageModel(input.model))
      return {
        error: `Unknown ChatGPT image model. Use one of: ${CODEX_HTTP_IMAGE_MODELS.map((option) => option.id).join(', ')}.`,
      };
    execution = resolveGenerationExecutionOverride('chatgpt', { codexImageModel: input.model });
  } else if (input.model && input.providerId === 'codex') {
    execution = resolveGenerationExecutionOverride('codex', { executionModel: input.model });
  } else if (input.providerId === 'google') {
    if (input.model && !isGoogleImageModel(input.model))
      return {
        error: `Unknown Google image model. Use one of: ${GOOGLE_IMAGE_MODELS.join(', ')}.`,
      };
    const model = input.model ?? settings.providerDefaults.google?.model;
    if ((input.googleOptions || input.maskReferenceId) && model !== GOOGLE_NANO_BANANA_3_MODEL)
      return { error: 'Native Google options and masks require model gemini-nano-banana-3.' };
    execution = resolveGenerationExecutionOverride('google', {
      googleImageModel: input.model,
      googleImageOptions: input.googleOptions,
    });
  } else if (input.providerId === 'antigravity') {
    execution = resolveGenerationExecutionOverride('antigravity', {
      antigravityModel: input.model,
      antigravityReasoningEffort: input.antigravityOptions?.reasoningEffort,
    });
  } else if (input.providerId === 'neon') {
    const { catalog } = await readNeonCatalog();
    const model = input.model
      ? catalog.images.find((m) => m.id === input.model)
      : selectedNeonModel(catalog.images, settings.providerDefaults.neon?.model);
    if (model && !model.locked) {
      const needsInput = input.task === 'image_edit' || input.referenceIds.length > 0;
      const requires = {
        ...workflow?.workflow.requires,
        minInputImages: Math.max(
          workflow?.workflow.requires?.minInputImages ?? 0,
          input.referenceIds.length,
          needsInput ? 1 : 0,
        ),
      };
      if (workflowProvider && !providerMeetsRequirements(workflowProvider, requires, model.id)) {
        const choices = catalog.images
          .filter((m) => !m.locked && providerMeetsRequirements(workflowProvider, requires, m.id))
          .map((m) => m.id);
        return {
          error: `${model.label} cannot run this workflow${needsInput ? ' with image input' : ''}. ${choices.length ? 'Choose ' + choices.join(', ') + '.' : 'No enabled model meets the requirements.'}`,
          code: 'unsupported_recipe_provider',
        };
      }
    }
    if (model?.locked)
      return { error: 'This Neon model is locked. Check studio_providers for the cause.' };
    if (
      !model ||
      !model.sizes.includes(input.imageSize) ||
      !model.ratios.includes(input.aspectRatio) ||
      input.referenceIds.length > model.maxInputImages
    )
      return {
        error:
          'Choose a supported Neon model, size, ratio and reference count from studio_providers.',
      };
    execution = { model: model.id };
  } else if (input.model && custom) {
    // A custom provider offers only the models its descriptor declares.
    const { models } = custom;
    if (!models.includes(input.model))
      return { error: `This custom provider offers: ${models.join(', ')}.` };
    execution = { model: input.model };
  } else if (input.model && !extension) {
    return { error: 'This provider uses its Settings default model.' };
  }
  if (input.providerId !== 'antigravity' && input.antigravityOptions)
    return { error: 'Antigravity options require providerId antigravity.' };
  if (input.workflowControls) {
    const record = getCustomProviderRecord(input.providerId);
    if (record?.descriptor.kind !== 'comfy-workflow')
      return {
        error:
          'workflowControls need a custom ComfyUI workflow provider; studio_providers lists its workflowControls.',
      };
    const checked = checkComfyControlValues(record.descriptor.controls, input.workflowControls);
    if (!checked.ok) return { error: checked.message };
    execution = {
      ...execution,
      providerOptions: { ...execution?.providerOptions, workflowControls: checked.values },
    };
  }
  if (
    input.outputFormat === 'jpeg' &&
    (input.providerId !== 'google' ||
      (input.model ?? settings.providerDefaults.google?.model) !== GOOGLE_NANO_BANANA_3_MODEL)
  )
    return { error: 'outputFormat jpeg requires providerId google with gemini-nano-banana-3.' };
  if (
    input.outputFormat === 'jpeg' &&
    (input.outputBackground === 'transparent' ||
      Boolean(input.maskReferenceId) ||
      (workflow?.workflow.output?.fidelity ?? getRecipeOutputFidelity(recipe?.targetRecipeId)) ===
        'registered')
  )
    return {
      error:
        'JPEG output cannot be combined with transparent backgrounds, hard masks, or visual-perception maps.',
    };
  if (
    input.outputFormat === 'png' &&
    input.providerId !== 'google' &&
    input.providerId !== 'antigravity'
  )
    return { error: 'Explicit outputFormat png is supported on google and antigravity providers.' };
  if (
    input.providerId !== 'google' &&
    (input.googleOptions ||
      (input.maskReferenceId && !maskedApi) ||
      (!extension && input.providerId !== 'neon' && input.imageSize === '8K') ||
      (input.providerId !== 'neon' &&
        (GOOGLE_EXTENDED_IMAGE_RATIOS as readonly string[]).includes(input.aspectRatio)))
  )
    return { error: 'These image options require a supported Google image model.' };
  if (
    input.maskReferenceId &&
    (input.task !== 'image_edit' ||
      (maskedApi ? !input.referenceIds.length : input.referenceIds.length !== 1) ||
      input.referenceIds.includes(input.maskReferenceId) ||
      input.recipeId ||
      input.styles)
  )
    return {
      error:
        'Use image_edit, a base image first, a separate mask and no workflow or styles. Google requires exactly one base image.',
    };
  if (
    input.googleOptions?.operation === 'upscale' &&
    (input.task !== 'image_edit' ||
      (input.referenceIds.length === 0 && !input.googleOptions.previousInteractionId) ||
      input.maskReferenceId ||
      input.recipeId ||
      input.styles ||
      input.googleOptions.thinkingLevel ||
      !['2K', '4K', '8K'].includes(input.imageSize))
  )
    return {
      error:
        'Direct upscaling requires one or more source images, task image_edit, 2K/4K/8K and no mask, styles, workflow or thinking level.',
    };
  if (
    input.googleOptions?.previousInteractionId &&
    (input.maskReferenceId ||
      input.googleOptions.operation === 'svg_layering' ||
      (input.googleOptions.operation === 'upscale' && input.referenceIds.length > 0))
  )
    return {
      error:
        'Previous Google interactions cannot be combined with a mask, SVG layering or explicit upscaling sources.',
    };
  if (recipe?.targetRecipeId === 'camera' && input.referenceIds.length > 0)
    return {
      error: 'Camera View composes a subject from the prompt and takes no images.',
    };
  // A 3D model comes from one picture; its prompt is optional (ADR 0023).
  if (modelTask) {
    if (
      input.referenceIds.length !== 1 ||
      input.maskReferenceId ||
      (input.recipeId && !modelWorkflow) ||
      input.styles ||
      input.count > 1
    )
      return {
        error:
          'model_generate takes exactly one referenceId, count 1, no mask or styles, and only a compatible 3D workflow.',
      };
    if (!workflowProvider?.facts.features.includes('model_output'))
      return {
        code: 'provider_task_unsupported',
        error: 'This provider cannot make 3D models. studio_providers lists model_output.',
      };
  } else if (!input.prompt.trim()) return { error: 'prompt is required.' };
  // Normalized before hashing, so #Cover and cover give the same batch.
  let libraryOrganization: LibraryOrganization | null;
  try {
    libraryOrganization = parseLibraryOrganization({
      tags: input.tags,
      collection: input.collection,
    });
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'Invalid library organization' };
  }
  const attachments: Attachment[] = [];
  const sourceWorkspaces = new Set<string>();
  for (const imageId of input.referenceIds) {
    const image = await getCatalogImage(get, imageId);
    if (!image) return { error: 'Catalog reference not found', imageId };
    if (image.isDeleted || image.sourceExists === false)
      return { error: 'Catalog reference is unavailable', imageId };
    if (runOwner && !usableRunImage(image, input.workspaceId!, input.providerId))
      return { error: 'Choose an available PNG, JPEG or WebP in the run workspace.', imageId };
    if (extension) sourceWorkspaces.add(image.workspaceId || 'default');
    attachments.push({
      id: image.id,
      name: image.id,
      dataUrl: '',
      localPath: image.filePath,
      ...(extension && { catalogImageId: image.id }),
      strength: 1,
    });
  }
  let maskImage: CatalogImage | null = null;
  if (input.maskReferenceId) {
    maskImage = await getCatalogImage(get, input.maskReferenceId);
    if (
      !maskImage ||
      maskImage.isDeleted ||
      maskImage.sourceExists === false ||
      maskImage.mimeType !== 'image/png'
    )
      return {
        error: 'Mask reference must be an available PNG catalog image.',
        imageId: input.maskReferenceId,
      };
  }
  let recipeId = recipe?.targetRecipeId ?? null;
  let recipeParams = recipe
    ? { ...recipe.defaultParams, ...input.recipeParams }
    : input.recipeParams;
  let negativePrompt = input.negativePrompt;
  let styles: object | undefined;
  if (input.styles) {
    const styled = await compileMcpStyles(get, {
      styles: input.styles,
      prompt: input.prompt,
      negativePrompt,
      references: attachments,
      styleMode: input.styleMode,
      styleTargets: input.styleTargets,
      settings,
    });
    if ('error' in styled) return styled;
    recipeId = 'styles';
    recipeParams = { ...input.recipeParams, ...styled.recipeParams };
    negativePrompt = styled.negativePrompt ?? negativePrompt;
    styles = styled.styles;
  }
  // A workflow extension proposes its part of the spec; Studio checks it and builds the rest.
  let contribution: { params: Record<string, unknown>; value: WorkflowSpecContribution } | null =
    null;
  if (workflow && workflows) {
    const built = await buildExtensionContribution(workflows, workflow, input, attachments);
    if ('error' in built) return built;
    if (modelTask !== (built.value.task === 'model_generate'))
      return { error: 'The workflow changed the requested model output.' };
    contribution = built;
  }
  let sourceSpec: FiledSourceSpec;
  try {
    sourceSpec = buildFiledSourceSpec({
      requestId,
      providerId: input.providerId,
      task: contribution?.value.task ?? input.task,
      config: {
        prompt: contribution?.value.prompt ?? input.prompt,
        negativePrompt,
        recipeId,
        recipeParams,
        attachments,
        aspectRatio: input.aspectRatio,
        imageSize:
          extension && !Object.hasOwn(explicit ?? {}, 'imageSize')
            ? extension.facts.imageSizes[0]
            : input.imageSize,
        ...(input.outputBackground === 'transparent' && {
          outputBackground: 'transparent' as const,
        }),
        ...(input.outputFormat === 'gif'
          ? { outputMimeType: 'image/gif' as const }
          : input.outputFormat === 'jpeg'
            ? { outputMimeType: 'image/jpeg' as const }
            : input.outputFormat === 'png' ||
                (workflow?.workflow.output?.fidelity ?? getRecipeOutputFidelity(recipeId)) ===
                  'registered'
              ? { outputMimeType: 'image/png' as const }
              : {}),
      },
      libraryOrganization,
    });
    if (workflow && contribution)
      applyWorkflowContribution(
        sourceSpec,
        workflow.workflow,
        contribution.params,
        contribution.value,
        input.outputBackground,
      );
    if (
      workflow?.workflow.reviewedEdit &&
      sourceSpec.task === 'image_edit' &&
      sourceSpec.output.mimeType !== 'image/png'
    )
      return { error: 'This workflow needs PNG edit output.' };
    if (sourceSpec.output.background === 'transparent' && input.outputFormat === 'jpeg')
      return { error: 'A transparent workflow background needs PNG output.' };
    if (input.outputBackground) {
      sourceSpec.output.background = input.outputBackground;
      if (sourceSpec.quality)
        sourceSpec.quality.constraints[0] = buildGenerationBackgroundInstruction(
          input.outputBackground,
          attachments.length > 0,
        );
    }
    sourceSpec = withEditInput(
      sourceSpec,
      workflowProvider?.facts.editInput || input.providerId === 'google' || maskedApi,
    );
    if (maskImage) {
      sourceSpec.assets.push({
        role: 'mask',
        name: maskImage.id,
        catalogId: maskImage.id,
        localPath: maskImage.filePath,
      });
      sourceSpec.quality?.referenceRoles.push({
        role: 'mask',
        assetName: maskImage.id,
        instruction: 'White pixels are editable; black pixels must be preserved.',
      });
    }
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'Invalid generation workflow' };
  }

  const instructions = instructionTexts(
    contribution?.value.instructionFields ??
      workflow?.workflow.instructionFields ??
      (sourceSpec.recipeId === 'styles' ? 'styles' : undefined),
    sourceSpec.recipeParams,
    sourceSpec.negativePrompt,
    sourceSpec.prompt,
  );
  // Count the inputs, before the workflow makes copies in quality and directives.
  const usesWildcards =
    instructions.some(needsResolution) ||
    needsResolution(sourceSpec.prompt) ||
    needsResolution(sourceSpec.negativePrompt ?? '');
  // A prompt without wildcards has nothing to combine, so it keeps the requested count.
  const count =
    usesWildcards && input.wildcards?.mode === 'everyCombination'
      ? await combinationCount(sourceSpec, post, instructions)
      : input.count;
  if (typeof count !== 'number') return count;
  if (
    create &&
    usesWildcards &&
    input.wildcards?.mode === 'everyCombination' &&
    input.wildcards.confirmJobs !== count
  )
    return {
      error: `Confirm the current count of ${count} jobs before running this batch.`,
      code: 'wildcard_unconfirmed',
      jobs: count,
      combinations: count,
    };

  // The workspace is resolved last, so a rejected request creates no workspace.
  let workspace: Pick<StudioWorkspace, 'id' | 'name'> | undefined;
  let willCreate = false;
  if (input.workspaceId) {
    const response = await get(`/api/workspaces/${input.workspaceId}`);
    if (response.status === 404)
      return {
        error: 'Unknown workspaceId. Use studio_workspaces, or workspaceName to create one.',
      };
    workspace = (await response.json().catch(() => undefined)) as typeof workspace;
  } else {
    const name = input.workspaceName!;
    const listed: unknown = await get('/api/workspaces')
      .then((response) => (response.ok ? response.json() : null))
      .catch(() => null);
    // Without the list, a create could duplicate a workspace that already has this name.
    if (!Array.isArray(listed))
      return { error: 'Could not read the workspaces. Call studio_status, then retry.' };
    let replayId: string | undefined;
    if (create) {
      const batch = await get(`/api/jobs/batches/${requestId}/summary`);
      if (batch.ok) replayId = ((await batch.json()) as JobBatchSummary).workspaceId;
      else if (batch.status !== 404) return { error: 'Could not check the original batch.' };
    }
    const { existing, id } = namedWorkspace(listed, name, replayId);
    workspace = existing;
    if (!workspace) {
      if (sourceWorkspaces.size)
        return { error: 'An extension provider can only use references in the target workspace.' };
      workspace = { id, name };
      willCreate = !create;
      if (create) {
        const response = await post('/api/workspaces', workspace);
        if (
          !response.ok ||
          ((await response.json()) as StudioWorkspace).name.trim().toLowerCase() !==
            name.toLowerCase()
        )
          return { error: 'Could not create the workspace.' };
      }
    }
  }
  const workspaceId = input.workspaceId ?? workspace!.id;
  if (sourceWorkspaces.size && (!sourceWorkspaces.has(workspaceId) || sourceWorkspaces.size > 1))
    return { error: 'An extension provider can only use references in the target workspace.' };
  return {
    ...((input.outputBackground || workflow?.workflow.output?.backgroundRules) && {
      outputBackground: sourceSpec.output.background,
    }),
    usesWildcards,
    items: filedBatchItems(sourceSpec, {
      workspaceId,
      providerId: input.providerId,
      count,
    }).map((item) => ({
      ...item,
      ...(extension && { expectedProviderApprovalId: extension.approvalId }),
      ...(execution && { execution }),
      ...(input.confirmCreditSpend && { confirmCreditSpend: true }),
      ...(input.wildcards && { wildcards: input.wildcards }),
    })),
    workspace: { id: workspaceId, name: workspace?.name ?? workspaceId, willCreate },
    libraryOrganization,
    ...(styles && { styles }),
  };
}

/**
 * An every-combination batch makes one job per combination of the prompt's choices, so its count
 * comes from the prompt, not from the caller. Studio refuses more than a batch holds (16).
 */
async function combinationCount(
  sourceSpec: FiledSourceSpec,
  post: HttpCall,
  instructions: string[],
) {
  const response = await post('/api/wildcards/resolve', {
    prompt: sourceSpec.prompt,
    instructions,
    mode: 'everyCombination',
    context: requestRankContext(sourceSpec),
  });
  const body = (await response.json().catch(() => null)) as {
    combinations?: { count: number; tooMany: boolean; limit: number };
  } | null;
  if (!body?.combinations)
    return { error: 'Could not count the wildcard combinations.', code: 'wildcard_invalid' };
  const { count, tooMany, limit } = body.combinations;
  if (tooMany)
    return {
      error: `This prompt has ${count >= 1_000_000 ? 'over 1,000,000' : count} combinations and a batch holds at most ${limit} jobs. Pin a value or use fewer choices.`,
      code: 'wildcard_combinations',
      combinations: count,
      limit,
    };
  return count;
}

interface Dependencies {
  request: (path: string, init?: RequestInit) => Promise<Response>;
  readSettings: () => EditableStudioSettings;
  importReference?: (input: StudioReferenceImportInput) => Promise<StudioReferenceImportResult>;
  importReferenceFile?: (
    input: StudioReferenceFileImportInput,
    allowedRoots: string[],
  ) => Promise<StudioReferenceImportResult>;
  publishEvent?: (type: string, payload: unknown) => void;
  /** Code extensions (ADR 0016): their manifest tools, listed and called through this door. */
  extensionHost?: Pick<ExtensionHost, 'listTools' | 'findTool' | 'callTool' | 'isCodeExtension'> &
    Partial<Pick<ExtensionHost, 'agentExtensions' | 'agentSkill'>> &
    WorkflowDoor;
  /** The person's packs in the store and the open gift. Null in a Studio without them. */
  storeDoor?: StoreAgentDoor | null;
}

export function createMcpRoutes({
  request,
  readSettings,
  importReference,
  importReferenceFile,
  publishEvent,
  extensionHost,
  storeDoor,
}: Dependencies) {
  const routes = new Hono<ComfyStartEnv & { Bindings: { waitForCatalogFiles?: () => void } }>();
  const MCP_WINDOW_MS = 10 * 60_000;
  const recentCalls: Array<{ at: number; denied: boolean }> = [];
  let lastCallAt: string | null = null;
  let lastTool: string | null = null;
  let lastResult: 'ok' | 'denied' | 'error' | null = null;
  let lastDeniedRequired: StudioMcpToolAccess | null = null;
  let lastError: string | null = null;
  let lastClient: string | null = null;
  let activityEmitTimer: ReturnType<typeof setTimeout> | null = null;

  const pruneRecent = (nowMs: number) => {
    while (recentCalls.length > 0 && nowMs - recentCalls[0].at > MCP_WINDOW_MS) {
      recentCalls.shift();
    }
  };

  const getMcpHealthSnapshot = () => {
    const nowMs = Date.now();
    pruneRecent(nowMs);
    return {
      access: readSettings().mcpAccess,
      lastCallAt,
      lastTool,
      lastResult,
      lastDeniedRequired,
      lastError,
      client: lastClient,
      recentCallCount: recentCalls.length,
      recentDenials: recentCalls.filter((entry) => entry.denied).length,
    };
  };

  const recordMcpCall = (event: {
    tool: string | null;
    result: 'ok' | 'denied' | 'error';
    deniedRequired?: StudioMcpToolAccess | null;
    error?: string | null;
    client?: string | null;
  }) => {
    const nowMs = Date.now();
    lastCallAt = new Date(nowMs).toISOString();
    if (event.tool) lastTool = event.tool;
    lastResult = event.result;
    lastDeniedRequired = event.deniedRequired ?? null;
    lastError = event.error ?? null;
    if (event.client) lastClient = event.client;
    recentCalls.push({ at: nowMs, denied: event.result === 'denied' });
    pruneRecent(nowMs);
    if (publishEvent && !activityEmitTimer) {
      activityEmitTimer = setTimeout(() => {
        activityEmitTimer = null;
        publishEvent('mcp.activity', getMcpHealthSnapshot());
      }, 150);
    }
  };

  routes.get('/status', (c) => c.json(getMcpHealthSnapshot()));
  routes.use('/call', bodyLimit({ maxSize: STUDIO_REFERENCE_IMPORT_MAX_BASE64_CHARS + 64 * 1024 }));
  const codeExtensionRefusal = {
    error:
      'This is a code extension. Only the user installs, removes or enables code extensions, in Studio Settings > Extensions.',
    code: 'user_action_required',
  };
  // Tools of enabled code extensions, read from their manifests: listing never starts a process.
  routes.get('/extension-tools', async (c) =>
    c.json({
      tools: extensionHost ? await extensionHost.listTools() : [],
      ...(storeDoor ? { features: storeDoor.features } : {}),
    }),
  );
  routes.post('/call', async (c) => {
    const clientHeader = c.req.header('X-Cozy-Mcp-Client')?.trim() || null;
    const body = await c.req.json<Record<string, unknown>>().catch(() => null);
    const extensionTool =
      typeof body?.name === 'string' && !Object.hasOwn(studioMcpTools, body.name)
        ? await extensionHost?.findTool(body.name)
        : null;
    if (extensionTool && extensionHost) {
      const name = body?.name as string;
      const settings = readSettings();
      if (!extensionTool.enabled) {
        recordMcpCall({
          tool: name,
          result: 'error',
          error: 'extension_disabled',
          client: clientHeader,
        });
        return c.json(
          {
            error: `${extensionTool.title} is turned off. Ask the user to enable it in Settings > Extensions. Agents cannot enable extensions.`,
            code: 'extension_disabled',
            extensionId: extensionTool.extensionId,
          },
          404,
        );
      }
      if (!hasStudioMcpAccess(settings.mcpAccess, extensionTool.access)) {
        recordMcpCall({
          tool: name,
          result: 'denied',
          deniedRequired: extensionTool.access,
          client: clientHeader,
        });
        return c.json(
          {
            error: `This tool needs ${STUDIO_MCP_ACCESS_LABELS[extensionTool.access]} access. Agent access is ${STUDIO_MCP_ACCESS_LABELS[settings.mcpAccess]}. Ask the user to change Agent access (MCP) in Studio Settings > Agents.`,
            access: settings.mcpAccess,
            required: extensionTool.access,
          },
          403,
        );
      }
      const args = body?.arguments ?? {};
      if (!args || typeof args !== 'object' || Array.isArray(args))
        return c.json({ error: 'Invalid tool arguments' }, 400);
      try {
        if (extensionTool.comfyStart) c.env?.waitForComfyStart?.();
        const value = await extensionHost.callTool(
          name,
          args as Record<string, unknown>,
          (extensionTool.runAction || extensionTool.textRequest) && extensionTool.access === 'write'
            ? {
                extensionId: extensionTool.extensionId,
                action: extensionTool.runAction ?? 'analysis.requestText',
                canWrite: () => hasStudioMcpAccess(readSettings().mcpAccess, 'write'),
              }
            : undefined,
        );
        recordMcpCall({ tool: name, result: 'ok', client: clientHeader });
        return c.json(value ?? null);
      } catch (error) {
        const known = error instanceof ExtensionHostError ? error : null;
        recordMcpCall({
          tool: name,
          result: 'error',
          error: known?.reason ?? known?.code ?? 'tool_failed',
          client: clientHeader,
        });
        return c.json(
          {
            error: error instanceof Error ? error.message : String(error),
            code: known?.reason ?? known?.code ?? 'tool_failed',
            ...(known?.details ? { details: known.details } : {}),
          },
          known?.status ?? 500,
        );
      }
    }
    if (!body || typeof body.name !== 'string' || !Object.hasOwn(studioMcpTools, body.name)) {
      recordMcpCall({
        tool: typeof body?.name === 'string' ? body.name : null,
        result: 'error',
        error: 'Unknown Studio MCP tool.',
        client: clientHeader,
      });
      return c.json(
        {
          // A bridge started after an update can list tools that the running server predates.
          error:
            'Unknown Studio MCP tool. If Studio was updated, restart Studio so it knows the new tools.',
        },
        400,
      );
    }
    const name = body.name as StudioMcpToolName;
    const settings = readSettings();
    if (!canCallStudioMcpTool(settings.mcpAccess, name)) {
      const required = studioMcpTools[name].access;
      recordMcpCall({
        tool: name,
        result: 'denied',
        deniedRequired: required,
        client: clientHeader,
      });
      return c.json(
        {
          error: `This tool needs ${STUDIO_MCP_ACCESS_LABELS[required]} access. Agent access is ${STUDIO_MCP_ACCESS_LABELS[settings.mcpAccess]}. Ask the user to change Agent access (MCP) in Studio Settings > Agents. Do not work around this with HTTP calls.`,
          access: settings.mcpAccess,
          required,
        },
        403,
      );
    }
    const explicit = body.arguments ?? {};
    const parsed = studioMcpTools[name].schema.safeParse(explicit);
    if (!parsed.success) {
      recordMcpCall({
        tool: name,
        result: 'error',
        error: 'Invalid tool arguments',
        client: clientHeader,
      });
      return c.json(
        {
          error: 'Invalid tool arguments',
          issues: parsed.error.issues.map(({ path, message }) => ({ path, message })),
        },
        400,
      );
    }
    recordMcpCall({ tool: name, result: 'ok', client: clientHeader });
    if (catalogFileTools.has(name)) c.env?.waitForCatalogFiles?.();
    const args = parsed.data as Record<string, unknown>;
    const get = (path: string) => request(path);
    const send = (method: string, path: string, payload: unknown = {}) =>
      request(path, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
    const post = (path: string, payload?: unknown) => send('POST', path, payload);
    const readJson = (path: string) =>
      get(path)
        .then((response) => response.json())
        .catch(() => null);
    /** One provider's usage from `GET /api/providers/:id/usage`, or null when unreadable. */
    const readUsage = async (providerId: string) => {
      const value = (await readJson(
        `/api/providers/${providerId}/usage`,
      )) as ProviderUsageStatus | null;
      return value?.providerId === providerId ? value : null;
    };
    const usageProviderIds: readonly string[] = BUILT_IN_PROVIDER_MANIFESTS.filter(
      ({ reportsUsage }) => reportsUsage,
    ).map(({ id }) => id);
    // A failed read stops the call before any write: an empty list would hide existing names.
    const readFailed = (path: string) => {
      const error = `Could not read ${path}. Nothing changed. Call studio_status, then retry.`;
      return new HTTPException(500, { res: c.json({ error }, 500) });
    };
    const list = async <T>(path: string) => {
      const value: unknown = await readJson(path);
      if (Array.isArray(value)) return value as T[];
      throw readFailed(path);
    };
    const unorganizedCount = (workspaceId: string) =>
      readJson(
        `/api/catalog?workspace_id=${encodeURIComponent(workspaceId)}&unorganized=true&limit=1`,
      ).then((page) => (page as { total?: number } | null)?.total ?? 0);
    const queryPath = (path: string, params: Record<string, unknown> = args) =>
      `${path}?${new URLSearchParams(Object.fromEntries(Object.entries(params).map(([key, value]) => [key, String(value)]))).toString()}`;
    /** A helper match context as `/api/helpers` reads it: comma lists and one recipe id. */
    const helperQuery = (context: {
      presetIds?: readonly string[];
      packIds?: readonly string[];
      categories?: readonly string[];
      lists?: readonly string[];
      recipeId?: string | null;
    }) => {
      const search = new URLSearchParams();
      for (const key of ['presetIds', 'packIds', 'categories', 'lists'] as const)
        if (context[key]?.length) search.set(key, context[key]!.join(','));
      if (context.recipeId) search.set('recipeId', context.recipeId);
      return search;
    };
    const helperHint = ({
      id,
      title,
      description,
      match,
      briefTokens,
      fullTokens,
    }: HelperMatchSummary) => ({
      id,
      title,
      description,
      reason: match.reason,
      score: match.score,
      briefTokens,
      fullTokens,
    });
    /** The top helper matches, as hints: they cost the agent no extra call. */
    const helperHints = async (search: URLSearchParams) => {
      const body = (await readJson(`/api/helpers?${search.toString()}`)) as {
        matches?: HelperMatchSummary[];
      } | null;
      const hints = (body?.matches ?? []).slice(0, HELPER_HINT_COUNT).map(helperHint);
      return hints.length ? hints : undefined;
    };
    switch (name) {
      case 'studio_plan_run':
      case 'studio_run': {
        if (!extensionHost) return c.json({ error: 'Workflow host unavailable.' }, 409);
        try {
          return await workflowOperation(studioMcpTools[name].schema.parse(args), extensionHost, {
            get,
            post,
            image: (id) => getCatalogImage(get, id),
            usage: (id) => (usageProviderIds.includes(id) ? readUsage(id) : Promise.resolve(null)),
            canWrite: () => hasStudioMcpAccess(readSettings().mcpAccess, 'write'),
            build: async (raw, key, owner) => {
              const generation = studioMcpTools.studio_plan_generation.schema.parse(raw);
              return buildGenerationRequest(generation, key, {
                get,
                post,
                settings,
                create: false,
                workflows: extensionHost,
                explicit: raw,
                runOwner: owner,
              });
            },
          });
        } catch (error) {
          return c.json(
            {
              error: error instanceof Error ? error.message : 'Review this run in Create.',
              code: 'workflow_run_error',
            },
            409,
          );
        }
      }
      case 'studio_status': {
        // The reads run together, each with its own limit: one slow read (a ChatGPT usage
        // request, a git fetch) leaves its field null and listed in unavailable.
        const unavailable: string[] = [];
        const bounded = async <T>(field: string, read: () => Promise<T | null>) => {
          const value = await withinReadLimit(read());
          if (value == null) unavailable.push(field);
          return value ?? null;
        };
        const boundedJson = (field: string, path: string) =>
          bounded<unknown>(field, () => readJson(path));
        const [health, usageReads, updates, summary, listed, counted] = await Promise.all([
          boundedJson('health', '/api/health'),
          // A fresh read of each provider's usage (the ChatGPT window and credits, the
          // zero-quota Antigravity read); null when Studio cannot read it.
          Promise.all(usageProviderIds.map((id) => bounded(`usage.${id}`, () => readUsage(id)))),
          // Startup fetches origin/main once, so agents learn about updates on their first call.
          boundedJson('update', '/api/updates'),
          boundedJson('jobs', '/api/jobs/summary'),
          // A failed workspace read counts nothing, so studio_status never fails on it.
          boundedJson('unorganized', '/api/workspaces'),
          boundedJson('unorganized', '/api/catalog/unorganized-counts'),
        ]);
        const pauses = Object.entries(
          (health as { worker?: { pausedProviders?: Record<string, { message: string }> } } | null)
            ?.worker?.pausedProviders ?? {},
        );
        const usage = Object.fromEntries(
          usageProviderIds.map((id, index) => [id, usageReads[index] ?? null]),
        );
        const usageNotices = usageReads.flatMap((status) =>
          status?.notice ? [status.notice] : [],
        );
        const update = updates as {
          source?: 'git' | 'release';
          channel?: 'commits' | 'releases';
          currentVersion?: string | null;
          latestVersion?: string | null;
          behind?: number;
          latestCommit?: string | null;
          canUpdate?: boolean;
          canForceUpdate?: boolean;
          blocker?: string | null;
          checkedAt?: string | null;
        } | null;
        const behind = update?.behind ?? 0;
        const jobs = summary as JobsSummary | null;
        const workspaces = Array.isArray(listed) ? (listed as StudioWorkspace[]) : [];
        const counts = new Map(
          (Array.isArray(counted) ? (counted as CatalogUnorganizedCount[]) : []).map(
            ({ workspaceId, count }) => [workspaceId, count],
          ),
        );
        const unorganizedWorkspaces = workspaces
          .map(({ id, name }) => ({ id, name, count: counts.get(id) ?? 0 }))
          .filter(({ count }) => count > 0);
        const total = unorganizedWorkspaces.reduce((sum, { count }) => sum + count, 0);
        const workspaceCount = unorganizedWorkspaces.length;
        return c.json({
          // Which Studio answered: compare dataFolder with the user's Studio before the first write.
          server: {
            origin: new URL(c.req.url).origin,
            pid: process.pid,
            dataFolder: (health as { libraryDir?: string } | null)?.libraryDir ?? null,
          },
          health,
          mcpAccess: settings.mcpAccess,
          mcpAccessLabel: STUDIO_MCP_ACCESS_LABELS[settings.mcpAccess],
          usage,
          jobs,
          ...(usageNotices.length > 0 && { usageNotice: usageNotices.join(' ') }),
          ...(pauses.length > 0 && {
            sessionNotice: `${pauses.map(([, pause]) => pause.message).join(' ')} Tell the user to sign in again in Studio Settings; the paused jobs start on their own after sign-in.`,
          }),
          unorganized: { total, workspaces: unorganizedWorkspaces },
          update: update && {
            source: update.source,
            channel: update.channel,
            currentVersion: update.currentVersion ?? null,
            latestVersion: update.latestVersion ?? null,
            behind,
            latestCommit: update.latestCommit ?? null,
            canUpdate: update.canUpdate ?? false,
            canForceUpdate: update.canForceUpdate ?? false,
            blocker: update.blocker ?? null,
            checkedAt: update.checkedAt ?? null,
          },
          ...(unavailable.length > 0 && {
            unavailable: [...new Set(unavailable)],
            unavailableNotice: `Studio did not answer ${[...new Set(unavailable)].join(', ')} within ${STATUS_READ_TIMEOUT_MS / 1000} s; those fields are null or empty and the rest is current. Call studio_status again in a minute.`,
          }),
          ...(behind > 0 && {
            notice: `${update?.channel === 'releases' ? `Studio version ${update.latestVersion} is available.` : `Studio is ${behind} commit${behind === 1 ? '' : 's'} behind origin/main.`} Tell the user an update is available and ask before applying it with studio_apply_update, or point them to Settings > Version & help.`,
          }),
          ...(total > 0 && {
            organizeNotice: `${total} image${total === 1 ? '' : 's'} in ${workspaceCount} workspace${workspaceCount === 1 ? '' : 's'} ${total === 1 ? 'has' : 'have'} no tags or collection (see unorganized.workspaces). After the task, offer once to organize one workspace at a time. Propose a scheme and apply only after confirmation.`,
          }),
        });
      }
      case 'studio_comfy':
        studioMcpTools.studio_comfy.schema.parse(args);
        return get('/api/comfy/status');
      case 'studio_providers': {
        const capabilitiesResponse = await get('/api/providers');
        if (!capabilitiesResponse.ok) return capabilitiesResponse;
        const reported =
          (await capabilitiesResponse.json()) as GenerationProviderCapabilitiesResponse;
        // The state the status bar and Create show: a ComfyUI provider is `off` or `incomplete`.
        const comfyServer = reported.providers.some(
          ({ canExecute, runtimeKind }) => canExecute && runtimeKind === 'local_workflow',
        )
          ? ((await withinReadLimit(readJson('/api/comfy/server'))) as ComfyServerState | null)
          : null;
        const capabilities = withComfyServerState(reported, comfyServer);
        const preflightPayload = (await readJson(
          '/api/providers/preflight',
        )) as GenerationProviderRuntimePreflightResponse | null;
        const preflightById = new Map(
          (preflightPayload?.providers ?? []).map((entry) => [entry.providerId, entry]),
        );
        // Live usage of each ready provider that reports it, each read bounded.
        const usageById = new Map(
          await Promise.all(
            capabilities.providers
              .filter(
                ({ providerId, canExecute }) => canExecute && usageProviderIds.includes(providerId),
              )
              .map(
                async ({ providerId }) =>
                  [providerId, await withinReadLimit(readUsage(providerId))] as const,
              ),
          ),
        );
        return c.json({
          providers: capabilities.providers.map((provider) => {
            const preflight = preflightById.get(provider.providerId);
            const usage = usageById.get(provider.providerId);
            const extension = capabilities.extensionProviders?.find(
              (p) => p.id === provider.providerId,
            );
            const imageInputs = providerImageInputs(
              provider.providerId,
              preflight?.neonCatalog
                ? selectedNeonModel(
                    preflight.neonCatalog.images,
                    settings.providerDefaults.neon?.model,
                  )?.id
                : (settings.providerDefaults[provider.providerId]?.model ??
                    preflight?.defaultModel),
            );
            const custom = extension
              ? { origin: 'extension', tested: extension.tested, facts: extension.facts }
              : describeCustomProvider(provider.providerId);
            // Workflow features, such as model_output for 3D model jobs (ADR 0023).
            const features = getProviderManifest(provider.providerId)?.facts.features ?? [];
            if (!preflight)
              return {
                ...provider,
                features,
                imageInputs,
                ...custom,
                ...(usage ? { usage } : {}),
              };
            return {
              ...provider,
              features,
              imageInputs,
              ...custom,
              ...(usage ? { usage } : {}),
              ...(preflight.neonCatalog && {
                canExecute: provider.canExecute && preflight.canAttemptExecution,
                neonModels: preflight.neonCatalog.images,
                neonVisionModels: preflight.neonCatalog.vision,
                neonCatalogSource: preflight.neonCatalog.source,
              }),
              localRuntimeState: preflight.localRuntimeState,
              diagnostics: preflight.diagnostics,
              ...(preflight.availableModels ? { availableModels: preflight.availableModels } : {}),
              ...(preflight.availableModelOptions
                ? { availableModelOptions: preflight.availableModelOptions }
                : {}),
              ...(preflight.defaultModel !== undefined
                ? { defaultModel: preflight.defaultModel }
                : {}),
              ...(preflight.cliVersion ? { cliVersion: preflight.cliVersion } : {}),
            };
          }),
          googleModels: listGoogleImageModelCapabilities(),
        });
      }
      case 'studio_recipes': {
        const { id: recipeId, q } = studioMcpTools.studio_recipes.schema.parse(args);
        const flags = (targetRecipeId: string) =>
          isRecipeUiOnly(targetRecipeId) ? { uiOnly: true } : {};
        const { owners, builtIns } = await mcpRecipeCatalog(extensionHost);
        const { catalog } = await readNeonCatalog();
        const modelsFor = (
          requires?: import('../../../packages/shared/src/providers/manifest').WorkflowProviderRequirements,
        ) =>
          catalog.images
            .filter(
              (m) =>
                !m.locked &&
                providerMeetsRequirements(getProviderManifest('neon')!, requires, m.id),
            )
            .map((m) => m.id);
        const extensionSummary = (listing: ExtensionWorkflowListing) => ({
          id: listing.workflow.recipeId,
          title: listing.workflow.labels.en.title,
          description: listing.workflow.labels.en.description,
          targetRecipeId: listing.workflow.recipeId,
          category: workflowCategoryId(listing.workflow.category),
          supportedTasks: listing.workflow.tasks.supported,
          extensionId: listing.extensionId,
          version: listing.version,
          enabled: listing.enabled,
          mcp: listing.workflow.mcp,
          ...(listing.workflow.runs?.agent && {
            runOperations: [
              'list',
              'plan',
              'start',
              'status',
              'continue',
              'retry',
              'attach',
              'cancel',
              'export',
            ],
          }),
          ...(listing.workflow.views &&
            listing.workflow.aliases?.length && {
              aliases: listing.workflow.aliases,
            }),
          paramsVersion: listing.workflow.paramsVersion,
          maxReferences: listing.workflow.references?.max ?? 0,
          neonModels: modelsFor(listing.workflow.requires),
          ...(listing.workflow.requires && {
            requires: listing.workflow.requires,
            supportedProviders: workflowProvidersFor(listing.workflow.requires),
          }),
          ...(listing.workflow.helpers?.length && { helpers: listing.workflow.helpers }),
          ...(!listing.enabled && {
            hint: 'The user enables it in Settings > Extensions. Agents cannot enable extensions.',
          }),
        });
        if (recipeId) {
          const listing = owners.get(recipeId);
          if (listing && extensionHost) {
            const schema = await extensionHost.workflowSchema(listing);
            if (!schema)
              return c.json(
                {
                  code: 'workflow_unavailable',
                  error: `${listing.extensionTitle} has no readable parameter schema for ${recipeId}.`,
                },
                400,
              );
            const defaults = checkWorkflowParams(schema.schema, {});
            const helpers = await helperHints(helperQuery({ recipeId }));
            return c.json({
              ...extensionSummary(listing),
              ...(helpers && { helpers }),
              defaultTask: listing.workflow.tasks.default,
              parameters: schema.json,
              ...(listing.workflow.instructionFields && {
                instructionFields: listing.workflow.instructionFields,
                ...(listing.workflow.conditionalInstructions && { conditionalInstructions: true }),
              }),
              defaultParams: defaults.ok ? defaults.value : {},
            });
          }
          const entry = builtIns.find((recipe) => recipe.id === recipeId);
          if (!entry)
            return c.json(
              {
                code: 'workflow_unavailable',
                error: missingWorkflowMessage(extensionHost, recipeId),
              },
              400,
            );
          const helpers = await helperHints(helperQuery({ recipeId: entry.targetRecipeId }));
          return c.json({
            ...entry,
            ...(entry.targetRecipeId === 'styles' && { instructionFields: STYLE_TEXT }),
            neonModels: modelsFor(entry.requires),
            ...flags(entry.targetRecipeId),
            ...(helpers && { helpers }),
          });
        }
        const query = q?.trim().toLowerCase();
        return c.json({
          recipes: [
            ...searchRecipeCatalog({ query: q }, builtIns).map((recipe) => ({
              id: recipe.id,
              title: recipe.title,
              description: recipe.description,
              targetRecipeId: recipe.targetRecipeId,
              supportedTasks: recipe.supportedTasks,
              supportedProviders: recipe.supportedProviders,
              neonModels: modelsFor(recipe.requires),
              requires: recipe.requires,
              requiredParameterIds: recipe.requiredParameterIds,
              ...flags(recipe.targetRecipeId),
            })),
            ...Array.from(owners.values(), extensionSummary).filter(
              (entry) =>
                !query ||
                `${entry.id} ${entry.extensionId} ${entry.title} ${entry.description}`
                  .toLowerCase()
                  .includes(query),
            ),
          ],
        });
      }
      case 'studio_find_styles': {
        const { q, packId, workspaceId, limit } =
          studioMcpTools.studio_find_styles.schema.parse(args);
        let workspaceStyles: WorkspaceStyleRef[] | undefined;
        if (workspaceId) {
          const workspace = await get(`/api/workspaces/${workspaceId}`);
          if (workspace.status === 404) return c.json({ error: 'Unknown workspaceId.' }, 400);
          if (!workspace.ok) return workspace;
          workspaceStyles = normalizeWorkspaceStyleScope(
            ((await workspace.json()) as { styleScope?: unknown }).styleScope,
          );
        }
        const packs = await loadInstalledStylePacks(get, packId ? new Set([packId]) : undefined);
        if (!Array.isArray(packs)) return c.json(packs, 400);
        const styles = findStyles(packs, { q, limit, workspaceStyles });
        if (!styles.length) return c.json({ styles });
        // Helpers and notes for each preset, from one read of the helper index.
        const search = helperQuery({
          presetIds: styles.map((style) => `${style.packId}/${style.presetId}`),
        });
        search.set('byPreset', '1');
        const helperBody = (await readJson(`/api/helpers?${search.toString()}`)) as {
          matches?: HelperMatchSummary[];
          byPreset?: Record<
            string,
            {
              helperIds: string[];
              useWhen: string | null;
              avoidWhen: string | null;
              examples: string[];
            }
          >;
        } | null;
        const hints = (helperBody?.matches ?? [])
          .filter((found) => found.match.reason !== 'generic')
          .slice(0, HELPER_HINT_COUNT)
          .map(helperHint);
        return c.json({
          styles: styles.map((style) => {
            const facts = helperBody?.byPreset?.[`${style.packId}/${style.presetId}`];
            return {
              ...style,
              ...(facts?.helperIds.length && { helperIds: facts.helperIds }),
              ...(facts?.useWhen && { useWhen: facts.useWhen }),
              ...(facts?.avoidWhen && { avoidWhen: facts.avoidWhen }),
              ...(facts?.examples.length && { examples: facts.examples }),
            };
          }),
          ...(hints.length && { helpers: hints }),
        });
      }
      case 'studio_export_workspace': {
        const { workspaceId, confirmOmissions } =
          studioMcpTools.studio_export_workspace.schema.parse(args);
        const query = new URLSearchParams({ plan: '1' });
        if (confirmOmissions) query.set('confirmOmissions', confirmOmissions);
        return get(`/api/workspaces/${encodeURIComponent(workspaceId)}/export?${query.toString()}`);
      }
      case 'studio_workspaces': {
        const { workspaceId } = studioMcpTools.studio_workspaces.schema.parse(args);
        if (!workspaceId) return get('/api/workspaces');
        const workspace = await get(`/api/workspaces/${workspaceId}`);
        if (workspace.status === 404) return c.json({ error: 'Unknown workspaceId.' }, 400);
        const [tags, collections, unorganized, recentChanges] = await Promise.all([
          list<CatalogTag>(`/api/catalog/tags?workspace_id=${workspaceId}`),
          list<CatalogCollection>(`/api/catalog/collections?workspace_id=${workspaceId}`),
          unorganizedCount(workspaceId),
          list(
            `/api/catalog/commands/organize/history?workspace_id=${encodeURIComponent(workspaceId)}`,
          ),
        ]);
        return c.json({
          workspace: await workspace.json(),
          tags: tags.map(({ name, color, imageCount }) => ({ name, color, imageCount })),
          collections: collections.map(
            ({ id, name, emoji, imageCount, colorPending, kind, rule }) => ({
              id,
              name,
              emoji,
              imageCount,
              kind,
              ...(kind === 'smart' && { rule }),
              ...(colorPending && { colorPending }),
            }),
          ),
          unorganized,
          recentChanges: recentChanges.slice(0, 5),
        });
      }
      case 'studio_clear_recent_styles':
        return send(
          'DELETE',
          `/api/workspaces/${encodeURIComponent(String(args.workspaceId))}/recent-styles`,
        );
      case 'studio_recent_styles': {
        const response = await get(
          `/api/workspaces/${encodeURIComponent(String(args.workspaceId))}/recent-styles`,
        );
        if (!response.ok) return response;
        const refs = normalizeWorkspaceStyleScope(
          ((await response.json()) as { styles: unknown }).styles,
        );
        const ids = new Set(refs.map((ref) => ref.packId));
        const userStyles = ids.delete('user_styles') ? await get('/api/styles/user') : null;
        if (userStyles && !userStyles.ok) return userStyles;
        const personal = userStyles
          ? ((await userStyles.json()) as { styles: { id: string }[] }).styles
          : [];
        const packs = ids.size ? await loadInstalledStylePacks(get, ids) : [];
        if (!Array.isArray(packs)) return c.json(packs, 400);
        return c.json({
          styles: refs.filter((ref) => {
            const presets =
              ref.packId === 'user_styles'
                ? personal
                : packs.find((pack) => pack.id === ref.packId)?.presets;
            return presets?.some((preset) => preset.id === ref.presetId);
          }),
        });
      }
      case 'studio_set_workspace_styles':
        return send('PATCH', `/api/workspaces/${String(args.workspaceId)}`, {
          styleScope: args.styles,
        });
      case 'studio_set_collection_folders':
        return send('PATCH', `/api/workspaces/${String(args.workspaceId)}`, {
          collectionFolders: args.collectionFolders,
        });
      case 'studio_preview_collection_folders':
        return get(
          `/api/catalog/collection-folders/preview?workspace_id=${encodeURIComponent(String(args.workspaceId))}`,
        );
      case 'studio_set_appearance': {
        const { workspaceId, accent, emoji, tagColors } =
          studioMcpTools.studio_set_appearance.schema.parse(args);
        // One transaction on the server: every change is saved, or none is.
        const response = await send('PUT', `/api/workspaces/${workspaceId}/appearance`, {
          accent,
          emoji,
          tagColors,
        });
        if (response.status === 404) return c.json({ error: 'Unknown workspaceId.' }, 400);
        if (!response.ok) return response;
        const saved = (await response.json()) as {
          accent?: string | null;
          emoji?: string | null;
          tagColors: { name: string; color: string | null }[];
        };
        // Open windows patch the look in place; no image or tag count reloads.
        publishEvent?.('workspace.appearance_changed', {
          workspaceId,
          accent: saved.accent ?? null,
          emoji: saved.emoji ?? null,
          tagColors: saved.tagColors,
        });
        return c.json({
          workspaceId,
          accent: saved.accent ?? null,
          emoji: saved.emoji ?? null,
          tags: saved.tagColors,
        });
      }
      case 'studio_create_workspace': {
        const {
          name: workspaceName,
          accent,
          emoji,
        } = studioMcpTools.studio_create_workspace.schema.parse(args);
        const { existing, id } = namedWorkspace(
          await list<StudioWorkspace>('/api/workspaces'),
          workspaceName,
        );
        if (existing) return c.json({ workspace: existing, created: false });
        const response = await post('/api/workspaces', {
          id,
          name: workspaceName,
          ...(accent !== undefined && { accent }),
          ...(emoji !== undefined && { emoji }),
        });
        if (!response.ok) return response;
        const workspace = (await response.json()) as StudioWorkspace;
        if (workspace.name.trim().toLowerCase() !== workspaceName.toLowerCase())
          return c.json({ error: 'Could not create the workspace.' }, 409);
        return c.json({ workspace, created: response.status === 201 });
      }
      case 'studio_image': {
        const { imageId, path: imagePath } = studioMcpTools.studio_image.schema.parse(args);
        if (imageId) {
          const image = await getCatalogImage(get, imageId);
          if (!image) return c.json({ error: 'Unknown imageId.' }, 404);
          const recipe = await get(`/api/catalog/${imageId}/recipe`);
          if (!recipe.ok) return recipe;
          const body = (await recipe.json()) as {
            recipe?: Parameters<typeof imageWorkflowNote>[1];
          };
          const workflow = await imageWorkflowNote(extensionHost, body.recipe);
          return c.json({ image, ...body, ...(workflow && { workflow }) });
        }
        let bytes: Buffer;
        try {
          bytes = await readAllowedReference(imagePath!, settings.mcpAllowedImportRoots);
        } catch (error) {
          return c.json({ error: error instanceof Error ? error.message : String(error) }, 400);
        }
        const inspected = await request('/api/catalog/recipe/inspect', {
          method: 'POST',
          headers: { 'Content-Type': 'application/octet-stream' },
          body: new Uint8Array(bytes),
        });
        if (!inspected.ok) return inspected;
        const body = (await inspected.json()) as {
          recipe?: Parameters<typeof imageWorkflowNote>[1];
        };
        const workflow = await imageWorkflowNote(extensionHost, body.recipe);
        return c.json({ ...body, ...(workflow && { workflow }) });
      }
      case 'studio_library_health': {
        const [growth, storage, trash, inputStore] = await Promise.all([
          readJson('/api/maintenance/library/growth'),
          readJson('/api/maintenance/storage/audit'),
          readJson('/api/catalog/facets?scope=trash'),
          readJson('/api/maintenance/inputs'),
        ]);
        const trashFacets = (
          trash as { trash?: { totalCount?: number; totalFileSizeBytes?: number } } | null
        )?.trash;
        const reviewUnavailable =
          (storage as { inputStoreReview?: unknown } | null)?.inputStoreReview === null;
        return c.json({
          growth,
          storage,
          trash: trashFacets
            ? {
                imageCount: trashFacets.totalCount ?? 0,
                fileSizeBytes: trashFacets.totalFileSizeBytes ?? 0,
              }
            : null,
          inputStore,
          ...((!growth || !storage || !trash || !inputStore || reviewUnavailable) && {
            unavailable: [
              !growth && 'growth',
              !storage && 'storage',
              reviewUnavailable && 'storage.inputStoreReview',
              !trash && 'trash',
              !inputStore && 'inputStore',
            ].filter(Boolean),
          }),
        });
      }
      case 'studio_find_duplicates':
        return post(
          '/api/maintenance/catalog/duplicates',
          studioMcpTools.studio_find_duplicates.schema.parse(args),
        );
      case 'studio_suggest_groups': {
        const { workspaceId, source = 'outputs' } =
          studioMcpTools.studio_suggest_groups.schema.parse(args);
        const response = await get(
          `/api/catalog/suggestions?workspace_id=${encodeURIComponent(workspaceId)}&source=${source}`,
        );
        if (!response.ok) return response;
        const { groups, ...counts } = (await response.json()) as CatalogOrganizeSuggestion;
        return c.json({
          ...counts,
          groups: groups.map((group) => ({
            name: group.collection,
            reason: group.reason,
            count: group.imageIds.length,
            imageIds: group.imageIds,
          })),
        });
      }
      case 'studio_restore_images': {
        const { workspaceId, imageIds } = studioMcpTools.studio_restore_images.schema.parse(args);
        return post('/api/catalog/commands/restore', {
          ids: [...new Set(imageIds)],
          workspaceId,
          isDeleted: true,
        });
      }
      case 'studio_extensions': {
        if (typeof args.skill === 'string') {
          const extensionId = args.skill;
          const skill = await extensionHost?.agentSkill?.(extensionId);
          if (!skill)
            return c.json(
              {
                error:
                  'No readable operating guide for this extension. Check studio_extensions {code:true} for id and state, then use studio_recipes or the listed tools. Only the user can enable code.',
              },
              404,
            );
          return c.json({ extensionId, untrusted: true, skill });
        }
        if (args.code)
          return c.json({ codeExtensions: (await extensionHost?.agentExtensions?.()) ?? [] });
        return get('/api/extensions');
      }
      case 'studio_extension_json':
        return get(`/api/extensions/${String(args.extensionId)}/files/${String(args.path)}`);
      case 'studio_user_styles':
        return get('/api/styles/user');
      case 'studio_style_mixes':
        return get('/api/styles/mixes');
      case 'studio_wildcards': {
        const input = studioMcpTools.studio_wildcards.schema.parse(args);
        if (input.raw) return get(`/api/wildcards/text?id=${encodeURIComponent(input.list ?? '')}`);
        const context = {
          ...(input.presetIds && { presetIds: input.presetIds }),
          ...(input.packIds && { packIds: input.packIds }),
          ...(input.categories && { categories: input.categories }),
        };
        if (input.resolve)
          return post('/api/wildcards/resolve', {
            prompt: input.resolve,
            ...(input.seed !== undefined && { seed: input.seed }),
            ...(input.count !== undefined && { count: input.count }),
            ...(input.mode && { mode: input.mode }),
            context,
          });
        if (input.list) {
          const page = new URLSearchParams({
            offset: String(input.offset ?? 0),
            limit: String(input.limit ?? 100),
          });
          if (input.q) page.set('q', input.q);
          return get(`/api/wildcards/lists/${encodeURIComponent(input.list)}?${page.toString()}`);
        }
        const search = new URLSearchParams({
          q: input.q ?? '',
          limit: String(Math.min(input.limit ?? 20, 50)),
        });
        for (const [key, ids] of Object.entries(context)) search.set(key, ids.join(','));
        return get(`/api/wildcards?${search.toString()}`);
      }
      case 'studio_save_wildcards':
        return post('/api/wildcards/save', studioMcpTools.studio_save_wildcards.schema.parse(args));
      case 'studio_import_wildcards':
        return post(
          '/api/wildcards/import',
          studioMcpTools.studio_import_wildcards.schema.parse(args),
        );
      case 'studio_add_starter_wildcards':
        return post('/api/wildcards/starter', {});
      case 'studio_save_prompt_template':
        return post(
          '/api/wildcards/templates',
          studioMcpTools.studio_save_prompt_template.schema.parse(args),
        );
      case 'studio_helpers': {
        const input = studioMcpTools.studio_helpers.schema.parse(args);
        const search = helperQuery(input);
        if (input.budget !== undefined) {
          if (input.ids) search.set('ids', input.ids.join(','));
          search.set('budget', String(input.budget));
          return get(`/api/helpers/context?${search.toString()}`);
        }
        if (input.ids) {
          const helpers = [];
          for (const helperId of input.ids) {
            const response = await get(
              `/api/helpers/${encodeURIComponent(helperId)}?depth=${input.depth ?? 'brief'}`,
            );
            if (!response.ok) return response;
            helpers.push(await response.json());
          }
          return c.json({ helpers });
        }
        const body = (await readJson(`/api/helpers?${search.toString()}`)) as {
          matches?: HelperMatchSummary[];
          sources?: { id: string; kind: string; title: string; helperCount: number }[];
        } | null;
        if (!body) return c.json({ error: 'Could not read /api/helpers.' }, 500);
        return c.json({
          matches: (body.matches ?? []).map((found) => ({
            ...helperHint(found),
            source: found.source,
            sourceKind: found.sourceKind,
            hasBrief: found.hasBrief,
            recipeCount: found.recipeCount,
            wildcards: found.wildcards,
            on: found.match.on,
          })),
          sources: (body.sources ?? []).map(({ id, kind, title, helperCount }) => ({
            id,
            kind,
            title,
            helperCount,
          })),
        });
      }
      case 'studio_jobs': {
        if (args.summary) return get('/api/jobs/summary');
        const response = await get(queryPath('/api/jobs'));
        if (!response.ok) return response;
        // One short row per job; studio_job has the prompt, options and events of one job.
        const page = (await response.json()) as Partial<JobListPage>;
        const brief = (job: JobSummary) => ({
          id: job.id,
          status: job.status,
          waitingForSpace: job.waitingForSpace,
          kind: job.kind,
          providerId: job.providerId,
          batchId: job.batchId ?? null,
          error: job.error && job.error.length > 160 ? `${job.error.slice(0, 159)}…` : job.error,
        });
        return c.json({
          ...page,
          open: (page.open ?? []).map(brief),
          history: (page.history ?? []).map(brief),
        });
      }
      case 'studio_job': {
        if (!args.detail) return get(`/api/jobs/${String(args.jobId)}/status`);
        const response = await get(`/api/jobs/${String(args.jobId)}`);
        if (!response.ok) return response;
        // An allowlist, never a spread: transcripts and provider payloads stay in Studio.
        const { job, events, catalogImages } = (await response.json()) as JobDetailResponse;
        const { model, reportedImageModel } = jobImageMetadata(job);
        const googleInteractionId =
          job.providerId === 'google' &&
          job.status === 'completed' &&
          job.remoteExecution?.providerId === 'google' &&
          job.remoteExecution.phase === 'completed'
            ? job.remoteExecution.interactionId
            : undefined;
        return c.json({
          id: job.id,
          status: job.status,
          waitingForSpace: job.waitingForSpace,
          kind: job.kind,
          providerId: job.providerId,
          recipeId: job.recipeId ?? null,
          workspaceId: job.workspaceId,
          batchId: job.batchId ?? null,
          attempt: job.attempt ?? 1,
          createdAt: job.createdAt,
          updatedAt: job.updatedAt,
          completedAt: job.completedAt,
          error: job.error,
          notices: events
            .filter(({ type }) => JOB_NOTICE_EVENT_TYPES.includes(type))
            .map(({ message }) => message),
          model,
          reportedImageModel,
          ...(job.providerId === 'antigravity' &&
            job.execution?.reasoningEffort && {
              reasoningEffort: job.execution.reasoningEffort,
            }),
          ...(job.providerId === 'google' &&
            job.execution?.providerOptions?.google && {
              googleOptions: job.execution.providerOptions.google,
            }),
          ...(typeof googleInteractionId === 'string' && { googleInteractionId }),
          libraryOrganization: job.sourceSpec?.metadata.libraryOrganization ?? null,
          events: events
            .slice(-20)
            .map(({ type, message, createdAt }) => ({ type, message, createdAt })),
          catalogImages: catalogImages.map(
            ({ id, filePath, thumbnailPath, mimeType, tags, hasModel, generationConfig }) => ({
              imageOutputCost: readImageOutputCost(generationConfig),
              id,
              filePath,
              thumbnailPath,
              ...(mimeType ? { mimeType } : {}),
              tags,
              ...(hasModel && { hasModel }),
            }),
          ),
        });
      }
      case 'studio_batch':
        return get(`/api/jobs/batches/${String(args.batchId)}`);
      case 'studio_catalog': {
        const { ranked, rule, ...filters } = args;
        if (rule) filters.rule = JSON.stringify(rule);
        if (!ranked) return get(queryPath('/api/catalog', filters));
        if (ranked === 'status')
          return get(queryPath('/api/catalog/ranked', { workspace_id: filters.workspace_id }));
        return post(queryPath('/api/catalog/ranked', filters), ranked);
      }
      case 'studio_save_smart_collection': {
        const input = studioMcpTools.studio_save_smart_collection.schema.parse(args);
        let name: string;
        let rule: ReturnType<typeof parseCatalogSmartRule>;
        try {
          name = validateCatalogCollectionName(input.name);
          rule = parseCatalogSmartRule(input.rule);
        } catch (error) {
          return c.json(
            { error: error instanceof Error ? error.message : 'Invalid smart collection.' },
            400,
          );
        }
        const response = await get(
          `/api/catalog/collections?workspace_id=${encodeURIComponent(input.workspaceId)}`,
        );
        if (!response.ok) return response;
        const collections = (await response.json()) as CatalogCollection[];
        const existing = collections.find(
          (collection) => collection.name.toLocaleLowerCase() === name.toLocaleLowerCase(),
        );
        if (existing && existing.kind !== 'smart')
          return c.json(
            { error: 'A manual collection with that name already exists in this workspace.' },
            400,
          );
        const saved = existing
          ? await send('PATCH', `/api/catalog/collections/${encodeURIComponent(existing.id)}`, {
              rule,
              ...(input.emoji !== undefined && { emoji: input.emoji }),
            })
          : await post('/api/catalog/collections', {
              workspaceId: input.workspaceId,
              name,
              rule,
              emoji: input.emoji,
            });
        if (!saved.ok) return saved;
        const collection = (await saved.json()) as CatalogCollection;
        return c.json({
          id: collection.id,
          name: collection.name,
          created: !existing,
          imageCount: collection.imageCount,
          rule: collection.rule,
        });
      }
      case 'studio_organize_images':
        // One transaction on the server: a rejected call changes nothing.
        return post('/api/catalog/commands/organize', {
          ...studioMcpTools.studio_organize_images.schema.parse(args),
          source: 'agent',
        });
      case 'studio_output_sources': {
        const { sourceId, limit } = studioMcpTools.studio_output_sources.schema.parse(args);
        if (sourceId)
          return get(
            `/api/output-sources/${encodeURIComponent(sourceId)}/files?limit=${limit ?? 100}`,
          );
        const response = await get('/api/output-sources');
        if (!response.ok) return response;
        const { registry, candidates, comfyInstalls } =
          (await response.json()) as ExternalOutputSourcesResponse;
        return c.json({
          sources: registry.sources.map(({ id, label, providerId, path }) => ({
            id,
            label,
            providerId,
            path,
          })),
          detected: candidates
            .filter(({ status }) => status !== 'registered')
            .map(({ id, label, path, status, reason }) => ({ id, label, path, status, reason })),
          comfyInstalls: (comfyInstalls ?? []).map(
            ({ flavor, label, outputDir, outputSourceId, status }) => ({
              flavor,
              label,
              outputDir,
              outputSourceId,
              status,
            }),
          ),
        });
      }
      case 'studio_import_from_source': {
        const input = studioMcpTools.studio_import_from_source.schema.parse(args);
        // Check the filing and the workspace before the first copy.
        try {
          input.tags?.forEach((tag) => normalizeImageHashtag(tag));
          if (input.collection)
            refuseCatalogCollectionIdAsName(validateCatalogCollectionName(input.collection));
        } catch (error) {
          return c.json({ error: error instanceof Error ? error.message : String(error) }, 400);
        }
        const workspace = await get(`/api/workspaces/${encodeURIComponent(input.workspaceId)}`);
        if (workspace.status === 404) return c.json({ error: 'Unknown workspaceId.' }, 400);
        if (!workspace.ok) return workspace;
        const response = await post(
          `/api/output-sources/${encodeURIComponent(input.sourceId)}/import`,
          {
            workspaceId: input.workspaceId,
            ...(input.files
              ? { files: input.files }
              : { importAllNew: true, limit: input.limit ?? 100 }),
          },
        );
        if (!response.ok) return response;
        const result = (await response.json()) as ImportExternalOutputSourceResult;
        // Files linked to an entry the workspace already held are filed with the new ones.
        const imageIds = [
          ...new Set([
            ...result.imported.map(({ catalogId }) => catalogId),
            ...result.skipped.flatMap(({ duplicateOf, duplicateIn }) =>
              duplicateOf && duplicateIn !== 'other_workspace' ? [duplicateOf] : [],
            ),
          ]),
        ];
        let organize: unknown = null;
        if (imageIds.length > 0 && (input.tags?.length || input.collection)) {
          const filed = await post('/api/catalog/commands/organize', {
            workspaceId: input.workspaceId,
            imageIds,
            ...(input.tags?.length && { addTags: input.tags }),
            ...(input.collection && { addToCollection: input.collection }),
            source: 'agent',
          });
          organize = await filed.json().catch(() => null);
          if (!filed.ok)
            organize = {
              error:
                'The images were imported, but filing them failed. Retry studio_organize_images.',
              detail: organize,
            };
        }
        return c.json({
          ...result,
          imported: result.imported.map(
            ({
              sourceFile,
              catalogId,
              filePath,
              duplicateOf,
              duplicateIn,
              duplicateWorkspaceId,
            }) => ({
              sourceFile,
              catalogId,
              filePath,
              ...(duplicateOf && { duplicateOf, duplicateIn, duplicateWorkspaceId }),
            }),
          ),
          organize,
        });
      }
      case 'studio_move_images':
        // Each image moves on its own; the result names the ones to retry.
        return post(
          '/api/catalog/commands/move',
          studioMcpTools.studio_move_images.schema.parse(args),
        );
      case 'studio_undo_move':
        return post(
          '/api/catalog/commands/move/undo',
          studioMcpTools.studio_undo_move.schema.parse(args),
        );
      case 'studio_preview_rename':
        return post('/api/catalog/rename/preview', args);
      case 'studio_rename_images':
        return post('/api/catalog/commands/rename', args);
      case 'studio_undo_rename':
        return post(
          `/api/catalog/commands/rename/${encodeURIComponent(String(args.operationId))}/undo`,
        );
      case 'studio_undo_organize': {
        const { operationId } = studioMcpTools.studio_undo_organize.schema.parse(args);
        return post(`/api/catalog/commands/organize/${operationId}/undo`);
      }
      case 'studio_cancel':
        return post(`/api/jobs/${String(args.jobId)}/cancel`);
      case 'studio_plan_generation': {
        const input = studioMcpTools.studio_plan_generation.schema.parse(args);
        const built = await buildGenerationRequest(input, 'batch-plan', {
          explicit,
          get,
          post,
          settings,
          create: false,
          workflows: extensionHost,
        });
        if ('error' in built)
          return built.code?.startsWith('wildcard_')
            ? c.json({ ready: false, blocker: built })
            : c.json(built, 400);
        const jobCount = built.items.length;
        // Jobs without wildcard syntax have identical prompts. Resolve every other job.
        const wildcardSeed = input.wildcards?.seed ?? randomWildcardSeed();
        const planItems = built.usesWildcards
          ? built.items.map((item) => ({
              ...item,
              wildcards: { ...input.wildcards, seed: wildcardSeed },
            }))
          : built.items.slice(0, 1);
        const response = await post('/api/jobs/batches/plan', { items: planItems });
        const body = (await response.json().catch(() => null)) as {
          error?: string;
          reason?: string;
          code?: string;
          missing?: string[];
          usage?: unknown;
          items?: {
            providerId: string;
            kind: string;
            recipeId: string;
            prompt: string;
            model: string;
            wildcards?: {
              seed: number;
              index: number;
              mode: 'perImage' | 'perBatch' | 'everyCombination';
              template: string;
              resolvedPrompt: string;
              fields?: { path: string; resolved: string }[];
              picks: { list: string; value: string; depth: number }[];
            };
          }[];
        } | null;
        const plan = body?.items?.[0];
        if (!response.ok || !plan)
          return c.json({
            ready: false,
            blocker: {
              error: body?.reason ?? body?.error ?? `Studio answered HTTP ${response.status}.`,
              code: body?.code ?? null,
              ...(body?.missing && { missing: body.missing }),
              ...(body?.usage !== undefined && { chatgptUsage: body.usage }),
            },
          });
        const { workspace, libraryOrganization } = built;
        const collection = libraryOrganization?.collection ?? null;
        // A workspace that does not exist yet has no collections to read.
        const collections =
          collection && !workspace.willCreate
            ? await list<CatalogCollection>(`/api/catalog/collections?workspace_id=${workspace.id}`)
            : [];
        const usage = usageProviderIds.includes(plan.providerId)
          ? await readUsage(plan.providerId)
          : null;
        // The measured cost of this image model, for when ChatGPT jobs spend credits.
        const cost =
          plan.providerId === 'chatgpt'
            ? (usage?.detail as ChatgptUsageDetail | undefined)?.creditCost?.find(
                ({ imageModel }) => imageModel === plan.model,
              )
            : undefined;
        const customRecord = getCustomProviderRecord(plan.providerId);
        // Helpers for the styles, workflow and wildcard lists of this request.
        const tokenLists = parsePrompt(`${input.prompt}\n${input.negativePrompt ?? ''}`).flatMap(
          (segment) =>
            segment.type === 'token'
              ? [
                  segment.token.source
                    ? `${segment.token.source}:${segment.token.path}`
                    : segment.token.path,
                ]
              : [],
        );
        const helpers =
          plan.kind === 'model_generate'
            ? undefined
            : await helperHints(
                helperQuery({
                  presetIds: input.styles?.map(({ packId, presetId }) => `${packId}/${presetId}`),
                  recipeId: plan.recipeId,
                  lists: [...new Set(tokenLists)].slice(0, 50),
                }),
              );
        return c.json({
          ready: true,
          jobCount,
          providerId: plan.providerId,
          model: plan.model,
          imageInputs: providerImageInputs(plan.providerId, plan.model),
          task: plan.kind,
          ...(plan.providerId === 'neon' && {
            ...neonCost(
              plan.model,
              input.imageSize,
              jobCount,
              (await readNeonCatalog()).catalog.images,
            ),
            pixelSize: neonPixelSize(plan.model, input.imageSize, input.aspectRatio),
          }),
          ...(customRecord && customProviderCostEstimate(customRecord.descriptor.cost, jobCount)),
          ...(isExtensionProviderId(plan.providerId) && {
            providerApprovalId: built.items[0].expectedProviderApprovalId,
            costEstimate: null,
            costNote: 'no price known',
          }),
          ...(input.outputFormat && { outputFormat: input.outputFormat }),
          ...(input.googleOptions && { googleOptions: input.googleOptions }),
          ...(input.antigravityOptions && { antigravityOptions: input.antigravityOptions }),
          ...(input.providerOptions && { providerOptions: input.providerOptions }),
          ...(built.outputBackground && { outputBackground: built.outputBackground }),
          ...(plan.providerId === 'google' && {
            googleCapabilities: describeGoogleImageModelCapabilities(plan.model),
          }),
          recipeId: plan.recipeId,
          workspace,
          filing: {
            tags: libraryOrganization?.tags ?? [],
            collection: collection && {
              name: collection,
              exists: collections.some(
                ({ name }) => name.toLowerCase() === collection.toLowerCase(),
              ),
            },
          },
          ...(usage && { usage }),
          ...(plan.providerId === 'chatgpt' && {
            creditEstimate:
              cost?.perImage != null
                ? {
                    imageModel: cost.imageModel,
                    creditsPerImage: cost.perImage,
                    credits: roundCredits(cost.perImage * jobCount),
                    measuredImages: cost.images,
                    appliesWhen: 'The ChatGPT usage window is used up and jobs spend credits.',
                  }
                : null,
          }),
          providerPrompt: plan.prompt.slice(0, 4000),
          promptChars: plan.prompt.length,
          ...(built.styles && { styles: built.styles }),
          ...(helpers && { helpers }),
          ...(plan.wildcards && {
            wildcards: {
              seed: plan.wildcards.seed,
              mode: body?.items?.[0]?.wildcards?.mode ?? 'perImage',
              ...(plan.wildcards.mode === 'everyCombination' && {
                combinations: jobCount,
                confirmJobs: jobCount,
                confirm: `Every combination makes ${jobCount} jobs. Pass wildcards.seed: ${plan.wildcards.seed} and wildcards.confirmJobs: ${jobCount} to studio_generate to run them.`,
              }),
              template: plan.wildcards.template,
              jobs: (body?.items ?? []).map(({ wildcards }) => ({
                index: wildcards?.index ?? 0,
                resolvedPrompt: wildcards?.resolvedPrompt.slice(0, 4000) ?? '',
                ...(wildcards?.fields && {
                  fields: wildcards.fields.map(({ path, resolved }) => ({ path, resolved })),
                }),
                picks: (wildcards?.picks ?? []).map(({ list, value, depth }) => ({
                  list,
                  value,
                  depth,
                })),
              })),
            },
          }),
        });
      }
      case 'studio_generate': {
        const input = studioMcpTools.studio_generate.schema.parse(args);
        const built = await buildGenerationRequest(input, input.requestId, {
          explicit,
          get,
          post,
          settings,
          create: true,
          workflows: extensionHost,
        });
        if ('error' in built) return c.json(built, 400);
        return post('/api/jobs/batches', { requestId: input.requestId, items: built.items });
      }
      case 'studio_retry_batch': {
        const response = await get(`/api/jobs/batches/${String(args.batchId)}`);
        if (!response.ok) return response;
        const batch = (await response.json()) as JobBatchDetail;
        // retryable lists the failed jobs Studio can requeue, the same list the UI retries.
        if (
          args.expectedAttempts &&
          JSON.stringify(args.expectedAttempts) !== JSON.stringify(batch.retryable)
        )
          return c.json({ error: 'Review the changed retry list.', code: 'plan_stale' }, 409);
        if (!batch.retryable.length) return c.json({ retried: 0, batch });
        const retried = await post(`/api/jobs/batches/${batch.id}/retry`, {
          requestId: args.requestId,
          items: batch.retryable,
          ...(args.confirmCreditSpend === true && { confirmCreditSpend: true }),
        });
        if (!retried.ok) return retried;
        // Studio skips a job whose attempt changed since the read, so count what it queued.
        const { queuedJobIds, ...after } = (await retried.json()) as RetryJobBatchResponse;
        return c.json({ retried: queuedJobIds.length, batch: after });
      }
      case 'studio_import_reference': {
        if (!importReference) return c.json({ error: 'Reference import is unavailable.' }, 400);
        try {
          const input = studioMcpTools.studio_import_reference.schema.parse(args);
          return c.json(await importReference(input));
        } catch (error) {
          const status = error instanceof ReferenceImportConflictError ? 409 : 400;
          return c.json(
            { error: error instanceof Error ? error.message : 'Invalid reference import' },
            status,
          );
        }
      }
      case 'studio_import_reference_file': {
        if (!importReferenceFile)
          return c.json({ error: 'Reference file import is unavailable.' }, 400);
        try {
          const input = studioMcpTools.studio_import_reference_file.schema.parse(args);
          return c.json(await importReferenceFile(input, settings.mcpAllowedImportRoots));
        } catch (error) {
          const status = error instanceof ReferenceImportConflictError ? 409 : 400;
          return c.json(
            { error: error instanceof Error ? error.message : 'Invalid reference file import' },
            status,
          );
        }
      }
      case 'studio_onboarding': {
        const [probe, readiness, chatgptAuth, providers, outputSources, extensions] =
          await Promise.all(
            [
              '/api/onboarding/probe',
              '/api/readiness',
              `/api/auth/${subscriptionProviderIdForGeneration('chatgpt')}`,
              '/api/providers',
              '/api/output-sources',
              '/api/extensions',
            ].map(readJson),
          );
        const facts = (probe as Partial<OnboardingProbe> | null)?.facts;
        const authStatus = (chatgptAuth as { status?: string } | null)?.status;
        const capabilities = (providers as Partial<GenerationProviderCapabilitiesResponse> | null)
          ?.providers;
        const installed = (extensions as { extensions?: Array<{ kind?: string }> } | null)
          ?.extensions;
        const progress = settings.onboardingProgress ?? createDefaultOnboardingProgress();
        const states = deriveOnboardingStepStates(
          {
            libraryReady: Boolean(facts?.studioLibraryReady && facts.bootstrapConfigReady),
            providerReady: isOnboardingProviderReady({
              chatgptSignedIn: authStatus === 'logged_in',
              providers: capabilities ?? [],
              comfyConnected: isComfyConnected(
                outputSources as Parameters<typeof isComfyConnected>[0],
              ),
            }),
            providerExpired: authStatus === 'refresh_failed',
            stylePacks: installed?.filter((item) => item.kind === 'style-pack').length ?? 0,
          },
          progress,
        );
        return c.json({
          probe,
          readiness,
          chatgptAuth,
          progress,
          steps: ONBOARDING_SETUP_STEP_IDS.map((id) => ({ id, state: states[id] })),
          signIn: 'ChatGPT Sign in is a user action in Studio Settings.',
        });
      }
      // A tool read leaves first-language selection to the page. A language patch is explicit.
      case 'studio_settings':
        return get('/api/settings');
      case 'studio_update_settings': {
        const preferred = args.preferredWorkflow;
        if (preferred && preferred !== 'default') {
          const { owners } = await mcpRecipeCatalog(extensionHost);
          const available = Array.from(owners.values()).some(
            ({ enabled, workflow }) =>
              enabled &&
              (workflow.recipeId === preferred ||
                workflow.views?.some((view) => view.alias === preferred)),
          );
          if (!available)
            return c.json(
              { error: 'Choose default or an enabled workflow or view from studio_recipes.' },
              400,
            );
        }
        return send('PATCH', '/api/settings', args);
      }
      case 'studio_available_extensions': {
        const published = await get('/api/extensions/available');
        if (!storeDoor || !published.ok) return published;
        const listing = (await published.json()) as { sources?: unknown[] };
        return c.json({
          ...listing,
          sources: [...(listing.sources ?? []), ...(await storeDoor.sources())],
        });
      }
      case 'studio_gift':
        return c.json({ gift: (await storeDoor?.gift()) ?? null });
      case 'studio_install_extension': {
        if (storeDoor && (args.sourceId === 'store' || args.sourceId === 'gift')) {
          try {
            return c.json(await storeDoor.install(args.sourceId, String(args.extensionId)));
          } catch (error) {
            if (!(error instanceof StoreError)) throw error;
            return c.json(
              { error: error.message, code: error.code },
              STORE_ERROR_STATUS[error.code],
            );
          }
        }
        // ADR 0016: only the user installs, enables or trusts code. A code release is refused.
        const available = (await readJson('/api/extensions/available')) as {
          sources?: { id: string; extensions: { id: string; kind?: string }[] }[];
        } | null;
        const published = available?.sources
          ?.find((source) => source.id === args.sourceId)
          ?.extensions.find((entry) => entry.id === args.extensionId);
        const isCode =
          published?.kind === 'code' ||
          (await extensionHost?.isCodeExtension(String(args.extensionId)));
        if (isCode) return c.json(codeExtensionRefusal, 403);
        // Without explicit layers, an update keeps the layers already installed.
        const installed = args.layers
          ? null
          : ((await readJson('/api/extensions')) as {
              installedLayers?: Record<string, string[]>;
            } | null);
        return post('/api/extensions/install', {
          sourceId: args.sourceId,
          id: args.extensionId,
          layers: args.layers ?? installed?.installedLayers?.[String(args.extensionId)] ?? [],
        });
      }
      case 'studio_remove_extension': {
        if (await extensionHost?.isCodeExtension(String(args.extensionId)))
          return c.json(codeExtensionRefusal, 403);
        const response = await request(`/api/extensions/${String(args.extensionId)}`, {
          method: 'DELETE',
        });
        return response.ok ? c.json({ removed: args.extensionId }) : response;
      }
      case 'studio_extension_runtime': {
        const base = `/api/ext-host/extensions/${encodeURIComponent(String(args.extensionId))}/runtime`;
        if (!args.folders) return get(base);
        const status = await get(base);
        if (!status.ok) return status;
        const folders = await get(
          `${base}/folders${typeof args.modelId === 'string' ? `?modelId=${encodeURIComponent(args.modelId)}` : ''}`,
        );
        if (!folders.ok) return folders;
        const summary = (await status.json()) as Record<string, unknown>;
        return c.json({ ...summary, folderOptions: await folders.json() });
      }
      case 'studio_request_comfy_setup':
        // Only a request: Settings shows it; the user adds the preset and confirms the download.
        return post('/api/comfy/setup-requests', args);
      case 'studio_request_extension_runtime': {
        // Only a request: Settings shows it and the user confirms the download or removal there.
        const { extensionId, ...request } = args;
        return post(
          `/api/ext-host/extensions/${encodeURIComponent(String(extensionId))}/runtime/requests`,
          request,
        );
      }
      case 'studio_updates': {
        const response = await (args.check ? post('/api/updates/check') : get('/api/updates'));
        if (!response.ok) return response;
        const status = (await response.json()) as { showcase?: unknown[] };
        if (!status.showcase?.length) return c.json(status);
        // Agents read the scenes as text. The art never leaves Studio.
        const content = (await readJson('/api/updates/showcase')) as {
          showcases?: { showcase: UpdateShowcase }[];
        } | null;
        return c.json({
          ...status,
          showcase: (content?.showcases ?? []).map(({ showcase }) => ({
            version: showcase.version,
            scenes: showcase.scenes.map((scene) => ({
              title: showcaseText(scene.title, 'en'),
              text: showcaseText(scene.text, 'en'),
            })),
            ...(showcase.changes && { changes: showcaseText(showcase.changes, 'en') }),
          })),
        });
      }
      case 'studio_apply_update':
        return post('/api/updates/apply', { commit: args.commit, force: args.force });
    }
  });
  return routes;
}

/**
 * What agents learn about a custom provider (ADR 0017): never a key, a path or a full URL.
 * Built-in providers get nothing extra.
 */
function describeCustomProvider(providerId: string) {
  const record = getCustomProviderRecord(providerId);
  if (!record) return {};
  const { descriptor } = record;
  return {
    origin: 'custom' as const,
    kind: descriptor.kind,
    models: descriptor.models,
    tested: record.lastSuccessAt !== null,
    // Workflows run on it when it is tested and has every feature they require.
    features: descriptor.capabilities.features ?? [],
    host: customProviderHost(descriptor),
    // A ComfyUI workflow names the inputs Studio sets; the workflow itself never leaves Studio.
    ...(descriptor.kind === 'comfy-workflow' && {
      workflowInputs: Object.keys(descriptor.nodeMap).sort(),
      workflowControls: (descriptor.controls ?? []).map(({ key, label, type, default: value }) => ({
        key,
        label,
        type,
        default: value,
      })),
    }),
    ...customProviderCostEstimate(descriptor.cost, 1),
  };
}

/** The user's own price estimate, or null with a note when they declared none. */
function customProviderCostEstimate(
  cost: { perImage: number; currency: string } | undefined,
  count: number,
) {
  return cost
    ? {
        costEstimate: {
          source: 'user_declared' as const,
          perImage: cost.perImage,
          currency: cost.currency,
          total: Math.round(cost.perImage * count * 10_000) / 10_000,
        },
      }
    : { costEstimate: null, costNote: 'no price known' };
}
