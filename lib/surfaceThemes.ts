import type { MessageKey } from './i18n/en';
import {
  addOklab,
  contrastRatio,
  mixOklab,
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
export const THEME_BOOT_STORAGE_KEY = 'cozy-studio-theme-boot';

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

type SurfaceRole =
  | 'background'
  | 'sidebar'
  | 'panel'
  | 'card'
  | 'popover'
  | 'elevated'
  | 'secondary'
  | 'controlTop'
  | 'controlBottom'
  | 'muted'
  | 'accent'
  | 'well';
type Ladder = Record<SurfaceRole, number>;

type ModeSpec = {
  hue: number;
  /** Base surface chroma; each role scales it (well and cards carry less). */
  chroma: number;
  /** Shifts the whole lightness ladder. */
  lift?: number;
  /** Absolute lightness per role, for themes off the shared ladder (Ink). */
  ladder?: Ladder;
  foreground: readonly [l: number, c: number];
  mutedForeground: readonly [l: number, c: number];
  /** Lightness of visible control edges. Dark modes without it keep edges hidden. */
  edge?: number;
};

export type SurfaceTheme = {
  id: SurfaceThemeId;
  nameKey: MessageKey;
  moodKey: MessageKey;
  light: ModeSpec;
  dark: ModeSpec;
};

// Warm Paper light from styles/customui-theme.css; Graphite dark from styles/workbench-tokens.css.
const LIGHT_LADDER: Ladder = {
  background: 0.941,
  sidebar: 0.97,
  panel: 0.96,
  card: 0.974,
  popover: 0.983,
  elevated: 0.983,
  secondary: 0.938,
  controlTop: 0.974,
  controlBottom: 0.936,
  muted: 0.946,
  accent: 0.911,
  well: 0.909,
};
const LIGHT_CHROMA: Ladder = {
  background: 1,
  sidebar: 0.47,
  panel: 0.6,
  card: 0.47,
  popover: 0.35,
  elevated: 0.35,
  secondary: 0.7,
  controlTop: 0.47,
  controlBottom: 0.6,
  muted: 0.6,
  accent: 0.9,
  well: 0.7,
};
const DARK_LADDER: Ladder = {
  background: 0.115,
  sidebar: 0.15,
  panel: 0.135,
  card: 0.155,
  popover: 0.165,
  elevated: 0.175,
  secondary: 0.185,
  controlTop: 0.19,
  controlBottom: 0.175,
  muted: 0.16,
  accent: 0.22,
  well: 0.092,
};
const DARK_CHROMA: Ladder = {
  background: 1,
  sidebar: 1,
  panel: 1,
  card: 1.05,
  popover: 1.05,
  elevated: 1.05,
  secondary: 1.08,
  controlTop: 1.08,
  controlBottom: 1.05,
  muted: 1,
  accent: 1.15,
  well: 0.9,
};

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
      edge: 0.589,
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
      edge: 0.58,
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
      edge: 0.58,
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
      edge: 0.58,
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
      edge: 0.59,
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
      ladder: {
        background: 0.975,
        sidebar: 0.985,
        panel: 0.985,
        card: 1,
        popover: 1,
        elevated: 1,
        secondary: 0.955,
        controlTop: 1,
        controlBottom: 0.965,
        muted: 0.96,
        accent: 0.93,
        well: 0.94,
      },
      foreground: [0.1, 0],
      mutedForeground: [0.38, 0],
      edge: 0.45,
    },
    dark: {
      hue: 0,
      chroma: 0,
      ladder: {
        background: 0.06,
        sidebar: 0.075,
        panel: 0.09,
        card: 0.12,
        popover: 0.13,
        elevated: 0.14,
        secondary: 0.15,
        controlTop: 0.16,
        controlBottom: 0.14,
        muted: 0.11,
        accent: 0.2,
        well: 0.04,
      },
      foreground: [0.98, 0],
      mutedForeground: [0.82, 0],
      edge: 0.5,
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
      edge: 0.565,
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
      edge: 0.58,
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
  colors: {
    background: Oklab;
    panel: Oklab;
    card: Oklab;
    popover: Oklab;
    elevated: Oklab;
    well: Oklab;
    foreground: Oklab;
    mutedForeground: Oklab;
    edge: Oklab | null;
    accent: Oklab;
    accentTint: Oklab;
    signalText: Oklab;
    focusRing: Oklab;
  };
};

/** Every inline token a theme may write; applying a theme clears the ones it does not set. */
export const SURFACE_THEME_TOKENS = [
  '--background',
  '--sidebar',
  '--surface-panel',
  '--card',
  '--muted',
  '--popover',
  '--surface-elevated',
  '--control-bottom',
  '--secondary',
  '--control-top',
  '--accent',
  '--well',
  '--well-solid',
  '--surface-code',
  '--foreground',
  '--card-foreground',
  '--popover-foreground',
  '--sidebar-foreground',
  '--secondary-foreground',
  '--accent-foreground',
  '--muted-foreground',
  '--border',
  '--wb-line',
  '--input',
  '--sidebar-border',
  '--control-edge',
  '--wb-border',
  '--wb-control-border',
  '--wb-item-ring',
  '--background-layer',
  '--floating-background',
  '--floating-border',
  '--surface-overlay',
  '--surface-overlay-strong',
  '--surface-border-strong',
  '--accent-tint',
  '--signal-text',
  '--focus-ring-color',
  '--focus-ring-shadow',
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
  const roles = Object.fromEntries(
    (Object.keys(baseLadder) as SurfaceRole[]).map((role) => [role, surface(role)]),
  ) as Record<SurfaceRole, Oklab>;

  const foreground = oklch(spec.foreground[0], spec.foreground[1], spec.hue);
  const mutedL = isDark
    ? clamp(spec.mutedForeground[0] + (contrastScale - 1) * 0.12, 0.56, 0.9)
    : clamp(spec.mutedForeground[0] - (contrastScale - 1) * 0.12, 0.25, 0.62);
  const mutedForeground = addOklab(
    oklch(mutedL, spec.mutedForeground[1] * satScale, spec.hue),
    oklch(0, tintChroma * 0.45, accent.hue),
  );
  const edge = spec.edge === undefined ? null : oklch(spec.edge, spec.chroma * 0.6, spec.hue);

  // Accent-derived states keep the accent's hue; only the mix share adapts to the surfaces.
  const accentColor = rgbTripletToOklab(accent.rgb500);
  const card = roles.card;
  const tintShare = pickMix(
    0.2,
    0.5,
    0.025,
    (share) => mixOklab(accentColor, card, share),
    (tint) => contrastRatio(tint, card) >= 1.25 && contrastRatio(foreground, tint) >= 4.5,
  );
  const accentTint = mixOklab(accentColor, card, tintShare);
  const signalShare = pickMix(
    0.4,
    0.1,
    0.05,
    (share) => mixOklab(accentColor, foreground, share),
    (text) =>
      contrastRatio(text, card) >= 4.5 &&
      contrastRatio(text, roles.background) >= 4.5 &&
      contrastRatio(text, roles.elevated) >= 4.5,
  );
  const signalText = mixOklab(accentColor, foreground, signalShare);
  const ringShare = pickMix(
    1,
    0.3,
    0.05,
    (share) => mixOklab(accentColor, foreground, share),
    (ring) => contrastRatio(ring, card) >= 3 && contrastRatio(ring, roles.background) >= 3,
  );
  const focusRing = mixOklab(accentColor, foreground, ringShare);

  const css = (color: Oklab) => toOklchString(color);
  const percent = (share: number) => `${Math.round(share * 1000) / 10}%`;
  const backgroundL = roles.background.l;
  const lineChroma = spec.chroma * 0.7 * satScale;
  const tokens: Record<string, string> = {
    '--background': css(roles.background),
    '--sidebar': css(roles.sidebar),
    '--surface-panel': css(roles.panel),
    '--card': css(roles.card),
    '--muted': css(roles.muted),
    '--popover': css(roles.popover),
    '--surface-elevated': css(roles.elevated),
    '--control-bottom': css(roles.controlBottom),
    '--secondary': css(roles.secondary),
    '--control-top': css(roles.controlTop),
    '--accent': css(roles.accent),
    '--well': css(roles.well),
    '--well-solid': css(roles.well),
    '--surface-code': css(roles.well),
    '--foreground': css(foreground),
    '--card-foreground': 'var(--foreground)',
    '--popover-foreground': 'var(--foreground)',
    '--sidebar-foreground': 'var(--foreground)',
    '--secondary-foreground': 'var(--foreground)',
    '--accent-foreground': 'var(--foreground)',
    '--muted-foreground': css(mutedForeground),
    '--background-layer': 'color-mix(in oklab, var(--background) 100%, transparent)',
    '--floating-background': 'color-mix(in oklab, var(--popover) 96%, transparent)',
    '--surface-overlay': 'color-mix(in oklab, var(--background) 96%, transparent)',
    '--surface-overlay-strong': 'color-mix(in oklab, var(--background) 99%, transparent)',
    '--accent-tint': `color-mix(in oklab, var(--signal) ${percent(tintShare)}, var(--card))`,
    '--signal-text': `color-mix(in oklab, var(--primary) ${percent(signalShare)}, var(--foreground))`,
    '--focus-ring-color': `color-mix(in oklab, var(--primary) ${percent(ringShare)}, var(--foreground))`,
    '--focus-ring-shadow': '0 0 0 var(--focus-ring-width) var(--focus-ring-color)',
  };
  if (isDark) {
    const alpha = clamp(0.28 * contrastScale, 0.14, 0.52).toFixed(2);
    const line = toOklchString(oklch(0.26, lineChroma, spec.hue), Number(alpha));
    tokens['--border'] = line;
    tokens['--wb-line'] = line;
    tokens['--floating-border'] = toOklchString(oklch(0.28, lineChroma, spec.hue), 0.35);
    tokens['--surface-border-strong'] = toOklchString(oklch(0.24, lineChroma, spec.hue), 0.2);
    if (edge) {
      // Ink is the only dark theme with visible control edges.
      tokens['--control-edge'] = css(edge);
      tokens['--input'] = css(edge);
      tokens['--wb-border'] = css(edge);
      tokens['--wb-control-border'] = css(edge);
      tokens['--wb-item-ring'] = 'inset 0 0 0 var(--border-size) var(--control-edge)';
      tokens['--border'] = toOklchString(oklch(0.34, 0, 0), 0.9);
      tokens['--wb-line'] = tokens['--border'];
    }
  } else {
    const line = (offset: number) => css(oklch(backgroundL - offset, lineChroma, spec.hue));
    tokens['--border'] = line(0.081);
    tokens['--wb-line'] = 'var(--border)';
    tokens['--input'] = line(0.062);
    tokens['--sidebar-border'] = line(0.033);
    tokens['--floating-border'] = toOklchString(
      oklch(backgroundL - 0.081, lineChroma, spec.hue),
      0.208,
    );
    tokens['--surface-border-strong'] = tokens['--floating-border'];
    if (edge) tokens['--control-edge'] = css(edge);
  }

  return {
    tokens,
    colors: {
      background: roles.background,
      panel: roles.panel,
      card: roles.card,
      popover: roles.popover,
      elevated: roles.elevated,
      well: roles.well,
      foreground,
      mutedForeground,
      edge,
      accent: accentColor,
      accentTint,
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
