/**
 * The theme config, its factory default, and how a stored or partial config resolves. Pure data: no
 * React and no DOM, so presets, Copy theme, the audit and the runtime share one definition.
 */
import { isMotionPresetName, type MotionPresetName } from '@/lib/animation/motion';

import {
  DEFAULT_DANGER_COLOR,
  DEFAULT_FONT_FAMILY,
  DEFAULT_INFO_COLOR,
  DEFAULT_PRIMARY_COLOR,
  DEFAULT_SUCCESS_COLOR,
  DEFAULT_WARNING_COLOR,
  SHADOW_PRESETS,
  clamp,
  normalizeThemeColor,
  normalizeThemePrimaryColor,
  type ThemeCardHeaderStyle,
  type ThemePatternOverlay,
} from './theme-data';
import type { ThemeContrast } from './theme-palette';

export type { ThemeCardHeaderStyle } from './theme-data';
export type { ThemeContrast } from './theme-palette';

export type ThemeMaterial = 'machined' | 'glass' | 'flat';
export type ThemeDensity = 'compact' | 'default' | 'comfortable';
/**
 * What says "on" on keys that follow the theme (Toggle, Tabs): the fill alone, or the fill and a
 * signal LED. Keys whose state is a light (mute, record) light their LED whatever this says.
 */
export type ThemeStateLight = 'fill' | 'both';
/**
 * Figures in prose: the face's own (`auto`), lining, or old-style. Data (prices, IDs, table cells,
 * readouts) always sets lining tabular figures (`[data-numeric]`).
 */
export type ThemeFigures = 'auto' | 'lining' | 'oldstyle';

/** Density multiplies control heights and paddings. */
export const DENSITY_SCALE: Record<ThemeDensity, number> = {
  compact: 0.85,
  default: 1,
  comfortable: 1.2,
};

export type ThemeConfig = {
  // Base
  radius: string;
  primaryColor: string;
  successColor: string;
  warningColor: string;
  infoColor: string;
  dangerColor: string;
  appearance: 'light' | 'dark' | 'system';
  iconLibrary: 'lucide' | 'hugeicons' | 'tabler' | 'remix' | 'phosphor';
  /**
   * Standard meets WCAG AA (text 4.5:1, edges 3:1). High uses pure black or white surfaces and meets
   * AAA for text (7:1) and 4.5:1 for edges and the focus ring.
   */
  contrast: ThemeContrast;
  // Typography
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
  lineHeight: number;
  letterSpacing: number;
  /** Figures in prose. Data keeps lining tabular figures in every face. */
  figures: ThemeFigures;
  /** A separate face for headings. Empty: headings use the UI face. */
  headingFontFamily: string;
  // Layout
  surfacePadding: number;
  sectionGap: number;
  itemGap: number;
  controlHeight: number;
  // Borders
  /** Every hairline: borders, dividers, separators, table rules, control edges, edge rings (0 to 4 px). */
  borderWidth: number;
  borderStyle: 'solid' | 'dashed' | 'dotted' | 'double';
  /**
   * How strong every border and divider color draws, 0 to 2: 1 is the palette's own, under 1 the
   * edge fades toward transparent, over 1 it moves toward the text color.
   */
  borderStrength: number;
  borderTreatment: 'plain' | 'gradient' | 'split' | 'etched';
  borderAngle: number;
  /** The second stop of the gradient and split border paint. Empty uses a neutral. */
  borderAccentColor: string;
  /** How opaque the gradient, split or etched border paint draws, 0 to 1. */
  borderIntensity: number;
  surfaceStyle: 'solid' | 'gradient' | 'glass' | 'skeuomorph' | 'skeuomorph-strong';
  /** How strong the Surface style finish paints, 0 to 1. */
  surfaceStyleStrength: number;
  /** How far neutral surfaces lean toward the primary's hue, 0 (pure grey) to 1. */
  surfaceTintStrength: number;
  /** How opaque the edge of cards, dialogs and floating layers draws, 0 to 1 of the border color. */
  surfaceBorderContrast: number;
  cardHeaderStyle: ThemeCardHeaderStyle;
  cardHeaderTintStrength: number;
  // Instrument: material, depth, light, density
  /** Surface finish: lit machined controls, translucent glass, or flat hairlines. */
  material: ThemeMaterial;
  /** Scales every drop shadow, from flat (0) to deep (2). */
  depth: number;
  /** A separate signal color for live state. Empty: the signal follows the primary. */
  signalColor: string;
  /** How far the signal glows, 0 to 1. */
  glow: number;
  /** What says "on" on chips, segments and tabs: the fill, or the fill and an LED. */
  stateLight: ThemeStateLight;
  /** Control height and padding. */
  density: ThemeDensity;
  // Shadow
  shadow: keyof typeof SHADOW_PRESETS;
  shadowOffset: number;
  shadowBlur: number;
  shadowOpacity: number;
  shadowColor: string;
  // Motion
  /** Motion preset every engine reads; the four interaction fields below fine-tune it. */
  motionPreset: MotionPresetName;
  /**
   * The sequence tempo (0.5 to 2): it stretches staggers, delays, reveals, text effects and meters.
   * Presses, toggles and popups keep the preset's own timing at every tempo.
   */
  motionTempo: number;
  animationTransformOrigin: string;
  interactionTransformOrigin: string;
  interactionHoverLift: number;
  interactionHoverScale: number;
  interactionPressLift: number;
  interactionPressScale: number;
  /** Focus outline width in px. The outline never draws thinner than 2 px. */
  focusRingWidth: number;
  /** Focus outline strength, 0 to 1. It never drops below 3:1 against the page surfaces. */
  focusRingOpacity: number;
  // Opacity
  /** Multiplies how opaque cards, panels and popups draw over the page, 0.4 to 1, on top of Material. */
  surfaceOpacity: number;
  /** How opaque a disabled control or item draws, 0.1 to 1. */
  disabledOpacity: number;
  /** Multiplies the unfilled tracks, rails and scrollbars, 0 to 2: 1 is the palette's own. */
  trackStrength: number;
  // Atmosphere
  backdropBlur: number;
  bgOpacity: number;
  patternOverlay: ThemePatternOverlay;
  patternColor: string;
  patternSize: number;
  patternOpacity: number;
  patternThickness: number;
  patternAngle: number;
  overlayOpacity: number;
  overlayBlur: number;
  floatingOpacity: number;
  floatingBlur: number;

  // Scroll & Interaction
  scrollBehavior: 'default' | 'smooth' | 'elastic';
  scrollBounceStrength: number;
  scrollbarStyle: 'default' | 'mac' | 'minimal' | 'hidden';

  // Sliders & Controls
  sliderHandlerStyle: 'default' | 'pill' | 'square' | 'ring';
  sliderControlSize: number;
  sliderElasticity: boolean;
};

/** The factory default: Graphite, a neutral grey look in both appearances. */
export const defaultTheme: ThemeConfig = {
  radius: '0.5rem',
  // Stored in the normalized form every update writes, so a theme compares equal to its source.
  primaryColor: normalizeThemePrimaryColor(DEFAULT_PRIMARY_COLOR),
  successColor: DEFAULT_SUCCESS_COLOR,
  warningColor: DEFAULT_WARNING_COLOR,
  infoColor: DEFAULT_INFO_COLOR,
  dangerColor: DEFAULT_DANGER_COLOR,
  appearance: 'dark',
  iconLibrary: 'lucide',
  contrast: 'standard',
  // Typography
  fontFamily: DEFAULT_FONT_FAMILY,
  fontSize: 16,
  fontWeight: 400,
  lineHeight: 1.5,
  letterSpacing: 0,
  figures: 'auto',
  headingFontFamily: '',
  // Layout
  surfacePadding: 24,
  sectionGap: 24,
  itemGap: 10,
  controlHeight: 40,
  // Borders
  borderWidth: 1,
  borderStyle: 'solid',
  borderStrength: 1,
  borderTreatment: 'plain',
  borderAngle: 135,
  borderAccentColor: '',
  borderIntensity: 0.8,
  surfaceStyle: 'solid',
  surfaceStyleStrength: 0.5,
  surfaceTintStrength: 0,
  surfaceBorderContrast: 0.01,
  cardHeaderStyle: 'solid',
  cardHeaderTintStrength: 0.36,
  material: 'machined',
  depth: 1,
  signalColor: '',
  glow: 0.4,
  stateLight: 'fill',
  density: 'default',
  // Shadow
  shadow: 'soft',
  shadowOffset: 10,
  shadowBlur: 30,
  shadowOpacity: 0.12,
  shadowColor: '#000000',
  // Motion
  motionPreset: 'instrument',
  motionTempo: 1,
  animationTransformOrigin: 'center center',
  interactionTransformOrigin: 'center center',
  interactionHoverLift: 0,
  interactionHoverScale: 1,
  interactionPressLift: 1.5,
  interactionPressScale: 0.985,
  focusRingWidth: 2,
  focusRingOpacity: 0.9,
  // Opacity
  surfaceOpacity: 1,
  disabledOpacity: 0.5,
  trackStrength: 1,
  // Atmosphere
  backdropBlur: 0,
  bgOpacity: 1,
  patternOverlay: 'none',
  patternColor: '#888888',
  patternSize: 24,
  patternOpacity: 0.2,
  patternThickness: 1,
  patternAngle: 0,
  overlayOpacity: 0.56,
  overlayBlur: 2,
  floatingOpacity: 0.96,
  floatingBlur: 16,

  // Scroll & Interaction
  scrollBehavior: 'default',
  scrollBounceStrength: 0.4,
  scrollbarStyle: 'mac',

  // Sliders & Controls
  sliderHandlerStyle: 'default',
  sliderControlSize: 16,
  sliderElasticity: true,
};

/**
 * The five editable colors in the canonical form every theme stores (`toOklch`), whatever CSS
 * format they came in. A theme read from storage, a preset and an update all pass through it, so
 * two themes that paint the same colors compare equal (the page frame compares its copy of the
 * shell's theme with the site theme, `sameLook`).
 */
export function normalizeThemeColors<T extends Partial<ThemeConfig>>(updates: T): T {
  const normalized = { ...updates };
  if (updates.primaryColor) {
    normalized.primaryColor = normalizeThemePrimaryColor(updates.primaryColor);
  }
  if (updates.successColor) {
    normalized.successColor = normalizeThemeColor(updates.successColor, DEFAULT_SUCCESS_COLOR);
  }
  if (updates.warningColor) {
    normalized.warningColor = normalizeThemeColor(updates.warningColor, DEFAULT_WARNING_COLOR);
  }
  if (updates.infoColor) {
    normalized.infoColor = normalizeThemeColor(updates.infoColor, DEFAULT_INFO_COLOR);
  }
  if (updates.dangerColor) {
    normalized.dangerColor = normalizeThemeColor(updates.dangerColor, DEFAULT_DANGER_COLOR);
  }
  return normalized;
}

/** A stored or partial config over the factory default, with each field in its range. */
export const resolveThemeConfig = (config?: Partial<ThemeConfig>): ThemeConfig =>
  normalizeThemeColors<ThemeConfig>({
    ...defaultTheme,
    ...config,
    primaryColor: config?.primaryColor || defaultTheme.primaryColor,
    contrast: config?.contrast === 'high' ? 'high' : 'standard',
    motionPreset: isMotionPresetName(config?.motionPreset)
      ? config?.motionPreset
      : defaultTheme.motionPreset,
    motionTempo: clamp(config?.motionTempo ?? defaultTheme.motionTempo, 0.5, 2),
    material:
      config?.material === 'glass' || config?.material === 'flat' ? config.material : 'machined',
    depth: clamp(config?.depth ?? defaultTheme.depth, 0, 2),
    glow: clamp(config?.glow ?? defaultTheme.glow, 0, 1),
    borderWidth: clamp(config?.borderWidth ?? defaultTheme.borderWidth, 0, 4),
    borderStrength: clamp(config?.borderStrength ?? defaultTheme.borderStrength, 0, 2),
    surfaceOpacity: clamp(config?.surfaceOpacity ?? defaultTheme.surfaceOpacity, 0.4, 1),
    disabledOpacity: clamp(config?.disabledOpacity ?? defaultTheme.disabledOpacity, 0.1, 1),
    trackStrength: clamp(config?.trackStrength ?? defaultTheme.trackStrength, 0, 2),
    density:
      config?.density === 'compact' || config?.density === 'comfortable'
        ? config.density
        : 'default',
    stateLight: config?.stateLight === 'both' ? 'both' : 'fill',
    figures:
      config?.figures === 'lining' || config?.figures === 'oldstyle' ? config.figures : 'auto',
    headingFontFamily: config?.headingFontFamily ?? '',
  });
