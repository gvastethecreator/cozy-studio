import {
  DEFAULT_GROK_IMAGINE_HTTP_MODEL,
  MAX_GROK_IMAGINE_HTTP_SOURCE_IMAGES,
} from './grokImagineContract';
import { neonImageFacts, neonModels } from './providers/neon';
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
  if (id === 'neon')
    return {
      maxInputImages: neonImageFacts(model ?? neonModels[0].id).maxInputImages,
      mask: 'none',
    };
  const textOnly =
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

/** Edits can arrive as a workflow contribution, a saved retry or a batch item.
 * Keep explicit inputs and masks intact and align the prompt's role with the asset. */
export function withEditInput<T extends import('./generationContracts').GenerationTaskSpec>(
  spec: T,
  required = getProviderManifest(spec.providerId)?.facts.editInput,
): T {
  if (
    !required ||
    spec.task !== 'image_edit' ||
    spec.assets.some((a) => a.role === 'input' || a.role === 'external_output')
  )
    return spec;
  const index = spec.assets.findIndex((a) => a.role === 'reference');
  if (index < 0) return spec;
  return {
    ...spec,
    assets: spec.assets.map((a, i) => (i === index ? { ...a, role: 'input' } : a)),
    ...(spec.quality && {
      quality: {
        ...spec.quality,
        referenceRoles: spec.quality.referenceRoles.map((r, i) =>
          i === index ? { ...r, role: 'input' } : r,
        ),
      },
    }),
  };
}
