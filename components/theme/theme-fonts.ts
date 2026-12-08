import { FONT_PRESETS, type ThemeFontLabel } from './theme-data';

/**
 * The Fontsource package of each web face a theme can name. Inter Tight and JetBrains Mono are
 * bundled (`src/index.css`, and the `custom-ui-theme` registry item); System UI and Courier New are
 * system faces. A consumer installs the package a theme names; Copy theme lists it.
 */
export const THEME_FONT_PACKAGES = {
  Geist: '@fontsource-variable/geist',
  Inter: '@fontsource-variable/inter',
  'IBM Plex Sans': '@fontsource-variable/ibm-plex-sans',
  Archivo: '@fontsource-variable/archivo',
  'Playfair Display': '@fontsource-variable/playfair-display',
  'DM Serif Display': '@fontsource/dm-serif-display',
  'Space Grotesk': '@fontsource-variable/space-grotesk',
  Syne: '@fontsource-variable/syne',
  'Bebas Neue': '@fontsource/bebas-neue',
  'Press Start 2P': '@fontsource/press-start-2p',
} as const satisfies Partial<Record<ThemeFontLabel, string>>;

type LoadableFont = keyof typeof THEME_FONT_PACKAGES;

/** Each loader adds the face's `@font-face` rules; the browser fetches a file only when text uses it. */
const FONT_LOADERS: Record<LoadableFont, () => Promise<unknown>> = {
  Geist: () => import('@fontsource-variable/geist'),
  Inter: () => import('@fontsource-variable/inter'),
  'IBM Plex Sans': () => import('@fontsource-variable/ibm-plex-sans'),
  Archivo: () => import('@fontsource-variable/archivo'),
  'Playfair Display': () => import('@fontsource-variable/playfair-display'),
  'DM Serif Display': () => import('@fontsource/dm-serif-display'),
  'Space Grotesk': () => import('@fontsource-variable/space-grotesk'),
  Syne: () => import('@fontsource-variable/syne'),
  'Bebas Neue': () => import('@fontsource/bebas-neue'),
  'Press Start 2P': () => import('@fontsource/press-start-2p'),
};

/** The family name each face registers, the first entry of its stack (`"Geist Variable"`). */
const FAMILY_NAMES = Object.fromEntries(
  FONT_PRESETS.flatMap(({ label, value }) =>
    label in THEME_FONT_PACKAGES ? [[label, value.split(',')[0]!.trim()]] : [],
  ),
) as Record<LoadableFont, string>;

function getLoadableFont(fontFamily: string): LoadableFont | undefined {
  return (Object.keys(FAMILY_NAMES) as LoadableFont[]).find((label) =>
    fontFamily.includes(FAMILY_NAMES[label]),
  );
}

/** The package a font stack needs beyond the bundled faces, if any. */
export function getThemeFontPackage(fontFamily: string): string | undefined {
  const label = getLoadableFont(fontFamily);
  return label ? THEME_FONT_PACKAGES[label] : undefined;
}

const requested = new Set<LoadableFont>();

/**
 * Loads only the face a theme names. System and custom stacks keep their own fallback chain and
 * load nothing; each face loads once.
 */
export function loadThemeFontStylesheet(fontFamily: string) {
  const label = getLoadableFont(fontFamily);
  if (!label || requested.has(label)) {
    return;
  }

  requested.add(label);
  FONT_LOADERS[label]().catch(() => requested.delete(label));
}
