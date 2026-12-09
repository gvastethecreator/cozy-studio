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
  type WorkbenchAppearance,
} from '../lib/workbenchAmbient';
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
  fontSize: 16,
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

// Violet first: its 500 is the landing page accent, so a new Studio matches the site.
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

export function applyAccentPaletteToDocument(
  palette: AccentPalette,
  root: CSSStyleDeclaration | HTMLElement = document.documentElement,
  saturationPercent = 100,
) {
  const style = 'style' in root ? root.style : root;
  const sat = clamp(saturationPercent, 0, 160);
  Object.entries(palette.colors).forEach(([shade, value]) => {
    style.setProperty(`--accent-${shade}`, sat === 100 ? value : adjustRgbSaturation(value, sat));
  });
  const base500 = sat === 100 ? palette.colors[500] : adjustRgbSaturation(palette.colors[500], sat);
  const hex = rgbTripletToHex(base500);
  const onAccent = accentOnColor(base500);
  style.setProperty('--brand', hex);
  style.setProperty('--primary', hex);
  style.setProperty('--primary-foreground', onAccent);
  style.setProperty('--ring', hex);
  style.setProperty('--focus-ring-color', hex);
  style.setProperty('--signal', hex);
  style.setProperty('--signal-foreground', onAccent);
  style.setProperty('--signal-text', 'color-mix(in oklab, var(--primary) 40%, var(--foreground))');
  style.setProperty('--sidebar-primary', hex);
  style.setProperty('--sidebar-primary-foreground', onAccent);
  style.setProperty('--sidebar-ring', hex);
}

const SPACING_TOKENS: Record<
  SurfaceSpacingPreset,
  {
    density: string;
    controlHeight: string;
    controlHeightSm: string;
    controlHeightLg: string;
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
    controlHeight: '36px',
    controlHeightSm: '32px',
    controlHeightLg: '40px',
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
    controlHeight: '40px',
    controlHeightSm: '36px',
    controlHeightLg: '44px',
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
    controlHeight: '44px',
    controlHeightSm: '40px',
    controlHeightLg: '48px',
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

export function applySurfaceTuningToDocument(
  prefs: Pick<
    AppearancePreferences,
    | 'appearance'
    | 'surfaceBrightness'
    | 'surfaceContrast'
    | 'surfaceSaturation'
    | 'surfaceTint'
    | 'spacing'
    | 'fontSize'
  >,
  palette: AccentPalette,
  root: HTMLElement = document.documentElement,
) {
  const style = root.style;
  const isDark = prefs.appearance === 'dark';
  const brightnessDelta = (clamp(prefs.surfaceBrightness, -20, 20) / 100) * 0.25;
  const contrastScale = clamp(prefs.surfaceContrast, 60, 150) / 100;
  const satScale = clamp(prefs.surfaceSaturation, 0, 160) / 100;
  const tintFactor = clamp(prefs.surfaceTint, 0, 100) / 100;
  const chroma = palette.hue === 0 ? 0 : tintFactor * (isDark ? 0.044 : 0.032) * satScale;
  const hue = palette.hue;

  const pivot = isDark ? 0.135 : 0.955;
  const minL = isDark ? 0.04 : 0.78;
  const maxL = isDark ? 0.38 : 1;
  const tone = (base: number, chromaScale = 1) => {
    const l = clamp(pivot + (base - pivot) * contrastScale + brightnessDelta, minL, maxL);
    const c = chroma * chromaScale;
    return `oklch(${l.toFixed(4)} ${c.toFixed(4)} ${hue})`;
  };

  if (isDark) {
    style.setProperty('--background', tone(0.115));
    style.setProperty('--sidebar', tone(0.125));
    style.setProperty('--surface-panel', tone(0.135));
    style.setProperty('--card', tone(0.155, 1.05));
    style.setProperty('--muted', tone(0.16));
    style.setProperty('--popover', tone(0.165, 1.05));
    style.setProperty('--surface-elevated', tone(0.175, 1.05));
    style.setProperty('--control-bottom', tone(0.175, 1.05));
    style.setProperty('--secondary', tone(0.185, 1.08));
    style.setProperty('--control-top', tone(0.19, 1.08));
    style.setProperty('--accent', tone(0.22, 1.15));
    style.setProperty('--well', tone(0.092, 0.9));
    style.setProperty('--well-solid', tone(0.092, 0.9));
    const mutedFgL = clamp(0.74 + (contrastScale - 1) * 0.12, 0.56, 0.9);
    style.setProperty(
      '--muted-foreground',
      `oklch(${mutedFgL.toFixed(3)} ${(chroma * 0.45).toFixed(4)} ${hue})`,
    );
    const borderAlpha = clamp(0.28 * contrastScale, 0.14, 0.52);
    style.setProperty(
      '--border',
      `oklch(0.26 ${(chroma * 0.7).toFixed(4)} ${hue} / ${borderAlpha.toFixed(2)})`,
    );
    style.setProperty(
      '--wb-line',
      `oklch(0.26 ${(chroma * 0.7).toFixed(4)} ${hue} / ${borderAlpha.toFixed(2)})`,
    );
  } else {
    style.setProperty('--background', tone(0.985));
    style.setProperty('--sidebar', tone(0.97));
    style.setProperty('--surface-panel', tone(0.96));
    style.setProperty('--card', tone(0.995, 0.85));
    style.setProperty('--muted', tone(0.945));
    style.setProperty('--popover', tone(0.995, 0.85));
    style.setProperty('--surface-elevated', tone(0.99, 0.85));
    style.setProperty('--control-bottom', tone(0.955));
    style.setProperty('--secondary', tone(0.935));
    style.setProperty('--control-top', tone(0.985, 0.8));
    style.setProperty('--accent', tone(0.92, 1.1));
    style.setProperty('--well', tone(0.935, 1.05));
    style.setProperty('--well-solid', tone(0.935, 1.05));
    const mutedFgL = clamp(0.45 - (contrastScale - 1) * 0.12, 0.25, 0.62);
    style.setProperty(
      '--muted-foreground',
      `oklch(${mutedFgL.toFixed(3)} ${(chroma * 0.45).toFixed(4)} ${hue})`,
    );
    style.removeProperty('--border');
    style.removeProperty('--wb-line');
  }

  const spacingTokens = SPACING_TOKENS[prefs.spacing] ?? SPACING_TOKENS.tight;
  root.dataset.spacing = prefs.spacing;
  style.setProperty('--density', spacingTokens.density);
  style.setProperty('--control-height', spacingTokens.controlHeight);
  style.setProperty('--control-height-sm', spacingTokens.controlHeightSm);
  style.setProperty('--control-height-lg', spacingTokens.controlHeightLg);
  style.setProperty('--surface-padding', spacingTokens.surfacePadding);
  style.setProperty('--section-gap', spacingTokens.sectionGap);
  style.setProperty('--item-gap', spacingTokens.itemGap);
  style.setProperty('--space-2', spacingTokens.space2);
  style.setProperty('--space-3', spacingTokens.space3);
  style.setProperty('--space-4', spacingTokens.space4);
  style.setProperty('--space-6', spacingTokens.space6);
  style.setProperty('--space-8', spacingTokens.space8);

  const fontSize = Math.round(clamp(prefs.fontSize, 13, 18));
  style.setProperty('--app-font-size', `${fontSize}px`);
}

export interface AppearancePreferences {
  appearance: WorkbenchAppearance;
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
  appearance: WorkbenchAppearance;
  currentTheme: string;
  cycleTheme: () => void;
  toggleAppearance: () => void;
};

const ThemeContext = createContext<ThemeContextValue | null>(null);

function useThemeState(): ThemeContextValue {
  const [preview, setPreview] = useState<AppearancePreferences | null>(null);
  const [storedMotion, setStoredMotion] = useLocalStorage<MotionPreference>(
    'cozy-studio-motion',
    'system',
  );
  const [storedZoomSensitivity, setStoredZoomSensitivity] = useLocalStorage<number>(
    'cozy-studio-zoom-sensitivity',
    1,
  );
  const [storedSurfaceBrightness, setStoredSurfaceBrightness] = useLocalStorage<number>(
    'cozy-studio-surface-brightness',
    DEFAULT_APPEARANCE_TUNING.surfaceBrightness,
  );
  const [storedSurfaceContrast, setStoredSurfaceContrast] = useLocalStorage<number>(
    'cozy-studio-surface-contrast',
    DEFAULT_APPEARANCE_TUNING.surfaceContrast,
  );
  const [storedSurfaceSaturation, setStoredSurfaceSaturation] = useLocalStorage<number>(
    'cozy-studio-surface-saturation',
    DEFAULT_APPEARANCE_TUNING.surfaceSaturation,
  );
  const [storedSurfaceTint, setStoredSurfaceTint] = useLocalStorage<number>(
    'cozy-studio-surface-tint',
    DEFAULT_APPEARANCE_TUNING.surfaceTint,
  );
  const [storedSpacing, setStoredSpacing] = useLocalStorage<SurfaceSpacingPreset>(
    'cozy-studio-spacing',
    DEFAULT_APPEARANCE_TUNING.spacing,
  );
  const [storedFontSize, setStoredFontSize] = useLocalStorage<number>(
    'cozy-studio-font-size',
    DEFAULT_APPEARANCE_TUNING.fontSize,
  );
  const [storedUiSounds, setStoredUiSounds] = useLocalStorage<boolean>(
    'cozy-studio-ui-sounds',
    DEFAULT_APPEARANCE_TUNING.uiSounds,
  );
  const [storedUiSoundsVolume, setStoredUiSoundsVolume] = useLocalStorage<number>(
    'cozy-studio-ui-sounds-volume',
    DEFAULT_APPEARANCE_TUNING.uiSoundsVolume,
  );
  const [storedPalette, setStoredPalette] = useLocalStorage<string>(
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
  const [storedAppearance, setAppearance] = useLocalStorage<WorkbenchAppearance>(
    APPEARANCE_STORAGE_KEY,
    typeof window === 'undefined'
      ? 'dark'
      : (() => {
          try {
            const raw = window.localStorage.getItem(APPEARANCE_STORAGE_KEY);
            if (!raw) return 'dark';
            const parsed = JSON.parse(raw) as unknown;
            return parsed === 'light' ? 'light' : 'dark';
          } catch {
            return 'dark';
          }
        })(),
  );

  const appearance = preview?.appearance ?? storedAppearance;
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
      appearance,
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
      appearance,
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
    setAppearance((current) => {
      const next: WorkbenchAppearance = current === 'light' ? 'dark' : 'light';
      applyWorkbenchAmbientToDocument(document, next);
      return next;
    });
  }, [setAppearance]);

  useLayoutEffect(() => {
    applyWorkbenchAmbientToDocument(document, appearance);
    applySurfaceTuningToDocument(
      {
        appearance,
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
    surfaceBrightness,
    surfaceContrast,
    surfaceSaturation,
    surfaceTint,
    spacing,
    fontSize,
    palette,
  ]);

  useLayoutEffect(() => {
    const root = document.documentElement;
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!initialized.current || reducedMotion?.matches || motion === 'reduced') {
      initialized.current = true;
      applyAccentPaletteToDocument(palette, root, surfaceSaturation);
      return;
    }

    // Interpolate shared tokens once per frame, including portal and SVG consumers.
    // A new click starts from the displayed colors and cancels the previous frame.
    const computed = getComputedStyle(root);
    const shades = Object.entries(palette.colors).map(([shade, target]) => ({
      shade,
      from: computed.getPropertyValue(`--accent-${shade}`).trim().split(/\s+/).map(Number),
      to: (surfaceSaturation === 100 ? target : adjustRgbSaturation(target, surfaceSaturation))
        .split(' ')
        .map(Number),
    }));
    const start = performance.now();
    let frame = 0;
    const finish = () => {
      cancelAnimationFrame(frame);
      applyAccentPaletteToDocument(palette, root, surfaceSaturation);
    };
    const tick = (now: number) => {
      const progress = Math.max(0, Math.min(1, (now - start) / 280));
      const eased = 1 - (1 - progress) ** 3;
      const colors = Object.fromEntries(
        shades.map(({ shade, from, to }) => [
          shade,
          to
            .map((channel, index) => Math.round(from[index] + (channel - from[index]) * eased))
            .join(' '),
        ]),
      ) as AccentPalette['colors'];
      applyAccentPaletteToDocument({ name: palette.name, hue: palette.hue, colors }, root, 100);
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    reducedMotion?.addEventListener('change', finish);
    return () => {
      cancelAnimationFrame(frame);
      reducedMotion?.removeEventListener('change', finish);
    };
  }, [palette, motion, surfaceSaturation]);

  return useMemo(
    () => ({
      preferences,
      savedPreferences,
      previewPreferences: setPreview,
      commitPreferences,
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
