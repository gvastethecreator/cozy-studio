import React, {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import {
  APPEARANCE_STORAGE_KEY,
  applyWorkbenchAmbientToDocument,
  readStoredAppearanceMode,
  resolveAppearanceMode,
  systemAppearance,
  type AppearanceMode,
  type WorkbenchAppearance,
} from '../lib/workbenchAmbient';
import {
  DEFAULT_SURFACE_THEME,
  SURFACE_THEME_STORAGE_KEY,
  THEME_BOOT_STORAGE_KEY,
  applySurfaceThemeTokens,
  isSurfaceThemeId,
  resolveSurfaceTheme,
  type SurfaceThemeId,
} from '../lib/surfaceThemes';
import { useLocalStorage } from './useLocalStorage';
import { MOTION_CHANGE_EVENT, type MotionPreference } from '../lib/motionPreference';
import { setImageWheelZoomSensitivity } from '../lib/imagePanZoom';
import { DEFAULT_UI_SOUNDS_VOLUME, syncUiSoundsPreference } from '../services/uiSounds';

const STORAGE_KEY = 'cozy-studio-accent-palette';

export type SurfaceSpacingPreset = 'tight' | 'comfortable' | 'spacious';

export const DEFAULT_APPEARANCE_TUNING = {
  surfaceBrightness: 0,
  surfaceContrast: 100,
  surfaceSaturation: 100,
  surfaceTint: 0,
  spacing: 'tight' as SurfaceSpacingPreset,
  // 18 px base gives 15 px UI text (--type-ui); the approved Studio type size.
  fontSize: 18,
  uiSounds: true,
  uiSoundsVolume: DEFAULT_UI_SOUNDS_VOLUME,
} as const;

export type AccentPalette = {
  name: string;
  hue: number;
  colors: Record<
    '50' | '100' | '200' | '300' | '400' | '500' | '600' | '700' | '800' | '900' | '950',
    string
  >;
};

export function rgbTripletToHex(rgb: string): string {
  const [r, g, b] = rgb
    .trim()
    .split(/\s+/)
    .map((part) => Number.parseInt(part, 10));
  const toHex = (channel: number) =>
    Math.max(0, Math.min(255, Number.isFinite(channel) ? channel : 0))
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

export function accentOnColor(rgb: string): string {
  const [r, g, b] = rgb
    .trim()
    .split(/\s+/)
    .map((part) => Number.parseInt(part, 10));
  const linear = (channel: number) => {
    const value = (channel || 0) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  const luminance = 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
  return luminance > 0.179 ? '#000000' : '#ffffff';
}

export const ACCENT_PALETTES: AccentPalette[] = [
  {
    name: 'Violet',
    hue: 285,
    colors: {
      50: '245 243 255',
      100: '237 233 254',
      200: '221 214 254',
      300: '196 181 253',
      400: '167 139 250',
      500: '139 108 255',
      600: '124 58 237',
      700: '109 40 217',
      800: '91 33 182',
      900: '76 29 149',
      950: '46 16 101',
    },
  },
  {
    name: 'Apricot',
    hue: 70,
    colors: {
      50: '255 247 237',
      100: '254 238 215',
      200: '254 223 178',
      300: '253 207 141',
      400: '253 192 104',
      500: '252 178 71',
      600: '209 147 59',
      700: '171 118 48',
      800: '140 96 39',
      900: '112 76 31',
      950: '85 56 24',
    },
  },
  {
    name: 'Stone',
    hue: 0,
    colors: {
      50: '250 250 250',
      100: '245 245 245',
      200: '229 229 229',
      300: '212 212 212',
      400: '163 163 163',
      500: '115 115 115',
      600: '82 82 82',
      700: '64 64 64',
      800: '38 38 38',
      900: '23 23 23',
      950: '10 10 10',
    },
  },
  {
    name: 'Rose',
    hue: 12,
    colors: {
      50: '255 241 242',
      100: '255 228 230',
      200: '254 205 211',
      300: '253 164 175',
      400: '251 113 133',
      500: '244 63 94',
      600: '225 29 72',
      700: '190 18 60',
      800: '159 18 57',
      900: '136 19 55',
      950: '76 5 25',
    },
  },
  {
    name: 'Orange',
    hue: 46,
    colors: {
      50: '255 247 237',
      100: '255 237 213',
      200: '254 215 170',
      300: '253 186 116',
      400: '251 146 60',
      500: '249 115 22',
      600: '234 88 12',
      700: '194 65 12',
      800: '154 52 18',
      900: '124 45 18',
      950: '67 20 7',
    },
  },
  {
    name: 'Amber',
    hue: 80,
    colors: {
      50: '255 251 235',
      100: '254 243 199',
      200: '253 230 138',
      300: '252 211 77',
      400: '251 191 36',
      500: '245 158 11',
      600: '217 119 6',
      700: '180 83 9',
      800: '146 64 14',
      900: '120 53 15',
      950: '69 26 3',
    },
  },
  {
    name: 'Green',
    hue: 148,
    colors: {
      50: '240 253 244',
      100: '220 252 231',
      200: '187 247 208',
      300: '134 239 172',
      400: '74 222 128',
      500: '34 197 94',
      600: '22 163 74',
      700: '21 128 61',
      800: '22 101 52',
      900: '20 83 45',
      950: '5 46 22',
    },
  },
  {
    name: 'Cyan',
    hue: 205,
    colors: {
      50: '236 254 255',
      100: '207 250 254',
      200: '165 243 252',
      300: '103 232 249',
      400: '34 211 238',
      500: '6 182 212',
      600: '8 145 178',
      700: '14 116 144',
      800: '21 94 117',
      900: '22 78 99',
      950: '8 51 68',
    },
  },
  {
    name: 'Blue',
    hue: 258,
    colors: {
      50: '239 246 255',
      100: '219 234 254',
      200: '191 219 254',
      300: '147 197 253',
      400: '96 165 250',
      500: '59 130 246',
      600: '37 99 235',
      700: '29 78 216',
      800: '30 64 175',
      900: '30 58 138',
      950: '23 37 84',
    },
  },
];

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Number.isFinite(value) ? value : min));
}

function adjustRgbSaturation(rgb: string, saturationPercent: number): string {
  const [r, g, b] = rgb
    .trim()
    .split(/\s+/)
    .map((part) => Number.parseInt(part, 10) || 0);
  const factor = clamp(saturationPercent, 0, 160) / 100;
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const ch = (v: number) => Math.round(clamp(lum + (v - lum) * factor, 0, 255));
  return `${ch(r)} ${ch(g)} ${ch(b)}`;
}

/** Accent tokens only. Accent text, focus ring and selected tint follow the surface theme. */
function accentPaletteTokens(palette: AccentPalette, saturationPercent = 100) {
  const sat = clamp(saturationPercent, 0, 160);
  const tokens: Record<string, string> = {};
  Object.entries(palette.colors).forEach(([shade, value]) => {
    tokens[`--accent-${shade}`] = sat === 100 ? value : adjustRgbSaturation(value, sat);
  });
  const base500 = sat === 100 ? palette.colors[500] : adjustRgbSaturation(palette.colors[500], sat);
  const hex = rgbTripletToHex(base500);
  const onAccent = accentOnColor(base500);
  Object.assign(tokens, {
    '--brand': hex,
    '--primary': hex,
    '--primary-foreground': onAccent,
    '--ring': hex,
    '--signal': hex,
    '--signal-foreground': onAccent,
    '--sidebar-primary': hex,
    '--sidebar-primary-foreground': onAccent,
    '--sidebar-ring': hex,
  });
  return tokens;
}

export function applyAccentPaletteToDocument(
  palette: AccentPalette,
  root: CSSStyleDeclaration | HTMLElement = document.documentElement,
  saturationPercent = 100,
) {
  const style = 'style' in root ? root.style : root;
  for (const [name, value] of Object.entries(accentPaletteTokens(palette, saturationPercent))) {
    style.setProperty(name, value);
  }
}

const SPACING_TOKENS: Record<
  SurfaceSpacingPreset,
  {
    density: string;
    surfacePadding: string;
    sectionGap: string;
    itemGap: string;
    space2: string;
    space3: string;
    space4: string;
    space6: string;
    space8: string;
  }
> = {
  tight: {
    density: '0.88',
    surfacePadding: '16px',
    sectionGap: '16px',
    itemGap: '6px',
    space2: '6px',
    space3: '10px',
    space4: '14px',
    space6: '20px',
    space8: '24px',
  },
  comfortable: {
    density: '1',
    surfacePadding: '24px',
    sectionGap: '24px',
    itemGap: '10px',
    space2: '8px',
    space3: '12px',
    space4: '16px',
    space6: '24px',
    space8: '32px',
  },
  spacious: {
    density: '1.12',
    surfacePadding: '28px',
    sectionGap: '28px',
    itemGap: '12px',
    space2: '10px',
    space3: '14px',
    space4: '20px',
    space6: '28px',
    space8: '36px',
  },
};

type SurfaceTuningPreferences = Pick<
  AppearancePreferences,
  | 'theme'
  | 'surfaceBrightness'
  | 'surfaceContrast'
  | 'surfaceSaturation'
  | 'surfaceTint'
  | 'spacing'
  | 'fontSize'
> & { appearance: WorkbenchAppearance };

function surfaceTuningTokens(prefs: SurfaceTuningPreferences, palette: AccentPalette) {
  const sat = clamp(prefs.surfaceSaturation, 0, 160);
  const { tokens } = resolveSurfaceTheme(prefs.theme, prefs.appearance, prefs, {
    hue: palette.hue,
    rgb500: sat === 100 ? palette.colors[500] : adjustRgbSaturation(palette.colors[500], sat),
  });
  const spacingTokens = SPACING_TOKENS[prefs.spacing] ?? SPACING_TOKENS.tight;
  return {
    theme: tokens,
    layout: {
      '--density': spacingTokens.density,
      '--surface-padding': spacingTokens.surfacePadding,
      '--section-gap': spacingTokens.sectionGap,
      '--item-gap': spacingTokens.itemGap,
      '--space-2': spacingTokens.space2,
      '--space-3': spacingTokens.space3,
      '--space-4': spacingTokens.space4,
      '--space-6': spacingTokens.space6,
      '--space-8': spacingTokens.space8,
      '--app-font-size': `${Math.round(clamp(prefs.fontSize, 13, 20))}px`,
    } as Record<string, string>,
  };
}

export function applySurfaceTuningToDocument(
  prefs: SurfaceTuningPreferences,
  palette: AccentPalette,
  root: HTMLElement = document.documentElement,
) {
  const { theme, layout } = surfaceTuningTokens(prefs, palette);
  applySurfaceThemeTokens(theme, root);
  root.dataset.surfaceTheme = prefs.theme;
  root.dataset.spacing = prefs.spacing;
  for (const [name, value] of Object.entries(layout)) root.style.setProperty(name, value);
}

/**
 * Saves the resolved tokens of the saved appearance, so the first-paint script in index.html can
 * paint the saved theme before React starts.
 */
function writeThemeBootCache(
  mode: AppearanceMode,
  prefs: SurfaceTuningPreferences,
  palette: AccentPalette,
) {
  const { theme, layout } = surfaceTuningTokens(prefs, palette);
  try {
    window.localStorage.setItem(
      THEME_BOOT_STORAGE_KEY,
      JSON.stringify({
        mode,
        appearance: prefs.appearance,
        theme: prefs.theme,
        tokens: { ...accentPaletteTokens(palette, prefs.surfaceSaturation), ...theme, ...layout },
      }),
    );
  } catch {
    // Storage can be full or blocked; the next start only shows the default theme first.
  }
}

const APPEARANCE_DEFAULTS_KEY = 'cozy-studio-appearance-defaults';
const APPEARANCE_DEFAULTS_VERSION = 2;

/**
 * Version 2 moved the default text size from 16 to 18 px. A stored 16 was the old default (Studio
 * stored defaults on first start), so it moves; any other size is the person's own and stays.
 */
function migrateAppearanceDefaults() {
  if (typeof window === 'undefined') return;
  try {
    const version = Number(window.localStorage.getItem(APPEARANCE_DEFAULTS_KEY) ?? 0);
    if (version >= APPEARANCE_DEFAULTS_VERSION) return;
    if (window.localStorage.getItem('cozy-studio-font-size') === '16') {
      window.localStorage.setItem(
        'cozy-studio-font-size',
        JSON.stringify(DEFAULT_APPEARANCE_TUNING.fontSize),
      );
    }
    window.localStorage.setItem(APPEARANCE_DEFAULTS_KEY, String(APPEARANCE_DEFAULTS_VERSION));
  } catch {
    // Without storage every value is a default already.
  }
}

function useSystemAppearance(): WorkbenchAppearance {
  const [appearance, setAppearance] = useState<WorkbenchAppearance>(systemAppearance);
  useLayoutEffect(() => {
    const query = window.matchMedia?.('(prefers-color-scheme: dark)');
    if (!query) return;
    const update = () => setAppearance(query.matches ? 'dark' : 'light');
    update();
    query.addEventListener?.('change', update);
    return () => query.removeEventListener?.('change', update);
  }, []);
  return appearance;
}

export interface AppearancePreferences {
  /** Light, dark or the operating system's choice. */
  appearance: AppearanceMode;
  theme: SurfaceThemeId;
  accent: string;
  motion: MotionPreference;
  zoomSensitivity: number;
  surfaceBrightness: number;
  surfaceContrast: number;
  surfaceSaturation: number;
  surfaceTint: number;
  spacing: SurfaceSpacingPreset;
  fontSize: number;
  uiSounds: boolean;
  uiSoundsVolume: number;
}
type ThemeContextValue = {
  preferences: AppearancePreferences;
  savedPreferences: AppearancePreferences;
  previewPreferences: (preferences: AppearancePreferences | null) => void;
  commitPreferences: (preferences: AppearancePreferences) => void;
  /** Saves some preferences over the saved ones and ends the preview. */
  changePreferences: (patch: Partial<AppearancePreferences>) => void;
  /** The appearance in use, with System resolved. */
  appearance: WorkbenchAppearance;
  currentTheme: string;
  cycleTheme: () => void;
  toggleAppearance: () => void;
};

const ThemeContext = createContext<ThemeContextValue | null>(null);

function useAppearanceStorage<T>(key: string, initialValue: T) {
  return useLocalStorage(key, initialValue, true);
}

function useThemeState(): ThemeContextValue {
  useState(migrateAppearanceDefaults);
  const [preview, setPreview] = useState<AppearancePreferences | null>(null);
  const [storedMotion, setStoredMotion] = useAppearanceStorage<MotionPreference>(
    'cozy-studio-motion',
    'system',
  );
  const [storedZoomSensitivity, setStoredZoomSensitivity] = useAppearanceStorage<number>(
    'cozy-studio-zoom-sensitivity',
    1,
  );
  const [storedSurfaceBrightness, setStoredSurfaceBrightness] = useAppearanceStorage<number>(
    'cozy-studio-surface-brightness',
    DEFAULT_APPEARANCE_TUNING.surfaceBrightness,
  );
  const [storedSurfaceContrast, setStoredSurfaceContrast] = useAppearanceStorage<number>(
    'cozy-studio-surface-contrast',
    DEFAULT_APPEARANCE_TUNING.surfaceContrast,
  );
  const [storedSurfaceSaturation, setStoredSurfaceSaturation] = useAppearanceStorage<number>(
    'cozy-studio-surface-saturation',
    DEFAULT_APPEARANCE_TUNING.surfaceSaturation,
  );
  const [storedSurfaceTint, setStoredSurfaceTint] = useAppearanceStorage<number>(
    'cozy-studio-surface-tint',
    DEFAULT_APPEARANCE_TUNING.surfaceTint,
  );
  const [storedSpacing, setStoredSpacing] = useAppearanceStorage<SurfaceSpacingPreset>(
    'cozy-studio-spacing',
    DEFAULT_APPEARANCE_TUNING.spacing,
  );
  const [storedFontSize, setStoredFontSize] = useAppearanceStorage<number>(
    'cozy-studio-font-size',
    DEFAULT_APPEARANCE_TUNING.fontSize,
  );
  const [storedUiSounds, setStoredUiSounds] = useAppearanceStorage<boolean>(
    'cozy-studio-ui-sounds',
    DEFAULT_APPEARANCE_TUNING.uiSounds,
  );
  const [storedUiSoundsVolume, setStoredUiSoundsVolume] = useAppearanceStorage<number>(
    'cozy-studio-ui-sounds-volume',
    DEFAULT_APPEARANCE_TUNING.uiSoundsVolume,
  );
  const [storedPalette, setStoredPalette] = useAppearanceStorage<string>(
    STORAGE_KEY,
    ACCENT_PALETTES[0].name,
  );
  const palette =
    ACCENT_PALETTES.find((entry) => entry.name === (preview?.accent ?? storedPalette)) ??
    ACCENT_PALETTES[0];
  const initialized = useRef(false);

  useLayoutEffect(() => {
    if (ACCENT_PALETTES.some((entry) => entry.name === storedPalette)) return;
    setStoredPalette(ACCENT_PALETTES[0].name);
  }, [setStoredPalette, storedPalette]);
  const [storedAppearance, setAppearance] = useAppearanceStorage<AppearanceMode>(
    APPEARANCE_STORAGE_KEY,
    readStoredAppearanceMode(),
  );
  const [rawStoredTheme, setStoredTheme] = useAppearanceStorage<SurfaceThemeId>(
    SURFACE_THEME_STORAGE_KEY,
    DEFAULT_SURFACE_THEME,
  );
  const storedTheme = isSurfaceThemeId(rawStoredTheme) ? rawStoredTheme : DEFAULT_SURFACE_THEME;
  const system = useSystemAppearance();

  const appearanceMode = preview?.appearance ?? storedAppearance;
  const appearance: WorkbenchAppearance =
    appearanceMode === 'system' ? system : resolveAppearanceMode(appearanceMode);
  const theme = preview?.theme ?? storedTheme;
  const motion = preview?.motion ?? storedMotion;
  const zoomSensitivity = preview?.zoomSensitivity ?? storedZoomSensitivity;
  const surfaceBrightness = preview?.surfaceBrightness ?? storedSurfaceBrightness;
  const surfaceContrast = preview?.surfaceContrast ?? storedSurfaceContrast;
  const surfaceSaturation = preview?.surfaceSaturation ?? storedSurfaceSaturation;
  const surfaceTint = preview?.surfaceTint ?? storedSurfaceTint;
  const spacing = preview?.spacing ?? storedSpacing;
  const fontSize = preview?.fontSize ?? storedFontSize;
  const uiSounds = preview?.uiSounds ?? storedUiSounds;
  const uiSoundsVolume = preview?.uiSoundsVolume ?? storedUiSoundsVolume;

  const savedPreferences = useMemo(
    () => ({
      appearance: storedAppearance,
      theme: storedTheme,
      accent: storedPalette,
      motion: storedMotion,
      zoomSensitivity: storedZoomSensitivity,
      surfaceBrightness: storedSurfaceBrightness,
      surfaceContrast: storedSurfaceContrast,
      surfaceSaturation: storedSurfaceSaturation,
      surfaceTint: storedSurfaceTint,
      spacing: storedSpacing,
      fontSize: storedFontSize,
      uiSounds: storedUiSounds,
      uiSoundsVolume: storedUiSoundsVolume,
    }),
    [
      storedAppearance,
      storedTheme,
      storedPalette,
      storedMotion,
      storedZoomSensitivity,
      storedSurfaceBrightness,
      storedSurfaceContrast,
      storedSurfaceSaturation,
      storedSurfaceTint,
      storedSpacing,
      storedFontSize,
      storedUiSounds,
      storedUiSoundsVolume,
    ],
  );
  const preferences = useMemo(
    () => ({
      appearance: appearanceMode,
      theme,
      accent: palette.name,
      motion,
      zoomSensitivity,
      surfaceBrightness,
      surfaceContrast,
      surfaceSaturation,
      surfaceTint,
      spacing,
      fontSize,
      uiSounds,
      uiSoundsVolume,
    }),
    [
      appearanceMode,
      theme,
      palette.name,
      motion,
      zoomSensitivity,
      surfaceBrightness,
      surfaceContrast,
      surfaceSaturation,
      surfaceTint,
      spacing,
      fontSize,
      uiSounds,
      uiSoundsVolume,
    ],
  );
  const commitPreferences = useCallback(
    (value: AppearancePreferences) => {
      setAppearance(value.appearance);
      setStoredTheme(value.theme);
      setStoredPalette(value.accent);
      setStoredMotion(value.motion);
      setStoredZoomSensitivity(value.zoomSensitivity);
      setStoredSurfaceBrightness(value.surfaceBrightness);
      setStoredSurfaceContrast(value.surfaceContrast);
      setStoredSurfaceSaturation(value.surfaceSaturation);
      setStoredSurfaceTint(value.surfaceTint);
      setStoredSpacing(value.spacing);
      setStoredFontSize(value.fontSize);
      setStoredUiSounds(value.uiSounds);
      setStoredUiSoundsVolume(value.uiSoundsVolume);
      setPreview(null);
    },
    [
      setAppearance,
      setStoredTheme,
      setStoredPalette,
      setStoredMotion,
      setStoredZoomSensitivity,
      setStoredSurfaceBrightness,
      setStoredSurfaceContrast,
      setStoredSurfaceSaturation,
      setStoredSurfaceTint,
      setStoredSpacing,
      setStoredFontSize,
      setStoredUiSounds,
      setStoredUiSoundsVolume,
    ],
  );
  const savedRef = useRef(savedPreferences);
  useLayoutEffect(() => {
    savedRef.current = savedPreferences;
  }, [savedPreferences]);
  const changePreferences = useCallback(
    (patch: Partial<AppearancePreferences>) => commitPreferences({ ...savedRef.current, ...patch }),
    [commitPreferences],
  );
  useLayoutEffect(() => {
    document.documentElement.dataset.motion = motion;
    window.dispatchEvent(new Event(MOTION_CHANGE_EVENT));
  }, [motion]);
  useLayoutEffect(() => setImageWheelZoomSensitivity(zoomSensitivity), [zoomSensitivity]);
  useLayoutEffect(() => {
    syncUiSoundsPreference(uiSounds, uiSoundsVolume);
  }, [uiSounds, uiSoundsVolume]);

  const cycleTheme = useCallback(() => {
    setStoredPalette((current) => {
      const index = Math.max(
        0,
        ACCENT_PALETTES.findIndex((entry) => entry.name === current),
      );
      return ACCENT_PALETTES[(index + 1) % ACCENT_PALETTES.length].name;
    });
  }, [setStoredPalette]);

  const toggleAppearance = useCallback(() => {
    setAppearance((current) => (resolveAppearanceMode(current) === 'light' ? 'dark' : 'light'));
  }, [setAppearance]);

  useLayoutEffect(() => {
    applyWorkbenchAmbientToDocument(document, appearance);
    applySurfaceTuningToDocument(
      {
        appearance,
        theme,
        surfaceBrightness,
        surfaceContrast,
        surfaceSaturation,
        surfaceTint,
        spacing,
        fontSize,
      },
      palette,
    );
  }, [
    appearance,
    theme,
    surfaceBrightness,
    surfaceContrast,
    surfaceSaturation,
    surfaceTint,
    spacing,
    fontSize,
    palette,
  ]);

  const savedPalette =
    ACCENT_PALETTES.find((entry) => entry.name === storedPalette) ?? ACCENT_PALETTES[0];
  const savedAppearance: WorkbenchAppearance =
    storedAppearance === 'system' ? system : resolveAppearanceMode(storedAppearance);
  const lastBootKeyRef = useRef('');
  useLayoutEffect(() => {
    const bootKey = JSON.stringify([
      storedAppearance,
      savedAppearance,
      storedTheme,
      storedSurfaceBrightness,
      storedSurfaceContrast,
      storedSurfaceSaturation,
      storedSurfaceTint,
      storedSpacing,
      storedFontSize,
      savedPalette.name,
    ]);
    if (lastBootKeyRef.current === bootKey) return;
    lastBootKeyRef.current = bootKey;
    writeThemeBootCache(
      storedAppearance,
      {
        appearance: savedAppearance,
        theme: storedTheme,
        surfaceBrightness: storedSurfaceBrightness,
        surfaceContrast: storedSurfaceContrast,
        surfaceSaturation: storedSurfaceSaturation,
        surfaceTint: storedSurfaceTint,
        spacing: storedSpacing,
        fontSize: storedFontSize,
      },
      savedPalette,
    );
  }, [
    storedAppearance,
    savedAppearance,
    storedTheme,
    storedSurfaceBrightness,
    storedSurfaceContrast,
    storedSurfaceSaturation,
    storedSurfaceTint,
    storedSpacing,
    storedFontSize,
    savedPalette,
  ]);

  const lastSurfaceKeyRef = useRef(`${appearance}:${theme}`);
  const lastAccentColorsRef = useRef<AccentPalette['colors'] | null>(null);

  useLayoutEffect(() => {
    const root = document.documentElement;
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const nextSurfaceKey = `${appearance}:${theme}`;
    const surfaceChanged = lastSurfaceKeyRef.current !== nextSurfaceKey;
    lastSurfaceKeyRef.current = nextSurfaceKey;

    const toColors = Object.fromEntries(
      Object.entries(palette.colors).map(([shade, target]) => [
        shade,
        surfaceSaturation === 100 ? target : adjustRgbSaturation(target, surfaceSaturation),
      ]),
    ) as AccentPalette['colors'];

    if (
      !initialized.current ||
      surfaceChanged ||
      !lastAccentColorsRef.current ||
      reducedMotion?.matches ||
      motion === 'reduced'
    ) {
      initialized.current = true;
      lastAccentColorsRef.current = toColors;
      applyAccentPaletteToDocument(palette, root, surfaceSaturation);
      return;
    }

    const fromColors = lastAccentColorsRef.current;
    const shades = Object.entries(toColors).map(([shade, target]) => ({
      shade,
      from: (fromColors[shade as keyof AccentPalette['colors']] ?? target).split(/\s+/).map(Number),
      to: target.split(' ').map(Number),
    }));
    const start = performance.now();
    let frame = 0;
    const finish = () => {
      cancelAnimationFrame(frame);
      lastAccentColorsRef.current = toColors;
      applyAccentPaletteToDocument(palette, root, surfaceSaturation);
    };
    const tick = (now: number) => {
      const progress = Math.max(0, Math.min(1, (now - start) / 220));
      const eased = 1 - (1 - progress) ** 3;
      const colors = Object.fromEntries(
        shades.map(({ shade, from, to }) => [
          shade,
          to
            .map((channel, index) => Math.round(from[index] + (channel - from[index]) * eased))
            .join(' '),
        ]),
      ) as AccentPalette['colors'];
      lastAccentColorsRef.current = colors;
      applyAccentPaletteToDocument({ name: palette.name, hue: palette.hue, colors }, root, 100);
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    reducedMotion?.addEventListener('change', finish);
    return () => {
      cancelAnimationFrame(frame);
      reducedMotion?.removeEventListener('change', finish);
    };
  }, [palette, motion, surfaceSaturation, appearance, theme]);

  return useMemo(
    () => ({
      preferences,
      savedPreferences,
      previewPreferences: setPreview,
      commitPreferences,
      changePreferences,
      appearance,
      currentTheme: palette.name,
      cycleTheme,
      toggleAppearance,
    }),
    [
      appearance,
      cycleTheme,
      palette.name,
      toggleAppearance,
      preferences,
      savedPreferences,
      commitPreferences,
      changePreferences,
    ],
  );
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const value = useThemeState();
  return React.createElement(ThemeContext, { value }, children);
}

export const useTheme = () => {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error('useTheme requires ThemeProvider');
  }
  return context;
};
