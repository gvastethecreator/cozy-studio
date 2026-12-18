import {
  GOOGLE_EXTENDED_IMAGE_RATIOS,
  GOOGLE_NANO_BANANA_3_MODEL,
  isGoogleImageModel,
  isGoogleImageSizeSupported,
  normalizeGoogleImageSizeTier,
  resolveGoogleMaxReferenceImages,
  supportsGoogleExtendedImageRatios,
} from '../../../../../packages/shared/src/googleImageContract';
import { resolveOutputFidelity } from '../../../../../packages/shared/src/generationContracts';
import { isRecord } from '../../../../../packages/shared/src/types';
import type { ProviderIntakeHooks, ProviderIntakeInput } from '../adapter';

const isNanoBanana3 = (model: string | null | undefined) => model === GOOGLE_NANO_BANANA_3_MODEL;

function findGoogleIssue({ execution, sourceSpec }: ProviderIntakeInput): string | null {
  const googleOptions = execution.providerOptions?.google;
  const nanoBanana3 = isNanoBanana3(execution.model);
  const output = sourceSpec?.output;
  const assets = sourceSpec?.assets ?? [];
  if (!isGoogleImageModel(execution.model))
    return `Unsupported Google image model: ${execution.model}.`;
  if (googleOptions !== undefined) {
    if (!nanoBanana3) return 'Native Google image options require Nano Banana 3.';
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
  if (sourceSpec?.recipeId && googleOptions?.operation === 'upscale')
    return 'Direct upscaling ignores workflow instructions. Use Default or turn off upscaling.';
  if (output && resolveOutputFidelity(output, sourceSpec?.recipeId) === 'registered') {
    if (!nanoBanana3) return 'Pixel-aligned maps require Google Nano Banana 3.';
    if (googleOptions?.operation || output.mimeType === 'image/jpeg')
      return 'Pixel-aligned maps require PNG. Turn off native operations and choose PNG.';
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
    (!nanoBanana3 ||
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
}

export const googleIntakeHooks: ProviderIntakeHooks = {
  foreignOptionsIssue: {
    error: 'Google image options require the Google provider.',
    code: 'google_execution_unsupported',
  },
  checkExecution(input) {
    const issue = findGoogleIssue(input);
    return issue
      ? { status: 400, body: { error: issue, code: 'google_execution_unsupported' } }
      : null;
  },
  supportsTransparentOutput: (execution) => isNanoBanana3(execution.model),
  referenceOptions: (execution) => ({
    preserveOriginals: isNanoBanana3(execution.model),
    maxCount: resolveGoogleMaxReferenceImages(execution.model),
  }),
};
