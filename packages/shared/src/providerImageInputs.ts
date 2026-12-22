import {
  DEFAULT_GROK_IMAGINE_HTTP_MODEL,
  MAX_GROK_IMAGINE_HTTP_SOURCE_IMAGES,
} from './grokImagineContract';
import { findNeonModel } from './providers/neon';
import { getProviderManifest } from './providers/registry';
import { GOOGLE_NANO_BANANA_3_MODEL, resolveGoogleMaxReferenceImages } from './googleImageContract';

export const DEFAULT_REPLICATE_IMAGE_MODEL = 'black-forest-labs/flux-schnell';
export const DEFAULT_FAL_IMAGE_MODEL = 'fal-ai/flux/schnell';
export const supportsOpenaiEdits = (model: string) =>
  /^gpt-image-(?:1(?:\.5|-mini)?|2(?:\.[56]-(?:flare|sunburst))?)(?:-\d{4}-\d{2}-\d{2})?$/.test(
    model,
  );

export function providerImageInputs(id: string, model?: string | null) {
  const manifest = getProviderManifest(id);
  if (!manifest) return null;
  const textOnly =
    (id === 'neon' && findNeonModel(model)?.maxInputImages === 0) ||
    (id === 'replicate' &&
      (model || DEFAULT_REPLICATE_IMAGE_MODEL) === DEFAULT_REPLICATE_IMAGE_MODEL) ||
    (id === 'fal' && (model || DEFAULT_FAL_IMAGE_MODEL) === DEFAULT_FAL_IMAGE_MODEL) ||
    (id === 'openai' && model && !supportsOpenaiEdits(model));
  const maxInputImages = textOnly
    ? 0
    : id === 'grok' && model === DEFAULT_GROK_IMAGINE_HTTP_MODEL
      ? MAX_GROK_IMAGINE_HTTP_SOURCE_IMAGES
      : id === 'google'
        ? resolveGoogleMaxReferenceImages(model)
        : manifest.facts.maxInputImages;
  let mask = 'none';
  if (maxInputImages) {
    if (id === 'openai') mask = 'alpha';
    else if (id === 'google' && model === GOOGLE_NANO_BANANA_3_MODEL) mask = 'binary';
    else if (id === 'chatgpt' || id === 'codex') mask = 'prompt-guided';
    else if (
      id === 'replicate' ||
      id === 'fal' ||
      (manifest.origin === 'custom' && manifest.runtimeKind !== 'local_workflow')
    )
      mask = 'model-dependent';
  }
  return {
    maxInputImages,
    mask,
    ...(id === 'replicate' && maxInputImages ? { schemaCheck: 'before prediction' } : {}),
  };
}
