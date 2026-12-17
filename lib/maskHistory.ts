/** A painted area with equal pixels in a row stored once: [pixel, count, pixel, count, …]. */
interface PackedMask {
  width: number;
  height: number;
  runs: Uint32Array;
}
/** One step of the editor's undo history; null is the empty area. */
export type MaskStep = ImageData | PackedMask | null;

/** The steps kept as plain pixels. One step of a 4096 px square image already takes 64 MB. */
const PLAIN_STEPS_MAX_BYTES = 96 * 1024 * 1024;

const isPacked = (step: MaskStep): step is PackedMask => Boolean(step && 'runs' in step);

function pack({ width, height, data }: ImageData): PackedMask {
  const pixels = new Uint32Array(data.buffer, data.byteOffset, data.byteLength / 4);
  let runs = new Uint32Array(4096);
  let length = 0;
  for (let start = 0; start < pixels.length;) {
    const pixel = pixels[start];
    let end = start + 1;
    while (end < pixels.length && pixels[end] === pixel) end += 1;
    if (length === runs.length) {
      const longer = new Uint32Array(runs.length * 2);
      longer.set(runs);
      runs = longer;
    }
    runs[length] = pixel;
    runs[length + 1] = end - start;
    length += 2;
    start = end;
  }
  return { width, height, runs: runs.slice(0, length) };
}

export function readMaskStep(step: MaskStep): ImageData | null {
  if (!isPacked(step)) return step;
  const mask = new ImageData(step.width, step.height);
  const pixels = new Uint32Array(mask.data.buffer);
  for (let index = 0, at = 0; index < step.runs.length; index += 2) {
    const end = at + step.runs[index + 1];
    if (step.runs[index]) pixels.fill(step.runs[index], at, end);
    at = end;
  }
  return mask;
}

/** Packs the steps farthest from the current one when the plain ones together grow too large. */
export function keepMaskStepsSmall(steps: MaskStep[], current = steps.length - 1) {
  const plain = steps
    .map((step, index) => ({ step, index, distance: Math.abs(index - current) }))
    .filter((entry): entry is typeof entry & { step: ImageData } =>
      Boolean(entry.step && !isPacked(entry.step)),
    )
    .sort((a, b) => a.distance - b.distance);
  let bytes = 0;
  for (const { step, index, distance } of plain) {
    bytes += step.width * step.height * 4;
    if (distance > 0 && bytes > PLAIN_STEPS_MAX_BYTES) steps[index] = pack(step);
  }
}

/** The part of the canvas that a stroke touched, in canvas pixels. */
export interface MaskArea {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export function growMaskArea(area: MaskArea | null, x: number, y: number, radius: number) {
  // One pixel more on each side for the soft edge of the line.
  const reach = radius + 1;
  return {
    left: Math.min(area?.left ?? Infinity, x - reach),
    top: Math.min(area?.top ?? Infinity, y - reach),
    right: Math.max(area?.right ?? -Infinity, x + reach),
    bottom: Math.max(area?.bottom ?? -Infinity, y + reach),
  };
}

/** From this size, reading back the whole canvas is a pause that the user feels after a stroke. */
const READ_AREA_FROM_PIXELS = 4_000_000;

/** The painted area now. On a large canvas it reads only `area` and takes the rest from `before`. */
export function readMask(
  ctx: CanvasRenderingContext2D,
  { width, height }: { width: number; height: number },
  before: ImageData | null,
  area?: MaskArea | null,
) {
  const left = Math.max(0, Math.floor(area?.left ?? 0));
  const top = Math.max(0, Math.floor(area?.top ?? 0));
  const columns = Math.min(width, Math.ceil(area?.right ?? width)) - left;
  const rows = Math.min(height, Math.ceil(area?.bottom ?? height)) - top;
  if (!area || width * height < READ_AREA_FROM_PIXELS) return ctx.getImageData(0, 0, width, height);
  const mask = new ImageData(width, height);
  if (before) mask.data.set(before.data);
  if (columns <= 0 || rows <= 0) return mask;
  const read = ctx.getImageData(left, top, columns, rows).data;
  for (let row = 0; row < rows; row += 1)
    mask.data.set(
      read.subarray(row * columns * 4, (row + 1) * columns * 4),
      ((top + row) * width + left) * 4,
    );
  return mask;
}
