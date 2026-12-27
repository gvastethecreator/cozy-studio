import type { Attachment, ImageGenerationConfig } from '../types';
import type {
  WorkflowEditImage,
  WorkflowEditRequest,
  WorkflowSpecContribution,
} from '../packages/shared/src/extensionApi/api';
import type { GenerationOutputContract } from '../packages/shared/src/generationContracts';
import {
  MAX_WORKFLOW_PROMPT_CHARS,
  workflowOutputBackground,
} from '../packages/shared/src/extensionApi/workflows';
import { providerImageInputs } from '../packages/shared/src/providerImageInputs';
import { getProviderManifest } from '../packages/shared/src/providers/registry';
import { providerMeetsRequirements } from '../packages/shared/src/providers/manifest';
import {
  resolveProviderAspectRatio,
  resolveProviderSupportsTransparentBackground,
} from './composerProviderProjection';
import { IMAGE_GEN_RATIO_OPTIONS } from '../utils/imageGenSizing';
import { RATIO_MAP } from '../constants';
import { checkedWorkflowControls } from './workflowControls';
import { proposeWorkflowSpec, type ExtensionWorkflowClaim } from './workflowExtensions';
import type { workflowPixelScope } from './workflowSources';

export type PixelScope = ReturnType<typeof workflowPixelScope>;

// A transient property survives Create's config copies, but never enters a job or saved recipe.
export const reviewedEdit = Symbol('reviewed edit');
export interface EditApproval {
  workflow: ExtensionWorkflowClaim['workflow'];
  contribution: WorkflowSpecContribution;
  background: GenerationOutputContract['background'];
  provider: string;
  workspaceId: string;
  variants: number;
  params: Record<string, unknown>;
  aspectRatio: ImageGenerationConfig['aspectRatio'];
  attachments: Attachment[];
  sourceCatalogId?: string;
  current(): boolean;
  /** Host-only receipt from this exact one-image batch. */
  onResult?(jobId: string, catalogId: string): void;
}
export type EditConfig = ImageGenerationConfig & { [reviewedEdit]?: EditApproval };

function only(value: object, keys: string[]) {
  return (
    value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.keys(value).every((key) => keys.includes(key))
  );
}

function copyImage(image: WorkflowEditImage, mask: boolean): WorkflowEditImage {
  const { width, height, rgba } = image;
  if (
    !only(image, ['width', 'height', 'rgba']) ||
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    width > 8192 ||
    height > 8192 ||
    width * height > 16 * 1024 * 1024 ||
    !(rgba instanceof Uint8ClampedArray) ||
    rgba.length !== width * height * 4
  )
    throw new Error();
  const bytes = new Uint8ClampedArray(rgba);
  if (mask) {
    let painted = false;
    for (let i = 0; i < bytes.length; i += 4) {
      const v = bytes[i];
      if (
        (v !== 0 && v !== 255) ||
        bytes[i + 1] !== v ||
        bytes[i + 2] !== v ||
        bytes[i + 3] !== 255
      )
        throw new Error();
      if (v === 255) painted = true;
    }
    if (!painted) throw new Error();
  }
  return { width, height, rgba: bytes };
}

function png(
  { width, height, rgba }: WorkflowEditImage,
  role: 'input' | 'guide' | 'mask',
): Attachment {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error();
  context.putImageData(new ImageData(new Uint8ClampedArray(rgba), width, height), 0, 0);
  const dataUrl = canvas.toDataURL('image/png');
  if (
    !dataUrl.startsWith('data:image/png;base64,') ||
    dataUrl.length > 4 * Math.ceil((32 * 1024 * 1024) / 3) + 22
  )
    throw new Error();
  return {
    id: role + '-' + crypto.randomUUID(),
    name: role + '.png',
    dataUrl,
    width,
    height,
    strength: 1,
  };
}

/** Resolve all bytes inside Studio. Only masks resample the base, to the exact reviewed grid. */
export async function prepareWorkflowEdit(
  claim: ExtensionWorkflowClaim,
  scope: PixelScope,
  config: ImageGenerationConfig,
  workspaceId: string,
  provider: string,
  request: WorkflowEditRequest,
  signal?: AbortSignal,
  clearMask = false,
) {
  const { workflow } = claim;
  const allowed = workflow.reviewedEdit;
  const { pixels } = scope;
  const {
    prompt,
    variants,
    guide,
    mask,
    sourceId,
    outputBackground = config.outputBackground,
  } = request;
  const source = config.attachments[0];
  const current = () => scope.isActive() && !signal?.aborted;
  if (
    !allowed ||
    !current() ||
    !source ||
    sourceId !== pixels.input.id ||
    !only(request, [
      'sourceId',
      'params',
      'prompt',
      'variants',
      'guide',
      'mask',
      'outputBackground',
    ]) ||
    typeof prompt !== 'string' ||
    !prompt.trim() ||
    prompt.length > MAX_WORKFLOW_PROMPT_CHARS ||
    !Number.isInteger(variants) ||
    variants < 1 ||
    variants > 4 ||
    (outputBackground !== undefined &&
      outputBackground !== 'transparent' &&
      outputBackground !== 'workflow') ||
    (mask !== undefined && (!mask || !allowed.mask || guide !== undefined)) ||
    (guide !== undefined && (!guide || !allowed.guide))
  )
    throw new Error();
  const params = checkedWorkflowControls(workflow, structuredClone(request.params));
  if (!params) throw new Error();
  const background = workflowOutputBackground(workflow, 'auto', params, outputBackground);
  const model =
    provider === 'google'
      ? config.googleImageModel
      : getProviderManifest(provider)?.facts.workflowModels
        ? config.neonModel
        : undefined;
  const inputs = providerImageInputs(provider, model);
  const manifest = getProviderManifest(provider);
  const count = guide || mask ? 2 : 1;
  if (
    !manifest ||
    !inputs ||
    inputs.maxInputImages < count ||
    (workflow.references?.max ?? 0) < count ||
    (workflow.requires && !providerMeetsRequirements(manifest, workflow.requires, model)) ||
    (provider === 'google' && config.googleImageOptions?.operation === 'upscale') ||
    (mask &&
      provider !== 'dry_run' &&
      !['alpha', 'binary', 'prompt-guided'].includes(inputs.mask)) ||
    (mask &&
      provider === 'google' &&
      (config.googleImageOptions?.previousInteractionId ||
        config.googleImageOptions?.operation === 'svg_layering')) ||
    (background === 'transparent' &&
      provider !== 'dry_run' &&
      !resolveProviderSupportsTransparentBackground(provider, model))
  )
    throw new Error();
  let extra: WorkflowEditImage | undefined;
  if (guide && 'restoredId' in guide) {
    if (!only(guide, ['restoredId']) || !pixels.guide || guide.restoredId !== pixels.guide.id)
      throw new Error();
    extra = await pixels.guide.read({ signal });
  } else if (guide || mask) extra = copyImage((guide ?? mask)!, !!mask);
  const base = await pixels.input.read({
    signal,
    ...(mask && extra && { maxEdge: Math.max(extra.width, extra.height) }),
  });
  if (!current() || (mask && extra && (extra.width !== base.width || extra.height !== base.height)))
    throw new Error();
  if (clearMask) {
    if (!mask || !extra || !allowed.steps) throw new Error();
    for (let i = 0; i < extra.rgba.length; i += 4) {
      if (extra.rgba[i] !== 255) continue;
      base.rgba.fill(128, i, i + 3);
      base.rgba[i + 3] = 255;
    }
  }
  const distance = (ratio: ImageGenerationConfig['aspectRatio']) =>
    Math.abs(Math.log((RATIO_MAP[ratio] * base.height) / base.width));
  const aspectRatio = IMAGE_GEN_RATIO_OPTIONS.filter(
    ({ ratio }) => resolveProviderAspectRatio(provider, ratio, model) === ratio,
  ).reduce(
    (best, item) => (distance(item.ratio) < distance(best) ? item.ratio : best),
    '1:1' as ImageGenerationConfig['aspectRatio'],
  );
  const attachments = [png(base, 'input'), ...(extra ? [png(extra, mask ? 'mask' : 'guide')] : [])];
  // The exact guide has already been encoded once. Keep those bytes on a repeat.
  if (guide && 'restoredId' in guide && scope.savedGuideUrl)
    attachments[1].dataUrl = scope.savedGuideUrl;
  const contribution = await proposeWorkflowSpec(claim, {
    recipeId: workflow.recipeId,
    task: 'image_edit',
    prompt: prompt.trim(),
    negativePrompt: config.negativePrompt ?? null,
    params,
    outputBackground: background,
    references: [{ id: sourceId }, ...(guide ? [{ id: crypto.randomUUID() }] : [])],
  });
  if (!current() || contribution.task !== 'image_edit' || contribution.dimensions)
    throw new Error();
  const approval: EditApproval = {
    workflow,
    contribution,
    background,
    workspaceId,
    provider,
    variants,
    params,
    aspectRatio,
    attachments,
    sourceCatalogId: source.catalogImageId,
    current,
  };
  const overrides: Partial<ImageGenerationConfig> = {
    recipeId: workflow.recipeId,
    recipeParams: params,
    prompt: contribution.prompt,
    negativePrompt: contribution.negativePrompt ?? config.negativePrompt,
    batchCount: variants,
    wildcardMode: 'perImage',
    outputMimeType: 'image/png',
    aspectRatio,
    outputBackground,
    attachments,
  };
  return {
    approval,
    overrides,
    aspectRatio,
    extraRole: mask ? ('mask' as const) : guide ? ('guide' as const) : undefined,
  };
}
