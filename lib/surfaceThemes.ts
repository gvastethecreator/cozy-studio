import type { MessageKey } from './i18n/en';
import {
  addOklab,
  contrastRatio,
  mixOklab,
  oklabDistance,
  oklch,
  rgbTripletToOklab,
  toOklchString,
  type Oklab,
} from './themeColor';

/**
 * Surface themes: named sets of surface and text tokens for light and dark. A theme never changes
 * the accent; fonts, radius, spacing and control height stay with the design system.
 */
export const SURFACE_THEME_STORAGE_KEY = 'cozy-studio-theme';
/** Last applied tokens, read by the first-paint script in index.html before React starts. */
export const THEME_BOOT_STORAGE_KEY = 'cozy-studio-theme-boot-3';

export const SURFACE_THEME_IDS = [
  'warm-paper',
  'graphite',
  'cool-slate',
  'sage',
  'lavender-dusk',
  'ink',
  'dune',
  'midnight',
] as const;
export type SurfaceThemeId = (typeof SURFACE_THEME_IDS)[number];
export const DEFAULT_SURFACE_THEME: SurfaceThemeId = 'warm-paper';

export function isSurfaceThemeId(value: unknown): value is SurfaceThemeId {
  return SURFACE_THEME_IDS.includes(value as SurfaceThemeId);
}

/**
 * The surface ladder. Every opaque ground of the interface is one of these five tones:
 * - `page`: the work area, under the panels;
 * - `bar`: the frame around it: the top bar, rail and status bar, toward the text color;
 * - `panel`: what lies on the page, such as a side panel, a card or the result;
 * - `overlay`: what floats over everything, such as a dialog, menu or sheet;
 * - `control`: a field, a button or a chip, one step from any of the others toward the text color.
 */
export const SURFACE_ROLES = ['page', 'bar', 'panel', 'overlay', 'control'] as const;
export type SurfaceRole = (typeof SURFACE_ROLES)[number];
type Ladder = Record<SurfaceRole, number>;

type ModeSpec = {
  hue: number;
  /** Base surface chroma; each role scales it (light panels carry less). */
  chroma: number;
  /** Shifts the whole lightness ladder. */
  lift?: number;
  /** Absolute lightness per role, for themes off the shared ladder (Ink). */
  ladder?: Ladder;
  foreground: readonly [l: number, c: number];
  mutedForeground: readonly [l: number, c: number];
};

export type SurfaceTheme = {
  id: SurfaceThemeId;
  nameKey: MessageKey;
  moodKey: MessageKey;
  light: ModeSpec;
  dark: ModeSpec;
};

const LIGHT_LADDER: Ladder = {
  page: 0.945,
  bar: 0.905,
  panel: 0.976,
  overlay: 0.99,
  control: 0.91,
};
const LIGHT_CHROMA: Ladder = { page: 1, bar: 1.4, panel: 0.5, overlay: 0.35, control: 1.4 };
const DARK_LADDER: Ladder = { page: 0.125, bar: 0.21, panel: 0.17, overlay: 0.205, control: 0.25 };
const DARK_CHROMA: Ladder = { page: 1, bar: 1.1, panel: 1, overlay: 1.05, control: 1.1 };

/** The neutral default dark: chroma 0, never tinted by the theme. */
const GRAPHITE_DARK: ModeSpec = {
  hue: 0,
  chroma: 0,
  foreground: [0.985, 0],
  mutedForeground: [0.74, 0],
};

export const SURFACE_THEMES: readonly SurfaceTheme[] = [
  {
    id: 'warm-paper',
    nameKey: 'settings.theme.warmPaper',
    moodKey: 'settings.theme.warmPaper.mood',
    light: {
      hue: 85,
      chroma: 0.017,
      foreground: [0.145, 0],
      mutedForeground: [0.454, 0.012],
    },
    dark: GRAPHITE_DARK,
  },
  {
    id: 'graphite',
    nameKey: 'settings.theme.graphite',
    moodKey: 'settings.theme.graphite.mood',
    light: {
      hue: 0,
      chroma: 0,
      lift: -0.004,
      foreground: [0.145, 0],
      mutedForeground: [0.44, 0],
    },
    dark: GRAPHITE_DARK,
  },
  {
    id: 'cool-slate',
    nameKey: 'settings.theme.coolSlate',
    moodKey: 'settings.theme.coolSlate.mood',
    light: {
      hue: 250,
      chroma: 0.01,
      lift: 0.014,
      foreground: [0.17, 0.015],
      mutedForeground: [0.45, 0.02],
    },
    dark: {
      hue: 255,
      chroma: 0.012,
      lift: 0.01,
      foreground: [0.96, 0.006],
      mutedForeground: [0.74, 0.02],
    },
  },
  {
    id: 'sage',
    nameKey: 'settings.theme.sage',
    moodKey: 'settings.theme.sage.mood',
    light: {
      hue: 145,
      chroma: 0.014,
      lift: 0.007,
      foreground: [0.17, 0.012],
      mutedForeground: [0.45, 0.02],
    },
    dark: {
      hue: 160,
      chroma: 0.01,
      lift: 0.005,
      foreground: [0.95, 0.006],
      mutedForeground: [0.74, 0.015],
    },
  },
  {
    id: 'lavender-dusk',
    nameKey: 'settings.theme.lavenderDusk',
    moodKey: 'settings.theme.lavenderDusk.mood',
    light: {
      hue: 295,
      chroma: 0.014,
      lift: 0.011,
      foreground: [0.17, 0.015],
      mutedForeground: [0.46, 0.025],
    },
    dark: {
      hue: 295,
      chroma: 0.014,
      lift: 0.005,
      foreground: [0.95, 0.008],
      mutedForeground: [0.75, 0.02],
    },
  },
  {
    id: 'ink',
    nameKey: 'settings.theme.ink',
    moodKey: 'settings.theme.ink.mood',
    light: {
      hue: 0,
      chroma: 0,
      ladder: { page: 0.96, bar: 0.91, panel: 0.992, overlay: 1, control: 0.92 },
      foreground: [0.1, 0],
      mutedForeground: [0.38, 0],
    },
    dark: {
      hue: 0,
      chroma: 0,
      ladder: { page: 0.05, bar: 0.17, panel: 0.115, overlay: 0.155, control: 0.215 },
      foreground: [0.98, 0],
      mutedForeground: [0.82, 0],
    },
  },
  {
    id: 'dune',
    nameKey: 'settings.theme.dune',
    moodKey: 'settings.theme.dune.mood',
    light: {
      hue: 65,
      chroma: 0.026,
      lift: -0.014,
      foreground: [0.17, 0.012],
      mutedForeground: [0.44, 0.02],
    },
    // Dark never turns warm: Dune's night is a soft charcoal with a faint cool cast.
    dark: {
      hue: 230,
      chroma: 0.008,
      lift: 0.02,
      foreground: [0.95, 0.004],
      mutedForeground: [0.75, 0.01],
    },
  },
  {
    id: 'midnight',
    nameKey: 'settings.theme.midnight',
    moodKey: 'settings.theme.midnight.mood',
    light: {
      hue: 268,
      chroma: 0.018,
      lift: -0.004,
      foreground: [0.17, 0.02],
      mutedForeground: [0.45, 0.03],
    },
    dark: {
      hue: 265,
      chroma: 0.02,
      lift: -0.015,
      foreground: [0.95, 0.01],
      mutedForeground: [0.74, 0.025],
    },
  },
];

export function getSurfaceTheme(id: string | null | undefined): SurfaceTheme {
  return SURFACE_THEMES.find((theme) => theme.id === id) ?? SURFACE_THEMES[0];
}

export type SurfaceTuning = {
  surfaceBrightness: number;
  surfaceContrast: number;
  surfaceSaturation: number;
  surfaceTint: number;
};

export const DEFAULT_SURFACE_TUNING: SurfaceTuning = {
  surfaceBrightness: 0,
  surfaceContrast: 100,
  surfaceSaturation: 100,
  surfaceTint: 0,
};

/** The accent as the theme sees it: its hue (0 = neutral) and its 500 shade as `"r g b"`. */
export type ThemeAccent = { hue: number; rgb500: string };

export type ResolvedSurfaceTheme = {
  tokens: Record<string, string>;
  colors: Record<SurfaceRole, Oklab> & {
    foreground: Oklab;
    mutedForeground: Oklab;
    /** The outline of a check box, radio or switch: it is the control, not a border around it. */
    controlEdge: Oklab;
    accent: Oklab;
    accentTint: Oklab;
    /** A selected item on a bar. */
    barTint: Oklab;
    signalText: Oklab;
    focusRing: Oklab;
  };
};

/** Every inline token a theme may write; applying a theme clears the ones it does not set. */
export const SURFACE_THEME_TOKENS = [
  '--surface-page',
  '--surface-bar',
  '--surface-panel',
  '--surface-overlay',
  '--surface-control',
  '--foreground',
  '--muted-foreground',
  '--control-edge',
  '--accent-tint',
  '--bar-tint',
  '--signal-text',
  '--focus-ring-color',
] as const;

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, Number.isFinite(value) ? value : min));

/** Smallest share of `first` in an OKLab mix that meets `accept`, from `from` to `to`. */
function pickMix(
  from: number,
  to: number,
  step: number,
  build: (share: number) => Oklab,
  accept: (color: Oklab) => boolean,
): number {
  const direction = to >= from ? 1 : -1;
  for (let share = from; direction > 0 ? share <= to + 1e-9 : share >= to - 1e-9;) {
    if (accept(build(share))) return Number(share.toFixed(3));
    share += step * direction;
  }
  return to;
}

export function resolveSurfaceTheme(
  themeId: SurfaceThemeId,
  appearance: 'light' | 'dark',
  tuning: SurfaceTuning,
  accent: ThemeAccent,
): ResolvedSurfaceTheme {
  const theme = getSurfaceTheme(themeId);
  const isDark = appearance === 'dark';
  const spec = isDark ? theme.dark : theme.light;
  const baseLadder = spec.ladder ?? (isDark ? DARK_LADDER : LIGHT_LADDER);
  const chromaLadder = isDark ? DARK_CHROMA : LIGHT_CHROMA;
  const lift = spec.ladder ? 0 : (spec.lift ?? 0);

  const brightnessDelta = (clamp(tuning.surfaceBrightness, -20, 20) / 100) * 0.25;
  const contrastScale = clamp(tuning.surfaceContrast, 60, 150) / 100;
  const satScale = clamp(tuning.surfaceSaturation, 0, 160) / 100;
  const tintFactor = clamp(tuning.surfaceTint, 0, 100) / 100;
  const tintChroma = accent.hue === 0 ? 0 : tintFactor * (isDark ? 0.044 : 0.032) * satScale;
  const pivot = isDark ? 0.135 : 0.955;
  const minL = isDark ? 0.03 : 0.78;
  const maxL = isDark ? 0.38 : 1;

  const surface = (role: SurfaceRole): Oklab => {
    const base = baseLadder[role] + lift;
    const l = clamp(pivot + (base - pivot) * contrastScale + brightnessDelta, minL, maxL);
    const scale = chromaLadder[role];
    return addOklab(
      oklch(l, spec.chroma * scale * satScale, spec.hue),
      oklch(0, tintChroma * scale, accent.hue),
    );
  };
  const roles = Object.fromEntries(SURFACE_ROLES.map((role) => [role, surface(role)])) as Record<
    SurfaceRole,
    Oklab
  >;

  const foreground = oklch(spec.foreground[0], spec.foreground[1], spec.hue);
  const mutedL = isDark
    ? clamp(spec.mutedForeground[0] + (contrastScale - 1) * 0.12, 0.56, 0.9)
    : clamp(spec.mutedForeground[0] - (contrastScale - 1) * 0.12, 0.25, 0.62);
  const mutedForeground = addOklab(
    oklch(mutedL, spec.mutedForeground[1] * satScale, spec.hue),
    oklch(0, tintChroma * 0.45, accent.hue),
  );
  const onEverySurface = (color: Oklab, ratio: number) =>
    SURFACE_ROLES.every((role) => contrastRatio(color, roles[role]) >= ratio);
  const edgeShare = pickMix(
    0.3,
    0.8,
    0.025,
    (share) => mixOklab(foreground, roles.panel, share),
    (edge) => onEverySurface(edge, 3),
  );
  const controlEdge = mixOklab(foreground, roles.panel, edgeShare);

  // Accent-derived states keep the accent's hue; only the mix share adapts to the surfaces.
  const accentColor = rgbTripletToOklab(accent.rgb500);
  const { panel, control } = roles;
  const tintShare = pickMix(
    0.2,
    0.5,
    0.025,
    (share) => mixOklab(accentColor, panel, share),
    (tint) =>
      contrastRatio(tint, panel) >= 1.25 &&
      contrastRatio(tint, control) >= 1.08 &&
      contrastRatio(foreground, tint) >= 4.5,
  );
  const accentTint = mixOklab(accentColor, panel, tintShare);
  const barTintShare = pickMix(
    0.26,
    0.6,
    0.02,
    (share) => mixOklab(accentColor, roles.bar, share),
    (tint) =>
      oklabDistance(tint, roles.bar) >= 0.06 &&
      contrastRatio(tint, roles.bar) >= 1.08 &&
      contrastRatio(foreground, tint) >= 4.5,
  );
  const barTint = mixOklab(accentColor, roles.bar, barTintShare);
  const signalShare = pickMix(
    0.4,
    0.1,
    0.05,
    (share) => mixOklab(accentColor, foreground, share),
    (text) => onEverySurface(text, 4.5),
  );
  const signalText = mixOklab(accentColor, foreground, signalShare);
  const ringShare = pickMix(
    1,
    0.3,
    0.05,
    (share) => mixOklab(accentColor, foreground, share),
    (ring) => onEverySurface(ring, 3),
  );
  const focusRing = mixOklab(accentColor, foreground, ringShare);

  const css = (color: Oklab) => toOklchString(color);
  const percent = (share: number) => `${Math.round(share * 1000) / 10}%`;
  const tokens: Record<(typeof SURFACE_THEME_TOKENS)[number], string> = {
    '--surface-page': css(roles.page),
    '--surface-bar': css(roles.bar),
    '--surface-panel': css(roles.panel),
    '--surface-overlay': css(roles.overlay),
    '--surface-control': css(roles.control),
    '--foreground': css(foreground),
    '--muted-foreground': css(mutedForeground),
    '--control-edge': css(controlEdge),
    '--accent-tint': `color-mix(in oklab, var(--signal) ${percent(tintShare)}, var(--surface-panel))`,
    '--bar-tint': `color-mix(in oklab, var(--signal) ${percent(barTintShare)}, var(--surface-bar))`,
    '--signal-text': `color-mix(in oklab, var(--primary) ${percent(signalShare)}, var(--foreground))`,
    '--focus-ring-color': `color-mix(in oklab, var(--primary) ${percent(ringShare)}, var(--foreground))`,
  };

  return {
    tokens,
    colors: {
      ...roles,
      foreground,
      mutedForeground,
      controlEdge,
      accent: accentColor,
      accentTint,
      barTint,
      signalText,
      focusRing,
    },
  };
}

type StylePropertyTarget = {
  style: {
    removeProperty(name: string): string;
    setProperty(name: string, value: string): void;
  };
};

/** Writes a resolved theme onto the root and clears tokens a previous theme set. */
export function applySurfaceThemeTokens(
  tokens: Record<string, string>,
  root?: StylePropertyTarget,
) {
  const target =
    root ??
    (globalThis as { document?: { documentElement?: StylePropertyTarget } }).document
      ?.documentElement;
  if (!target) return;
  for (const name of SURFACE_THEME_TOKENS) {
    const value = tokens[name];
    if (value === undefined) target.style.removeProperty(name);
    else target.style.setProperty(name, value);
  }
}
