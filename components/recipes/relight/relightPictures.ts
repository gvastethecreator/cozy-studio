// The small pictures of the light tiles, and which preset a set of values started from.
import {
  RELIGHT_DEFAULT_PRESET,
  RELIGHT_PRESETS,
  RELIGHT_PRESET_IDS,
  type RelightParams,
  type RelightPresetId,
} from '../../../packages/shared/src/relight';
import { resampleDepth, type DepthField } from '../depth/depthField';
import { loadRgba, rgbaToCanvas, type RgbaImage } from '../depth/depthImage';
import { normalsFromDepth, shadeRelight } from './relightShading';

/** Twice the size of a tile, so it stays sharp on a dense screen. */
const TILE_MAX_SIDE = 200;

export async function loadTileImage(src: string, width: number, height: number) {
  const scale = Math.min(1, TILE_MAX_SIDE / Math.min(width, height));
  return loadRgba(src, {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  });
}

/** The person's own picture in each light. Local and free. */
export function shadeTiles(
  image: RgbaImage,
  depth: DepthField | null,
  relief: number,
): Record<RelightPresetId, string> {
  const { width, height } = image;
  const normals = normalsFromDepth(
    depth ? resampleDepth(depth, width, height) : null,
    width,
    height,
    relief,
  );
  return Object.fromEntries(
    RELIGHT_PRESET_IDS.map((id) => [
      id,
      rgbaToCanvas({
        width,
        height,
        data: shadeRelight({
          rgba: image.data,
          width,
          height,
          normals,
          light: RELIGHT_PRESETS[id],
        }),
      }).toDataURL('image/jpeg', 0.86),
    ]),
  ) as Record<RelightPresetId, string>;
}

const samePosition = (
  a: Pick<RelightParams, 'lightX' | 'lightY'>,
  b: Pick<RelightParams, 'lightX' | 'lightY'>,
) => a.lightX === b.lightX && a.lightY === b.lightY;

export function matchesPreset(light: RelightParams, id: RelightPresetId) {
  const preset = RELIGHT_PRESETS[id];
  return (
    samePosition(light, preset) &&
    light.behind === preset.behind &&
    light.color === preset.color &&
    light.softness === preset.softness &&
    light.intensity === preset.intensity
  );
}

/** A saved custom light does not name its preset; the closest one gives the automatic values. */
export function closestPreset(light: RelightParams): RelightPresetId {
  if (light.preset !== 'custom') return light.preset;
  let best: RelightPresetId = RELIGHT_DEFAULT_PRESET;
  let bestScore = -1;
  for (const id of RELIGHT_PRESET_IDS) {
    const preset = RELIGHT_PRESETS[id];
    const score =
      (light.color === preset.color ? 2 : 0) +
      (samePosition(light, preset) ? 2 : 0) +
      (light.behind === preset.behind ? 1 : 0) +
      (light.softness === preset.softness ? 1 : 0) +
      (light.intensity === preset.intensity ? 1 : 0);
    if (score > bestScore) {
      best = id;
      bestScore = score;
    }
  }
  return best;
}
