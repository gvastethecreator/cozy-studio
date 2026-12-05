import { describe, expect, it } from 'vitest';
import { TargetFamily } from '../../prompting/dsl/types';
import { buildVisualAnalysisRequest } from '../ai/analysisRequest';
import {
  normalizeVisualAnalysisOutput,
  VisualAnalysisValidationError,
} from '../../domain/analysis/validation';
import { validVisualAnalysisOutput } from '../../test/fixtures/visualAnalysis';
import { validateVisualRequest } from '../../server/visual/requestValidation';
import type { VideoGeneratorId } from '../../domain/video/generators';
import { MOTION_INTENSITIES } from '../../types/ai';
import {
  VIDEO_CAMERA_TAGS_RULE,
  VIDEO_FAMILY_TEMPLATES,
  VIDEO_FORBIDDEN,
  videoVisualizationText,
} from './video';

const image = {
  mimeType: 'image/png',
  base64:
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==',
};
const SECONDS = /\d+(?:[.,]\d+)?\s*(?:s|sec|secs|seconds|segundos?)\b|\d+:\d{2}/i;

const take = (intensity: string, shots: number, anchor: string, energy: number) => ({
  intensity,
  text: anchor ? `${anchor} The sheet lifts. Slow push in.` : 'The sheet lifts, slow push in.',
  anchor,
  shots: Array.from({ length: shots }, (_, index) => ({
    action: `The sheet lifts, beat ${index + 1}.`,
    camera: 'Slow push in.',
    energy,
  })),
});

const cases: {
  family: (typeof TargetFamily)['VIDEO_PROSE' | 'VIDEO_SHOTLIST' | 'VIDEO_MOTION_LINE'];
  generatorId: VideoGeneratorId;
  maxShots: number;
  shots: number;
  anchor: string;
}[] = [
  {
    family: TargetFamily.VIDEO_PROSE,
    generatorId: 'kling-3.0',
    maxShots: 1,
    shots: 1,
    anchor: 'A cream sheet on a table.',
  },
  {
    family: TargetFamily.VIDEO_SHOTLIST,
    generatorId: 'wan-3.0',
    maxShots: 6,
    shots: 3,
    anchor: 'A cream sheet on a table.',
  },
  {
    family: TargetFamily.VIDEO_MOTION_LINE,
    generatorId: 'grok-imagine-1.5',
    maxShots: 1,
    shots: 1,
    anchor: '',
  },
];

describe('video prompt families', () => {
  it.each(cases)(
    '$family: family template, no audio, negative or seconds, three takes with shots',
    (item) => {
      const request = buildVisualAnalysisRequest({
        providerId: 'codex',
        image,
        count: 1,
        video: { generatorId: item.generatorId, durationSeconds: 8 },
      });
      expect(
        validateVisualRequest({ ...structuredClone(request), image: { catalogImageId: 'cat-1' } }),
      ).toBeTruthy();
      expect(request.systemInstruction).toContain(VIDEO_FAMILY_TEMPLATES[item.family]);
      expect(request.systemInstruction).toContain(VIDEO_FORBIDDEN);
      expect(request.systemInstruction).not.toContain(VIDEO_CAMERA_TAGS_RULE);
      expect(VIDEO_FAMILY_TEMPLATES[item.family]).not.toMatch(SECONDS);
      expect(VIDEO_FAMILY_TEMPLATES[item.family]).not.toMatch(/audio|sound|music|negative/i);
      const videoSchema = (request.outputSchema as any).properties.prompts.items.properties
        .content_video;
      expect(videoSchema).toMatchObject({ type: 'array', minItems: 3, maxItems: 3 });
      expect(videoSchema.items.properties.intensity.enum).toEqual(['low', 'medium', 'high']);
      expect(videoSchema.items.properties.shots).toMatchObject({
        minItems: 1,
        maxItems: item.maxShots,
      });

      const raw = structuredClone(validVisualAnalysisOutput) as any;
      // Any order: each take names its intensity.
      raw.prompts[0].content_video = [
        take('high', item.shots, item.anchor, 0.9),
        take('low', item.shots, item.anchor, 0.2),
        take('medium', item.shots, item.anchor, 0.5),
      ];
      const video = normalizeVisualAnalysisOutput(raw, {
        expectedPromptCount: 1,
        video: { generatorId: item.generatorId, durationSeconds: 8 },
      }).results[0].contentVideo!;
      expect(video).toMatchObject({
        family: item.family,
        generatorId: item.generatorId,
        durationSeconds: 8,
      });
      expect(video.compatibleGeneratorIds).toContain(item.generatorId);
      for (const level of MOTION_INTENSITIES) {
        const stored = video.intensities[level];
        expect(stored.shots).toHaveLength(item.shots);
        for (const shot of stored.shots) {
          expect(Object.keys(shot).sort()).toEqual(['action', 'camera', 'energy', 'id']);
          expect(shot.energy).toBeGreaterThanOrEqual(0);
          expect(shot.energy).toBeLessThanOrEqual(1);
          expect(`${shot.action} ${shot.camera}`).not.toMatch(SECONDS);
        }
        expect(stored.text).not.toMatch(SECONDS);
        expect(videoVisualizationText(stored, item.family)).toBe(item.anchor || stored.text);
      }

      expect(video.intensities.low.shots[0].energy).toBe(0.2);
      expect(video.intensities.high.shots[0].energy).toBe(0.9);

      raw.prompts[0].content_video[0].shots[0].seconds = 2;
      expect(() =>
        normalizeVisualAnalysisOutput(raw, { video: { generatorId: item.generatorId } }),
      ).toThrow(VisualAnalysisValidationError);
    },
  );

  it('adds camera tags only for MiniMax-H3 when the option is on', () => {
    const tagged = buildVisualAnalysisRequest({
      providerId: 'codex',
      image,
      video: { generatorId: 'minimax-h3', cameraTags: true },
    });
    expect(tagged.systemInstruction).toContain(VIDEO_CAMERA_TAGS_RULE);
    const ignored = buildVisualAnalysisRequest({
      providerId: 'codex',
      image,
      video: { generatorId: 'veo-3.1', cameraTags: true },
    });
    expect(ignored.systemInstruction).not.toContain(VIDEO_CAMERA_TAGS_RULE);
  });
});
