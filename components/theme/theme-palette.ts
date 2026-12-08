/**
 * Color math and the semantic palette of one appearance.
 *
 * A theme names a primary color, and may name a signal color, a surface tint and a contrast level.
 * This module turns those into every color token: neutral surfaces, the primary and the signal, the
 * ring, control edges, semantic colors and their text-grade variants. Each foreground is chosen by its
 * measured WCAG ratio, and a fill moves its lightness until its text reaches the target. No React, no
 * DOM: Copy theme, the stage scope, the audit and the tests all read the same numbers.
 */
import {
  DEFAULT_DANGER_COLOR,
  DEFAULT_INFO_COLOR,
  DEFAULT_SUCCESS_COLOR,
  DEFAULT_WARNING_COLOR,
  clamp,
  normalizeThemeColor,
  normalizeThemePrimaryColor,
  parseOklch,
  toOklch,
  type OklchColor,
} from './theme-data';
import type { ThemeConfig } from './theme-config';

export type ThemeAppearance = 'light' | 'dark';
export type ThemeContrast = 'standard' | 'high';

/**
 * The lightest painted stop of the Button fills (`src/components/ui/button.tsx`): the default variant
 * mixes 22 % white into the primary, the destructive variant 16 % into the destructive color. The
 * foregrounds are measured against both stops of each fill.
 */
export const PRIMARY_FILL_HIGHLIGHT = 0.22;
export const DESTRUCTIVE_FILL_HIGHLIGHT = 0.16;

/** WCAG targets: text 4.5:1 and non-text 3:1; the high-contrast level asks 7:1 and 4.5:1. */
const TARGETS = {
  standard: { text: 4.5, ui: 3 },
  high: { text: 7, ui: 4.5 },
} as const;

/** Below this chroma a color reads as a grey: it keeps its temperature but takes a neutral step. */
const GREY_CHROMA = 0.035;
/** How far Surface tint 100 % leans a grey theme's surfaces toward the primary's lightness. */
const GREY_TINT_LEAN = 0.1;
/** The strongest tint surfaces take at Surface tint 100 %: 12.5 % of the primary's chroma. */
const MAX_TINT_SHARE = 0.125;

const WHITE: OklchColor = { l: 1, c: 0, h: 0 };
const BLACK: OklchColor = { l: 0, c: 0, h: 0 };
const TEXT_LIGHT: OklchColor = { l: 0.985, c: 0, h: 0 };
const TEXT_DARK: OklchColor = { l: 0.145, c: 0, h: 0 };

const toOklab = ({ l, c, h }: OklchColor) => {
  const radians = (h * Math.PI) / 180;
  return { l, a: c * Math.cos(radians), b: c * Math.sin(radians) };
};

/** `color-mix(in oklab, color, other amount)`: `amount` is the share of `other`. */
export function mixOklab(color: OklchColor, other: OklchColor, amount: number): OklchColor {
  const t = clamp(amount, 0, 1);
  const from = toOklab(color);
  const to = toOklab(other);
  const a = from.a + (to.a - from.a) * t;
  const b = from.b + (to.b - from.b) * t;
  const c = Math.hypot(a, b);
  return {
    l: from.l + (to.l - from.l) * t,
    c,
    h: c < 1e-6 ? color.h : ((((Math.atan2(b, a) * 180) / Math.PI) % 360) + 360) % 360,
  };
}

/** Linear sRGB channels, clipped to the sRGB gamut as the browser paints them. */
function linearRgb(color: OklchColor): [number, number, number] {
  const { l, a, b } = toOklab(color);
  const lms = [
    (l + 0.3963377774 * a + 0.2158037573 * b) ** 3,
    (l - 0.1055613458 * a - 0.0638541728 * b) ** 3,
    (l - 0.0894841775 * a - 1.291485548 * b) ** 3,
  ] as const;
  return [
    clamp(4.0767416621 * lms[0] - 3.3077115913 * lms[1] + 0.2309699292 * lms[2], 0, 1),
    clamp(-1.2684380046 * lms[0] + 2.6097574011 * lms[1] - 0.3413193965 * lms[2], 0, 1),
    clamp(-0.0041960863 * lms[0] - 0.7034186147 * lms[1] + 1.707614701 * lms[2], 0, 1),
  ];
}

const luminanceOf = (rgb: readonly number[]) =>
  0.2126 * (rgb[0] ?? 0) + 0.7152 * (rgb[1] ?? 0) + 0.0722 * (rgb[2] ?? 0);
const encode = (value: number) =>
  value <= 0.0031308 ? 12.92 * value : 1.055 * value ** (1 / 2.4) - 0.055;
const decode = (value: number) =>
  value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;

/** WCAG relative luminance of an opaque color. */
export function relativeLuminance(color: OklchColor) {
  return luminanceOf(linearRgb(color));
}

/** WCAG contrast ratio. A translucent `color` is painted over the opaque `surface` first. */
export function contrastRatio(color: OklchColor, surface: OklchColor) {
  const alpha = color.alpha ?? 1;
  const top = linearRgb(color).map(encode);
  const bottom = linearRgb(surface).map(encode);
  const painted = luminanceOf(
    top.map((value, index) => decode(value * alpha + (bottom[index] ?? 0) * (1 - alpha))),
  );
  const behind = luminanceOf(linearRgb(surface));
  return (Math.max(painted, behind) + 0.05) / (Math.min(painted, behind) + 0.05);
}

/** CIELAB (D65) of an opaque color, as the browser paints it in sRGB. */
function cielab(color: OklchColor) {
  const [r, g, b] = linearRgb(color);
  const xyz = [
    (0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047,
    0.2126729 * r + 0.7151522 * g + 0.072175 * b,
    (0.0193339 * r + 0.119192 * g + 0.9503041 * b) / 1.08883,
  ].map((t) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 / 116) * t + 16 / 116));
  return { l: 116 * xyz[1]! - 16, a: 500 * (xyz[0]! - xyz[1]!), b: 200 * (xyz[1]! - xyz[2]!) };
}

/**
 * ΔE76 between two opaque colors (CIELAB D65). A preset keeps its filled primary and its filled
 * destructive 30 or more apart in both appearances, so the safe key never reads as danger.
 */
export function deltaE76(color: OklchColor, other: OklchColor) {
  const [x, y] = [cielab(color), cielab(other)];
  return Math.hypot(x.l - y.l, x.a - y.a, x.b - y.b);
}

/** The distance asked between a preset's filled primary and its filled destructive. */
export const DANGER_DISTANCE = 30;

/** The lowest ratio of `color` over a set of surfaces. */
export function worstContrast(color: OklchColor, surfaces: readonly OklchColor[]) {
  return Math.min(...surfaces.map((surface) => contrastRatio(color, surface)));
}

/**
 * What a soft fill keeps above the UI target. Its 1 px edge renders a little under the computed
 * ratio (antialiasing off the pixel grid, the thumb's shadow, a glass surface lighter than the
 * palette's): fills computed at 3.03 and 3.24:1 read 2.98 and 2.91:1 in the preset sweep.
 */
const SOFT_FILL_MARGIN = 0.25;

/**
 * What a high-contrast control edge keeps above its 4.5:1. Computed at 4.5, the Switch's 1 px edges
 * rendered 3.95 to 4.13:1 by pixels at DSF 1 (L17's probe), so the edge aims 0.75 higher and the
 * drawn pixels keep the level's 4.5:1. Standard edges render at 3.22:1 or more on their 3:1.
 */
const HIGH_EDGE_MARGIN = 0.75;

/**
 * A soft "on" fill: the signal over the well at 52 %, or at the lowest 4 % step above that keeps
 * `min` against every surface (the signal alone always does: it meets the text target).
 */
export function softSignalTint(
  signal: OklchColor,
  well: OklchColor,
  surfaces: readonly OklchColor[],
  min: number,
): OklchColor {
  for (let share = 52; share < 100; share += 4) {
    const tint = mixOklab(well, signal, share / 100);
    if (worstContrast(tint, surfaces) >= min) return tint;
  }
  return signal;
}

/**
 * Moves a color's lightness in 0.01 steps (`direction` 1 lighter, −1 darker) until it reaches `min`
 * against every surface, or until it reaches white or black.
 */
export function ensureContrast(
  color: OklchColor,
  surfaces: readonly OklchColor[],
  min: number,
  direction: 1 | -1,
): OklchColor {
  let next = color;
  for (let step = 0; step < 100 && worstContrast(next, surfaces) < min; step += 1) {
    const l = clamp(Number((next.l + direction * 0.01).toFixed(3)), 0, 1);
    if (l === next.l) break;
    next = { ...next, l };
  }
  return next;
}

/**
 * An edge color at a Border strength: 1 keeps it, under 1 its alpha fades toward transparent, over 1
 * it moves toward `ink` (the text color) and its alpha rises, both up to halfway at 2.
 */
export function strengthenEdge(color: OklchColor, strength: number, ink: OklchColor): OklchColor {
  const s = clamp(strength, 0, 2);
  const alpha = color.alpha ?? 1;
  if (s <= 1) return { ...color, alpha: Number((alpha * s).toFixed(3)) };
  const toward = s - 1;
  return {
    ...mixOklab(color, ink, toward * 0.5),
    alpha: Number((alpha + (1 - alpha) * toward).toFixed(3)),
  };
}

/**
 * The lowest Border strength, in 5 % steps, at which `edge` keeps `min` against every surface: the
 * start of the safe range. Strength over 1 only darkens or lightens toward the text, so it is safe.
 */
export function edgeStrengthFloor(
  edge: OklchColor,
  surfaces: readonly OklchColor[],
  min: number,
  ink: OklchColor,
) {
  let floor = 1;
  for (let step = 19; step >= 0; step -= 1) {
    const strength = step * 0.05;
    if (worstContrast(strengthenEdge(edge, strength, ink), surfaces) < min) break;
    floor = Number(strength.toFixed(2));
  }
  return floor;
}

/**
 * The text color with the best worst-case ratio over every painted stop of a fill. Near-white and
 * near-black come first; pure white or black only when the softer pair misses `min`.
 */
export function pickForeground(stops: readonly OklchColor[], min: number) {
  const rank = (candidates: OklchColor[]) =>
    candidates
      .map((color) => ({ color, ratio: worstContrast(color, stops) }))
      .sort((left, right) => right.ratio - left.ratio)[0]!;
  const soft = rank([TEXT_DARK, TEXT_LIGHT]);
  if (soft.ratio >= min) return soft;
  const pure = rank([BLACK, WHITE]);
  return pure.ratio > soft.ratio ? pure : soft;
}

/**
 * A fill and its foreground: when no text color reaches `min`, the fill moves away from the text.
 * `preferLight` first darkens the fill by up to that much to keep near-white text, as a red action or
 * a deep light-mode primary expects; a bright fill (amber) keeps its color and takes dark text.
 */
function fitFill(
  fill: OklchColor,
  highlight: number,
  min: number,
  preferLight = 0,
  paint: { top: number; bottom: number } = { top: 0, bottom: 0 },
) {
  const stopsOf = (color: OklchColor) => labelStops(color, highlight, paint);
  if (preferLight > 0) {
    for (let shift = 0; shift <= preferLight + 1e-9; shift += 0.01) {
      const candidate = { ...fill, l: clamp(Number((fill.l - shift).toFixed(3)), 0, 1) };
      if (worstContrast(TEXT_LIGHT, stopsOf(candidate)) >= min) {
        return { fill: candidate, foreground: TEXT_LIGHT };
      }
    }
  }
  let next = fill;
  let foreground = pickForeground(stopsOf(next), min);
  for (let step = 0; step < 100 && foreground.ratio < min; step += 1) {
    const direction = relativeLuminance(foreground.color) > 0.5 ? -1 : 1;
    const l = clamp(Number((next.l + direction * 0.01).toFixed(3)), 0, 1);
    if (l === next.l) break;
    next = { ...next, l };
    foreground = pickForeground(stopsOf(next), min);
  }
  return { fill: next, foreground: foreground.color };
}

/**
 * Oranges, ambers, yellows and limes turn brown or muddy when they darken, so in light they keep
 * their own lightness and take dark text.
 */
const isMuddyWhenDark = (color: OklchColor) =>
  color.c >= GREY_CHROMA && color.h >= 45 && color.h < 120;

/**
 * The primary or signal step of an appearance: bright in dark, deep in light. A bright hue that
 * would turn muddy keeps the lightness the theme names in light (up to 0.9), so a typed light
 * yellow stays that yellow on the stage and its text turns dark instead.
 */
function accentStep(source: OklchColor, appearance: ThemeAppearance, contrast: ThemeContrast) {
  const grey = source.c < GREY_CHROMA;
  const high = contrast === 'high';
  if (appearance === 'dark') {
    return {
      l: grey ? (high ? 0.98 : 0.92) : Math.max(source.l, high ? 0.8 : 0.72),
      c: clamp(source.c, 0, 0.26),
      h: source.h,
    };
  }
  const lightMax = high ? 0.45 : isMuddyWhenDark(source) ? 0.9 : 0.58;
  return {
    l: grey ? (high ? 0.15 : 0.28) : clamp(source.l, high ? 0.3 : 0.42, lightMax),
    c: clamp(source.c, 0, 0.22),
    h: source.h,
  };
}

type NeutralRole =
  | 'background'
  | 'card'
  | 'popover'
  | 'foreground'
  | 'onSurface'
  | 'secondary'
  | 'accent'
  | 'muted'
  | 'mutedForeground'
  | 'border'
  | 'input'
  | 'controlEdge'
  | 'well'
  | 'controlTop'
  | 'controlBottom'
  | 'sidebar'
  | 'sidebarAccent'
  | 'sidebarBorder'
  | 'surfaceCode'
  | 'surfaceCodeForeground';

/** `[lightness, share of the surface tint, alpha]` per role. */
type NeutralStep = readonly [l: number, tint: number, alpha?: number];

const NEUTRAL_STEPS: Record<
  ThemeAppearance,
  Record<ThemeContrast, Record<NeutralRole, NeutralStep>>
> = {
  dark: {
    standard: {
      background: [0.165, 0.6],
      card: [0.205, 0.8],
      popover: [0.225, 0.8],
      foreground: [0.985, 0],
      onSurface: [0.985, 0],
      secondary: [0.28, 1],
      accent: [0.32, 1],
      muted: [0.24, 0.8],
      mutedForeground: [0.74, 0.4],
      border: [0.34, 1, 0.55],
      input: [0.3, 1, 0.9],
      controlEdge: [0.56, 0.5],
      well: [0.13, 0.5],
      controlTop: [0.3, 0.6],
      controlBottom: [0.25, 0.6],
      sidebar: [0.185, 0.6],
      sidebarAccent: [0.28, 1],
      sidebarBorder: [0.34, 1, 0.55],
      surfaceCode: [0.14, 0.5],
      surfaceCodeForeground: [0.94, 0],
    },
    high: {
      background: [0, 0],
      card: [0.12, 0],
      popover: [0.15, 0],
      foreground: [1, 0],
      onSurface: [1, 0],
      secondary: [0.22, 0],
      accent: [0.27, 0],
      muted: [0.17, 0],
      mutedForeground: [0.86, 0],
      border: [0.62, 0],
      input: [0.62, 0],
      controlEdge: [0.8, 0],
      well: [0.07, 0],
      controlTop: [0.24, 0],
      controlBottom: [0.19, 0],
      sidebar: [0.06, 0],
      sidebarAccent: [0.22, 0],
      sidebarBorder: [0.62, 0],
      surfaceCode: [0.08, 0],
      surfaceCodeForeground: [0.97, 0],
    },
  },
  light: {
    standard: {
      background: [1, 0],
      card: [1, 0],
      popover: [1, 0],
      foreground: [0.145, 0],
      onSurface: [0.205, 0],
      secondary: [0.96, 0.6],
      accent: [0.94, 0.8],
      muted: [0.965, 0.5],
      // 0.46 leaves margin over 4.5:1 for small text on wells and glass, where antialiased
      // 10 px labels measure lower than their computed color.
      mutedForeground: [0.46, 0.6],
      border: [0.88, 0.6],
      input: [0.9, 0.6],
      controlEdge: [0.6, 0.5],
      well: [0.93, 0.6],
      controlTop: [1, 0],
      controlBottom: [0.955, 0.5],
      sidebar: [0.985, 0.4],
      sidebarAccent: [0.95, 0.6],
      sidebarBorder: [0.922, 0.4],
      surfaceCode: [0.965, 0.5],
      surfaceCodeForeground: [0.205, 0],
    },
    high: {
      background: [1, 0],
      card: [1, 0],
      popover: [1, 0],
      foreground: [0, 0],
      onSurface: [0, 0],
      secondary: [0.93, 0],
      accent: [0.9, 0],
      muted: [0.95, 0],
      mutedForeground: [0.32, 0],
      border: [0.35, 0],
      input: [0.35, 0],
      controlEdge: [0.3, 0],
      well: [0.95, 0],
      controlTop: [1, 0],
      controlBottom: [0.97, 0],
      sidebar: [1, 0],
      sidebarAccent: [0.92, 0],
      sidebarBorder: [0.35, 0],
      surfaceCode: [0.96, 0],
      surfaceCodeForeground: [0.1, 0],
    },
  },
};

/** Light page surfaces with a tint step off white so the tint shows (pure white takes no chroma). */
const LIGHT_TINTED_TOPS: Partial<Record<NeutralRole, NeutralStep>> = {
  background: [0.975, 0.9],
  card: [0.99, 0.4],
  popover: [0.995, 0.3],
};

export type SurfaceStyle = 'solid' | 'gradient' | 'glass' | 'skeuomorph' | 'skeuomorph-strong';

/**
 * The paint a Surface style finish lays over cards and filled buttons, as alphas: white or primary at
 * the top, black or white at the bottom. `buildThemeTokens` writes the gradients from these numbers
 * and the palette measures text against them, so a finish can never take text under its target.
 */
export function finishPaint(style: SurfaceStyle, strength: number, appearance: ThemeAppearance) {
  const f = clamp(strength, 0, 1);
  const dark = appearance === 'dark';
  const a = (value: number) => clamp(value, 0, 1);
  switch (style) {
    case 'glass':
      return {
        cardTopWhite: a((dark ? 0.3 : 0.8) * f),
        cardTopPrimary: 0,
        cardBottomWhite: dark ? a(0.08 * f) : 0,
        cardBottomBlack: dark ? 0 : a(0.08 * f),
        buttonTopWhite: a(0.5 * f),
        buttonBottomBlack: 0,
      };
    case 'gradient':
      return {
        cardTopWhite: 0,
        cardTopPrimary: a(0.04 + 0.24 * f),
        cardBottomWhite: 0,
        cardBottomBlack: a((dark ? 0.3 : 0.08) * f),
        buttonTopWhite: a(0.4 * f),
        buttonBottomBlack: a(0.24 * f),
      };
    case 'skeuomorph':
    case 'skeuomorph-strong': {
      const bevel = style === 'skeuomorph-strong' ? f * 1.5 : f;
      return {
        cardTopWhite: a((dark ? 0.24 : 0.8) * bevel),
        cardTopPrimary: 0,
        cardBottomWhite: 0,
        cardBottomBlack: a((dark ? 0.5 : 0.12) * bevel),
        buttonTopWhite: a(0.5 * bevel),
        buttonBottomBlack: a(0.3 * bevel),
      };
    }
    default:
      return {
        cardTopWhite: 0,
        cardTopPrimary: 0,
        cardBottomWhite: 0,
        cardBottomBlack: 0,
        buttonTopWhite: 0,
        buttonBottomBlack: 0,
      };
  }
}

export type FinishPaint = ReturnType<typeof finishPaint>;

/** How much of a top or bottom paint reaches the label, which sits in the middle of a button. */
const LABEL_SHARE = 0.7;

/**
 * Every color under a filled button's label: the fill, its lightest stop (the variant's white
 * highlight), and the finish's top and bottom paint where the label sits.
 */
export function labelStops(
  fill: OklchColor,
  highlight: number,
  paint: { top: number; bottom: number } = { top: 0, bottom: 0 },
) {
  const lightest = highlight > 0 ? mixOklab(fill, WHITE, highlight) : fill;
  return [
    fill,
    lightest,
    ...(paint.top > 0 ? [mixOklab(lightest, WHITE, paint.top * LABEL_SHARE)] : []),
    ...(paint.bottom > 0 ? [mixOklab(fill, BLACK, paint.bottom * LABEL_SHARE)] : []),
  ];
}

/** The lit top and the shaded bottom a finish paints on a card: text sits on both. */
export function finishSurfaces(card: OklchColor, primary: OklchColor, paint: FinishPaint) {
  return [
    mixOklab(mixOklab(card, primary, paint.cardTopPrimary), WHITE, paint.cardTopWhite),
    mixOklab(mixOklab(card, BLACK, paint.cardBottomBlack), WHITE, paint.cardBottomWhite),
  ];
}

export interface PaletteOptions {
  /** The Surface style paint over cards and filled buttons; absent is a solid finish. */
  finish?: FinishPaint;
  /** A separate signal color; empty or absent derives the signal from the primary. */
  signal?: string;
  /** 0 to 1: how far the neutral surfaces lean toward the primary's hue. */
  tint?: number;
  contrast?: ThemeContrast;
  success?: string;
  warning?: string;
  info?: string;
  danger?: string;
  /** Track strength, 0 to 2: how deep the unlit tracks are, which the lit signal must stand apart from. */
  trackStrength?: number;
  /**
   * How opaque cards and popovers paint (`--surface-alpha`, Surface opacity times the material's
   * own), 0 to 1: below 1 their text sits on a mix with what shows through them.
   */
  surfaceAlpha?: number;
}

/**
 * The surfaces a card or popover at `alpha` paints over what sits behind it (the page, the stage's
 * well): text on it reads against the mix (muted text keeps 4.5:1 at Surface opacity 40 %).
 */
export function seeThroughSurfaces(
  surfaces: OklchColor[],
  behind: OklchColor[],
  alpha: number,
): OklchColor[] {
  if (alpha >= 1) return [];
  return surfaces.flatMap((surface) => behind.map((back) => mixOklab(surface, back, 1 - alpha)));
}

/**
 * The unlit track as `--track` draws it: the well, deepened toward `deep` (the text in light,
 * black in dark) when Track strength passes 1. Under 1 it only fades toward the surface.
 */
export function unlitTrack(well: OklchColor, deep: OklchColor, strength: number): OklchColor {
  const extra = Math.max(strength - 1, 0) * 0.5;
  return extra > 0 ? mixOklab(well, deep, extra / (1 + extra)) : well;
}

const chartStep = (
  brand: OklchColor,
  l: number,
  floor: number,
  max: number,
  hueShift: number,
): OklchColor => ({ l, c: clamp(Math.max(brand.c, floor), 0, max), h: brand.h + hueShift });

/**
 * Every color token of one appearance, as `oklch()` strings. Neutral surfaces sit at chroma 0
 * unless the theme tints them; the signal and the ring follow the primary unless a signal color is
 * set; every foreground and text-grade color is measured.
 */
export function getSemanticPalette(
  brandValue: string,
  appearance: ThemeAppearance,
  options: PaletteOptions = {},
) {
  const contrast = options.contrast === 'high' ? 'high' : 'standard';
  const target = TARGETS[contrast];
  const brand = parseOklch(brandValue);
  const tint = contrast === 'high' ? 0 : clamp(options.tint ?? 0, 0, 1);
  // A grey primary picks a grey family (zinc is cool, stone is warm): its own small chroma becomes
  // the surfaces' temperature. A hued primary tints surfaces only through Surface tint.
  const greyBrand = brand.c < GREY_CHROMA;
  const neutralChroma =
    contrast === 'high'
      ? 0
      : greyBrand
        ? Math.max(
            clamp(brand.c, 0, GREY_CHROMA) * 0.6,
            clamp(brand.c, 0, 0.16) * MAX_TINT_SHARE * tint,
          )
        : clamp(brand.c, 0, 0.16) * MAX_TINT_SHARE * tint;
  const tinted = neutralChroma > 0.0005;
  const steps = NEUTRAL_STEPS[appearance][contrast];
  const lighter = appearance === 'dark' ? 1 : -1;
  // A grey primary has no hue to lend, so Surface tint leans the surfaces' lightness toward the
  // primary's own step instead (darker in light, brighter in dark), by each role's share.
  const leanTarget = accentStep(brand, appearance, contrast).l;
  const lean = greyBrand ? tint * GREY_TINT_LEAN : 0;

  const neutral = (role: NeutralRole): OklchColor => {
    const step = (appearance === 'light' && tinted && LIGHT_TINTED_TOPS[role]) || steps[role];
    const [l, share, alpha] = step;
    const c = neutralChroma * share;
    const leaned = lean > 0 ? Number((l + (leanTarget - l) * lean * share).toFixed(4)) : l;
    return { l: leaned, c, h: c > 0 ? brand.h : 0, alpha };
  };

  const background = neutral('background');
  const card = neutral('card');
  const popover = neutral('popover');
  const muted = neutral('muted');
  const secondary = neutral('secondary');
  const accent = neutral('accent');
  const well = neutral('well');
  const finish = options.finish;
  const buttonPaint = { top: finish?.buttonTopWhite ?? 0, bottom: finish?.buttonBottomBlack ?? 0 };

  // A light-mode primary keeps white text by darkening, except oranges, ambers, yellows and limes:
  // they turn brown or muddy when dark, so they keep their color and take dark text.
  const muddyWhenDark = isMuddyWhenDark(brand);
  const primaryFit = fitFill(
    accentStep(brand, appearance, contrast),
    PRIMARY_FILL_HIGHLIGHT,
    target.text,
    appearance === 'light' && !muddyWhenDark ? 0.15 : 0,
    buttonPaint,
  );
  const primary = primaryFit.fill;

  // A finish paints the top and the bottom of every card; text sits on both, so both are surfaces.
  const pageSurfaces = [
    background,
    card,
    popover,
    muted,
    well,
    ...(finish ? finishSurfaces(card, primary, finish) : []),
  ];
  const textSurfaces = [...pageSurfaces, secondary, accent];

  const signalSource = options.signal ? parseOklch(options.signal) : undefined;
  const signalBase = signalSource ? accentStep(signalSource, appearance, contrast) : primary;
  // The signal lights LEDs and fills, and components also print readouts in it, so it meets the
  // text target on every page surface; only its lightness moves. A lit LED in dark is bright.
  const signalOnPage = ensureContrast(
    appearance === 'dark' ? { ...signalBase, l: Math.max(signalBase.l, 0.8) } : signalBase,
    pageSurfaces,
    target.text,
    lighter,
  );
  // A lit fill sits beside its unlit state (a switch's on track against its off track), so it also
  // keeps the UI target over the deepest unlit track, with a soft fill's margin: Copper's deep
  // tracks (strength 1.4) left its light switch at 2.95:1 on against off.
  const signal = ensureContrast(
    signalOnPage,
    [
      unlitTrack(
        well,
        appearance === 'dark' ? { l: 0, c: 0, h: 0 } : neutral('foreground'),
        options.trackStrength ?? 1,
      ),
    ],
    target.ui + SOFT_FILL_MARGIN,
    lighter,
  );
  const signalForeground = pickForeground([signal], target.text).color;

  const semantic = (
    value: string,
    highlight = 0,
    preferLight = 0,
    paint: { top: number; bottom: number } = { top: 0, bottom: 0 },
  ) => {
    const fit = fitFill(parseOklch(value), highlight, target.text, preferLight, paint);
    return {
      fill: fit.fill,
      foreground: fit.foreground,
      text: ensureContrast(fit.fill, pageSurfaces, target.text, lighter),
    };
  };
  const success = semantic(options.success || DEFAULT_SUCCESS_COLOR);
  const warning = semantic(options.warning || DEFAULT_WARNING_COLOR);
  const info = semantic(options.info || DEFAULT_INFO_COLOR);
  const destructive = semantic(
    options.danger || DEFAULT_DANGER_COLOR,
    DESTRUCTIVE_FILL_HIGHLIGHT,
    0.15,
    buttonPaint,
  );
  // The ring keeps 3:1 against every page surface and against a frosted panel: a Glass modal at
  // the strongest Backdrop blur is 70 % × 0.96 × 0.8 opaque in light, so about half of what sits
  // behind it shows: the stage under the dimming scrim (56 % black), red behind a destructive
  // confirmation (the Dialog's ring read 2.82:1 on that pink-grey panel under the dimming scrim).
  const frostedPanel = mixOklab(popover, mixOklab(destructive.fill, BLACK, 0.56), 0.5);
  // The frosted panel is a model of a blurred backdrop, and the ring draws at its Focus ring
  // strength (90 % by default), so it keeps a soft fill's margin there.
  const ring = ensureContrast(
    ensureContrast(
      { ...primary, c: primary.c * 0.9 },
      [...pageSurfaces, secondary],
      target.ui,
      lighter,
    ),
    [frostedPanel],
    target.ui + SOFT_FILL_MARGIN,
    lighter,
  );

  const chartL = appearance === 'dark' ? [0.74, 0.7, 0.76, 0.72] : [0.62, 0.56, 0.68, 0.64];
  const chartHues = appearance === 'dark' ? [36, -28, 92, 154] : [34, -28, 86, 152];

  const colors = {
    background,
    foreground: neutral('foreground'),
    card,
    cardForeground: neutral('foreground'),
    popover,
    popoverForeground: neutral('foreground'),
    primary,
    primaryForeground: primaryFit.foreground,
    secondary,
    secondaryForeground: neutral('onSurface'),
    accent,
    accentForeground: neutral('onSurface'),
    muted,
    // Muted text also sits on a translucent card or popover over the page and the well.
    mutedForeground: ensureContrast(
      neutral('mutedForeground'),
      [
        ...textSurfaces,
        ...seeThroughSurfaces([card, popover], [background, well], options.surfaceAlpha ?? 1),
      ],
      target.text,
      lighter,
    ),
    border: neutral('border'),
    input: neutral('input'),
    controlEdge: ensureContrast(
      neutral('controlEdge'),
      pageSurfaces,
      target.ui + (contrast === 'high' ? HIGH_EDGE_MARGIN : 0),
      lighter,
    ),
    ring,
    well,
    controlTop: neutral('controlTop'),
    controlBottom: neutral('controlBottom'),
    sidebar: neutral('sidebar'),
    sidebarForeground: neutral('foreground'),
    sidebarPrimary: primary,
    sidebarPrimaryForeground: primaryFit.foreground,
    sidebarAccent: neutral('sidebarAccent'),
    sidebarAccentForeground: neutral('onSurface'),
    sidebarBorder: neutral('sidebarBorder'),
    sidebarRing: ring,
    surfaceCode: neutral('surfaceCode'),
    surfaceCodeForeground: neutral('surfaceCodeForeground'),
    signal,
    signalForeground,
    signalText: ensureContrast(signal, pageSurfaces, target.text, lighter),
    // Switch's soft "on" track: a signal tint over the well that keeps the UI target, with margin.
    signalSoft: softSignalTint(signal, well, pageSurfaces, target.ui + SOFT_FILL_MARGIN),
    success: success.fill,
    successForeground: success.foreground,
    successText: success.text,
    warning: warning.fill,
    warningForeground: warning.foreground,
    warningText: warning.text,
    info: info.fill,
    infoForeground: info.foreground,
    infoText: info.text,
    destructive: destructive.fill,
    destructiveForeground: destructive.foreground,
    destructiveText: destructive.text,
    chart1: primary,
    chart2: chartStep(brand, chartL[0]!, 0.1, 0.22, chartHues[0]!),
    chart3: chartStep(brand, chartL[1]!, 0.1, 0.2, chartHues[1]!),
    chart4: chartStep(brand, chartL[2]!, 0.08, 0.2, chartHues[2]!),
    chart5: chartStep(brand, chartL[3]!, 0.08, 0.22, chartHues[3]!),
  } satisfies Record<string, OklchColor>;

  return Object.fromEntries(
    Object.entries(colors).map(([key, color]) => [key, toOklch(color)]),
  ) as Record<keyof typeof colors, string>;
}

export type ThemePalette = ReturnType<typeof getSemanticPalette>;

/**
 * How opaque a theme's cards and popovers paint, 0 to 1 (`--surface-alpha`): Surface opacity
 * (40 to 100 %) times the material's own (Glass is 62 % in dark, 70 % in light; the others opaque).
 */
export function themeSurfaceAlpha(config: ThemeConfig, appearance: ThemeAppearance) {
  const material = config.material === 'glass' ? (appearance === 'dark' ? 0.62 : 0.7) : 1;
  return material * clamp(config.surfaceOpacity ?? 1, 0.4, 1);
}

/** The palette of a config in one appearance: every color token, measured. */
export function getThemePalette(config: ThemeConfig, appearance: ThemeAppearance) {
  return getSemanticPalette(normalizeThemePrimaryColor(config.primaryColor), appearance, {
    finish: finishPaint(config.surfaceStyle, config.surfaceStyleStrength, appearance),
    // Any CSS color the picker sends (hex, rgb, oklch) reaches the palette as oklch.
    signal: config.signalColor ? normalizeThemeColor(config.signalColor) : '',
    tint: config.surfaceTintStrength,
    contrast: config.contrast,
    success: normalizeThemeColor(config.successColor, DEFAULT_SUCCESS_COLOR),
    warning: normalizeThemeColor(config.warningColor, DEFAULT_WARNING_COLOR),
    info: normalizeThemeColor(config.infoColor, DEFAULT_INFO_COLOR),
    danger: normalizeThemeColor(config.dangerColor, DEFAULT_DANGER_COLOR),
    trackStrength: config.trackStrength,
    surfaceAlpha: themeSurfaceAlpha(config, appearance),
  });
}
