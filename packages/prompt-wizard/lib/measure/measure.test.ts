import { describe, expect, it } from 'vitest';
import { contrastRatio, deltaEOk, formatOklch, hexToRgb, rgbToOklch } from './color';
import { histogramBands, measurePixels } from './pixels';

/** 8×4 image in four blocks: red 16 px, black 8, gray 4, white 4. */
function fourBlocks() {
  const width = 8;
  const height = 4;
  const data = new Uint8ClampedArray(width * height * 4);
  const colorAt = (x: number, y: number) =>
    x < 4 ? [255, 0, 0] : x < 6 ? [0, 0, 0] : y < 2 ? [128, 128, 128] : [255, 255, 255];
  for (let y = 0; y < height; y += 1)
    for (let x = 0; x < width; x += 1) data.set([...colorAt(x, y), 255], (y * width + x) * 4);
  return { data, width, height };
}

describe('browser image measure', () => {
  it('measures area, histogram bands and color math on a known buffer', () => {
    const measured = measurePixels(fourBlocks());
    expect(measured).toMatchObject({ w: 8, h: 4 });
    expect(
      Object.fromEntries(measured.palette.map(({ hex, area_pct }) => [hex, area_pct])),
    ).toEqual({
      '#ff0000': 50,
      '#000000': 25,
      '#808080': 12.5,
      '#ffffff': 12.5,
    });
    expect(measured.histogram).toHaveLength(32);
    expect(histogramBands(measured.histogram)).toEqual({
      shadows: 0.75,
      midtones: 0.125,
      highlights: 0.125,
    });

    expect(formatOklch(rgbToOklch(hexToRgb('#ff0000')))).toBe('oklch(0.628 0.258 29.2)');
    expect(contrastRatio(hexToRgb('#000000'), hexToRgb('#ffffff'))).toBeCloseTo(21, 10);
    expect(deltaEOk(hexToRgb('#808080'), hexToRgb('#808080'))).toBe(0);
  });
});
