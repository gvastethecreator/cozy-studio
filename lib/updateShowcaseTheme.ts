import { useEffect, useState, useSyncExternalStore } from 'react';
import {
  isPlainShowcaseColor,
  SHOWCASE_THEME_NAMES,
  type ShowcaseThemeName,
} from '../packages/shared/src/updateShowcaseSvg';
import manropeInline from '../third-party/manrope/manrope-latin-wght-normal.woff2?inline';
import { MOTION_CHANGE_EVENT, prefersReducedMotion } from './motionPreference';

export type ShowcaseTheme = Record<ShowcaseThemeName, string>;

/** The app token that gives each name a scene may use. A scene never sees the app's own variables. */
const THEME_SOURCES: Record<ShowcaseThemeName, string> = {
  ink: '--wb-ink',
  muted: '--wb-muted',
  accent: '--wb-accent-fill',
  on: '--wb-on-fill',
  'accent-ink': '--wb-accent-ink',
  tint: '--wb-segment-selected',
  pop: '--wb-popover',
  well: '--wb-well',
  line: '--border',
};

/** Studio's own font, as the base64 WOFF2 that `showcaseImageUrl` expects. Latin only. */
export const SHOWCASE_FONT: string | null = manropeInline.startsWith('data:font/woff2;base64,')
  ? manropeInline.slice('data:font/woff2;base64,'.length)
  : null;

let canvasContext: CanvasRenderingContext2D | null | undefined;

/** The browser's own answer for a color, as sRGB that the scene reader accepts. */
function toPlainColor(computed: string) {
  if (isPlainShowcaseColor(computed) && /^(?:#|rgb)/.test(computed)) return computed;
  if (canvasContext === undefined) {
    try {
      canvasContext =
        document.createElement('canvas').getContext('2d', { willReadFrequently: true }) ?? null;
    } catch {
      canvasContext = null;
    }
    if (canvasContext) {
      canvasContext.canvas.width = 1;
      canvasContext.canvas.height = 1;
    }
  }
  if (canvasContext) {
    canvasContext.clearRect(0, 0, 1, 1);
    canvasContext.fillStyle = '#000';
    canvasContext.fillStyle = computed;
    canvasContext.fillRect(0, 0, 1, 1);
    const [r = 0, g = 0, b = 0, a = 255] = canvasContext.getImageData(0, 0, 1, 1).data;
    const color =
      a === 255 ? `rgb(${r} ${g} ${b})` : `rgb(${r} ${g} ${b} / ${+(a / 255).toFixed(3)})`;
    if (isPlainShowcaseColor(color)) return color;
  }
  return isPlainShowcaseColor(computed) ? computed : null;
}

/**
 * Resolves each theme name to a plain color from the live theme: no `var()` and no relative
 * `oklch(from ...)`, which a scene shown as an image cannot resolve. Returns null when a color
 * cannot be resolved, so the caller shows no scene instead of a wrong one.
 */
export function readShowcaseTheme(): ShowcaseTheme | null {
  if (typeof document === 'undefined') return null;
  const probe = document.createElement('span');
  probe.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none';
  document.body.append(probe);
  try {
    const theme = {} as ShowcaseTheme;
    for (const name of SHOWCASE_THEME_NAMES) {
      probe.style.color = '';
      probe.style.color = `var(${THEME_SOURCES[name]})`;
      const color = toPlainColor(getComputedStyle(probe).color);
      if (!color) return null;
      theme[name] = color;
    }
    return theme;
  } finally {
    probe.remove();
  }
}

const sameTheme = (a: ShowcaseTheme | null, b: ShowcaseTheme | null) =>
  a === b || (!!a && !!b && SHOWCASE_THEME_NAMES.every((name) => a[name] === b[name]));

/** The live theme colors for scenes. Follows light and dark, the accent and the surface settings. */
export function useShowcaseTheme(): ShowcaseTheme | null {
  const [theme, setTheme] = useState(readShowcaseTheme);
  useEffect(() => {
    let frame = 0;
    const refresh = () => {
      cancelAnimationFrame(frame);
      // Tokens settle one frame after the attribute that changes them.
      frame = requestAnimationFrame(() => {
        const next = readShowcaseTheme();
        setTheme((current) => (sameTheme(current, next) ? current : next));
      });
    };
    refresh();
    const observer = new MutationObserver(refresh);
    for (const target of [document.documentElement, document.body]) {
      observer.observe(target, { attributes: true });
    }
    const scheme = window.matchMedia?.('(prefers-color-scheme: dark)');
    scheme?.addEventListener('change', refresh);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      scheme?.removeEventListener('change', refresh);
    };
  }, []);
  return theme;
}

function subscribeMotion(onChange: () => void) {
  const query = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  query?.addEventListener('change', onChange);
  window.addEventListener(MOTION_CHANGE_EVENT, onChange);
  return () => {
    query?.removeEventListener('change', onChange);
    window.removeEventListener(MOTION_CHANGE_EVENT, onChange);
  };
}

/** True when the system or the app's own motion setting asks for less motion. */
export function useMotionReduced() {
  return useSyncExternalStore(subscribeMotion, prefersReducedMotion, () => false);
}
