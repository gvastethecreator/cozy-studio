// Pure layer math for the Parallax workflow. Depth is a Float32Array in [0, 1] where 1 is nearest.
// Layer 0 is the back plate; the highest layer is the front. No DOM here, so it runs in tests.
import { normalizeDepth } from '../depth/depthField';
import { dilateMask } from '../depth/masks';

const HISTOGRAM_BINS = 64;

/**
 * Splits depth into `layers` classes with multi-level Otsu on a 64-bin histogram: the thresholds
 * that best separate the depth populations, so a small subject keeps its own layer.
 */
export function suggestDepthThresholds(values: Float32Array, layers: number): number[] {
  const cuts = Math.max(1, Math.min(3, Math.round(layers) - 1));
  const histogram = new Float64Array(HISTOGRAM_BINS);
  for (let index = 0; index < values.length; index += 1) {
    const bin = Math.min(
      HISTOGRAM_BINS - 1,
      Math.max(0, Math.floor(values[index] * HISTOGRAM_BINS)),
    );
    histogram[bin] += 1;
  }
  // Prefix sums of weight and weighted bin index make each class O(1).
  const weight = new Float64Array(HISTOGRAM_BINS + 1);
  const moment = new Float64Array(HISTOGRAM_BINS + 1);
  for (let bin = 0; bin < HISTOGRAM_BINS; bin += 1) {
    weight[bin + 1] = weight[bin] + histogram[bin];
    moment[bin + 1] = moment[bin] + histogram[bin] * bin;
  }
  const classScore = (from: number, to: number) => {
    const w = weight[to] - weight[from];
    if (w <= 0) return 0;
    const m = moment[to] - moment[from];
    return (m * m) / w;
  };

  let best: number[] = [];
  let bestScore = -1;
  const search = (start: number, picked: number[]) => {
    if (picked.length === cuts) {
      const bounds = [0, ...picked, HISTOGRAM_BINS];
      let score = 0;
      for (let index = 0; index < bounds.length - 1; index += 1) {
        score += classScore(bounds[index], bounds[index + 1]);
      }
      if (score > bestScore) {
        bestScore = score;
        best = [...picked];
      }
      return;
    }
    for (let bin = start; bin <= HISTOGRAM_BINS - (cuts - picked.length); bin += 1) {
      picked.push(bin);
      search(bin + 1, picked);
      picked.pop();
    }
  };
  search(1, []);
  return best.map((bin) => bin / HISTOGRAM_BINS);
}

/** Sorted, clamped thresholds with a small gap between them. */
export function normalizeThresholds(thresholds: number[], layers: number): number[] {
  const cuts = Math.max(1, Math.min(3, Math.round(layers) - 1));
  const sorted = thresholds
    .slice(0, cuts)
    .map((value) => Math.min(0.98, Math.max(0.02, Number.isFinite(value) ? value : 0.5)))
    .sort((a, b) => a - b);
  while (sorted.length < cuts) sorted.push((sorted.length + 1) / (cuts + 1));
  for (let index = 1; index < sorted.length; index += 1) {
    if (sorted[index] - sorted[index - 1] < 0.02)
      sorted[index] = Math.min(0.98, sorted[index - 1] + 0.02);
  }
  return sorted;
}

/** Layer index per pixel: how many thresholds the depth passes. */
export function assignLayers(values: Float32Array, thresholds: number[]): Uint8Array {
  const labels = new Uint8Array(values.length);
  for (let index = 0; index < values.length; index += 1) {
    let layer = 0;
    for (const threshold of thresholds) if (values[index] >= threshold) layer += 1;
    labels[index] = layer;
  }
  return labels;
}

/** 1 where the pixel belongs to `layer` or anything in front of it. */
export function layerAndFrontMask(labels: Uint8Array, layer: number): Uint8Array {
  const mask = new Uint8Array(labels.length);
  for (let index = 0; index < labels.length; index += 1)
    mask[index] = labels[index] >= layer ? 1 : 0;
  return mask;
}

/**
 * The fill job for one background plate: the hole is everything in front of `plate`, grown by
 * `growPx` so the model also repaints the soft edge the cut leaves behind.
 */
export function plateHoleMask(
  labels: Uint8Array,
  width: number,
  height: number,
  plate: number,
  growPx: number,
) {
  return dilateMask(layerAndFrontMask(labels, plate + 1), width, height, growPx);
}

/**
 * Keeps the source outside the hole and takes the model's pixels only inside it, with a soft seam.
 * `source` and `fill` are RGBA of the same size. Returns a new opaque RGBA buffer.
 */
export function compositeFill(
  source: Uint8ClampedArray,
  fill: Uint8ClampedArray,
  holeAlpha: Float32Array,
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(source.length);
  for (let pixel = 0; pixel < holeAlpha.length; pixel += 1) {
    const a = holeAlpha[pixel];
    const offset = pixel * 4;
    out[offset] = source[offset] * (1 - a) + fill[offset] * a;
    out[offset + 1] = source[offset + 1] * (1 - a) + fill[offset + 1] * a;
    out[offset + 2] = source[offset + 2] * (1 - a) + fill[offset + 2] * a;
    out[offset + 3] = 255;
  }
  return out;
}

/** Paints the hole flat gray so a model that ignores masks still sees what to replace. */
export function paintHole(source: Uint8ClampedArray, hole: Uint8Array, gray = 128) {
  const out = new Uint8ClampedArray(source);
  for (let pixel = 0; pixel < hole.length; pixel += 1) {
    if (!hole[pixel]) continue;
    const offset = pixel * 4;
    out[offset] = gray;
    out[offset + 1] = gray;
    out[offset + 2] = gray;
    out[offset + 3] = 255;
  }
  return out;
}

/** RGBA for one layer: its pixels with the given alpha. */
export function applyAlpha(rgba: Uint8ClampedArray, alpha: Float32Array): Uint8ClampedArray {
  const out = new Uint8ClampedArray(rgba);
  for (let pixel = 0; pixel < alpha.length; pixel += 1) {
    out[pixel * 4 + 3] = Math.round(rgba[pixel * 4 + 3] * Math.min(1, Math.max(0, alpha[pixel])));
  }
  return out;
}

export type ParallaxIntensity = 'subtle' | 'medium' | 'strong';

/** Peak shift of the front layer as a share of the image width. */
export const PARALLAX_INTENSITY_SHIFT: Record<ParallaxIntensity, number> = {
  subtle: 0.012,
  medium: 0.024,
  strong: 0.04,
};

/**
 * Pixel offset of each layer at a camera position `(cx, cy)` in [-1, 1]. The focus layer stays
 * still; layers in front move with the camera and layers behind move against it.
 */
export function layerOffsets(input: {
  layers: number;
  focusLayer: number;
  width: number;
  intensity: ParallaxIntensity;
  cx: number;
  cy: number;
}) {
  const peak = PARALLAX_INTENSITY_SHIFT[input.intensity] * input.width;
  const span = Math.max(1, input.layers - 1);
  return Array.from({ length: input.layers }, (_, layer) => {
    const weight = (layer - input.focusLayer) / span;
    return { x: input.cx * peak * weight, y: input.cy * peak * weight * 0.6 };
  });
}

/** Scale that hides the frame edge while the farthest-moving layer shifts. */
export function coverScale(input: {
  layers: number;
  focusLayer: number;
  intensity: ParallaxIntensity;
}) {
  const span = Math.max(1, input.layers - 1);
  const reach = Math.max(input.focusLayer, input.layers - 1 - input.focusLayer) / span;
  return 1 + 2 * PARALLAX_INTENSITY_SHIFT[input.intensity] * reach;
}
