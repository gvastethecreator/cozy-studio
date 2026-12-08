/**
 * A theme a person can hand on: the link that replays it and the text that Copy theme prints. Both
 * carry the same thing, the theme's difference from the factory default, so the site can read
 * either back. Pure functions: no React, no storage.
 */
import { defaultTheme, resolveThemeConfig, type ThemeConfig } from './theme-config';
import { normalizeThemeColor } from './theme-data';

/** The query parameter of a theme link. */
export const THEME_LINK_PARAM = 'theme';
/** The marker of the config line inside the Copy theme block. */
export const THEME_CONFIG_MARKER = 'customui-theme-config';

type ThemeKey = keyof ThemeConfig;

/**
 * Two field values mean the same: equal, or two spellings of one colour (the live theme stores a
 * colour in its normalized `oklch()` form, the factory default as written).
 */
function sameValue(a: unknown, b: unknown) {
  if (a === b) return true;
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  return normalizeThemeColor(a, '\u0000a') === normalizeThemeColor(b, '\u0000b');
}

/** The fields of a theme that differ from the factory default, in the default's key order. */
export function themeDiff(theme: ThemeConfig): Partial<ThemeConfig> {
  const diff: Record<string, unknown> = {};
  for (const key of Object.keys(defaultTheme) as ThemeKey[]) {
    if (!sameValue(theme[key], defaultTheme[key])) diff[key] = theme[key];
  }
  return diff as Partial<ThemeConfig>;
}

/**
 * Text that a theme value never needs and that a custom property would carry into the page: a
 * resource URL (a shared link must not make a browser fetch anything), or the end of a declaration.
 */
const UNSAFE_VALUE = /url\(|image-set\(|@import|[;{}<>\\]/i;

/**
 * Keeps only known fields whose type matches the factory default's, and string values with no URL
 * or CSS punctuation, so a pasted text or a shared link can set a theme and nothing else.
 */
export function sanitizeThemeDiff(value: unknown): Partial<ThemeConfig> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const diff: Record<string, unknown> = {};
  for (const [key, field] of Object.entries(value)) {
    if (!(key in defaultTheme)) continue;
    const expected = typeof defaultTheme[key as ThemeKey];
    if (typeof field !== expected) continue;
    if (expected === 'number' && !Number.isFinite(field)) continue;
    if (
      expected === 'string' &&
      ((field as string).length > 200 || UNSAFE_VALUE.test(field as string))
    )
      continue;
    diff[key] = field;
  }
  return diff as Partial<ThemeConfig>;
}

/** The whole theme a diff stands for: the factory default with the diff on top, each field in range. */
export function themeFromDiff(diff: Partial<ThemeConfig>): ThemeConfig {
  return resolveThemeConfig({ ...defaultTheme, ...diff });
}

const toBase64Url = (text: string) => {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

const fromBase64Url = (value: string) => {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
  const binary = atob(padded);
  return new TextDecoder().decode(Uint8Array.from(binary, (char) => char.charCodeAt(0)));
};

/** The value of the `theme` parameter: the diff as base64url JSON. */
export function encodeThemeParam(theme: ThemeConfig) {
  return toBase64Url(JSON.stringify(themeDiff(theme)));
}

/** The diff a `theme` parameter carries, or null when it is not a theme. */
export function decodeThemeParam(value: string | null | undefined): Partial<ThemeConfig> | null {
  if (!value) return null;
  try {
    return sanitizeThemeDiff(JSON.parse(fromBase64Url(value)));
  } catch {
    return null;
  }
}

/** A link to `href` (the page the person is on) that replays the theme in a fresh browser. */
export function themeLink(theme: ThemeConfig, href: string) {
  const url = new URL(href);
  url.searchParams.set(THEME_LINK_PARAM, encodeThemeParam(theme));
  return url.toString();
}

/** The config line of the Copy theme block. `*\/` is escaped so the comment cannot end early. */
export function themeConfigComment(theme: ThemeConfig) {
  const json = JSON.stringify(themeDiff(theme)).replace(/\*\//g, '*\\/');
  return `/* ${THEME_CONFIG_MARKER} ${json} */`;
}

/**
 * Reads a theme back from pasted text: a theme link, a Copy theme block (its config line), or the
 * bare JSON of a theme. Returns the diff over the factory default, or null when the text holds none.
 */
export function parseSharedTheme(text: string): Partial<ThemeConfig> | null {
  const trimmed = text.trim();
  if (!trimmed) return null;

  const marker = trimmed.indexOf(THEME_CONFIG_MARKER);
  if (marker >= 0) {
    const start = trimmed.indexOf('{', marker);
    const end = trimmed.indexOf('*/', marker);
    if (start >= 0 && end > start) {
      try {
        return sanitizeThemeDiff(JSON.parse(trimmed.slice(start, end).trim()));
      } catch {
        return null;
      }
    }
    return null;
  }

  const link = trimmed.match(/[?&]theme=([A-Za-z0-9_-]+)/);
  if (link) return decodeThemeParam(link[1]);

  if (trimmed.startsWith('{')) {
    try {
      return sanitizeThemeDiff(JSON.parse(trimmed));
    } catch {
      return null;
    }
  }
  return null;
}
