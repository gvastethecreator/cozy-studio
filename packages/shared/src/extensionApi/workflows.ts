import { z } from 'zod';
import {
  isOutputDimensions,
  buildGenerationBackgroundInstruction,
  resolveOutputFidelity,
  resolveQualityPresetId,
  type GenerationOutputContract,
  type GenerationTaskSpec,
} from '../generationContracts';
import { workflowProvidersFor, getProviderManifest } from '../providers/registry';
import { providerMeetsRequirements } from '../providers/manifest';
import {
  createRecipeProviderDirectives,
  isRecipeProviderDirectives,
  type RecipeProviderDirectives,
} from '../recipeProviderDirectives';
import { isRecord } from '../types';
import type { WorkflowBuildInput, WorkflowSpecContribution } from './api';
import type { CodeExtensionWorkflow } from './manifest';

// Studio's checks on workflow extensions (ADR 0019 → Specs). An extension proposes; Studio checks
// every value against the manifest and builds the Generation Task Spec itself, so a workflow never
// picks a provider, a model, a file path or a Library location.

export const MAX_WORKFLOW_PROMPT_CHARS = 32_000;
export const MAX_WORKFLOW_DIRECTIVES_CHARS = 16_000;
const MAX_TEXT_CHARS = 2_000;
const MAX_LIST_ITEMS = 24;

export type WorkflowCheck<T> = { ok: true; value: T } | { ok: false; message: string };

const fail = (message: string): { ok: false; message: string } => ({ ok: false, message });

/** Compiles a workflow's `parameters` JSON Schema; null when it is not an object schema Studio reads. */
export function compileWorkflowParamsSchema(schema: unknown): z.ZodType | null {
  if (!isRecord(schema) || schema.type !== 'object') return null;
  try {
    return z.fromJSONSchema(schema as Parameters<typeof z.fromJSONSchema>[0]);
  } catch {
    return null;
  }
}

/** Checks `recipeParams` against the schema; the value has the schema defaults filled in. */
export function checkWorkflowParams(
  schema: z.ZodType,
  params: unknown,
): WorkflowCheck<Record<string, unknown>> {
  const parsed = schema.safeParse(params ?? {});
  if (parsed.success)
    return isRecord(parsed.data)
      ? { ok: true, value: parsed.data }
      : fail('recipeParams must be an object');
  const issue = parsed.error.issues[0];
  return fail(
    `recipeParams${issue?.path.length ? `.${issue.path.join('.')}` : ''}: ${issue?.message}`,
  );
}

/**
 * The saved controls that still fit the schema, for an image made with another `paramsVersion`
 * (load recipe, ADR 0019 → D-e). `dropped` names the keys the schema does not have, then the keys
 * whose value it refuses.
 */
export function partitionWorkflowParams(
  schema: z.ZodType,
  jsonSchema: unknown,
  controls: Record<string, unknown>,
): { params: Record<string, unknown>; dropped: string[] } {
  const known =
    isRecord(jsonSchema) && isRecord(jsonSchema.properties)
      ? new Set(Object.keys(jsonSchema.properties))
      : null;
  const params: Record<string, unknown> = {};
  const dropped: string[] = [];
  for (const [key, value] of Object.entries(controls))
    if (known && !known.has(key)) dropped.push(key);
    else params[key] = value;
  // Each pass removes the keys the schema names in its first issue per path; the loop is bounded.
  for (let pass = 0; pass < Object.keys(controls).length; pass += 1) {
    const parsed = schema.safeParse(params);
    if (parsed.success) break;
    const bad = new Set(
      parsed.error.issues.flatMap((issue) =>
        typeof issue.path[0] === 'string' && issue.path[0] in params ? [issue.path[0]] : [],
      ),
    );
    if (bad.size === 0) {
      for (const key of Object.keys(params)) {
        dropped.push(key);
        delete params[key];
      }
      break;
    }
    for (const key of bad) {
      dropped.push(key);
      delete params[key];
    }
  }
  return { params, dropped };
}

const hasOnlyKeys = (value: Record<string, unknown>, keys: readonly string[]) =>
  Object.keys(value).every((key) => keys.includes(key));

const isText = (value: unknown, max = MAX_TEXT_CHARS): value is string =>
  typeof value === 'string' && value.length <= max;

const isTextList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.length <= MAX_LIST_ITEMS && value.every((item) => isText(item));

/** Directives in `recipe-provider-directives/v1` for this recipe id, within the size cap. */
export function checkWorkflowDirectives(
  recipeId: string,
  value: unknown,
): WorkflowCheck<RecipeProviderDirectives> {
  if (!isRecipeProviderDirectives(value))
    return fail('directives must use recipe-provider-directives/v1');
  if (value.recipeId !== recipeId) return fail(`directives.recipeId must be ${recipeId}`);
  if (JSON.stringify(value).length > MAX_WORKFLOW_DIRECTIVES_CHARS)
    return fail(`directives exceed ${MAX_WORKFLOW_DIRECTIVES_CHARS} characters`);
  return { ok: true, value: createRecipeProviderDirectives(value) };
}

const CONTRIBUTION_KEYS = [
  'instructionFields',
  'dimensions',
  'task',
  'prompt',
  'negativePrompt',
  'directives',
  'quality',
  'references',
] as const;
const QUALITY_KEYS = ['style', 'color', 'materials', 'constraints', 'negative'] as const;

/**
 * Checks what a workflow's `buildSpec` answered. Unknown fields are refused rather than dropped,
 * so a workflow cannot reach provider options through a field Studio forgot to strip.
 */
export function checkWorkflowContribution(
  workflow: CodeExtensionWorkflow,
  input: WorkflowBuildInput,
  value: unknown,
): WorkflowCheck<WorkflowSpecContribution> {
  if (!isRecord(value)) return fail('buildSpec must answer an object');
  if (!hasOnlyKeys(value, CONTRIBUTION_KEYS))
    return fail(`buildSpec may answer only ${CONTRIBUTION_KEYS.join(', ')}`);
  const { task, prompt, negativePrompt, quality, references, dimensions, instructionFields } =
    value;
  if (
    workflow.conditionalInstructions
      ? !Array.isArray(instructionFields) ||
        !instructionFields.every((path) => workflow.instructionFields?.includes(path))
      : instructionFields !== undefined
  )
    return fail('instructionFields must select declared paths');
  if (dimensions !== undefined && !isOutputDimensions(dimensions))
    return fail('Invalid output dimensions');
  if (typeof task !== 'string' || !(workflow.tasks.supported as string[]).includes(task))
    return fail(`task must be one of ${workflow.tasks.supported.join(', ')}`);
  if (
    !isText(prompt, MAX_WORKFLOW_PROMPT_CHARS) ||
    (task !== 'model_generate' && prompt.trim() === '')
  )
    return fail(`prompt must be text of 1 to ${MAX_WORKFLOW_PROMPT_CHARS} characters`);
  if (negativePrompt != null && !isText(negativePrompt, MAX_WORKFLOW_PROMPT_CHARS))
    return fail('negativePrompt must be text');
  const directives = checkWorkflowDirectives(workflow.recipeId, value.directives);
  if (!directives.ok) return directives;
  if (
    quality !== undefined &&
    !(
      isRecord(quality) &&
      hasOnlyKeys(quality, QUALITY_KEYS) &&
      ['style', 'color', 'materials'].every(
        (key) => quality[key] == null || isText(quality[key]),
      ) &&
      ['constraints', 'negative'].every(
        (key) => quality[key] === undefined || isTextList(quality[key]),
      )
    )
  )
    return fail(`quality may hold only ${QUALITY_KEYS.join(', ')} as short texts`);
  const roles = references ?? [];
  if (
    !Array.isArray(roles) ||
    roles.length !== input.references.length ||
    !roles.every(
      (entry) =>
        isRecord(entry) &&
        hasOnlyKeys(entry, ['role', 'instruction']) &&
        (entry.role === 'input' || entry.role === 'reference') &&
        isText(entry.instruction) &&
        entry.instruction.trim() !== '',
    )
  )
    return fail(
      `references must give a role (input or reference) and an instruction for each of the ${input.references.length} references`,
    );
  if (
    workflow.reviewedEdit &&
    task === 'image_edit' &&
    (roles[0]?.role !== 'input' ||
      roles.slice(1).some((entry) => entry.role !== 'reference') ||
      (roles.length > 1 && !workflow.reviewedEdit.guide) ||
      roles.length > 2)
  )
    return fail('An edit needs the selected input first and at most one declared guide.');
  if (task === 'model_generate' && (roles.length !== 1 || roles[0].role !== 'input'))
    return fail('model_generate needs exactly one input image');
  const qualityValue = quality as WorkflowSpecContribution['quality'];
  return {
    ok: true,
    value: {
      ...(dimensions && { dimensions: { width: dimensions.width, height: dimensions.height } }),
      ...(workflow.conditionalInstructions && {
        instructionFields: workflow.instructionFields?.filter((path) =>
          (instructionFields as string[]).includes(path),
        ),
      }),
      task: task as WorkflowSpecContribution['task'],
      prompt: prompt.trim(),
      negativePrompt: typeof negativePrompt === 'string' ? negativePrompt.trim() || null : null,
      directives: directives.value,
      ...(qualityValue && { quality: qualityValue }),
      references: roles as NonNullable<WorkflowSpecContribution['references']>,
    },
  };
}

/** Match the built-in frame roles without disclosing the attachment name to buildSpec. */
export function workflowReferences(
  workflow: CodeExtensionWorkflow,
  attachments: readonly { id: string; name: string }[],
): WorkflowBuildInput['references'] {
  return attachments.map(({ id, name }) =>
    workflow.composer?.sequence && name.includes('(Anchor)') ? { id, anchor: true } : { id },
  );
}

/** Explicit native output wins. Then match checked workflow controls before the sheet default. */
export function workflowOutputBackground(
  workflow: CodeExtensionWorkflow,
  background: GenerationOutputContract['background'] = 'auto',
  params: Record<string, unknown> = {},
  choice?: 'workflow' | 'transparent',
): GenerationOutputContract['background'] {
  if (choice === 'transparent') return 'transparent';
  if (background !== 'auto') return background;
  for (const rule of workflow.output?.backgroundRules ?? []) {
    if (rule.ifUnset && choice !== undefined) continue;
    if (
      Object.entries(rule.when).every(
        ([key, value]) => Object.hasOwn(params, key) && params[key] === value,
      )
    )
      return rule.background;
  }
  const key = workflow.views?.find((view) => view.mode === params.mode)?.sheetFillParam;
  const fill = key && Object.hasOwn(params, key) ? params[key] : undefined;
  return workflow.output?.sheetFill || (typeof fill === 'string' && fill.trim())
    ? 'opaque'
    : background;
}

/**
 * Applies a checked contribution to a spec Studio built for the same request without a workflow:
 * the workflow's task, texts, directives and reference roles; Studio's provider, size and output.
 */
export function applyWorkflowContribution(
  spec: GenerationTaskSpec,
  workflow: CodeExtensionWorkflow,
  params: Record<string, unknown>,
  contribution: WorkflowSpecContribution,
  resolvedBackground?: GenerationOutputContract['background'],
) {
  if (contribution.dimensions) spec.output.dimensions = contribution.dimensions;
  else delete spec.output.dimensions;
  spec.task = contribution.task;
  if (spec.task === 'model_generate') spec.output.model = { format: 'glb' };
  else delete spec.output.model;
  spec.prompt = contribution.prompt;
  spec.negativePrompt = contribution.negativePrompt ?? spec.negativePrompt;
  spec.recipeId = workflow.recipeId;
  spec.recipeParams = params;
  spec.output.fidelity = workflow.output?.fidelity ?? 'standard';
  spec.output.background =
    resolvedBackground ?? workflowOutputBackground(workflow, spec.output.background, params);
  if (spec.quality) {
    spec.quality.qualityPresetId = resolveQualityPresetId(spec.task);
    spec.quality.constraints[0] = buildGenerationBackgroundInstruction(
      spec.output.background,
      spec.task === 'image_edit' || spec.assets.length > 0,
    );
  }
  contribution.references?.forEach((entry, index) => {
    const asset = spec.assets[index];
    // Studio may already require this image as an input, for example for direct upscaling.
    if (asset && asset.role !== 'input') asset.role = entry.role;
    const role = spec.quality?.referenceRoles[index];
    if (role) {
      role.role = entry.role;
      role.instruction = entry.instruction;
    }
  });
  const quality = contribution.quality;
  if (spec.quality && quality) {
    if (quality.style !== undefined) spec.quality.style = quality.style;
    if (quality.color !== undefined) spec.quality.color = quality.color;
    if (quality.materials !== undefined) spec.quality.materials = quality.materials;
    spec.quality.constraints.push(...(quality.constraints ?? []));
    spec.quality.negative.push(...(quality.negative ?? []));
  }
  spec.metadata = {
    ...spec.metadata,
    recipeProviderDirectives: contribution.directives,
    recipeModule: {
      id: workflow.recipeId,
      title: workflow.labels.en.title,
      defaultTask: workflow.tasks.default,
      supportedTasks: workflow.tasks.supported,
      supportedProviders: workflowProvidersFor(workflow.requires),
    },
  };
  return spec;
}

/**
 * Intake's check of a spec for an extension workflow, whoever built it: the task, the params, the
 * reference count and the directives. Null when the spec passes.
 */
export function checkExtensionWorkflowSpec(
  workflow: CodeExtensionWorkflow,
  schema: z.ZodType,
  spec: Pick<
    GenerationTaskSpec,
    'task' | 'recipeParams' | 'assets' | 'metadata' | 'output' | 'providerId'
  >,
  model?: string | null,
): string | null {
  if (!(workflow.tasks.supported as string[]).includes(spec.task))
    return `${workflow.labels.en.title} does not support task ${spec.task}.`;
  if (workflow.output?.fidelity === 'registered') {
    // Intake resolves the job provider first. Registered output implies PNG when the format
    // is unspecified, including on saved specs that predate the explicit fidelity field.
    if (
      resolveOutputFidelity(spec.output, workflow.recipeId) !== 'registered' ||
      (spec.output.mimeType != null && spec.output.mimeType !== 'image/png')
    )
      return `${workflow.labels.en.title} requires a registered, lossless PNG output.`;
  }
  if (
    spec.task === 'model_generate' &&
    (!workflow.requires?.features?.includes('model_output') ||
      spec.assets.length !== 1 ||
      spec.assets[0]?.role !== 'input' ||
      spec.output.model?.format !== 'glb' ||
      spec.output.count !== 1)
  )
    return 'model_generate needs model_output, one input image and one GLB result.';
  if (workflow.requires || workflow.output?.fidelity === 'registered') {
    const provider = getProviderManifest(spec.providerId);
    if (!provider || !providerMeetsRequirements(provider, workflow.requires, model))
      return workflow.output?.fidelity === 'registered'
        ? `${workflow.labels.en.title} requires a compatible map provider.`
        : `${workflow.labels.en.title} requires a compatible provider.`;
  }
  const params = checkWorkflowParams(schema, spec.recipeParams ?? {});
  if (!params.ok) return params.message;
  const max = workflow.references?.max ?? 0;
  const references = spec.assets.filter(
    (asset) => asset.role === 'input' || asset.role === 'reference',
  ).length;
  if (references > max)
    return `${workflow.labels.en.title} takes at most ${max} reference image${max === 1 ? '' : 's'}.`;
  const mask = spec.assets.some((asset) => asset.role === 'mask');
  if (mask && (!workflow.reviewedEdit?.mask || spec.task !== 'image_edit'))
    return 'This workflow does not accept masks.';
  if (workflow.reviewedEdit && spec.task === 'image_edit') {
    const [source, extra] = spec.assets;
    if (
      source?.role !== 'input' ||
      spec.assets.length > 2 ||
      (extra &&
        !(extra.role === 'mask' || (extra.role === 'reference' && workflow.reviewedEdit.guide))) ||
      spec.output.mimeType !== 'image/png'
    )
      return 'An edit needs PNG output, the selected input first and at most one declared guide or mask.';
  }
  const directives = spec.metadata.recipeProviderDirectives;
  if (directives != null) {
    const checked = checkWorkflowDirectives(workflow.recipeId, directives);
    if (!checked.ok) return checked.message;
  }
  return null;
}
