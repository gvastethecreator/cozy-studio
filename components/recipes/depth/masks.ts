// Binary mask helpers shared by the depth workflows (Parallax, Layers). No DOM here.

/** Square dilation by `radius` pixels, done as two separable passes. */
export function dilateMask(mask: Uint8Array, width: number, height: number, radius: number) {
  const r = Math.max(0, Math.round(radius));
  if (r === 0) return mask.slice();
  const horizontal = new Uint8Array(mask.length);
  for (let y = 0; y < height; y += 1) {
    const row = y * width;
    let lastOn = -Infinity;
    // Forward pass remembers the last set pixel; backward pass finds the next one.
    const nextOn = new Int32Array(width).fill(-1);
    let upcoming = -1;
    for (let x = width - 1; x >= 0; x -= 1) {
      if (mask[row + x]) upcoming = x;
      nextOn[x] = upcoming;
    }
    for (let x = 0; x < width; x += 1) {
      if (mask[row + x]) lastOn = x;
      const near = x - lastOn <= r || (nextOn[x] >= 0 && nextOn[x] - x <= r);
      horizontal[row + x] = near ? 1 : 0;
    }
  }
  const out = new Uint8Array(mask.length);
  for (let x = 0; x < width; x += 1) {
    let lastOn = -Infinity;
    const nextOn = new Int32Array(height).fill(-1);
    let upcoming = -1;
    for (let y = height - 1; y >= 0; y -= 1) {
      if (horizontal[y * width + x]) upcoming = y;
      nextOn[y] = upcoming;
    }
    for (let y = 0; y < height; y += 1) {
      if (horizontal[y * width + x]) lastOn = y;
      const near = y - lastOn <= r || (nextOn[y] >= 0 && nextOn[y] - y <= r);
      out[y * width + x] = near ? 1 : 0;
    }
  }
  return out;
}

/** Soft alpha from a binary mask with a box blur of `radius` pixels (two separable passes). */
export function featherMask(mask: Uint8Array, width: number, height: number, radius: number) {
  const r = Math.max(0, Math.round(radius));
  const alpha = new Float32Array(mask.length);
  for (let index = 0; index < mask.length; index += 1) alpha[index] = mask[index];
  if (r === 0) return alpha;
  const blurPass = (source: Float32Array, horizontalPass: boolean) => {
    const out = new Float32Array(source.length);
    const lines = horizontalPass ? height : width;
    const length = horizontalPass ? width : height;
    for (let line = 0; line < lines; line += 1) {
      const at = (step: number) => (horizontalPass ? line * width + step : step * width + line);
      let sum = 0;
      for (let step = -r; step <= r; step += 1)
        sum += source[at(Math.min(length - 1, Math.max(0, step)))];
      for (let step = 0; step < length; step += 1) {
        out[at(step)] = sum / (2 * r + 1);
        const leaving = source[at(Math.max(0, step - r))];
        const entering = source[at(Math.min(length - 1, step + r + 1))];
        sum += entering - leaving;
      }
    }
    return out;
  };
  return blurPass(blurPass(alpha, true), false);
}

/** Mask image for the provider: white = change, black = keep, opaque. */
export function maskToRgba(mask: Uint8Array): Uint8ClampedArray {
  const out = new Uint8ClampedArray(mask.length * 4);
  for (let pixel = 0; pixel < mask.length; pixel += 1) {
    const value = mask[pixel] ? 255 : 0;
    const offset = pixel * 4;
    out[offset] = value;
    out[offset + 1] = value;
    out[offset + 2] = value;
    out[offset + 3] = 255;
  }
  return out;
}
