// Local picking for the Layers workflow: a click on the image grows a region of similar depth, so
// the user points at an element instead of describing where it is. No DOM here, so it runs in tests.

/**
 * Pixels connected to `(x, y)` whose depth stays within `tolerance` of the seed's. Depth is in
 * [0, 1] with 1 nearest. Returns 1 inside the region.
 */
export function pickDepthRegion(
  depth: Float32Array,
  width: number,
  height: number,
  x: number,
  y: number,
  tolerance = 0.08,
): Uint8Array {
  const mask = new Uint8Array(width * height);
  const sx = Math.min(width - 1, Math.max(0, Math.round(x)));
  const sy = Math.min(height - 1, Math.max(0, Math.round(y)));
  const seed = depth[sy * width + sx];
  const stack = [sy * width + sx];
  mask[stack[0]] = 1;
  while (stack.length) {
    const index = stack.pop()!;
    const px = index % width;
    const py = (index - px) / width;
    const neighbors = [
      px > 0 ? index - 1 : -1,
      px < width - 1 ? index + 1 : -1,
      py > 0 ? index - width : -1,
      py < height - 1 ? index + width : -1,
    ];
    for (const next of neighbors) {
      if (next < 0 || mask[next]) continue;
      if (Math.abs(depth[next] - seed) > tolerance) continue;
      mask[next] = 1;
      stack.push(next);
    }
  }
  return mask;
}

/** Share of the image a mask covers, in [0, 1]. */
export function maskCoverage(mask: Uint8Array) {
  let on = 0;
  for (const value of mask) on += value;
  return mask.length ? on / mask.length : 0;
}

/** Mean depth under a mask; higher is nearer. Layers sort front to back by it. */
export function maskDepth(mask: Uint8Array, depth: Float32Array) {
  let sum = 0;
  let count = 0;
  for (let index = 0; index < mask.length; index += 1) {
    if (!mask[index]) continue;
    sum += depth[index];
    count += 1;
  }
  return count ? sum / count : 0;
}

export function unionMasks(masks: readonly Uint8Array[], length: number) {
  const out = new Uint8Array(length);
  for (const mask of masks)
    for (let index = 0; index < length; index += 1) if (mask[index]) out[index] = 1;
  return out;
}

/**
 * The hint image the model gets for one element: the source where the mask is on, and a dark,
 * gray version everywhere else, so the element stands out without new colors.
 */
export function highlightRgba(source: Uint8ClampedArray, mask: Uint8Array): Uint8ClampedArray {
  const out = new Uint8ClampedArray(source.length);
  for (let pixel = 0; pixel < mask.length; pixel += 1) {
    const offset = pixel * 4;
    if (mask[pixel]) {
      out[offset] = source[offset];
      out[offset + 1] = source[offset + 1];
      out[offset + 2] = source[offset + 2];
    } else {
      const gray =
        (source[offset] * 0.299 + source[offset + 1] * 0.587 + source[offset + 2] * 0.114) * 0.25;
      out[offset] = gray;
      out[offset + 1] = gray;
      out[offset + 2] = gray;
    }
    out[offset + 3] = 255;
  }
  return out;
}

/** Draws `layers` bottom to top with source-over alpha into one opaque RGBA buffer. */
export function stackLayers(
  layers: readonly { data: Uint8ClampedArray; visible: boolean }[],
  length: number,
): Uint8ClampedArray {
  const out = new Float32Array(length * 4);
  for (const layer of layers) {
    if (!layer.visible) continue;
    for (let pixel = 0; pixel < length; pixel += 1) {
      const offset = pixel * 4;
      const alpha = layer.data[offset + 3] / 255;
      if (alpha === 0) continue;
      out[offset] = layer.data[offset] * alpha + out[offset] * (1 - alpha);
      out[offset + 1] = layer.data[offset + 1] * alpha + out[offset + 1] * (1 - alpha);
      out[offset + 2] = layer.data[offset + 2] * alpha + out[offset + 2] * (1 - alpha);
      out[offset + 3] = 255 * alpha + out[offset + 3] * (1 - alpha);
    }
  }
  return new Uint8ClampedArray(out);
}
