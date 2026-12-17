// Relight workflow contract. The user places one key light (direction, color, softness, strength)
// and sees a local shading preview on their machine; only the final relight goes to an image
// model, one image edit per variant. A local "light guide" (the source shaded with the new light)
// can travel as a second image so the model reads the direction instead of guessing it from words.

export const RELIGHT_RECIPE_ID = 'relight' as const;

export const RELIGHT_MIN_VARIANTS = 1;
export const RELIGHT_MAX_VARIANTS = 4;

export const RELIGHT_SOFTNESS = ['hard', 'soft'] as const;
export type RelightSoftness = (typeof RELIGHT_SOFTNESS)[number];

export const RELIGHT_INTENSITY = ['low', 'medium', 'high'] as const;
export type RelightIntensity = (typeof RELIGHT_INTENSITY)[number];

/** Flat, low, medium and high. */
export const RELIGHT_RELIEF = [0, 1, 2, 3] as const;
export type RelightRelief = (typeof RELIGHT_RELIEF)[number];

export const RELIGHT_PRESET_IDS = [
  'golden-hour',
  'studio-soft',
  'overcast',
  'neon',
  'candle',
  'moonlight',
  'rim',
] as const;
export type RelightPresetId = (typeof RELIGHT_PRESET_IDS)[number];

export type RelightParams = {
  /** `custom` once the user moves the light away from a preset. */
  preset: RelightPresetId | 'custom';
  /** Light position seen from the camera: x -1 left … 1 right, y -1 below … 1 above. */
  lightX: number;
  lightY: number;
  /** The light sits behind the subject (backlight and rim) instead of in front of it. */
  behind: boolean;
  /** `#rrggbb`. */
  color: string;
  softness: RelightSoftness;
  intensity: RelightIntensity;
  /** A local light guide travels as the second image. */
  guide: boolean;
  /** The preset a `custom` light started from. Its mood stays in the prompt. */
  mood?: RelightPresetId;
  /** How strongly the local preview and the guide follow the depth. Missing means automatic. */
  relief?: RelightRelief;
};

interface RelightPreset extends Omit<RelightParams, 'preset' | 'guide' | 'mood' | 'relief'> {
  /** One English phrase the prompt adds for the preset's mood. */
  mood: string;
}

export const RELIGHT_PRESETS: Record<RelightPresetId, RelightPreset> = {
  'golden-hour': {
    lightX: -0.8,
    lightY: 0.15,
    behind: false,
    color: '#ffb15c',
    softness: 'soft',
    intensity: 'medium',
    mood: 'late-afternoon golden hour sun, long warm shadows, a faint cool fill in the shade',
  },
  'studio-soft': {
    lightX: 0.55,
    lightY: 0.55,
    behind: false,
    color: '#fff6ec',
    softness: 'soft',
    intensity: 'medium',
    mood: 'a large softbox key light with gentle falloff and clean, open shadows',
  },
  overcast: {
    lightX: 0,
    lightY: 0.9,
    behind: false,
    color: '#dfe7f0',
    softness: 'soft',
    intensity: 'low',
    mood: 'an overcast sky: diffuse top light, very soft shadows, muted contrast',
  },
  neon: {
    lightX: 0.85,
    lightY: 0,
    behind: false,
    color: '#ff3df2',
    softness: 'hard',
    intensity: 'high',
    mood: 'a saturated neon sign just out of frame with a deep blue ambient fill',
  },
  candle: {
    lightX: -0.35,
    lightY: -0.45,
    behind: false,
    color: '#ff9a3c',
    softness: 'soft',
    intensity: 'medium',
    mood: 'a single candle flame nearby: warm, flickering-looking falloff and a dark room',
  },
  moonlight: {
    lightX: 0.5,
    lightY: 0.8,
    behind: false,
    color: '#9db8ff',
    softness: 'hard',
    intensity: 'low',
    mood: 'cold moonlight at night, low exposure, crisp shadows',
  },
  rim: {
    lightX: 0.35,
    lightY: 0.35,
    behind: true,
    color: '#f4f7ff',
    softness: 'hard',
    intensity: 'high',
    mood: 'a strong backlight that outlines the subject with a bright rim against a darker front',
  },
};

export const RELIGHT_DEFAULT_PRESET: RelightPresetId = 'golden-hour';

export function relightParamsFromPreset(id: RelightPresetId, guide = true): RelightParams {
  const { mood: _mood, ...light } = RELIGHT_PRESETS[id];
  return { preset: id, guide, ...light };
}

function clampUnit(value: unknown, fallback: number) {
  const number = typeof value === 'number' && Number.isFinite(value) ? value : fallback;
  return Math.min(1, Math.max(-1, number));
}

function oneOf<T extends string>(options: readonly T[], value: unknown, fallback: T): T {
  return typeof value === 'string' && (options as readonly string[]).includes(value)
    ? (value as T)
    : fallback;
}

/**
 * Fills missing or invalid fields from the default preset. Agents can send any subset. `mood` and
 * `relief` stay missing when the input has none, so an older job keeps its exact request.
 */
export function normalizeRelightParams(
  input: Record<string, unknown> | null | undefined,
): RelightParams {
  const source = input ?? {};
  const preset = oneOf<RelightPresetId | 'custom'>(
    [...RELIGHT_PRESET_IDS, 'custom'],
    source.preset,
    RELIGHT_DEFAULT_PRESET,
  );
  const base = RELIGHT_PRESETS[preset === 'custom' ? RELIGHT_DEFAULT_PRESET : preset];
  const color =
    typeof source.color === 'string' && /^#[0-9a-f]{6}$/i.test(source.color)
      ? source.color.toLowerCase()
      : base.color;
  const mood =
    preset === 'custom' ? RELIGHT_PRESET_IDS.find((id) => id === source.mood) : undefined;
  const relief = RELIGHT_RELIEF.find((level) => level === source.relief);
  return {
    preset,
    lightX: clampUnit(source.lightX, base.lightX),
    lightY: clampUnit(source.lightY, base.lightY),
    behind: typeof source.behind === 'boolean' ? source.behind : base.behind,
    color,
    softness: oneOf(RELIGHT_SOFTNESS, source.softness, base.softness),
    intensity: oneOf(RELIGHT_INTENSITY, source.intensity, base.intensity),
    guide: typeof source.guide === 'boolean' ? source.guide : false,
    ...(mood ? { mood } : {}),
    ...(relief === undefined ? {} : { relief }),
  };
}

/** Image-model calls one run spends: one edit per variant. The preview and guide are local. */
export function countRelightCalls(variants: number) {
  return Math.min(
    RELIGHT_MAX_VARIANTS,
    Math.max(RELIGHT_MIN_VARIANTS, Math.round(Number.isFinite(variants) ? variants : 1)),
  );
}

export type RelightSide = 'left' | 'front-left' | 'front' | 'front-right' | 'right';
export type RelightHeight = 'high' | 'above' | 'level' | 'below' | 'low';

/** The prompt names one of five sides and five heights; a smaller move changes only the guide. */
export function relightLightZone(params: Pick<RelightParams, 'lightX' | 'lightY'>): {
  side: RelightSide;
  height: RelightHeight;
} {
  const { lightX, lightY } = params;
  return {
    side:
      lightX <= -0.6
        ? 'left'
        : lightX <= -0.2
          ? 'front-left'
          : lightX < 0.2
            ? 'front'
            : lightX < 0.6
              ? 'front-right'
              : 'right',
    height:
      lightY >= 0.6
        ? 'high'
        : lightY >= 0.2
          ? 'above'
          : lightY > -0.2
            ? 'level'
            : lightY > -0.6
              ? 'below'
              : 'low',
  };
}

const SIDE_WORDS: Record<RelightSide, string> = {
  left: 'the left',
  'front-left': 'the front left',
  front: 'straight ahead',
  'front-right': 'the front right',
  right: 'the right',
};

const HEIGHT_WORDS: Record<RelightHeight, string> = {
  high: 'high above',
  above: 'slightly above',
  level: 'at eye level',
  below: 'slightly below',
  low: 'low from below',
};

/** The light position in words, as a photographer would say it. */
export function describeLightDirection(
  params: Pick<RelightParams, 'lightX' | 'lightY' | 'behind'>,
) {
  const zone = relightLightZone(params);
  const height = HEIGHT_WORDS[zone.height];
  if (params.behind) {
    const backSide =
      params.lightX <= -0.2
        ? 'behind and to the left'
        : params.lightX >= 0.2
          ? 'behind and to the right'
          : 'directly behind';
    return `${backSide} of the subject, ${height}, facing the camera`;
  }
  return zone.side === 'front'
    ? `straight in front, ${height}`
    : `${SIDE_WORDS[zone.side]}, ${height}`;
}

const NAMED_COLORS: readonly [string, [number, number, number]][] = [
  ['neutral white', [255, 255, 255]],
  ['warm white', [255, 236, 210]],
  ['cool white', [222, 232, 255]],
  ['amber', [255, 176, 80]],
  ['orange', [255, 130, 40]],
  ['red', [235, 50, 45]],
  ['magenta', [255, 60, 240]],
  ['violet', [150, 90, 255]],
  ['blue', [70, 120, 255]],
  ['pale blue', [160, 185, 255]],
  ['cyan', [60, 225, 240]],
  ['green', [70, 220, 100]],
  ['yellow', [255, 225, 70]],
];

/** The nearest everyday color name for `#rrggbb`, so the prompt says "amber" not a hex code. */
export function describeLightColor(hex: string) {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!match) return 'neutral white';
  const rgb = [match[1], match[2], match[3]].map((part) => Number.parseInt(part, 16));
  let best = NAMED_COLORS[0][0];
  let bestDistance = Infinity;
  for (const [name, [r, g, b]] of NAMED_COLORS) {
    const distance = (rgb[0] - r) ** 2 + (rgb[1] - g) ** 2 + (rgb[2] - b) ** 2;
    if (distance < bestDistance) {
      bestDistance = distance;
      best = name;
    }
  }
  return best;
}

const INTENSITY_WORDS: Record<RelightIntensity, string> = {
  low: 'A gentle change: keep most of the original ambience and exposure.',
  medium: 'A clear change of lighting with natural contrast.',
  high: 'A dramatic change: strong contrast, deep shadows and bright highlights.',
};

const RELIGHT_PROMPT_START = 'Relight this exact image. Change only the lighting.';
const RELIGHT_NOTE_MARK = ' Extra direction: ';

/** The whole prompt of a run: the instruction, then the person's note. */
export function withRelightNote(prompt: string, note: string | null | undefined) {
  const text = note?.trim();
  return text ? `${prompt}${RELIGHT_NOTE_MARK}${text}` : prompt;
}

/** The person's note inside a saved run's prompt, or null when the text is not a saved prompt. */
export function relightNoteFromPrompt(prompt: string | null | undefined) {
  if (!prompt?.startsWith(RELIGHT_PROMPT_START)) return null;
  const at = prompt.indexOf(RELIGHT_NOTE_MARK);
  return at < 0 ? '' : prompt.slice(at + RELIGHT_NOTE_MARK.length).trim();
}

/**
 * The relight instruction for one image edit. The source is the first image; with `guide`, the
 * second image is the local light guide. Agents reuse it with studio_generate.
 */
export function buildRelightPrompt(input: Record<string, unknown> | RelightParams) {
  const params = normalizeRelightParams(input as Record<string, unknown>);
  const moodPreset = params.preset === 'custom' ? params.mood : params.preset;
  const mood = moodPreset ? RELIGHT_PRESETS[moodPreset].mood : null;
  const color = describeLightColor(params.color);
  return [
    RELIGHT_PROMPT_START,
    'Keep the subject, identity, face, pose, expression, framing, composition, materials, textures and every object exactly as they are.',
    `New key light: ${params.softness} ${color} light (${params.color}) from ${describeLightDirection(params)}.`,
    mood ? `Mood: ${mood}.` : null,
    INTENSITY_WORDS[params.intensity],
    'Recast shadows, highlights, specular reflections and color cast so they agree with this light, including shadows cast on the ground and nearby surfaces.',
    params.guide
      ? 'The second image is a rough light guide made from this image. Follow only its light direction, falloff and color; take nothing else from it.'
      : null,
    'Do not add or remove objects, people, visible lamps, text or effects. Keep the canvas size and alignment.',
  ]
    .filter(Boolean)
    .join(' ');
}
