import { describe, expect, it } from 'vitest';
import {
  buildRelightPrompt,
  normalizeRelightParams,
  relightNoteFromPrompt,
  withRelightNote,
} from '../../../packages/shared/src/relight';
import { normalsFromDepth, shadeRelight } from './relightShading';

describe('relight shading', () => {
  it('brightens the side that faces the light and tints it with the light color', () => {
    const width = 21;
    const height = 21;
    // A dome: nearest at the center, so its left half faces left.
    const depth = new Float32Array(width * height);
    for (let y = 0; y < height; y += 1)
      for (let x = 0; x < width; x += 1)
        depth[y * width + x] = Math.max(0, 1 - Math.hypot(x - 10, y - 10) / 10);
    const rgba = new Uint8ClampedArray(width * height * 4).fill(128);
    const light = normalizeRelightParams({
      preset: 'custom',
      lightX: -1,
      lightY: 0,
      color: '#4080ff',
      softness: 'hard',
      intensity: 'high',
    });

    for (const normals of [
      normalsFromDepth(depth, width, height),
      normalsFromDepth(null, width, height),
    ]) {
      const out = shadeRelight({ rgba, width, height, normals, light });
      const at = (x: number, channel: number) => out[(10 * width + x) * 4 + channel];
      expect(at(4, 2)).toBeGreaterThan(at(16, 2));
      expect(at(4, 2)).toBeGreaterThan(at(4, 0));
    }

    // The prompt says the direction and color in words, never the preview's numbers alone.
    const prompt = buildRelightPrompt(light);
    expect(prompt).toContain('blue light (#4080ff) from the left, at eye level');
    // A reloaded run gives back only the note, so the instruction is not sent twice.
    expect(relightNoteFromPrompt(withRelightNote(prompt, ' keep the lamp '))).toBe('keep the lamp');
    expect(relightNoteFromPrompt(prompt)).toBe('');
    expect(relightNoteFromPrompt('keep the lamp')).toBeNull();
  });
});
