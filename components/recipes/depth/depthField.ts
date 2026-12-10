// Shared depth field math for the depth workflows (Parallax, Relight). Depth is a Float32Array in
// [0, 1] where 1 is nearest. No DOM here, so it runs in tests.

export interface DepthField {
  width: number;
  height: number;
  /** Row-major, one value per pixel, 1 = nearest. */
  values: Float32Array;
}

/** Scales any range to [0, 1]. A flat field becomes all zeros. */
export function normalizeDepth(values: ArrayLike<number>): Float32Array {
  let min = Infinity;
  let max = -Infinity;
  for (let index = 0; index < values.length; index += 1) {
    const value = values[index];
    if (!Number.isFinite(value)) continue;
    if (value < min) min = value;
    if (value > max) max = value;
  }
  const out = new Float32Array(values.length);
  const span = max - min;
  if (!(span > 0)) return out;
  for (let index = 0; index < values.length; index += 1) {
    const value = values[index];
    out[index] = Number.isFinite(value) ? (value - min) / span : 0;
  }
  return out;
}

/** Grayscale depth from an RGBA depth image (bright = near), as in the model depth fallback. */
export function depthFromRgba(rgba: Uint8ClampedArray): Float32Array {
  const values = new Float32Array(rgba.length / 4);
  for (let pixel = 0; pixel < values.length; pixel += 1) {
    const offset = pixel * 4;
    values[pixel] =
      (rgba[offset] * 0.299 + rgba[offset + 1] * 0.587 + rgba[offset + 2] * 0.114) / 255;
  }
  return normalizeDepth(values);
}

/** Bilinear resample of a depth field. */
export function resampleDepth(field: DepthField, width: number, height: number): Float32Array {
  const out = new Float32Array(width * height);
  const scaleX = field.width / width;
  const scaleY = field.height / height;
  for (let y = 0; y < height; y += 1) {
    const sy = Math.min(field.height - 1, Math.max(0, (y + 0.5) * scaleY - 0.5));
    const y0 = Math.floor(sy);
    const y1 = Math.min(field.height - 1, y0 + 1);
    const fy = sy - y0;
    for (let x = 0; x < width; x += 1) {
      const sx = Math.min(field.width - 1, Math.max(0, (x + 0.5) * scaleX - 0.5));
      const x0 = Math.floor(sx);
      const x1 = Math.min(field.width - 1, x0 + 1);
      const fx = sx - x0;
      const top =
        field.values[y0 * field.width + x0] * (1 - fx) + field.values[y0 * field.width + x1] * fx;
      const bottom =
        field.values[y1 * field.width + x0] * (1 - fx) + field.values[y1 * field.width + x1] * fx;
      out[y * width + x] = top * (1 - fy) + bottom * fy;
    }
  }
  return out;
}

const STANDARD_RATIOS = [
  '21:9',
  '16:9',
  '3:2',
  '4:3',
  '5:4',
  '1:1',
  '4:5',
  '3:4',
  '2:3',
  '9:16',
] as const;

/** The standard output ratio closest to the source, so a fill lines up with its plate. */
export function closestAspectRatio(
  width: number,
  height: number,
): (typeof STANDARD_RATIOS)[number] {
  const target = Math.log(width / height);
  let best: (typeof STANDARD_RATIOS)[number] = '1:1';
  let bestDistance = Infinity;
  for (const ratio of STANDARD_RATIOS) {
    const [w, h] = ratio.split(':').map(Number);
    const distance = Math.abs(Math.log(w / h) - target);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = ratio;
    }
  }
  return best;
}
