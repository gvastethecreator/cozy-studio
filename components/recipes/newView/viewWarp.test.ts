import { describe, expect, it } from 'vitest';
import { buildNewViewPrompt, countNewViewCalls } from '../../../packages/shared/src/newView';
import { VIEW_GAP_GRAY, warpView } from './viewWarp';

describe('new view warp', () => {
  it('keeps the subject in place, opens gaps beside it and words the move for the model', () => {
    const width = 40;
    const height = 30;
    // A near red box on a far green wall.
    const depth = new Float32Array(width * height);
    const rgba = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y += 1)
      for (let x = 0; x < width; x += 1) {
        const index = y * width + x;
        const box = x >= 15 && x < 25 && y >= 10 && y < 20;
        depth[index] = box ? 1 : 0;
        rgba.set(box ? [220, 30, 30, 255] : [30, 160, 60, 255], index * 4);
      }
    const base = { rgba, width, height, depth, framing: 'same' as const };

    // No move: the same picture.
    expect(warpView({ ...base, azimuth: 0, elevation: 0 })).toEqual(rgba);

    const out = warpView({ ...base, azimuth: 30, elevation: 0 });
    const isRed = (x: number, y: number) => out[(y * width + x) * 4] === 220;
    const isGap = (x: number, y: number) =>
      out[(y * width + x) * 4] === VIEW_GAP_GRAY && out[(y * width + x) * 4 + 1] === VIEW_GAP_GRAY;
    // The camera orbits around the box, so the box stays near the center.
    expect(isRed(20, 15)).toBe(true);
    // Moving right reveals wall the box hid, just past its right edge: unknown, so gray.
    expect(Array.from({ length: 12 }, (_, x) => isGap(x + 24, 15)).some(Boolean)).toBe(true);
    // The prompt says the move in words, with the side that turns toward the camera.
    const prompt = buildNewViewPrompt({ preset: 'custom', azimuth: 30, elevation: 20 });
    expect(prompt).toContain("orbit 30 degrees to the viewer's right");
    expect(prompt).toContain("subject's left side");
    expect(prompt).not.toContain('second image');
    expect(countNewViewCalls(9)).toBe(4);
  });
});
