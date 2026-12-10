import type { CSSProperties } from 'react';

const toLinear = (channel: number) =>
  channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;

/** Black or white, whichever contrasts more with the surface. The winner is always at least 4.5:1. */
export function tagInk(color: string): '#000000' | '#ffffff' {
  const [r, g, b] = [1, 3, 5].map((start) =>
    toLinear(Number.parseInt(color.slice(start, start + 2), 16) / 255),
  );
  // 0.179 is the luminance where black and white contrast equally.
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? '#000000' : '#ffffff';
}

/** Spread on a tag chip to paint it with the tag's color. A tag with no color stays neutral. */
export function tagChipProps(color: string | null | undefined) {
  if (!color) return {};
  const ink = tagInk(color);
  return {
    'data-tag-color': color,
    style: {
      '--tag-surface': color,
      '--tag-ink': ink,
      // Hover moves the surface away from the ink, so contrast never drops.
      '--tag-hover': ink === '#000000' ? '#ffffff' : '#000000',
    } as CSSProperties,
  };
}
