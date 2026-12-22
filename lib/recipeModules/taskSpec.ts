import {
  buildGenerationBackgroundInstruction,
  createGenerationTaskSpec,
  isPromptOptionalTask,
  type GenerationProviderId,
  resolveQualityPresetId,
  type GenerationTaskAssetRef,
  type GenerationTaskKind,
} from '../../packages/shared/src/generationContracts';
import { resolveCodexHttpImageSize } from '../../packages/shared/src/codexExecutionContract';
import { normalizeGoogleImageSizeTier } from '../../packages/shared/src/googleImageContract';
import { isCustomProviderId } from '../../packages/shared/src/customProviders';
import { getProviderManifest } from '../../packages/shared/src/providers/registry';
import type { Attachment, ImageGenerationConfig } from '../../types';
import {
  projectGenerationBackgroundParams,
  resolveGenerationBackground,
} from '../generationBackground';
import type { GenerationVariationScope } from '../generationVariation';
import { isRecipeProviderSupported, isRecipeTaskSupported, validateRecipeParams } from './params';
import { defaultRecipe } from './default';
import { enabledExtensionWorkflow } from '../recipeIds';
import { getRecipeBehavior, getRecipeOutputFidelity } from './registry';
import type {
  RecipeBehavior,
  RecipeDirectiveContext,
  RecipeModule,
  RecipeParams,
  RecipePlan,
} from './types';

export interface BuildGenerationTaskSpecFromRecipeArgs {
  id: string;
  providerId?: GenerationProviderId | null;
  config: ImageGenerationConfig;
  task?: GenerationTaskKind;
}

type RecipeConfig = Pick<ImageGenerationConfig, 'recipeId' | 'recipeParams'>;

function resolveBehavior(recipeId: string | null | undefined): RecipeBehavior {
  return getRecipeBehavior(recipeId) ?? defaultRecipe;
}

function isInlineAttachmentDataUrl(value: string | null | undefined) {
  return /^data:image\/[^;]+;base64,/i.test(value?.trim() ?? '');
}

function resolveRecipeAttachmentAssetLocation(
  attachment: Attachment,
): Pick<GenerationTaskAssetRef, 'dataUrl' | 'localPath' | 'sourceUrl'> {
  const localPath = attachment.localPath?.trim();
  if (localPath) return { localPath };

  const explicitSourceUrl = attachment.sourceUrl?.trim();
  if (explicitSourceUrl) return { sourceUrl: explicitSourceUrl };

  const attachmentSource = attachment.dataUrl.trim();
  if (isInlineAttachmentDataUrl(attachmentSource)) return { dataUrl: attachmentSource };
  if (/^https?:\/\//i.test(attachmentSource) || attachmentSource.startsWith('/')) {
    return { sourceUrl: attachmentSource };
  }

  return { dataUrl: attachmentSource };
}

export function buildRecipeProviderDirectives(
  module: RecipeModule,
  params: RecipeParams | null | undefined,
  context: RecipeDirectiveContext = { referenceCount: 0 },
) {
  return resolveBehavior(module.id).directives(params ?? {}, context);
}

export function resolveRecipeVariationScope(config: RecipeConfig): GenerationVariationScope {
  const workflow = enabledExtensionWorkflow(config.recipeId);
  if (workflow) return workflow.variation ?? 'open';
  const behavior = getRecipeBehavior(config.recipeId);
  return (
    behavior?.variationScope?.(config.recipeParams ?? {}) ?? behavior?.module.variation ?? 'open'
  );
}

/** The first attachment is the image being edited, or the identity source, for some recipes. */
export function resolveRecipeAttachmentRole(config: RecipeConfig, index: number) {
  return (
    resolveBehavior(config.recipeId).attachmentRole?.(config.recipeParams ?? {}, index) ??
    ('reference' as const)
  );
}

function planValue<T>(value: T | undefined, fallback: T) {
  return value === undefined ? fallback : value;
}

export interface WorkflowSpecIssue {
  code: 'workflow_task_unsupported' | 'workflow_provider_unsupported' | 'workflow_params_invalid';
  field: 'sourceSpec.task' | 'sourceSpec.providerId' | 'sourceSpec.recipeParams';
  message: string;
}

/**
 * Checks a Generation Task Spec against its workflow module: the task, the provider and the
 * params. Job intake and every client run the same check. A spec without a registered workflow
 * has nothing to check.
 */
export function validateWorkflowSpec(spec: {
  recipeId?: string | null;
  task: GenerationTaskKind;
  providerId?: GenerationProviderId | null;
  recipeParams?: Record<string, unknown> | null;
}): WorkflowSpecIssue | null {
  const module = getRecipeBehavior(spec.recipeId)?.module;
  if (!module) return null;
  if (!isRecipeTaskSupported(module, spec.task)) {
    return {
      code: 'workflow_task_unsupported',
      field: 'sourceSpec.task',
      message: `Workflow ${module.id} does not support task ${spec.task}.`,
    };
  }
  if (!isRecipeProviderSupported(module, spec.providerId)) {
    return {
      code: 'workflow_provider_unsupported',
      field: 'sourceSpec.providerId',
      message: `Workflow ${module.id} does not support provider ${spec.providerId}.`,
    };
  }
  const validation = validateRecipeParams(module, spec.recipeParams ?? null);
  return validation.valid
    ? null
    : {
        code: 'workflow_params_invalid',
        field: 'sourceSpec.recipeParams',
        message: validation.errors[0]!,
      };
}

export function buildGenerationTaskSpecFromRecipe({
  id,
  providerId = null,
  config,
  task,
}: BuildGenerationTaskSpecFromRecipeArgs) {
  const definition = getRecipeBehavior(config.recipeId);
  const module = definition?.module;
  const behavior: RecipeBehavior = definition ?? defaultRecipe;
  const referenceCount = config.attachments.length;
  const mimeType = config.outputMimeType ?? 'image/png';
  const params = projectGenerationBackgroundParams(config);
  const plan: RecipePlan = behavior.plan
    ? behavior.plan({ config, params, referenceCount })
    : { directives: behavior.directives(params, { referenceCount }) };
  const backgroundInstruction = buildGenerationBackgroundInstruction(
    resolveGenerationBackground(config),
    task === 'image_edit' || referenceCount > 0,
  );
  // A 3D model task may send no prompt (ADR 0023).
  const prompt =
    config.prompt || (task && isPromptOptionalTask(task) ? '' : 'Generate a high-quality image.');
  const requestedTask =
    typeof config.recipeParams?.task === 'string'
      ? (config.recipeParams.task as GenerationTaskKind)
      : null;
  const moduleTaskKind =
    module && requestedTask && isRecipeTaskSupported(module, requestedTask)
      ? requestedTask
      : (module?.defaultTask ?? 'image_generate');
  const recipeTaskKind = behavior.resolveTask
    ? behavior.resolveTask(moduleTaskKind, referenceCount, config.recipeParams ?? {})
    : moduleTaskKind;
  // An edit needs an image to edit. Without one the request is a generation.
  const taskKind =
    task ??
    (recipeTaskKind === 'image_edit' && referenceCount === 0 ? 'image_generate' : recipeTaskKind);
  // Extension controls are opt-in. Keep hidden defaults out of the request.
  const provider = getProviderManifest(providerId);
  const extension = provider?.origin === 'extension' ? provider.facts : null;
  const resolvedImageSize = extension
    ? extension.controls.includes('size')
      ? (config.imageSize ?? extension.imageSizes[0])
      : null
    : providerId === 'google'
      ? (normalizeGoogleImageSizeTier(config.imageSize) ?? '1K')
      : providerId === 'neon' || isCustomProviderId(providerId)
        ? (config.imageSize ?? '1K')
        : config.aspectRatio
          ? resolveCodexHttpImageSize({
              aspectRatio: config.aspectRatio,
              imageSize: config.imageSize ?? '1K',
            })
          : (config.imageSize ?? null);
  const negativePrompt =
    plan.negativePrompt ||
    (extension && !extension.controls.includes('negative') ? null : config.negativePrompt) ||
    null;

  // A 3D model task turns its one picture into a model: that picture is the input.
  const attachmentRole = (index: number) =>
    taskKind === 'model_generate' ? ('input' as const) : resolveRecipeAttachmentRole(config, index);

  const workflowIssue = validateWorkflowSpec({
    recipeId: config.recipeId ?? null,
    task: taskKind,
    providerId,
    recipeParams: config.recipeParams ?? null,
  });
  if (workflowIssue) throw new Error(workflowIssue.message);

  const quality = plan.quality ?? {};
  const recipeParams = config.recipeParams ?? {};

  return createGenerationTaskSpec({
    id,
    task: taskKind,
    providerId,
    prompt,
    negativePrompt,
    recipeId: config.recipeId ?? null,
    recipeParams: config.recipeParams ?? null,
    stylePresetId: plan.stylePresetId ?? null,
    assets: config.attachments.map((attachment, index) => ({
      role: attachmentRole(index),
      name: attachment.name,
      ...(extension && attachment.catalogImageId
        ? { catalogId: attachment.catalogImageId }
        : resolveRecipeAttachmentAssetLocation(attachment)),
      strength: attachment.strength,
    })),
    quality: {
      qualityPresetId: resolveQualityPresetId(
        taskKind,
        behavior.qualityPresetId?.(taskKind, referenceCount),
      ),
      subject: null,
      composition: null,
      style: planValue(quality.style, null),
      lighting: null,
      color: planValue(
        quality.color,
        typeof recipeParams.colorTone === 'string' ? recipeParams.colorTone : null,
      ),
      materials: planValue(quality.materials, null),
      constraints: [
        backgroundInstruction,
        ...(mimeType === 'image/gif'
          ? ['Generate an animated GIF with coherent motion and a seamless loop.']
          : []),
        ...(quality.constraints ?? []),
      ],
      negative: quality.negative ?? [],
      referenceRoles: config.attachments.map((attachment, index) => ({
        role: attachmentRole(index),
        assetName: attachment.name,
        instruction: behavior.referenceInstruction(recipeParams, attachment, index),
      })),
    },
    output: {
      ...(plan.dimensions && { dimensions: plan.dimensions }),
      background: resolveGenerationBackground(config),
      count: config.batchCount,
      aspectRatio: extension && !extension.controls.includes('ratio') ? null : config.aspectRatio,
      imageSize: mimeType === 'image/gif' ? null : resolvedImageSize,
      mimeType,
      requiresCatalogEntry: true,
      requiresLocalAsset: true,
      requiresExactPath: true,
      fidelity: getRecipeOutputFidelity(config.recipeId),
    },
    metadata: {
      recipeProviderDirectives: plan.directives,
      spriteAtlas: plan.metadata?.spriteAtlas ?? null,
      animationSequence: plan.metadata?.animationSequence ?? null,
      recipeModule: module
        ? {
            id: module.id,
            title: module.title,
            defaultTask: module.defaultTask,
            supportedTasks: module.supportedTasks,
            supportedProviders: module.supportedProviders,
          }
        : null,
      execution: extension
        ? { model: 'default' }
        : {
            model: config.executionModel,
            reasoningEffort: config.executionReasoningEffort,
            serviceTier: config.executionSpeed,
          },
    },
  });
}
