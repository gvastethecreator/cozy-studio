// Local relight preview for the Relight workflow: a cheap shading pass on the source pixels, used
// as the instant preview and as the light guide the image model may receive. Normals come from the
// shared depth field when there is one; without depth the image is treated as a flat card. No DOM
// here, so it runs in tests.
import type { RelightIntensity, RelightParams } from '../../../packages/shared/src/relight';

/** How much the preview moves away from the source at each strength. */
const INTENSITY_AMOUNT: Record<RelightIntensity, number> = { low: 0.4, medium: 0.65, high: 0.9 };

/** Separable box blur of a float field. */
export function blurField(values: Float32Array, width: number, height: number, radius: number) {
  const r = Math.max(0, Math.round(radius));
  if (r === 0) return values.slice();
  const pass = (source: Float32Array, horizontal: boolean) => {
    const out = new Float32Array(source.length);
    const lines = horizontal ? height : width;
    const length = horizontal ? width : height;
    for (let line = 0; line < lines; line += 1) {
      const at = (step: number) => (horizontal ? line * width + step : step * width + line);
      let sum = 0;
      for (let step = -r; step <= r; step += 1)
        sum += source[at(Math.min(length - 1, Math.max(0, step)))];
      for (let step = 0; step < length; step += 1) {
        out[at(step)] = sum / (2 * r + 1);
        sum += source[at(Math.min(length - 1, step + r + 1))] - source[at(Math.max(0, step - r))];
      }
    }
    return out;
  };
  return pass(pass(values, true), false);
}

/**
 * Unit normals (x right, y up, z toward the camera) from a depth field where 1 is nearest.
 * `relief` scales how strongly depth steps bend the surface. Without depth every normal faces the
 * camera.
 */
export function normalsFromDepth(
  depth: Float32Array | null,
  width: number,
  height: number,
  relief = 6,
): Float32Array {
  const normals = new Float32Array(width * height * 3);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = y * width + x;
      let nx = 0;
      let ny = 0;
      if (depth) {
        const left = depth[y * width + Math.max(0, x - 1)];
        const right = depth[y * width + Math.min(width - 1, x + 1)];
        const up = depth[Math.max(0, y - 1) * width + x];
        const down = depth[Math.min(height - 1, y + 1) * width + x];
        // A surface that comes nearer to the right faces left, and so on.
        nx = -(right - left) * 0.5 * relief * width * 0.01;
        ny = (down - up) * 0.5 * relief * height * 0.01;
      }
      const length = Math.hypot(nx, ny, 1);
      normals[index * 3] = nx / length;
      normals[index * 3 + 1] = ny / length;
      normals[index * 3 + 2] = 1 / length;
    }
  }
  return normals;
}

/** Unit vector toward the light. A backlight points away from the camera. */
export function lightVector(light: Pick<RelightParams, 'lightX' | 'lightY' | 'behind'>) {
  const z = light.behind ? -0.55 : 0.75;
  const length = Math.hypot(light.lightX, light.lightY, z);
  return [light.lightX / length, light.lightY / length, z / length] as const;
}

function hexToRgb(hex: string): [number, number, number] {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!match) return [1, 1, 1];
  return [match[1], match[2], match[3]].map((part) => Number.parseInt(part, 16) / 255) as [
    number,
    number,
    number,
  ];
}

/**
 * The source relit by one key light. Lambert with wrap for soft light, a screen-space wash toward
 * the light so a flat card still reads the direction, and a rim term for backlight. Returns new
 * opaque RGBA of the same size.
 */
export function shadeRelight(input: {
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
  normals: Float32Array;
  light: Pick<RelightParams, 'lightX' | 'lightY' | 'behind' | 'color' | 'softness' | 'intensity'>;
}): Uint8ClampedArray {
  const { rgba, width, height, normals, light } = input;
  const [lx, ly, lz] = lightVector(light);
  const [cr, cg, cb] = hexToRgb(light.color);
  const amount = INTENSITY_AMOUNT[light.intensity];
  const wrap = light.softness === 'soft' ? 0.45 : 0;
  const hardness = light.softness === 'soft' ? 1 : 1.6;
  const planar = Math.hypot(light.lightX, light.lightY) || 1;
  const out = new Uint8ClampedArray(rgba.length);
  for (let y = 0; y < height; y += 1) {
    const py = 1 - (2 * (y + 0.5)) / height;
    for (let x = 0; x < width; x += 1) {
      const index = y * width + x;
      const nx = normals[index * 3];
      const ny = normals[index * 3 + 1];
      const nz = normals[index * 3 + 2];
      const px = (2 * (x + 0.5)) / width - 1;
      // Wash: 0 on the far side of the frame, 1 on the light side.
      const wash = Math.min(
        1,
        Math.max(0, 0.5 + 0.5 * ((px * light.lightX + py * light.lightY) / planar)),
      );
      let key: number;
      if (light.behind) {
        // Rim: surfaces turned away from the camera and toward the light's side glow.
        const facing = Math.max(0, (nx * light.lightX + ny * light.lightY) / planar);
        const rim = (1 - nz) ** 0.6 * facing;
        key = 0.25 * wash + 1.9 * rim;
      } else {
        const lambert = Math.max(0, (nx * lx + ny * ly + nz * lz + wrap) / (1 + wrap)) ** hardness;
        key = 0.55 * lambert + 0.55 * wash ** hardness;
      }
      const ambient = 1 - amount * (light.behind ? 0.65 : 0.5);
      const offset = index * 4;
      out[offset] = rgba[offset] * (ambient + amount * key * cr * 1.1);
      out[offset + 1] = rgba[offset + 1] * (ambient + amount * key * cg * 1.1);
      out[offset + 2] = rgba[offset + 2] * (ambient + amount * key * cb * 1.1);
      out[offset + 3] = 255;
    }
  }
  return out;
}
