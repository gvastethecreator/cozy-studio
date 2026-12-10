import { describe, expect, it } from 'vitest';
import {
  buildVisualPerceptionPrompt,
  decodeCameraSpaceNormalRgb,
  normalizePerceptionAnnotations,
  serializeGeometricAnnotationsJson,
} from './visualPerceptionContract';

describe('visualPerceptionContract', () => {
  it('decodes Nano Banana 3 camera-space normal anchors to unit XYZ vectors', () => {
    const expectVec = (actual: [number, number, number], expected: [number, number, number]) => {
      expect(actual[0]).toBeCloseTo(expected[0], 1);
      expect(actual[1]).toBeCloseTo(expected[1], 1);
      expect(actual[2]).toBeCloseTo(expected[2], 1);
    };
    expectVec(decodeCameraSpaceNormalRgb(128, 128, 255), [0, 0, 1]);
    expectVec(decodeCameraSpaceNormalRgb(255, 128, 128), [-1, 0, 0]);
    expectVec(decodeCameraSpaceNormalRgb(0, 128, 128), [1, 0, 0]);
    expectVec(decodeCameraSpaceNormalRgb(128, 255, 128), [0, 1, 0]);
    expectVec(decodeCameraSpaceNormalRgb(128, 0, 128), [0, -1, 0]);
  });

  it('normalizes [0, 1000] geometric prompts and avoids #000000 background mask color', () => {
    const parsed = normalizePerceptionAnnotations([
      { box_2d: [900, 1200, 100, -50], mask_hex_color: '#000000', label: 'Bottle' },
      { point: [500.4, 249.6], mask_hex_color: '#00e5ff' },
      { box_2d: [100, 100, 100, 200], mask_hex_color: '#FF3B30' },
    ]);
    expect(parsed).toHaveLength(2);
    expect(parsed[0]).toMatchObject({
      kind: 'box_2d',
      box_2d: [100, 0, 900, 1000],
      label: 'Bottle',
    });
    expect(parsed[0]!.mask_hex_color).not.toBe('#000000');
    expect(parsed[1]).toMatchObject({
      kind: 'point',
      point: [500, 250],
      mask_hex_color: '#00E5FF',
    });
    const json = serializeGeometricAnnotationsJson(parsed);
    expect(json).toContain('"box_2d"');
    expect(json).toContain('"point"');
    expect(json).toContain('"mask_hex_color": "#00E5FF"');
  });

  it('compiles steerable RGB contracts for normals, depth, geometric segmentation, and G-buffer', () => {
    const normalsPrompt = buildVisualPerceptionPrompt({
      mode: 'normals',
      occlusionRule: 'remove_occluder',
      mirrorRule: 'reflected_scene',
      mediumRule: 'depicted_3d',
    });
    expect(normalsPrompt).toContain('R = round((1 - nx) / 2 * 255)');
    expect(normalsPrompt).toContain('remove foreground occluders');
    expect(normalsPrompt).toContain('reflected virtual geometry');
    expect(normalsPrompt).toContain('depicted subject');

    const depthPrompt = buildVisualPerceptionPrompt({
      mode: 'depth',
      depthRange: 'indoor',
      transparentRule: 'first_surface',
      depictedRule: 'depicted_scene',
    });
    expect(depthPrompt).toContain('0.1 m to 10.0 m');
    expect(depthPrompt).toContain('opaque first-surface planes');
    expect(depthPrompt).toContain('scene depicted inside the artwork');

    const segPrompt = buildVisualPerceptionPrompt({
      mode: 'segmentation',
      segmentationVariant: 'geometric',
      annotations: [{ id: 'p1', kind: 'point', point: [300, 400], mask_hex_color: '#FF3B30' }],
    });
    expect(segPrompt).toContain('#000000');
    expect(segPrompt).toContain('"point": [');
    expect(segPrompt).toContain('#FF3B30');

    const sheetPrompt = buildVisualPerceptionPrompt({
      mode: 'shader_sheet',
      shaderPreset: 'gbuffer_relighting',
    });
    expect(sheetPrompt).toContain('G-buffer relighting sheet');
  });
});
