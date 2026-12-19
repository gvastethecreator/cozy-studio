import { describe, expect, it } from 'vitest';
import { buildFixtureCubeGlb } from './fixtureGlb';
import { checkGlb } from './glbCheck';

/** Rebuild the cube GLB with its JSON changed, keeping the binary chunk. */
function withJson(change: (json: Record<string, any>) => void) {
  const glb = buildFixtureCubeGlb();
  const view = new DataView(glb.buffer);
  const jsonLength = view.getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + jsonLength)));
  change(json);
  const text = new TextEncoder().encode(JSON.stringify(json));
  const chunk = new Uint8Array(Math.ceil(text.length / 4) * 4).fill(0x20);
  chunk.set(text);
  const bin = glb.subarray(20 + jsonLength);
  const out = new Uint8Array(20 + chunk.length + bin.length);
  out.set(glb.subarray(0, 20));
  out.set(chunk, 20);
  out.set(bin, 20 + chunk.length);
  const outView = new DataView(out.buffer);
  outView.setUint32(8, out.length, true);
  outView.setUint32(12, chunk.length, true);
  return out;
}

describe('checkGlb', () => {
  it('keeps a self-contained GLB and refuses what Studio cannot keep (ADR 0023)', () => {
    expect(checkGlb(buildFixtureCubeGlb())).toEqual({
      ok: true,
      stats: {
        meshes: 1,
        triangles: 12,
        materials: 1,
        textures: 0,
        bounds: { min: [-0.5, -0.5, -0.5], max: [0.5, 0.5, 0.5] },
      },
    });
    const cut = buildFixtureCubeGlb().subarray(0, 40);
    const reasons = [
      new TextEncoder().encode('not a model at all, just text'),
      cut,
      withJson((json) => (json.buffers[0].uri = 'cube.bin')),
      withJson((json) => (json.images = [{ uri: 'data:image/png;base64,AAAA' }])),
      withJson((json) => (json.bufferViews[1].byteLength = 4096)),
      withJson((json) => (json.extensionsRequired = ['KHR_draco_mesh_compression'])),
    ].map((bytes) => {
      const result = checkGlb(bytes);
      return result.ok ? 'ok' : result.reason;
    });
    expect(reasons).toEqual([
      'not_glb',
      'not_glb',
      'not_self_contained',
      'not_self_contained',
      'out_of_bounds',
      'unsupported_extension',
    ]);
    expect(
      checkGlb(withJson((json) => (json.extensionsRequired = ['KHR_materials_emissive_strength'])))
        .ok,
    ).toBe(true);
  });
});
