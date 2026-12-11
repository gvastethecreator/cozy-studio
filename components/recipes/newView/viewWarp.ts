// Local New view preview: lifts each pixel to 3D with the depth field, orbits the camera around the
// main subject and projects the pixels back with a depth test. Areas nothing maps to stay flat gray,
// so the model sees them as unknown. Without depth the image is a flat card that turns in place.
// No DOM here, so it runs in tests.
import type { NewViewFraming } from '../../../packages/shared/src/newView';

/** Flat gray for gaps: what the source camera could not see. */
export const VIEW_GAP_GRAY = 128;

const FRAMING_ZOOM: Record<NewViewFraming, number> = { wider: 0.78, same: 1, closer: 1.3 };

export interface ViewWarpInput {
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
  /** One value per pixel in [0, 1], 1 = nearest; null treats the image as flat. */
  depth: Float32Array | null;
  /** Degrees; positive moves the camera to the viewer's right. */
  azimuth: number;
  /** Degrees; positive raises the camera and looks down. */
  elevation: number;
  framing: NewViewFraming;
}

/** Relative depth to distance: nearest at 1, farthest near 2.9. */
const distanceOf = (value: number) => 1 / (0.35 + 0.65 * Math.min(1, Math.max(0, value)));

/**
 * The orbit center: on the middle ray of the frame, at the median distance of the central fifth
 * of the image, where the main subject usually stands.
 */
function pivotDistance(depth: Float32Array | null, width: number, height: number) {
  if (!depth) return distanceOf(0.5);
  const values: number[] = [];
  for (let py = Math.floor(height * 0.4); py < Math.ceil(height * 0.6); py += 1)
    for (let px = Math.floor(width * 0.4); px < Math.ceil(width * 0.6); px += 1)
      values.push(depth[py * width + px]);
  values.sort((left, right) => left - right);
  return distanceOf(values[Math.floor(values.length / 2)] ?? 0.5);
}

export function warpView(input: ViewWarpInput): Uint8ClampedArray {
  const { rgba, width, height, depth } = input;
  const focal = Math.max(width, height);
  const zoom = FRAMING_ZOOM[input.framing];
  const pivot = { x: 0, y: 0, z: pivotDistance(depth, width, height) };
  const yaw = (input.azimuth * Math.PI) / 180;
  const pitch = (input.elevation * Math.PI) / 180;
  const cosYaw = Math.cos(yaw);
  const sinYaw = Math.sin(yaw);
  const cosPitch = Math.cos(pitch);
  const sinPitch = Math.sin(pitch);

  const out = new Uint8ClampedArray(width * height * 4);
  const nearest = new Float32Array(width * height).fill(Infinity);
  const filled = new Uint8Array(width * height);
  // Splat 2x2 so a small zoom-in or turn leaves no pinholes; the depth test keeps the front.
  const splat = zoom > 1.05 ? 2 : 1;

  for (let py = 0; py < height; py += 1) {
    for (let px = 0; px < width; px += 1) {
      const index = py * width + px;
      const distance = depth ? distanceOf(depth[index]) : pivot.z;
      // Camera space with y down, relative to the pivot.
      const dx = ((px - width / 2) * distance) / focal - pivot.x;
      const dy = ((py - height / 2) * distance) / focal - pivot.y;
      const dz = distance - pivot.z;
      // Orbit to the right: far points slide right and the right side comes closer.
      const x1 = cosYaw * dx + sinYaw * dz;
      const z1 = -sinYaw * dx + cosYaw * dz;
      // Rise and look down: points behind the pivot move up, top surfaces come closer.
      const y2 = cosPitch * dy - sinPitch * z1;
      const z2 = sinPitch * dy + cosPitch * z1;
      const z = z2 + pivot.z;
      if (z <= 0.05) continue;
      const tx = Math.round(((x1 + pivot.x) * focal * zoom) / z + width / 2);
      const ty = Math.round(((y2 + pivot.y) * focal * zoom) / z + height / 2);
      for (let oy = 0; oy < splat; oy += 1) {
        for (let ox = 0; ox < splat; ox += 1) {
          const x = tx + ox;
          const y = ty + oy;
          if (x < 0 || y < 0 || x >= width || y >= height) continue;
          const target = y * width + x;
          if (z >= nearest[target]) continue;
          nearest[target] = z;
          filled[target] = 1;
          out[target * 4] = rgba[index * 4];
          out[target * 4 + 1] = rgba[index * 4 + 1];
          out[target * 4 + 2] = rgba[index * 4 + 2];
          out[target * 4 + 3] = 255;
        }
      }
    }
  }

  closeCracks(out, filled, width, height);
  for (let index = 0; index < filled.length; index += 1) {
    if (filled[index]) continue;
    out[index * 4] = VIEW_GAP_GRAY;
    out[index * 4 + 1] = VIEW_GAP_GRAY;
    out[index * 4 + 2] = VIEW_GAP_GRAY;
    out[index * 4 + 3] = 255;
  }
  return out;
}

/** Fills one-pixel cracks between splats from their neighbors; real gaps stay open. */
function closeCracks(out: Uint8ClampedArray, filled: Uint8Array, width: number, height: number) {
  for (let pass = 0; pass < 2; pass += 1) {
    const add: number[] = [];
    for (let y = 1; y < height - 1; y += 1) {
      for (let x = 1; x < width - 1; x += 1) {
        const index = y * width + x;
        if (filled[index]) continue;
        let count = 0;
        let r = 0;
        let g = 0;
        let b = 0;
        for (let oy = -1; oy <= 1; oy += 1) {
          for (let ox = -1; ox <= 1; ox += 1) {
            const near = index + oy * width + ox;
            if (near === index || !filled[near]) continue;
            count += 1;
            r += out[near * 4];
            g += out[near * 4 + 1];
            b += out[near * 4 + 2];
          }
        }
        if (count < 5) continue;
        out[index * 4] = r / count;
        out[index * 4 + 1] = g / count;
        out[index * 4 + 2] = b / count;
        out[index * 4 + 3] = 255;
        add.push(index);
      }
    }
    for (const index of add) filled[index] = 1;
  }
}
