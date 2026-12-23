/** Small OKLab/OKLCH helpers for theme tokens and WCAG contrast checks. No DOM access. */

export type Oklab = { l: number; a: number; b: number };

export function oklch(l: number, c: number, h: number): Oklab {
  const radians = (h * Math.PI) / 180;
  return { l, a: c * Math.cos(radians), b: c * Math.sin(radians) };
}

export function toOklchString(color: Oklab, alpha?: number): string {
  const c = Math.hypot(color.a, color.b);
  const h = c < 1e-5 ? 0 : ((Math.atan2(color.b, color.a) * 180) / Math.PI + 360) % 360;
  const body = `${color.l.toFixed(4)} ${c.toFixed(4)} ${h.toFixed(1)}`;
  return alpha === undefined ? `oklch(${body})` : `oklch(${body} / ${alpha})`;
}

export function addOklab(first: Oklab, second: Oklab): Oklab {
  return { l: first.l, a: first.a + second.a, b: first.b + second.b };
}

/** The same result as CSS `color-mix(in oklab, first p%, second)`. */
export function mixOklab(first: Oklab, second: Oklab, firstWeight: number): Oklab {
  const w = Math.min(1, Math.max(0, firstWeight));
  return {
    l: first.l * w + second.l * (1 - w),
    a: first.a * w + second.a * (1 - w),
    b: first.b * w + second.b * (1 - w),
  };
}

/** How far apart two colors look, hue and chroma included. */
export function oklabDistance(first: Oklab, second: Oklab): number {
  return Math.hypot(first.l - second.l, first.a - second.a, first.b - second.b);
}

const toLinear = (channel: number) =>
  channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;

/** `"r g b"` (0-255) as used by the accent palettes. */
export function rgbTripletToOklab(rgb: string): Oklab {
  const [r, g, b] = rgb
    .trim()
    .split(/\s+/)
    .map((part) => toLinear((Number.parseInt(part, 10) || 0) / 255));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return {
    l: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    a: 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    b: 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  };
}

/** WCAG relative luminance of an OKLab color, clipped to the sRGB gamut. */
export function relativeLuminance(color: Oklab): number {
  const l = (color.l + 0.3963377774 * color.a + 0.2158037573 * color.b) ** 3;
  const m = (color.l - 0.1055613458 * color.a - 0.0638541728 * color.b) ** 3;
  const s = (color.l - 0.0894841775 * color.a - 1.291485548 * color.b) ** 3;
  const clip = (value: number) => Math.min(1, Math.max(0, value));
  const r = clip(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s);
  const g = clip(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s);
  const b = clip(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(first: Oklab, second: Oklab): number {
  const a = relativeLuminance(first);
  const b = relativeLuminance(second);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}
