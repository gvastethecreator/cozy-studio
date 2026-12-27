import { normalizeWorkspaceId } from './workspaceContracts';
import { getGenerationRequirement } from './generationRequirements';
import { isRecord, type CatalogImage } from './types';

const GENERATION_TASK_SPEC_VERSION = 'generation-task-spec/v1' as const;

const GENERATION_TASK_KINDS = [
  'image_generate',
  'image_edit',
  'style_preset_card',
  'sprite_sheet',
  'texture_generate',
  'model_generate',
] as const;

export type GenerationTaskKind = (typeof GENERATION_TASK_KINDS)[number];

export const BUILT_IN_GENERATION_PROVIDERS = [
  'codex',
  'chatgpt',
  'grok',
  'google',
  'antigravity',
  'fal',
  'neon',
  'openai',
  'replicate',
  'comfy',
  'dry_run',
] as const;

export type BuiltInGenerationProvider = (typeof BUILT_IN_GENERATION_PROVIDERS)[number];
export type GenerationProviderId = BuiltInGenerationProvider | (string & {});

export type ProviderRuntimeKind =
  | 'codex_app_server'
  | 'agent_cli'
  | 'hosted_api'
  | 'subscription_http'
  | 'local_workflow'
  | 'dry_run';

export type CompiledProviderPayloadKind =
  | 'codex_prompt'
  | 'agent_cli_prompt'
  | 'api_request'
  | 'comfy_workflow'
  | 'dry_run';

const GENERATION_QUALITY_PRESET_IDS = [
  'image_general',
  'image_edit',
  'style_reference',
  'sprite_sheet',
  'texture',
  'product_or_ui_asset',
] as const;

export type GenerationQualityPresetId = (typeof GENERATION_QUALITY_PRESET_IDS)[number];

/** Resolve after the workflow has chosen the task, including edits of a supplied image. */
export function resolveQualityPresetId(
  task: GenerationTaskKind,
  recipePreset?: GenerationQualityPresetId,
): GenerationQualityPresetId {
  if (task === 'image_edit') return 'image_edit';
  if (task === 'sprite_sheet') return 'sprite_sheet';
  if (task === 'texture_generate') return 'texture';
  // A 3D provider wants one centered object on a clean background (ADR 0023).
  if (task === 'model_generate') return 'product_or_ui_asset';
  if (recipePreset) return recipePreset;
  if (task === 'style_preset_card') return 'product_or_ui_asset';
  return 'image_general';
}

export function liveEditSource(image: CatalogImage | null, workspaceId: string | null | undefined) {
  return workspaceId &&
    image &&
    !image.isDeleted &&
    image.sourceExists !== false &&
    normalizeWorkspaceId(image.workspaceId) === workspaceId
    ? image
    : null;
}

export interface GenerationTaskAssetRef {
  role: 'input' | 'reference' | 'mask' | 'control' | 'external_output';
  name: string;
  dataUrl?: string;
  catalogId?: string;
  /** Local provenance of a reviewed edit, never a substitute for its encoded bytes. */
  sourceCatalogId?: string;
  sourceExtensionId?: string;
  localPath?: string;
  sourceUrl?: string;
  strength?: number;
}

export interface GenerationReferenceRoleInstruction {
  assetName?: string | null;
  role: GenerationTaskAssetRef['role'];
  instruction: string;
}

export interface GenerationQualityIntent {
  qualityPresetId: GenerationQualityPresetId | null;
  subject: string | null;
  composition: string | null;
  style: string | null;
  lighting: string | null;
  color: string | null;
  materials: string | null;
  constraints: string[];
  negative: string[];
  referenceRoles: GenerationReferenceRoleInstruction[];
}

/**
 * How closely an output keeps the input's pixels, independent of the provider.
 * - `standard`: a provider may clean up noise and grain.
 * - `source`: keep source detail, texture and exact layout; no cleanup pass.
 * - `registered`: a lossless PNG map with 1:1 pixel registration to the input and exact values.
 */
export type GenerationOutputFidelity = 'standard' | 'source' | 'registered';

/** The 3D model a `model_generate` result carries beside its preview picture (ADR 0023). */
export interface GenerationModelOutput {
  format: 'glb';
}

/** `model_generate` makes a 3D model from one image; its prompt may be empty (ADR 0023). */
export function isPromptOptionalTask(task: GenerationTaskKind) {
  return task === 'model_generate';
}

export interface GenerationOutputContract {
  dimensions?: { width: number; height: number };
  background: 'auto' | 'opaque' | 'transparent';
  count: number;
  aspectRatio: string | null;
  imageSize: string | null;
  mimeType: string | null;
  requiresLocalAsset: boolean;
  requiresCatalogEntry: boolean;
  requiresExactPath: boolean;
  /** Set by the workflow on new specs. Read it through `resolveOutputFidelity`. */
  fidelity?: GenerationOutputFidelity;
  /** Set only for `model_generate`: the result is a preview picture plus this model. */
  model?: GenerationModelOutput;
}

export function isOutputDimensions(value: unknown): value is { width: number; height: number } {
  if (!isRecord(value)) return false;
  const { width, height } = value;
  return (
    typeof width === 'number' &&
    typeof height === 'number' &&
    Number.isInteger(width) &&
    Number.isInteger(height) &&
    width > 0 &&
    height > 0 &&
    width <= 8192 &&
    height <= 8192 &&
    width * height <= 16777216
  );
}

// Specs written before `output.fidelity` existed carry only the workflow id. These are the
// built-in workflows that needed more than `standard` then. Frozen: it only reads old specs.
const LEGACY_OUTPUT_FIDELITY: Readonly<Record<string, GenerationOutputFidelity>> = {
  remaster: 'source',
  spritesheet: 'source',
  'sprite-atlas': 'source',
  'animation-sequence': 'source',
  'visual-perception': 'registered',
};

export function resolveOutputFidelity(
  output: Pick<GenerationOutputContract, 'fidelity'> | null | undefined,
  recipeId: string | null | undefined,
): GenerationOutputFidelity {
  if (output?.fidelity) return output.fidelity;
  return recipeId && Object.hasOwn(LEGACY_OUTPUT_FIDELITY, recipeId)
    ? LEGACY_OUTPUT_FIDELITY[recipeId]!
    : 'standard';
}

/** One instruction for prompt previews and provider requests, without guessing intent from keywords. */
export function buildGenerationBackgroundInstruction(
  background: GenerationOutputContract['background'],
  hasInputImage: boolean,
) {
  if (background === 'transparent') {
    return 'Background: remove the surrounding backdrop and use native transparent alpha in PNG. Keep the requested subject and relevant props. This takes priority over automatic workflow backgrounds or scenery. Do not paint a solid fill, chroma key, checkerboard, or simulated transparency pattern.';
  }
  if (background === 'opaque') {
    return 'Background: use the explicitly selected solid background. Keep the requested subject and apply the chosen fill.';
  }
  return hasInputImage
    ? 'Background: maintain the primary input background and its existing alpha. Follow explicit background or environment changes in the user request or selected action. Do not replace it with an automatic studio fill.'
    : 'Background: follow the background or environment described in the user request and selected action. Use the workflow background only when neither specifies one. If the request calls for no background, use native transparent alpha rather than a painted checkerboard.';
}

export interface GenerationTaskSpec {
  id: string;
  version: typeof GENERATION_TASK_SPEC_VERSION;
  task: GenerationTaskKind;
  providerId: GenerationProviderId | null;
  prompt: string;
  negativePrompt: string | null;
  recipeId: string | null;
  recipeParams: Record<string, unknown> | null;
  stylePresetId: string | null;
  assets: GenerationTaskAssetRef[];
  quality: GenerationQualityIntent | null;
  output: GenerationOutputContract;
  metadata: Record<string, unknown>;
}

export interface CreateGenerationTaskSpecInput {
  id: string;
  task: GenerationTaskKind;
  providerId?: GenerationProviderId | null;
  prompt: string;
  negativePrompt?: string | null;
  recipeId?: string | null;
  recipeParams?: Record<string, unknown> | null;
  stylePresetId?: string | null;
  assets?: GenerationTaskAssetRef[];
  quality?: Partial<GenerationQualityIntent> | null;
  output?: Partial<GenerationOutputContract>;
  metadata?: Record<string, unknown>;
}

export interface ProviderSessionContract {
  id: string;
  providerId: GenerationProviderId;
  version: string;
  stableInstructions: string[];
  outputRules: string[];
}

export interface CreateProviderSessionContractInput {
  id: string;
  providerId: GenerationProviderId;
  version?: string;
  stableInstructions?: string[];
  outputRules?: string[];
}

export interface CompiledProviderInput<TPayload = unknown> {
  providerId: GenerationProviderId;
  contractId: string | null;
  sourceSpecId: string;
  task: GenerationTaskKind;
  payloadKind: CompiledProviderPayloadKind;
  payload: TPayload;
  audit: {
    compact: boolean;
    omittedStableInstructions: boolean;
    estimatedPromptChars: number | null;
  };
}

export type GenerationTaskSpecValidationCode =
  | 'invalid_task_spec'
  | 'invalid_spec_id'
  | 'invalid_batch_id'
  | 'invalid_task'
  | 'invalid_provider'
  | 'invalid_prompt'
  | 'invalid_asset'
  | 'inline_asset_not_hydrated';

export interface GenerationTaskSpecValidationIssue {
  code: GenerationTaskSpecValidationCode;
  message: string;
  field: string;
  safeDetails?: Record<string, unknown>;
}

export interface GenerationTaskSpecValidationOptions {
  requireLocalRunIds?: boolean;
  requireHydratedAssets?: boolean;
  expectedProviderId?: GenerationProviderId | null;
}

export interface ProviderInputMetrics {
  sourceSpecChars: number;
  compiledInputChars: number;
  compiledPayloadChars: number;
  estimatedPromptChars: number | null;
  assetRefCount: number;
  inlineAssetBytesPresent: boolean;
  providerSessionContractId: string | null;
}

export interface CreateCompiledProviderInputArgs<TPayload = unknown> {
  providerId: GenerationProviderId;
  contract?: ProviderSessionContract | null;
  sourceSpec: GenerationTaskSpec;
  payloadKind: CompiledProviderPayloadKind;
  payload: TPayload;
  compact?: boolean;
  omittedStableInstructions?: boolean;
  estimatedPromptChars?: number | null;
}

const DEFAULT_OUTPUT_CONTRACT: GenerationOutputContract = {
  background: 'opaque',
  count: 1,
  aspectRatio: null,
  imageSize: null,
  mimeType: null,
  requiresLocalAsset: true,
  requiresCatalogEntry: true,
  requiresExactPath: true,
};

const GENERATION_QUALITY_PRESET_GUIDANCE = {
  image_general: ['Readable subject, coherent lighting, clean composition, artifact-free output.'],
  image_edit: [
    'Preserve source identity and structure; apply requested edits without unintended restyling.',
  ],
  style_reference: [
    'Transfer style, palette, mood, and medium cues without copying unwanted reference artifacts.',
  ],
  sprite_sheet: ['Keep identity, scale, silhouette, and frame separation consistent and readable.'],
  texture: [
    'Prioritize seamless continuity, material fidelity, reusable detail, and no hard borders.',
  ],
  product_or_ui_asset: [
    'Centered inspectable asset, clean edges, readable materials, minimal background clutter.',
  ],
} satisfies Record<GenerationQualityPresetId, string[]>;

function cleanOptionalString(value: string | null | undefined) {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

function cleanStringList(value: string[] | null | undefined) {
  return (value ?? []).flatMap((item) => {
    const trimmed = item.trim();
    return trimmed ? [trimmed] : [];
  });
}

function cleanReferenceRoleInstructions(
  value: GenerationReferenceRoleInstruction[] | null | undefined,
) {
  return (value ?? []).flatMap((item) => {
    const instruction = item.instruction.trim();
    if (!instruction) return [];
    return [
      {
        role: item.role,
        assetName: cleanOptionalString(item.assetName),
        instruction,
      },
    ];
  });
}

function normalizeQualityIntent(
  quality: Partial<GenerationQualityIntent> | null | undefined,
): GenerationQualityIntent | null {
  if (!quality) return null;
  return {
    qualityPresetId: quality.qualityPresetId ?? null,
    subject: cleanOptionalString(quality.subject),
    composition: cleanOptionalString(quality.composition),
    style: cleanOptionalString(quality.style),
    lighting: cleanOptionalString(quality.lighting),
    color: cleanOptionalString(quality.color),
    materials: cleanOptionalString(quality.materials),
    constraints: cleanStringList(quality.constraints),
    negative: cleanStringList(quality.negative),
    referenceRoles: cleanReferenceRoleInstructions(quality.referenceRoles),
  };
}

export function isGenerationTaskKind(value: string): value is GenerationTaskKind {
  return GENERATION_TASK_KINDS.includes(value as GenerationTaskKind);
}

function jsonChars(value: unknown) {
  return JSON.stringify(value).length;
}

function readMetadataString(metadata: Record<string, unknown>, key: string) {
  const value = metadata[key];
  return typeof value === 'string' ? value.trim() : '';
}

function hasAssetLocation(asset: GenerationTaskAssetRef) {
  return Boolean(asset.dataUrl?.trim() || asset.localPath?.trim() || asset.sourceUrl?.trim());
}

function hasInlineAssetBytes(asset: GenerationTaskAssetRef) {
  return /^data:image\/[^;]+;base64,/i.test(asset.dataUrl?.trim() ?? '');
}

export function createGenerationTaskSpec({
  id,
  task,
  providerId = null,
  prompt,
  negativePrompt = null,
  recipeId = null,
  recipeParams = null,
  stylePresetId = null,
  assets = [],
  quality = null,
  output = {},
  metadata = {},
}: CreateGenerationTaskSpecInput): GenerationTaskSpec {
  const cleanedPrompt = prompt.trim();
  if (!cleanedPrompt && !isPromptOptionalTask(task)) {
    throw new Error('Generation Task Spec requires a prompt.');
  }
  const { model: _model, ...imageOutput } = output;

  return {
    id,
    version: GENERATION_TASK_SPEC_VERSION,
    task,
    providerId,
    prompt: cleanedPrompt,
    negativePrompt: cleanOptionalString(negativePrompt),
    recipeId: cleanOptionalString(recipeId),
    recipeParams,
    stylePresetId: cleanOptionalString(stylePresetId),
    assets,
    quality: normalizeQualityIntent(quality),
    output: {
      ...DEFAULT_OUTPUT_CONTRACT,
      ...imageOutput,
      ...(task === 'model_generate' ? { model: { format: 'glb' as const } } : {}),
      background: output.background ?? DEFAULT_OUTPUT_CONTRACT.background,
      count: output.count ?? DEFAULT_OUTPUT_CONTRACT.count,
      aspectRatio: output.aspectRatio ?? DEFAULT_OUTPUT_CONTRACT.aspectRatio,
      imageSize: output.imageSize ?? DEFAULT_OUTPUT_CONTRACT.imageSize,
      mimeType: output.mimeType ?? DEFAULT_OUTPUT_CONTRACT.mimeType,
      requiresLocalAsset: output.requiresLocalAsset ?? DEFAULT_OUTPUT_CONTRACT.requiresLocalAsset,
      requiresCatalogEntry:
        output.requiresCatalogEntry ?? DEFAULT_OUTPUT_CONTRACT.requiresCatalogEntry,
      requiresExactPath: output.requiresExactPath ?? DEFAULT_OUTPUT_CONTRACT.requiresExactPath,
    },
    metadata,
  };
}

export function createProviderSessionContract({
  id,
  providerId,
  version = 'v1',
  stableInstructions = [],
  outputRules = [],
}: CreateProviderSessionContractInput): ProviderSessionContract {
  return {
    id,
    providerId,
    version,
    stableInstructions: stableInstructions.flatMap((item) => {
      const trimmed = item.trim();
      return trimmed ? [trimmed] : [];
    }),
    outputRules: outputRules.flatMap((item) => {
      const trimmed = item.trim();
      return trimmed ? [trimmed] : [];
    }),
  };
}

export function createCompiledProviderInput<TPayload>({
  providerId,
  contract = null,
  sourceSpec,
  payloadKind,
  payload,
  compact = true,
  omittedStableInstructions = Boolean(contract),
  estimatedPromptChars = null,
}: CreateCompiledProviderInputArgs<TPayload>): CompiledProviderInput<TPayload> {
  return {
    providerId,
    contractId: contract?.id ?? null,
    sourceSpecId: sourceSpec.id,
    task: sourceSpec.task,
    payloadKind,
    payload,
    audit: {
      compact,
      omittedStableInstructions,
      estimatedPromptChars,
    },
  };
}

export function validateGenerationTaskSpec(
  spec: GenerationTaskSpec | null | undefined,
  options: GenerationTaskSpecValidationOptions = {},
): GenerationTaskSpecValidationIssue[] {
  const issues: GenerationTaskSpecValidationIssue[] = [];
  if (!spec) {
    return [
      {
        code: 'invalid_task_spec',
        message: 'Generation Task Spec is required.',
        field: 'sourceSpec',
      },
    ];
  }

  if (spec.version !== GENERATION_TASK_SPEC_VERSION) {
    issues.push({
      code: 'invalid_task_spec',
      message: 'Generation Task Spec version is unsupported.',
      field: 'sourceSpec.version',
      safeDetails: { version: spec.version },
    });
  }

  if (typeof spec.id !== 'string' || !spec.id.trim()) {
    issues.push({
      code: 'invalid_spec_id',
      message: 'Generation Task Spec id is required.',
      field: 'sourceSpec.id',
    });
  } else if (options.requireLocalRunIds && !/^spec-batch-[a-z0-9-]+$/i.test(spec.id)) {
    issues.push({
      code: 'invalid_spec_id',
      message: 'Local queued Generation Task Spec ids must use the spec-batch-* format.',
      field: 'sourceSpec.id',
      safeDetails: { specId: spec.id },
    });
  }

  if (!isGenerationTaskKind(spec.task)) {
    issues.push({
      code: 'invalid_task',
      message: 'Generation Task must use a provider-independent task kind.',
      field: 'sourceSpec.task',
      safeDetails: { task: spec.task },
    });
  }

  if (spec.providerId !== null && typeof spec.providerId !== 'string') {
    issues.push({
      code: 'invalid_provider',
      message: 'Generation Provider id must be a string or null.',
      field: 'sourceSpec.providerId',
    });
  }
  if (
    options.expectedProviderId !== undefined &&
    spec.providerId !== null &&
    spec.providerId !== options.expectedProviderId
  ) {
    issues.push({
      code: 'invalid_provider',
      message: 'Generation Task Spec providerId must match the job providerId.',
      field: 'sourceSpec.providerId',
      safeDetails: {
        sourceSpecProviderId: spec.providerId,
        expectedProviderId: options.expectedProviderId,
      },
    });
  }

  if (
    typeof spec.prompt !== 'string' ||
    (!spec.prompt.trim() && !(isGenerationTaskKind(spec.task) && isPromptOptionalTask(spec.task)))
  ) {
    issues.push({
      code: 'invalid_prompt',
      message: 'Generation Task Spec prompt is required.',
      field: 'sourceSpec.prompt',
    });
  }

  const requirement = getGenerationRequirement({
    recipeId: spec.recipeId,
    prompt: typeof spec.prompt === 'string' ? spec.prompt : '',
    referenceCount: Array.isArray(spec.assets)
      ? spec.assets.filter(
          (asset) => asset && (asset.role === 'input' || asset.role === 'reference'),
        ).length
      : 0,
    recipeParams: isRecord(spec.recipeParams) ? spec.recipeParams : null,
    task: spec.task,
    stylePresetId: spec.stylePresetId,
  });
  if (requirement) {
    issues.push({
      code: 'invalid_task_spec',
      message: requirement.message,
      field: `sourceSpec.${requirement.field === 'source' ? 'assets' : requirement.field === 'styles' ? 'recipeParams' : 'prompt'}`,
    });
  }

  const metadata = isRecord(spec.metadata) ? spec.metadata : {};
  if (!isRecord(spec.metadata)) {
    issues.push({
      code: 'invalid_task_spec',
      message: 'Generation Task Spec metadata must be an object.',
      field: 'sourceSpec.metadata',
    });
  }

  const batchId = readMetadataString(metadata, 'batchId');
  if (options.requireLocalRunIds || batchId) {
    if (!batchId) {
      issues.push({
        code: 'invalid_batch_id',
        message: 'Local queued Generation Task Specs require metadata.batchId.',
        field: 'sourceSpec.metadata.batchId',
      });
    } else if (!/^batch-[a-z0-9-]+$/i.test(batchId)) {
      issues.push({
        code: 'invalid_batch_id',
        message: 'Local queued batch ids must use the batch-* format.',
        field: 'sourceSpec.metadata.batchId',
        safeDetails: { batchId },
      });
    }
  }

  if (
    !isRecord(spec.output) ||
    !['auto', 'opaque', 'transparent'].includes(spec.output.background ?? 'opaque')
  ) {
    issues.push({
      code: 'invalid_task_spec',
      field: 'sourceSpec.output.background',
      message: 'Output background must be auto, opaque, or transparent.',
    });
  }

  if (
    isRecord(spec.output) &&
    spec.output.dimensions !== undefined &&
    !isOutputDimensions(spec.output.dimensions)
  ) {
    issues.push({
      code: 'invalid_task_spec',
      field: 'sourceSpec.output.dimensions',
      message:
        'Output dimensions must be positive whole pixels up to 8192 per side and 16 megapixels.',
    });
  }

  if (!Array.isArray(spec.assets)) {
    issues.push({
      code: 'invalid_asset',
      message: 'Generation Task Spec assets must be an array.',
      field: 'sourceSpec.assets',
    });
    return issues;
  }

  spec.assets.forEach((asset, index) => {
    const field = `sourceSpec.assets.${index}`;
    if (!isRecord(asset)) {
      issues.push({
        code: 'invalid_asset',
        message: 'Generation Task asset must be an object.',
        field,
      });
      return;
    }
    if (typeof asset.name !== 'string' || !asset.name.trim()) {
      issues.push({
        code: 'invalid_asset',
        message: 'Generation Task asset name is required.',
        field: `${field}.name`,
      });
    }
    // At intake a provider extension can name a Library entry without sending a file path.
    // Only Studio resolves it, and the second validation still requires a hydrated asset.
    const catalogOnly =
      !options.requireHydratedAssets &&
      typeof spec.providerId === 'string' &&
      spec.providerId.includes('/') &&
      typeof asset.catalogId === 'string' &&
      !!asset.catalogId.trim();
    if (!catalogOnly && !hasAssetLocation(asset)) {
      issues.push({
        code: 'invalid_asset',
        message: 'Generation Task asset requires dataUrl, localPath, or sourceUrl.',
        field,
        safeDetails: { role: asset.role, name: asset.name },
      });
    }
    if (options.requireHydratedAssets && hasInlineAssetBytes(asset)) {
      issues.push({
        code: 'inline_asset_not_hydrated',
        message: 'Inline image asset must be persisted to localPath before provider execution.',
        field: `${field}.dataUrl`,
        safeDetails: { role: asset.role, name: asset.name },
      });
    }
  });

  if (spec.task === 'model_generate') {
    const inputs = spec.assets.filter((asset) => isRecord(asset) && asset.role === 'input');
    if (inputs.length !== 1 || spec.assets.length !== 1) {
      issues.push({
        code: 'invalid_asset',
        message: 'A 3D model task takes exactly one input image and no other image.',
        field: 'sourceSpec.assets',
      });
    }
    if (spec.output.model?.format !== 'glb') {
      issues.push({
        code: 'invalid_task_spec',
        message: 'A 3D model task needs output.model with format glb.',
        field: 'sourceSpec.output.model',
      });
    }
  } else if (spec.output.model !== undefined) {
    issues.push({
      code: 'invalid_task_spec',
      message: 'Only a 3D model task can ask for output.model.',
      field: 'sourceSpec.output.model',
    });
  }

  return issues;
}

function pushUniqueSection(lines: string[], seen: Set<string>, label: string, value: string) {
  const cleanedValue = value.trim();
  if (!cleanedValue) return;
  const key = `${label}:${cleanedValue}`.toLowerCase();
  if (seen.has(key)) return;
  seen.add(key);
  lines.push(`- ${label}: ${cleanedValue}`);
}

export function composeGenerationQualityPromptSections(sourceSpec: GenerationTaskSpec) {
  const quality = sourceSpec.quality;
  if (!quality) return [];

  const sections: string[] = [];
  const lines: string[] = [];
  const seen = new Set<string>();

  if (quality.qualityPresetId) {
    const presetGuidance = GENERATION_QUALITY_PRESET_GUIDANCE[quality.qualityPresetId];
    sections.push('Quality preset:', quality.qualityPresetId);
    for (const item of presetGuidance) pushUniqueSection(lines, seen, 'Preset guidance', item);
  }

  pushUniqueSection(lines, seen, 'Subject', quality.subject ?? '');
  pushUniqueSection(lines, seen, 'Composition', quality.composition ?? '');
  pushUniqueSection(lines, seen, 'Style', quality.style ?? '');
  pushUniqueSection(lines, seen, 'Lighting', quality.lighting ?? '');
  pushUniqueSection(lines, seen, 'Color', quality.color ?? '');
  pushUniqueSection(lines, seen, 'Materials', quality.materials ?? '');
  for (const constraint of quality.constraints) {
    pushUniqueSection(lines, seen, 'Constraint', constraint);
  }
  for (const avoid of quality.negative) {
    pushUniqueSection(lines, seen, 'Avoid', avoid);
  }
  for (const referenceRole of quality.referenceRoles) {
    const assetLabel = referenceRole.assetName ? `${referenceRole.assetName} ` : '';
    pushUniqueSection(
      lines,
      seen,
      'Reference role',
      `${assetLabel}(${referenceRole.role}): ${referenceRole.instruction}`,
    );
  }

  if (lines.length > 0) {
    sections.push('Quality intent:', ...lines);
  }

  return sections;
}

export function createProviderInputMetrics(
  sourceSpec: GenerationTaskSpec,
  compiledInput: CompiledProviderInput,
): ProviderInputMetrics {
  return {
    sourceSpecChars: jsonChars(sourceSpec),
    compiledInputChars: jsonChars(compiledInput),
    compiledPayloadChars: jsonChars(compiledInput.payload),
    estimatedPromptChars: compiledInput.audit.estimatedPromptChars,
    assetRefCount: sourceSpec.assets.length,
    inlineAssetBytesPresent: sourceSpec.assets.some(hasInlineAssetBytes),
    providerSessionContractId: compiledInput.contractId,
  };
}
