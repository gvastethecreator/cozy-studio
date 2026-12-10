// Parallax 2.5D workflow contract. The layers are cut from the original pixels on the user's
// machine; only the hidden background behind each cut layer goes to an image model, one masked
// edit per hidden plate. Depth comes from the shared local depth model (`depthModel.ts`), or, when
// the user declines the download, from one extra image-model call.

export const PARALLAX_RECIPE_ID = 'parallax' as const;

/** Layer counts the workflow offers. The back layer is a plate; each layer in front hides part of it. */
export const PARALLAX_MIN_LAYERS = 2;
export const PARALLAX_MAX_LAYERS = 4;

export type ParallaxDepthSource = 'local' | 'model';

/**
 * Image-model calls one run spends. Each layer except the front one needs its hidden part filled,
 * and a model depth map adds one call. Local depth and the cut, preview and export spend nothing.
 */
export function countParallaxCalls(input: { layers: number; depthSource: ParallaxDepthSource }) {
  const layers = Math.min(
    PARALLAX_MAX_LAYERS,
    Math.max(PARALLAX_MIN_LAYERS, Math.round(input.layers)),
  );
  return layers - 1 + (input.depthSource === 'model' ? 1 : 0);
}

/**
 * Prompt for one hidden-background fill. The input is the scene with the layers in front of this
 * plate removed; the mask marks the hole to paint. Agents reuse it with studio_generate and a mask.
 */
export function buildParallaxFillPrompt() {
  return [
    'Fill only the masked area with the background that was hidden behind removed foreground objects.',
    'Continue the surrounding scenery, surfaces, perspective, light and grain so the fill is seamless.',
    'Do not add new people, animals, objects, text or reflections of the removed objects.',
    'Leave every pixel outside the mask unchanged.',
  ].join(' ');
}

/** Prompt for the model depth map, used only when the user declines the local depth model. */
export function buildParallaxDepthPrompt() {
  return [
    'Render a grayscale relative depth map of this exact image, aligned pixel for pixel.',
    'Nearest surfaces are white, the farthest background and sky are black, with smooth gradients between.',
    'Keep object edges sharp. No texture, color, shading, labels or borders.',
  ].join(' ');
}
