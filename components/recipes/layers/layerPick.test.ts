import { describe, expect, it } from 'vitest';
import { buildLayerElementPrompt, countLayerCalls } from '../../../packages/shared/src/layers';
import { maskDepth, pickDepthRegion, stackLayers } from './layerPick';

describe('layers pick and stack', () => {
  it('picks the clicked element by depth and stacks a transparent element over the background', () => {
    const width = 12;
    const height = 8;
    // Far wall at 0.1 and a near box at 0.85 in columns 6-9, rows 2-5.
    const depth = new Float32Array(width * height).fill(0.1);
    for (let y = 2; y < 6; y += 1) for (let x = 6; x < 10; x += 1) depth[y * width + x] = 0.85;

    const box = pickDepthRegion(depth, width, height, 7, 3);
    expect(box.reduce((sum, value) => sum + value, 0)).toBe(16);
    const wall = pickDepthRegion(depth, width, height, 0, 0);
    expect(maskDepth(box, depth)).toBeGreaterThan(maskDepth(wall, depth));

    const length = width * height;
    const background = new Uint8ClampedArray(length * 4);
    for (let pixel = 0; pixel < length; pixel += 1) background.set([40, 40, 40, 255], pixel * 4);
    const element = new Uint8ClampedArray(length * 4);
    for (let pixel = 0; pixel < length; pixel += 1) {
      if (!box[pixel]) continue;
      element.set([200, 100, 0, 255], pixel * 4);
    }
    const out = stackLayers(
      [
        { data: background, visible: true },
        { data: element, visible: true },
      ],
      length,
    );
    expect(Array.from(out.slice(0, 4))).toEqual([40, 40, 40, 255]);
    const inside = (3 * width + 7) * 4;
    expect(Array.from(out.slice(inside, inside + 4))).toEqual([200, 100, 0, 255]);

    // The button's count: one background plus one call per element.
    expect(countLayerCalls(2)).toBe(3);
    expect(
      buildLayerElementPrompt({ element: '  the  red box ', inFront: ['the lamp'] }),
    ).toContain('Redraw only the red box');
  });
});
