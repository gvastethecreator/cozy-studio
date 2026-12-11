import { describe, expect, it } from 'vitest';
import { featherMask } from '../depth/masks';
import {
  assignLayers,
  compositeFill,
  plateHoleMask,
  suggestDepthThresholds,
} from './parallaxLayers';

describe('parallax layers', () => {
  it('cuts a small near subject into its own layer and fills only behind it', () => {
    const width = 20;
    const height = 10;
    // Far background at 0.1, a 4x4 near subject at 0.9.
    const depth = new Float32Array(width * height).fill(0.1);
    for (let y = 3; y < 7; y += 1) for (let x = 8; x < 12; x += 1) depth[y * width + x] = 0.9;

    const [cut] = suggestDepthThresholds(depth, 2);
    const labels = assignLayers(depth, [cut]);
    expect(labels.reduce((sum, label) => sum + label, 0)).toBe(16);

    const hole = plateHoleMask(labels, width, height, 0, 1);
    const source = new Uint8ClampedArray(width * height * 4).fill(10);
    const fill = new Uint8ClampedArray(width * height * 4).fill(200);
    const out = compositeFill(source, fill, featherMask(hole, width, height, 0));

    for (let pixel = 0; pixel < hole.length; pixel += 1) {
      expect(out[pixel * 4]).toBe(hole[pixel] ? 200 : 10);
    }
    // The hole grows one pixel around the subject so its soft edge is repainted too.
    expect(hole.reduce((sum, value) => sum + value, 0)).toBe(36);
  });
});
