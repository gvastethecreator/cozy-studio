export type MotionPreference = 'system' | 'reduced';
export const MOTION_CHANGE_EVENT = 'studio-motion-change';
export function prefersReducedMotion() {
  return (
    typeof document !== 'undefined' &&
    (document.documentElement.dataset.motion === 'reduced' ||
      Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches))
  );
}

/** GSAP curve for the CSS `--ease-ui` token, cubic-bezier(0.16, 1, 0.3, 1). */
export const MOTION_EASE = 'power2.out';
/** Reduced motion keeps only a short opacity fade with this curve. */
export const REDUCED_MOTION_EASE = 'power1.out';

const MOTION_DURATION_FALLBACK_MS = { '--dur-fast': 150, '--dur-base': 200 } as const;

/** Read a CSS duration token from `styles/studio-foundation.css`, in seconds. */
export function motionDuration(token: keyof typeof MOTION_DURATION_FALLBACK_MS) {
  const fallback = MOTION_DURATION_FALLBACK_MS[token];
  if (typeof document === 'undefined') return fallback / 1000;
  // A production CSS build can shorten 200ms to .2s.
  const duration = getComputedStyle(document.documentElement).getPropertyValue(token).trim();
  const match = /^(\d*\.?\d+)(ms|s)$/i.exec(duration);
  if (!match) return fallback / 1000;
  const value = Number(match[1]);
  if (!Number.isFinite(value) || value <= 0) return fallback / 1000;
  return match[2].toLowerCase() === 'ms' ? value / 1000 : value;
}
