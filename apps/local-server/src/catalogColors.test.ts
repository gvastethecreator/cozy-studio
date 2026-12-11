import { describe, expect, it } from 'vitest';

import { catalogColorBit } from '../../../packages/shared/src/catalogColors';
import { nameOklabColor, readImageColors, rgbToOklab } from './catalogColors';

function pixels(...parts: Array<[rgb: [number, number, number], count: number]>) {
  const bytes: number[] = [];
  for (const [rgb, count] of parts)
    for (let index = 0; index < count; index += 1) bytes.push(...rgb);
  return new Uint8Array(bytes);
}

describe('catalog colors', () => {
  it('names common colors the way people do', () => {
    const named = (hex: string) =>
      nameOklabColor(
        rgbToOklab(
          Number.parseInt(hex.slice(1, 3), 16),
          Number.parseInt(hex.slice(3, 5), 16),
          Number.parseInt(hex.slice(5, 7), 16),
        ),
      );
    expect(
      Object.fromEntries(
        [
          '#ff0000',
          '#800000',
          '#ff8c00',
          '#8b4513',
          '#ffd700',
          '#228b22',
          '#00ced1',
          '#1e40ff',
          '#87ceeb',
          '#8a2be2',
          '#ff69b4',
          '#ffffff',
          '#808080',
          '#0a0a0a',
        ].map((hex) => [hex, named(hex)]),
      ),
    ).toEqual({
      '#ff0000': 'red',
      '#800000': 'red',
      '#ff8c00': 'orange',
      '#8b4513': 'brown',
      '#ffd700': 'yellow',
      '#228b22': 'green',
      '#00ced1': 'teal',
      '#1e40ff': 'blue',
      '#87ceeb': 'blue',
      '#8a2be2': 'purple',
      '#ff69b4': 'pink',
      '#ffffff': 'white',
      '#808080': 'gray',
      '#0a0a0a': 'black',
    });
  });

  it('keeps a small accent and sorts by the subject, not the background', () => {
    // A red car (12 %) on a night-blue sky with a white moon.
    const colors = readImageColors(
      pixels([[12, 18, 60], 3200], [[208, 24, 24], 480], [[245, 245, 245], 320]),
    );
    expect(colors.palette.map((color) => color.name)).toEqual(['blue', 'red', 'white']);
    expect(colors.palette[1]).toMatchObject({ hex: '#d01818', share: 0.12 });
    expect(colors.colorMask).toBe(
      catalogColorBit('blue') | catalogColorBit('red') | catalogColorBit('white'),
    );
    // A product shot: mostly white, an orange object large enough to sort the image.
    const product = readImageColors(pixels([[250, 250, 250], 700], [[240, 140, 46], 300]));
    expect(Math.floor(product.colorSort / 1000)).toBe(1); // orange, not white
  });
});
