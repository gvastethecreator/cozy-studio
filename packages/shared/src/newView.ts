// New view workflow contract. The user moves the camera around the same image (orbit, tilt,
// framing) and sees a local preview on their machine; only the final view goes to an image model,
// one image edit per variant. With estimated depth, a local "camera guide" (the source warped to
// the new camera) can travel as a second image so the model reads the angle instead of guessing it.
import { getCameraDirectorInstructions, getCameraGeometryConstraints } from './cameraAngles';

export const NEW_VIEW_RECIPE_ID = 'new-view' as const;

export const NEW_VIEW_MIN_VARIANTS = 1;
export const NEW_VIEW_MAX_VARIANTS = 4;

/** Orbit and tilt limits, in degrees. Positive azimuth moves the camera to the viewer's right. */
export const NEW_VIEW_AZIMUTH_RANGE = 180;
export const NEW_VIEW_ELEVATION_RANGE = 80;
/** Past these angles a depth warp shows mostly gaps, so the preview and guide stop there. */
export const NEW_VIEW_GUIDE_MAX_AZIMUTH = 60;
export const NEW_VIEW_GUIDE_MAX_ELEVATION = 45;

export const NEW_VIEW_FRAMING = ['wider', 'same', 'closer'] as const;
export type NewViewFraming = (typeof NEW_VIEW_FRAMING)[number];

export const NEW_VIEW_PRESET_IDS = [
  'left',
  'right',
  'side',
  'high',
  'low',
  'top-down',
  'back',
] as const;
export type NewViewPresetId = (typeof NEW_VIEW_PRESET_IDS)[number];

export type NewViewParams = {
  /** `custom` once the user moves the camera away from a preset. */
  preset: NewViewPresetId | 'custom';
  /** Orbit around the main subject, relative to the source camera. */
  azimuth: number;
  /** Camera height change, relative to the source camera: positive rises and looks down. */
  elevation: number;
  framing: NewViewFraming;
  /** A local camera guide travels as the second image. */
  guide: boolean;
};

export const NEW_VIEW_PRESETS: Record<
  NewViewPresetId,
  Pick<NewViewParams, 'azimuth' | 'elevation' | 'framing'>
> = {
  left: { azimuth: -40, elevation: 0, framing: 'same' },
  right: { azimuth: 40, elevation: 0, framing: 'same' },
  side: { azimuth: 90, elevation: 0, framing: 'same' },
  high: { azimuth: 0, elevation: 35, framing: 'same' },
  low: { azimuth: 0, elevation: -30, framing: 'same' },
  'top-down': { azimuth: 0, elevation: 75, framing: 'wider' },
  back: { azimuth: 180, elevation: 0, framing: 'same' },
};

export const NEW_VIEW_DEFAULT_PRESET: NewViewPresetId = 'right';

export function newViewParamsFromPreset(id: NewViewPresetId, guide = true): NewViewParams {
  return { preset: id, guide, ...NEW_VIEW_PRESETS[id] };
}

function clampDegrees(value: unknown, range: number, fallback: number) {
  const number = typeof value === 'number' && Number.isFinite(value) ? value : fallback;
  return Math.round(Math.min(range, Math.max(-range, number)));
}

/** Fills missing or invalid fields from the default preset. Agents can send any subset. */
export function normalizeNewViewParams(input: Record<string, unknown> | null | undefined) {
  const source = input ?? {};
  const preset =
    typeof source.preset === 'string' &&
    ([...NEW_VIEW_PRESET_IDS, 'custom'] as string[]).includes(source.preset)
      ? (source.preset as NewViewPresetId | 'custom')
      : NEW_VIEW_DEFAULT_PRESET;
  const base = NEW_VIEW_PRESETS[preset === 'custom' ? NEW_VIEW_DEFAULT_PRESET : preset];
  return {
    preset,
    azimuth: clampDegrees(source.azimuth, NEW_VIEW_AZIMUTH_RANGE, base.azimuth),
    elevation: clampDegrees(source.elevation, NEW_VIEW_ELEVATION_RANGE, base.elevation),
    framing:
      typeof source.framing === 'string' &&
      (NEW_VIEW_FRAMING as readonly string[]).includes(source.framing)
        ? (source.framing as NewViewFraming)
        : base.framing,
    guide: typeof source.guide === 'boolean' ? source.guide : false,
  } satisfies NewViewParams;
}

/** Image-model calls one run spends: one edit per variant. The preview and guide are local. */
export function countNewViewCalls(variants: number) {
  return Math.min(
    NEW_VIEW_MAX_VARIANTS,
    Math.max(NEW_VIEW_MIN_VARIANTS, Math.round(Number.isFinite(variants) ? variants : 1)),
  );
}

/** Whether a depth warp can still show the angle; past it the warp is mostly gaps. */
export function newViewGuideReaches(params: Pick<NewViewParams, 'azimuth' | 'elevation'>) {
  return (
    Math.abs(params.azimuth) <= NEW_VIEW_GUIDE_MAX_AZIMUTH &&
    Math.abs(params.elevation) <= NEW_VIEW_GUIDE_MAX_ELEVATION
  );
}

/** The camera move in plain words, relative to the source photo. */
export function describeCameraMove(params: Pick<NewViewParams, 'azimuth' | 'elevation'>) {
  const parts: string[] = [];
  const orbit = Math.abs(params.azimuth);
  if (orbit >= 3) {
    parts.push(
      orbit >= 175
        ? 'orbit around to the back of the main subject'
        : `orbit ${orbit} degrees to the viewer's ${params.azimuth > 0 ? 'right' : 'left'} around the main subject, still aimed at it`,
    );
  }
  const tilt = Math.abs(params.elevation);
  if (tilt >= 3) {
    parts.push(
      params.elevation > 0
        ? `rise ${tilt} degrees and look down at it`
        : `lower ${tilt} degrees and look up at it`,
    );
  }
  return parts.length ? `the camera should ${parts.join(', then ')}` : 'the camera stays in place';
}

const FRAMING_WORDS: Record<NewViewFraming, string> = {
  wider: 'Pull the camera back a little: the subject is smaller and more surroundings show.',
  same: 'Keep the same distance and size of the subject in the frame.',
  closer: 'Move the camera closer: the subject fills more of the frame.',
};

/**
 * The new-view instruction for one image edit. The source is the first image; with `guide`, the
 * second image is the local camera guide. Agents reuse it with studio_generate.
 */
export function buildNewViewPrompt(input: Record<string, unknown> | NewViewParams) {
  const params = normalizeNewViewParams(input as Record<string, unknown>);
  // Camera View's wording, measured from an eye-level source: 100 is "same framing".
  const director = getCameraDirectorInstructions(params.azimuth, params.elevation, 100);
  return [
    'Show this exact scene from a new camera position. Change only the viewpoint.',
    `From the camera of this image, ${describeCameraMove(params)}. The new view is roughly: ${director.hPos}; ${director.vPos}.`,
    getCameraGeometryConstraints(params.azimuth, params.elevation),
    FRAMING_WORDS[params.framing],
    'Keep the same subject, identity, face, clothing, materials, colors, lighting, time of day, weather and image style. Keep every object and where it stands in the scene.',
    'Invent only what the new angle reveals, consistent with what is visible; perspective, horizon and shadows agree with the new camera.',
    params.guide
      ? 'The second image is a rough guide made from this image with estimated depth: the scene warped to the new camera, with flat gray where nothing was visible. Follow only its camera angle, perspective and framing; take no detail, gap or distortion from it.'
      : null,
    'One image from one camera. No split views, grids, labels or text.',
  ]
    .filter(Boolean)
    .join(' ');
}
