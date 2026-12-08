import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTheme as useNextTheme } from 'next-themes';
import {
  DEFAULT_MOTION_CONFIG,
  createMotion,
  resolveMotionConfig,
  type MotionOverride,
  type MotionPresetName,
} from '@/lib/animation/motion';
import type { ThemePreset } from './theme-presets';
import { loadThemeFontStylesheet } from './theme-fonts';
import {
  defaultTheme,
  normalizeThemeColors,
  resolveThemeConfig,
  type ThemeConfig,
} from './theme-config';
import { THEME_LINK_PARAM, decodeThemeParam, themeFromDiff } from './theme-share';
import { clamp } from './theme-data';
import type { ThemeAppearance } from './theme-palette';

export type { ThemePreset } from './theme-presets';
export type {
  ThemeCardHeaderStyle,
  ThemeConfig,
  ThemeContrast,
  ThemeDensity,
  ThemeFigures,
  ThemeMaterial,
  ThemeStateLight,
} from './theme-config';
export { DENSITY_SCALE, defaultTheme, resolveThemeConfig } from './theme-config';
export { THEME_PRESETS } from './theme-presets';

const STORAGE_KEY = 'custom-ui-theme';
const STORAGE_PERSIST_DELAY = 180;

let themeTokensModule: Promise<typeof import('./theme-tokens')> | undefined;

/**
 * The token builder (`theme-tokens.ts`), loaded once, on first need: the factory look is the
 * stylesheet itself, so a visit in it never loads the builder; a stored look, a theme link or a
 * change in the panel does.
 */
export function loadThemeTokens() {
  return (themeTokensModule ??= import('./theme-tokens'));
}

/** The theme's motion as the override `AnimationProvider` and Copy theme take. */
export function themeMotion(config: ThemeConfig): MotionOverride & { preset: MotionPresetName } {
  return {
    preset: config.motionPreset,
    tempo: config.motionTempo,
    press: { depth: config.interactionPressLift, scale: config.interactionPressScale },
    hover: { lift: config.interactionHoverLift, scale: config.interactionHoverScale },
  };
}

/** The CSS custom properties of the theme's motion, as `useTheme` writes them. */
export function themeMotionCssVars(config: ThemeConfig) {
  const motion = createMotion(resolveMotionConfig(DEFAULT_MOTION_CONFIG, themeMotion(config)));
  return {
    ...motion.cssVars,
    '--theme-transition-duration': `${clamp(motion.config.duration, 120, 220)}ms`,
    '--theme-transition-easing': motion.easeCss,
  } as Record<string, string>;
}

type InitialThemeState = {
  theme: ThemeConfig;
  usesStaticDefaults: boolean;
  /** The theme came from a theme link (`?theme=`): store it, then take the parameter off the URL. */
  fromLink?: boolean;
};

const getInitialThemeState = (): InitialThemeState => {
  if (typeof window === 'undefined') {
    return { theme: defaultTheme, usesStaticDefaults: true };
  }

  // A theme link replays the whole theme, appearance included, over whatever this browser stored.
  const linked = decodeThemeParam(
    new URLSearchParams(window.location.search).get(THEME_LINK_PARAM),
  );
  if (linked) {
    return { theme: themeFromDiff(linked), usesStaticDefaults: false, fromLink: true };
  }

  let stored: string | null = null;

  try {
    stored = window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return { theme: defaultTheme, usesStaticDefaults: true };
  }

  if (!stored) {
    return { theme: defaultTheme, usesStaticDefaults: true };
  }

  try {
    return {
      theme: resolveThemeConfig(JSON.parse(stored) as Partial<ThemeConfig>),
      usesStaticDefaults: false,
    };
  } catch {
    return { theme: defaultTheme, usesStaticDefaults: true };
  }
};

export const resolveAppearance = (appearance: ThemeConfig['appearance']): ThemeAppearance => {
  if (appearance !== 'system') {
    return appearance;
  }

  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return 'dark';
  }

  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
};

/** The keys a preset leaves to the visitor: the appearance and the icon set are not part of a look. */
const PRESET_KEPT_KEYS = ['appearance', 'iconLibrary'] as const;

/** A preset applied over the factory default, keeping the visitor's appearance and icon set. */
export function resolvePresetTheme(current: ThemeConfig, preset: ThemePreset): ThemeConfig {
  return resolveThemeConfig({
    ...preset.config,
    appearance: current.appearance,
    iconLibrary: current.iconLibrary,
  });
}

/**
 * Whether the theme is exactly a preset: every value of the resolved preset matches. Both sides
 * go through `normalizeThemeColors`, so a theme stored by `updateTheme` (the frame's copy) still
 * matches the preset it came from.
 */
export function isThemePresetActive(theme: ThemeConfig, preset: ThemePreset) {
  const resolvedTheme = normalizeThemeColors(resolveThemeConfig(theme));
  const resolvedPreset = normalizeThemeColors(resolvePresetTheme(resolvedTheme, preset));
  return (Object.keys(resolvedPreset) as (keyof ThemeConfig)[]).every(
    (key) =>
      (PRESET_KEPT_KEYS as readonly string[]).includes(key) ||
      resolvedTheme[key] === resolvedPreset[key],
  );
}

/**
 * The live theme, stored, with its tokens on `<html>`: `applied` puts another theme there (the site
 * theme while the live one previews in the stage only). `holdRoot` leaves `<html>` as it is until
 * the caller knows which theme belongs there (the page frame, until the shell names the site
 * theme): applied early, the live theme painted the whole frame for a moment.
 */
export function useTheme({
  applied,
  holdRoot = false,
}: { applied?: ThemeConfig; holdRoot?: boolean } = {}) {
  const { setTheme: setProviderAppearance } = useNextTheme();
  const [initialThemeState] = useState(getInitialThemeState);
  const [theme, setTheme] = useState<ThemeConfig>(initialThemeState.theme);
  const animationFrameRef = useRef<number | null>(null);
  const persistTimeoutRef = useRef<number | null>(null);
  const appliedPropertiesRef = useRef(new Map<string, string>());
  const appliedAppearanceRef = useRef<ThemeAppearance | null>(null);
  const appliedThemeRef = useRef<ThemeConfig | null>(
    initialThemeState.usesStaticDefaults ? initialThemeState.theme : null,
  );
  /** The theme the root should show next: the builder may still be loading when it changes. */
  const pendingThemeRef = useRef<ThemeConfig | null>(null);
  // A linked theme is not stored yet, so the first effect stores it.
  const persistedThemeRef = useRef<ThemeConfig | null>(
    initialThemeState.fromLink ? null : initialThemeState.theme,
  );

  useEffect(() => {
    if (!initialThemeState.fromLink || typeof window === 'undefined') return;
    // The stored theme now carries the look, so a reload keeps later changes.
    const url = new URL(window.location.href);
    url.searchParams.delete(THEME_LINK_PARAM);
    window.history.replaceState(window.history.state, '', url);
  }, [initialThemeState.fromLink]);

  const applyTheme = useCallback((config: ThemeConfig) => {
    if (typeof document === 'undefined') {
      return;
    }

    pendingThemeRef.current = config;
    void loadThemeTokens().then(({ buildThemeTokens }) => {
      // A later theme, or the hook's unmount, replaced this one while the builder loaded.
      if (pendingThemeRef.current !== config) return;

      if (animationFrameRef.current !== null) {
        window.cancelAnimationFrame(animationFrameRef.current);
      }

      animationFrameRef.current = window.requestAnimationFrame(() => {
        const root = document.documentElement;
        const {
          properties: nextProperties,
          dataset,
          appearance: resolvedAppearance,
        } = buildThemeTokens(config);

        for (const [property, nextValue] of Object.entries(nextProperties)) {
          if (appliedPropertiesRef.current.get(property) === nextValue) {
            continue;
          }

          root.style.setProperty(property, nextValue);
          appliedPropertiesRef.current.set(property, nextValue);
        }
        // Material writes only what differs from the stylesheet; drop what the new theme no longer sets.
        for (const property of appliedPropertiesRef.current.keys()) {
          if (property in nextProperties) continue;
          root.style.removeProperty(property);
          appliedPropertiesRef.current.delete(property);
        }

        for (const [key, value] of Object.entries(dataset)) {
          if (root.dataset[key] !== value) root.dataset[key] = value;
        }

        if (appliedAppearanceRef.current !== resolvedAppearance) {
          root.classList.toggle('dark', resolvedAppearance === 'dark');
          root.dataset.themeAppearance = resolvedAppearance;
          root.style.colorScheme = resolvedAppearance;
          appliedAppearanceRef.current = resolvedAppearance;
        }

        animationFrameRef.current = null;
        appliedThemeRef.current = config;
      });
    });
  }, []);

  const appearance = theme.appearance;
  const appliedWithAppearance = useMemo(
    () => (applied && applied.appearance !== appearance ? { ...applied, appearance } : applied),
    [applied, appearance],
  );
  const rootTheme = appliedWithAppearance ?? theme;

  useEffect(() => {
    if (!holdRoot && appliedThemeRef.current !== rootTheme) {
      applyTheme(rootTheme);
    }

    if (typeof window === 'undefined' || persistedThemeRef.current === theme) {
      return;
    }

    if (persistTimeoutRef.current !== null) {
      window.clearTimeout(persistTimeoutRef.current);
    }

    persistTimeoutRef.current = window.setTimeout(() => {
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(theme));
      } catch {
        // Ignore storage failures (private mode, disabled storage, quota issues).
      }
      persistedThemeRef.current = theme;
    }, STORAGE_PERSIST_DELAY);
  }, [applyTheme, holdRoot, rootTheme, theme]);

  useEffect(() => {
    loadThemeFontStylesheet(rootTheme.fontFamily);
    if (rootTheme.headingFontFamily) loadThemeFontStylesheet(rootTheme.headingFontFamily);
  }, [rootTheme.fontFamily, rootTheme.headingFontFamily]);

  useEffect(() => {
    setProviderAppearance(rootTheme.appearance);
  }, [setProviderAppearance, rootTheme.appearance]);

  useEffect(() => {
    if (typeof window === 'undefined') {
      return;
    }

    if (rootTheme.appearance !== 'system') {
      return;
    }

    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    const handleChange = () => applyTheme(rootTheme);

    mediaQuery.addEventListener('change', handleChange);
    return () => mediaQuery.removeEventListener('change', handleChange);
  }, [applyTheme, rootTheme]);

  useEffect(() => {
    return () => {
      pendingThemeRef.current = null;
      if (animationFrameRef.current !== null) {
        window.cancelAnimationFrame(animationFrameRef.current);
      }

      if (persistTimeoutRef.current !== null) {
        window.clearTimeout(persistTimeoutRef.current);
      }
    };
  }, []);

  const updateTheme = useCallback((updates: Partial<ThemeConfig>) => {
    const normalizedUpdates = normalizeThemeColors(updates);
    setTheme((prev) =>
      Object.entries(normalizedUpdates).every(
        ([key, value]) => prev[key as keyof ThemeConfig] === value,
      )
        ? prev
        : { ...prev, ...normalizedUpdates },
    );
  }, []);

  const applyPreset = useCallback((preset: ThemePreset) => {
    setTheme((previousTheme) => resolvePresetTheme(previousTheme, preset));
  }, []);

  // Reset keeps the appearance: it restores the look, it does not switch light and dark.
  const resetTheme = useCallback(
    () =>
      setTheme((previousTheme) =>
        previousTheme.appearance === defaultTheme.appearance
          ? defaultTheme
          : { ...defaultTheme, appearance: previousTheme.appearance },
      ),
    [],
  );

  return { theme, updateTheme, applyPreset, resetTheme };
}
