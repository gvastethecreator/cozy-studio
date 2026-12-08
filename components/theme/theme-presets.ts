import { MOTION_PRESETS, type MotionPresetName } from '@/lib/animation/motion';

import { defaultTheme, resolveThemeConfig, type ThemeConfig } from './theme-config';
import { FONT_PRESETS, getThemeFontLabel, type ThemeFontLabel } from './theme-data';

/**
 * A theme preset: one complete look over the factory default. It names no appearance: the palette
 * derives its light and dark tokens from the same values, so every preset works in both, and Copy
 * theme carries both.
 */
export type ThemePreset = {
  /** Stable id, for links and tests. */
  id: string;
  name: string;
  /** The family of looks the Presets panel groups it under. */
  direction: ThemePresetDirection;
  /** Generated from the preset's values (`describeThemeConfig`), so it never promises more. */
  description: string;
  /** The name of the preset's color, such as "Teal": the panel names its primary with it. */
  accent: string;
  emoji: string;
  /**
   * The part of the look its card's specimen shows: what this preset changes most. Its
   * caption, in words, is in `theme-preset-captions.ts`, out of the boot chunk.
   */
  axis: ThemePresetAxis;
  config: Partial<ThemeConfig>;
};

/**
 * What a preset card's specimen shows: the default's key, switch and readout; the size of
 * Large; Monochrome's square ink edges; High Contrast's black and white; a mono readout; frosted
 * glass over a pattern; a ruled row; a drafting grid; lit LEDs; a deep bevel; a serif heading; a
 * sheen; soft round keys; sturdy flat chips.
 */
export type ThemePresetAxis =
  | 'default'
  | 'size'
  | 'edges'
  | 'contrast'
  | 'mono'
  | 'glass'
  | 'ruled'
  | 'grid'
  | 'leds'
  | 'bevel'
  | 'serif'
  | 'sheen'
  | 'round'
  | 'chips';

/**
 * The families of looks, in the order the Presets panel, the Customize select and the overview's
 * Look list show them. Four, four, four and two, so a two-column panel leaves no tile alone.
 */
export const THEME_PRESET_DIRECTIONS = [
  { id: 'neutral', label: 'Neutral and access' },
  { id: 'console', label: 'Lit hardware' },
  { id: 'colour', label: 'Colour and glass' },
  { id: 'print', label: 'Print and line' },
] as const;

export type ThemePresetDirection = (typeof THEME_PRESET_DIRECTIONS)[number]['id'];

/** The motion preset with its own hover and press values, as the Motion section applies it. */
export function motionPresetFields(preset: MotionPresetName): Partial<ThemeConfig> {
  const { hover, press } = MOTION_PRESETS[preset];
  return {
    motionPreset: preset,
    interactionHoverLift: hover.lift,
    interactionHoverScale: hover.scale,
    interactionPressLift: press.depth,
    interactionPressScale: press.scale,
  };
}

/** The shadow profiles of the Material and depth section, relative to soft (10 px, 30 px, 12 %). */
const SHADOW = {
  none: { shadow: 'none', shadowOffset: 0, shadowBlur: 0, shadowOpacity: 0 },
  soft: { shadow: 'soft', shadowOffset: 10, shadowBlur: 30, shadowOpacity: 0.12 },
  medium: { shadow: 'medium', shadowOffset: 16, shadowBlur: 40, shadowOpacity: 0.18 },
} satisfies Record<string, Partial<ThemeConfig>>;

const FONT_BY_LABEL = Object.fromEntries(
  FONT_PRESETS.map(({ label, value }) => [label, value]),
) as Record<ThemeFontLabel, string>;
const font = (label: ThemeFontLabel) => FONT_BY_LABEL[label];

const MATERIAL_LABELS: Record<ThemeConfig['material'], string> = {
  machined: 'Machined',
  flat: 'Flat',
  glass: 'Glass',
};

const FINISH_LABELS: Partial<Record<ThemeConfig['surfaceStyle'], string>> = {
  gradient: ' with a sheen',
  glass: ' with a glass sheen',
  skeuomorph: ' with a bevel',
  'skeuomorph-strong': ' with a deep bevel',
};

const DENSITY_LABELS: Record<ThemeConfig['density'], string> = {
  compact: 'Compact',
  default: 'Default density',
  comfortable: 'Comfortable',
};

const MOTION_LABELS: Record<MotionPresetName, string> = {
  instrument: 'Instrument',
  gentle: 'Gentle',
  snappy: 'Snappy',
  lively: 'Lively',
  still: 'Still',
};

const radiusPx = (radius: string) => {
  const value = Number.parseFloat(radius);
  return radius.trim().endsWith('rem') ? Math.round(value * 16) : Math.round(value);
};

/**
 * One line that says what a theme sets, built from its values: signal and surfaces, material and
 * depth, density and corners, type, motion.
 */
export function describeThemeConfig(config: ThemeConfig, accent: string) {
  const surfaces =
    config.contrast === 'high'
      ? 'pure black and white surfaces'
      : config.surfaceTintStrength > 0
        ? `${accent.toLowerCase()}-tinted greys`
        : 'neutral greys';
  const signal = config.signalColor ? `${accent} primary, its own signal` : `${accent} signal`;
  const border = config.borderWidth > 1 ? `, ${config.borderWidth} px edges` : '';
  const depth =
    config.depth === 0 || config.shadow === 'none'
      ? 'no shadow'
      : `depth ${Number(config.depth.toFixed(1))}`;
  const fontLabel = getThemeFontLabel(config.fontFamily) ?? 'Custom type';
  const heading = config.headingFontFamily
    ? `, ${getThemeFontLabel(config.headingFontFamily) ?? 'custom'} headings`
    : '';
  const controls =
    config.controlHeight !== defaultTheme.controlHeight
      ? `, ${config.controlHeight} px controls`
      : '';
  const backdrop =
    config.patternOverlay !== 'none'
      ? ` ${config.patternOverlay[0]!.toUpperCase()}${config.patternOverlay.slice(1)} backdrop.`
      : '';
  return [
    `${signal} on ${surfaces}.${backdrop}`,
    `${MATERIAL_LABELS[config.material]}${FINISH_LABELS[config.surfaceStyle] ?? ''}, ${depth}, glow ${Math.round(config.glow * 100)}%.`,
    `${DENSITY_LABELS[config.density]}${controls}, ${radiusPx(config.radius)} px corners${border}.`,
    `${fontLabel} ${config.fontSize} px${heading}. ${MOTION_LABELS[config.motionPreset]} motion.`,
  ].join(' ');
}

/** The Theme panel's density words, used everywhere a density is named. */
export const DENSITY_WORDS: Record<ThemeConfig['density'], string> = {
  compact: 'Compact',
  default: 'Default',
  comfortable: 'Comfortable',
};

/** Three facts about a preset in the panel's words: material, density and motion. */
export function themePresetFacts(preset: ThemePreset): [string, string, string] {
  const config = resolveThemeConfig({ ...defaultTheme, ...preset.config });
  return [
    MATERIAL_LABELS[config.material],
    DENSITY_WORDS[config.density],
    MOTION_LABELS[config.motionPreset],
  ];
}

type PresetDefinition = {
  id: string;
  name: string;
  direction: ThemePresetDirection;
  /** The accent's name, for the description. */
  accent: string;
  axis: ThemePresetAxis;
  config: Partial<ThemeConfig>;
};

/**
 * Fourteen directions. Each one differs from every other in at least three of accent, surfaces,
 * material, density, corners, type and motion; none is the default with another hue.
 */
const PRESET_DEFINITIONS: PresetDefinition[] = [
  {
    id: 'graphite',
    name: 'Graphite',
    direction: 'neutral',
    accent: 'Neutral',
    axis: 'default',
    config: {},
  },
  {
    id: 'amber-console',
    name: 'Amber Console',
    direction: 'console',
    accent: 'Amber',
    axis: 'leds',
    config: {
      primaryColor: 'oklch(0.8 0.16 72)',
      surfaceTintStrength: 0.3,
      depth: 1.2,
      glow: 0.8,
      density: 'compact',
      radius: '0.375rem',
      fontSize: 15,
    },
  },
  {
    id: 'copper',
    name: 'Copper',
    direction: 'console',
    accent: 'Copper',
    axis: 'bevel',
    config: {
      primaryColor: 'oklch(0.7 0.13 50)',
      // A deep crimson for danger, a step darker than the copper keys, so "Roll back" never reads
      // as the safe key (ΔE76 42 in light, 44 in dark, against 23 with the default red).
      dangerColor: 'oklch(0.5 0.19 20)',
      surfaceStyle: 'skeuomorph-strong',
      surfaceStyleStrength: 0.3,
      // The bevel and the deep wells carry the hardware; the drop stays soft, so the stage casts
      // no 40 px shadow onto the page.
      depth: 1.4,
      glow: 0.5,
      // Set apart from Amber Console (compact, 6 px): large rounded hardware at a roomy density.
      radius: '0.75rem',
      density: 'comfortable',
      // Deep machined wells for the tracks and rails.
      trackStrength: 1.4,
      ...SHADOW.soft,
    },
  },
  {
    id: 'phosphor',
    name: 'Phosphor',
    direction: 'console',
    accent: 'Phosphor green',
    axis: 'mono',
    config: {
      primaryColor: 'oklch(0.85 0.2 145)',
      material: 'flat',
      depth: 0.5,
      glow: 1,
      density: 'compact',
      radius: '0.1875rem',
      // Terminal rules: the dividers and edges draw brighter.
      borderStrength: 1.25,
      fontFamily: font('JetBrains Mono'),
      fontSize: 14,
      ...motionPresetFields('snappy'),
    },
  },
  {
    id: 'paper',
    name: 'Paper',
    direction: 'print',
    accent: 'Ink blue',
    axis: 'ruled',
    config: {
      // A low-chroma ink on untinted stock: light reads as paper, dark as carbon, not navy.
      primaryColor: 'oklch(0.38 0.055 255)',
      material: 'flat',
      depth: 0,
      glow: 0.15,
      ...SHADOW.none,
      surfaceBorderContrast: 0.35,
      density: 'comfortable',
      radius: '0.25rem',
      fontFamily: font('IBM Plex Sans'),
      ...motionPresetFields('gentle'),
    },
  },
  {
    id: 'glass-lab',
    name: 'Glass Lab',
    direction: 'colour',
    accent: 'Cyan',
    axis: 'glass',
    config: {
      primaryColor: 'oklch(0.75 0.13 210)',
      surfaceTintStrength: 0.45,
      material: 'glass',
      // An atmosphere behind every stage, so the glass has something to frost.
      patternOverlay: 'rings',
      patternColor: 'oklch(0.7 0.12 210)',
      // Quiet enough to read as an atmosphere, not a print: the frost is what shows.
      patternSize: 56,
      patternOpacity: 0.14,
      patternThickness: 1,
      depth: 1.3,
      glow: 0.6,
      radius: '1rem',
      fontFamily: font('Geist'),
      fontSize: 15,
      ...motionPresetFields('lively'),
    },
  },
  {
    id: 'cobalt',
    name: 'Cobalt',
    direction: 'print',
    accent: 'Cobalt',
    axis: 'grid',
    config: {
      // Blueprint: navy-tinted stock (chroma under 0.02), bright line edges, a drafting grid,
      // square corners.
      primaryColor: 'oklch(0.52 0.2 262)',
      surfaceTintStrength: 1,
      material: 'flat',
      depth: 0,
      glow: 0.3,
      ...SHADOW.none,
      borderStrength: 1.4,
      surfaceBorderContrast: 0.7,
      patternOverlay: 'grid',
      patternColor: 'oklch(0.6 0.12 262)',
      patternSize: 24,
      patternOpacity: 0.12,
      patternThickness: 1,
      radius: '0.0625rem',
      fontFamily: font('Archivo'),
      fontSize: 15,
      ...motionPresetFields('snappy'),
    },
  },
  {
    id: 'monochrome',
    name: 'Monochrome',
    direction: 'neutral',
    accent: 'Ink',
    axis: 'edges',
    config: {
      material: 'flat',
      depth: 0,
      glow: 0,
      ...SHADOW.none,
      borderWidth: 2,
      // Ink lines: every edge and divider draws closer to the text.
      borderStrength: 1.5,
      surfaceBorderContrast: 0.6,
      radius: '0rem',
      fontFamily: font('Space Grotesk'),
      ...motionPresetFields('still'),
    },
  },
  {
    id: 'high-contrast',
    name: 'High Contrast',
    direction: 'neutral',
    accent: 'Ink',
    axis: 'contrast',
    config: {
      contrast: 'high',
      material: 'flat',
      depth: 0,
      glow: 0,
      ...SHADOW.none,
      borderWidth: 2,
      borderStrength: 1.5,
      surfaceBorderContrast: 1,
      // Disabled parts stay legible, and tracks read without their fill.
      disabledOpacity: 0.6,
      trackStrength: 1.5,
      focusRingWidth: 3,
      focusRingOpacity: 1,
      radius: '0.375rem',
      controlHeight: 44,
      fontSize: 17,
      ...motionPresetFields('gentle'),
    },
  },
  {
    id: 'large',
    name: 'Large',
    direction: 'neutral',
    accent: 'Neutral',
    axis: 'size',
    config: {
      // Size only: 18 px type, 48 px controls, 24 px slider thumbs, comfortable spacing and
      // a 3 px focus ring over the default's face, corners, motion, neutral signal and surfaces.
      density: 'comfortable',
      controlHeight: 48,
      fontSize: 18,
      sliderControlSize: 24,
      focusRingWidth: 3,
    },
  },
  {
    id: 'tide',
    name: 'Tide',
    direction: 'colour',
    accent: 'Teal',
    axis: 'sheen',
    config: {
      primaryColor: 'oklch(0.72 0.11 185)',
      surfaceTintStrength: 0.6,
      surfaceStyle: 'gradient',
      surfaceStyleStrength: 0.35,
      depth: 1.4,
      glow: 0.5,
      density: 'compact',
      radius: '0.625rem',
      fontSize: 15,
      ...SHADOW.medium,
      ...motionPresetFields('snappy'),
    },
  },
  {
    id: 'plum',
    name: 'Plum',
    direction: 'colour',
    accent: 'Mulberry',
    axis: 'round',
    config: {
      primaryColor: 'oklch(0.62 0.15 340)',
      surfaceTintStrength: 0.5,
      depth: 0.8,
      glow: 0.45,
      radius: '0.875rem',
      fontFamily: font('Inter'),
      ...motionPresetFields('lively'),
    },
  },
  {
    id: 'field',
    name: 'Field',
    // Olive surfaces and sturdy flat edges: a colour look, so the groups run four, four, four, two.
    direction: 'colour',
    accent: 'Olive',
    axis: 'chips',
    config: {
      primaryColor: 'oklch(0.55 0.1 125)',
      surfaceTintStrength: 0.5,
      material: 'flat',
      glow: 0.3,
      density: 'comfortable',
      radius: '0.625rem',
      // Sturdier flat edges, like printed field gear.
      borderWidth: 1.5,
      fontFamily: font('System UI'),
    },
  },
  {
    id: 'oxide',
    name: 'Oxide',
    direction: 'console',
    accent: 'Verdigris',
    axis: 'serif',
    config: {
      // Copper's patina, a low-chroma blue-green: red stays the destructive colour's alone (the old
      // terracotta sat ΔE76 14–18 from it). Apart from Tide (teal 185, 0.11, a sheen) and
      // Field (olive 125, flat): lower chroma, a bevel, serif headings and Gentle motion.
      primaryColor: 'oklch(0.62 0.08 160)',
      surfaceTintStrength: 0.9,
      surfaceStyle: 'skeuomorph',
      surfaceStyleStrength: 0.35,
      depth: 1.5,
      glow: 0.4,
      radius: '0.375rem',
      // Playfair sets the headings; labels, buttons and data take a face drawn for UI sizes, with
      // lining figures.
      headingFontFamily: font('Playfair Display'),
      fontFamily: font('Inter'),
      ...SHADOW.medium,
      ...motionPresetFields('gentle'),
    },
  },
];

const DIRECTION_ORDER = THEME_PRESET_DIRECTIONS.map(({ id }) => id as ThemePresetDirection);

/** The presets in the Presets panel's order: by family, then as defined. */
export const THEME_PRESETS: ThemePreset[] = PRESET_DEFINITIONS.map(
  ({ id, name, direction, accent, axis, config }) => ({
    id,
    name,
    direction,
    accent,
    emoji: '',
    axis,
    description: describeThemeConfig(resolveThemeConfig({ ...defaultTheme, ...config }), accent),
    config,
  }),
).sort(
  (left, right) =>
    DIRECTION_ORDER.indexOf(left.direction) - DIRECTION_ORDER.indexOf(right.direction),
);
