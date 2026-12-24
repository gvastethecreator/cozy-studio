import type { Policy as IntentionalPolicy } from '../../../packages/shared/src/styles/intentional-v1/types';
import type { StyleSearchFields } from '../../../packages/shared/src/styles/styleSearch';
import {
  validArtistDescriptions,
  type ArtistDescription,
} from '../../../packages/shared/src/styles/artistDescriptions';

/** The Intentional styles policy of a preset, for the preset version it was written against. */
export interface StyleRuntimeIntentional {
  policy: IntentionalPolicy;
  presetVersion: number;
}

export interface StyleRuntimePreset {
  id: string;
  name: string;
  displayName?: string;
  styleAnchors?: string[];
  artistDescriptions?: ArtistDescription[];
  category?: string;
  domain?: string;
  createdAt?: string | number;
  updatedAt?: string | number;
  negativePrompt?: string;
  style: StyleVisualDna;
  camera?: unknown;
  render?: unknown;
  type?: unknown;
  ui?: unknown;
  layout?: unknown;
  materials?: unknown;
  print?: unknown;
  digital?: unknown;
  intentional?: StyleRuntimeIntentional;
}

export interface StyleVisualDna {
  aesthetic: string;
  subject_treatment: string;
  color_and_tone: string;
  lighting_and_shadow: string;
  texture_and_material: string;
  camera_and_composition: string;
  atmosphere_and_mood: string;
  rendering_and_quality: string;
  creative_brief?: string;
  [key: string]: unknown;
}

export interface StyleRuntimePack {
  id: string;
  name: string;
  description: string;
  /** The extension manifest's pack tags; Studio adds them when it loads the pack. */
  tags?: readonly string[];
  presets: StyleRuntimePreset[];
}

const STYLE_VISUAL_DNA_KEYS = [
  'aesthetic',
  'subject_treatment',
  'color_and_tone',
  'lighting_and_shadow',
  'texture_and_material',
  'camera_and_composition',
  'atmosphere_and_mood',
  'rendering_and_quality',
] as const;

/** Keeps only the visual DNA fields, so the UI and the server compile the same preset. */
export function normalizeStyleRuntimePreset(preset: StyleRuntimePreset): StyleRuntimePreset {
  const { artistDescriptions, ...rest } = preset;
  const normalizedStyle = Object.fromEntries(
    STYLE_VISUAL_DNA_KEYS.map((key) => [key, preset.style[key]]),
  ) as StyleRuntimePreset['style'];

  return {
    ...rest,
    // One malformed entry must not stop the pack, or every other pack, from loading.
    ...(validArtistDescriptions(artistDescriptions) && { artistDescriptions }),
    style: normalizedStyle,
  };
}

export function normalizeStyleRuntimePack(pack: StyleRuntimePack): StyleRuntimePack {
  return {
    ...pack,
    presets: pack.presets.map(normalizeStyleRuntimePreset),
  };
}

export function getStyleRuntimePresetDisplayName(
  preset: Pick<StyleRuntimePreset, 'name' | 'displayName'>,
) {
  return preset.displayName?.trim() || preset.name;
}

/** A style name reads "Title - Reference"; cards and the detail give the reference its own line. */
export function splitStyleDisplayName(name: string) {
  const at = name.indexOf(' - ');
  const title = name.slice(0, at).trim();
  const reference = name.slice(at + 3).trim();
  return at > 0 && title && reference ? { title, reference } : { title: name, reference: null };
}

export function getStyleRuntimePresetSearchNames(
  preset: Pick<StyleRuntimePreset, 'name' | 'displayName' | 'styleAnchors'>,
) {
  const names = [
    getStyleRuntimePresetDisplayName(preset),
    preset.name,
    ...(preset.styleAnchors ?? []),
  ].flatMap((value) => {
    const trimmed = value.trim();
    return trimmed ? [trimmed] : [];
  });

  return Array.from(new Set(names));
}

/** What the Style explorer and studio_find_styles search in a runtime preset. */
export function styleRuntimePresetSearchFields(
  preset: StyleRuntimePreset,
  tags: readonly (string | null | undefined)[] = [],
): StyleSearchFields {
  return {
    names: [preset.id, getStyleRuntimePresetDisplayName(preset), preset.name],
    tags: [...(preset.styleAnchors ?? []), preset.category, preset.domain, ...tags],
    text: Object.values(preset.style).map((value) =>
      typeof value === 'string' || typeof value === 'number' ? `${value}` : '',
    ),
  };
}
