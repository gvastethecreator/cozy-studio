/**
 * Pure color math for the report charts. sRGB in, no canvas: tests pass a pixel buffer.
 * OKLab after Björn Ottosson (2020).
 */

/** RGBA bytes, row by row, as `ImageData` gives them. */
export interface PixelBuffer {
  data: Uint8ClampedArray | Uint8Array;
  width: number;
  height: number;
}

/** 0–255 per channel. */
export interface Rgb {
  r: number;
  g: number;
  b: number;
}

export interface Oklab {
  L: number;
  a: number;
  b: number;
}

/** l 0–1, c ≥ 0, h in degrees 0–360. */
export interface Oklch {
  l: number;
  c: number;
  h: number;
}

const clampByte = (value: number) => Math.min(255, Math.max(0, Math.round(value)));

export function hexToRgb(hex: string): Rgb {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!match) throw new Error(`Not a #rrggbb color: ${hex}`);
  const value = Number.parseInt(match[1], 16);
  return { r: (value >> 16) & 255, g: (value >> 8) & 255, b: value & 255 };
}

export function rgbToHex({ r, g, b }: Rgb): string {
  return `#${[r, g, b].map((channel) => clampByte(channel).toString(16).padStart(2, '0')).join('')}`;
}

/** sRGB byte to linear light, 0–1. */
export function srgbToLinear(channel: number): number {
  const value = channel / 255;
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

export function rgbToOklab({ r, g, b }: Rgb): Oklab {
  const lr = srgbToLinear(r);
  const lg = srgbToLinear(g);
  const lb = srgbToLinear(b);
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  return {
    L: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    a: 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    b: 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  };
}

export function oklabToOklch({ L, a, b }: Oklab): Oklch {
  const c = Math.hypot(a, b);
  // Hue is meaningless for neutrals; report 0 instead of noise.
  const h = c < 1e-4 ? 0 : (Math.atan2(b, a) * 180) / Math.PI;
  return { l: L, c, h: h < 0 ? h + 360 : h };
}

export function rgbToOklch(rgb: Rgb): Oklch {
  return oklabToOklch(rgbToOklab(rgb));
}

/** CSS form, such as `oklch(0.628 0.258 29.2)`. */
export function formatOklch({ l, c, h }: Oklch): string {
  return `oklch(${l.toFixed(3)} ${c.toFixed(3)} ${h.toFixed(1)})`;
}

/** WCAG 2 relative luminance, 0–1. */
export function relativeLuminance({ r, g, b }: Rgb): number {
  return 0.2126 * srgbToLinear(r) + 0.7152 * srgbToLinear(g) + 0.0722 * srgbToLinear(b);
}

/** WCAG 2 contrast ratio, 1–21. */
export function contrastRatio(first: Rgb, second: Rgb): number {
  const [light, dark] = [relativeLuminance(first), relativeLuminance(second)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

/**
 * Warm–cool lean of one color, −1 (cool, toward blue 235°) to 1 (warm, toward orange 55°).
 * Weighted by chroma, so grays are 0.
 */
export function warmth(rgb: Rgb): number {
  const { c, h } = rgbToOklch(rgb);
  return Math.cos(((h - 55) * Math.PI) / 180) * Math.min(1, c / 0.15);
}

/** Area-weighted warmth of a palette, −1 to 1. */
export function paletteWarmth(palette: readonly { hex: string; area_pct: number }[]): number {
  const total = palette.reduce((sum, item) => sum + item.area_pct, 0);
  if (!total) return 0;
  return palette.reduce((sum, item) => sum + warmth(hexToRgb(item.hex)) * item.area_pct, 0) / total;
}

/** ΔE_OK: Euclidean distance in OKLab (0 = same color; about 0.02 is a just-visible difference). */
export function deltaEOk(first: Rgb, second: Rgb): number {
  const x = rgbToOklab(first);
  const y = rgbToOklab(second);
  return Math.hypot(x.L - y.L, x.a - y.a, x.b - y.b);
}
