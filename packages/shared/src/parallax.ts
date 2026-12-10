// Parallax 2.5D workflow contract. The layers are cut from the original pixels on the user's
// machine; only the hidden background behind each cut layer goes to an image model, one masked
// edit per hidden plate. Depth comes from a local model the user downloads on purpose, or, when the
// user declines the download, from one extra image-model call.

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

/**
 * The one local depth model Studio downloads, pinned to a revision, size and SHA-256. Weights:
 * Distill-Any-Depth Small (Apache-2.0, xingyang1/Distill-Any-Depth); code: MIT
 * (Westlake-AGI-Lab/Distill-Any-Depth). The file is a community ONNX export of those weights.
 */
export const PARALLAX_DEPTH_MODEL = {
  id: 'distill-any-depth-small',
  label: 'Distill-Any-Depth Small',
  license: 'Apache-2.0',
  repo: 'FuryTMP/Distill-Any-Depth-Small-onnx',
  revision: '14b4bdbb7f448a0498e437c32fa6038ca9b2b450',
  source: 'Distill Any Depth Small/model.onnx',
  fileName: 'distill-any-depth-small.onnx',
  size: 99_018_579,
  sha256: '0584f4af7f7177c4954417b7f5c2990b6f6bd8ee429fea74cd8a4db44333c5e4',
  /** Fixed square input; the output is disparity (bigger is nearer). */
  inputSize: 518,
  inputName: 'input',
  outputName: 'output',
  mean: [0.485, 0.456, 0.406],
  std: [0.229, 0.224, 0.225],
} as const;

export function parallaxDepthModelUrl() {
  const { repo, revision, source } = PARALLAX_DEPTH_MODEL;
  const path = source.split('/').map(encodeURIComponent).join('/');
  return `https://huggingface.co/${repo}/resolve/${revision}/${path}`;
}

export type ParallaxDepthModelState = 'missing' | 'downloading' | 'ready' | 'failed';

export type ParallaxDepthModelErrorCode =
  | 'host_not_allowed'
  | 'http_error'
  | 'mismatch'
  | 'network'
  | 'cancelled'
  | 'folder_invalid';

export interface ParallaxDepthModelStatus {
  model: {
    id: string;
    label: string;
    license: string;
    size: number;
  };
  folder: string;
  defaultFolder: string;
  state: ParallaxDepthModelState;
  bytesDone: number;
  error: { code: ParallaxDepthModelErrorCode; message: string } | null;
}

export interface ParallaxDepthModelFolderRequest {
  /** Absolute folder; null returns to the default folder in the Studio data folder. */
  folder: string | null;
}
