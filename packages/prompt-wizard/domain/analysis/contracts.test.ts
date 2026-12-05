import { describe, expect, it } from 'vitest';
import { AnalysisPreset, PromptFormat, PromptStyle } from '../../types/ai';
import {
  buildVisualAnalysisRequest,
  getExpectedPromptCount,
} from '../../services/ai/analysisRequest';
import { normalizeVisualAnalysisOutput, VisualAnalysisValidationError } from './validation';
import { validVisualAnalysisOutput } from '../../test/fixtures/visualAnalysis';
import { isVideoGenerationPrompt } from './promptPresentation';

const image = {
  mimeType: 'image/png',
  base64:
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==',
};

describe('provider-neutral visual analysis contract', () => {
  it('builds a portable image request while preserving format, count, styles and fidelity controls', () => {
    const request = buildVisualAnalysisRequest({
      providerId: 'claude-code',
      image,
      count: 2,
      preset: AnalysisPreset.PIXEL_ART,
      formats: [PromptFormat.NATURAL, PromptFormat.MIDJOURNEY_V7],
      styles: [PromptStyle.LINE_ART],
      aspectRatio: '9:16',
      enableHighFidelity: true,
      selectedVariants: ['loop'],
      enableAgenticVision: true,
    });
    expect(request.schemaVersion).toBe(2);
    expect(request.providerId).toBe('claude-code');
    expect(request.image).toEqual(image);
    expect(request.outputSchema.type).toBe('object');
    expect(request.outputSchema.properties?.prompts).toMatchObject({ minItems: 3, maxItems: 3 });
    expect(request.systemInstruction).toContain('Do NOT use command-line parameters');
    expect(request.systemInstruction).toContain('--v 7 and --ar 9:16');
    expect(request.systemInstruction).toContain(PromptStyle.LINE_ART);
    expect(request.systemInstruction).toContain('trending on artstation');
    expect(request.systemInstruction).toContain('4k');
    expect(request.systemInstruction).not.toContain('[AVAILABLE IMAGE TOOLS]');
    expect(JSON.stringify(request)).not.toContain('apiKey');
  });

  it('keeps independently selected variants when general prompts and the report are disabled', () => {
    const options = {
      count: 6,
      generateGeneralPrompts: false,
      selectedVariants: ['replica', 'loop'],
    };
    expect(getExpectedPromptCount(options)).toBe(2);
    const request = buildVisualAnalysisRequest({
      ...options,
      image,
      providerId: 'codex',
      generateTechnicalReport: false,
    });
    expect(request.outputSchema.required).not.toContain('technicalAnalysis');
    expect(request.outputSchema.required).toContain('prompts');
    expect(request.outputSchema.properties?.prompts).toMatchObject({ minItems: 2, maxItems: 2 });
  });

  it('rejects file paths, MIME mismatches, video, invalid count and unknown variants', () => {
    expect(() =>
      buildVisualAnalysisRequest({
        providerId: 'codex',
        image: { ...image, base64: '/private/image.png' },
      }),
    ).toThrow();
    expect(() =>
      buildVisualAnalysisRequest({
        providerId: 'codex',
        image: { ...image, mimeType: 'image/jpeg' },
      }),
    ).toThrow(/tipo declarado/);
    expect(() =>
      buildVisualAnalysisRequest({
        providerId: 'codex',
        image: { ...image, mimeType: 'video/mp4' },
      }),
    ).toThrow(/no admite video/);
    expect(() => buildVisualAnalysisRequest({ providerId: 'codex', image, count: 0 })).toThrow(
      /número/,
    );
    expect(() =>
      buildVisualAnalysisRequest({ providerId: 'codex', image, selectedVariants: ['unsupported'] }),
    ).toThrow(/variantes/);
  });

  it('normalizes a complete report into existing UI sections and assigns local IDs and provenance', () => {
    const result = normalizeVisualAnalysisOutput(JSON.stringify(validVisualAnalysisOutput), {
      providerId: 'claude-code',
      now: 100,
      expectedPromptCount: 1,
    });
    const source = validVisualAnalysisOutput.prompts![0];
    expect(result.results[0]).toMatchObject({
      content: source.content_t2i,
      contentI2I: source.content_i2i,
      contentVideo: {
        family: 'video_prose',
        generatorId: 'veo-3.1',
        cameraTags: false,
        intensities: {
          low: { text: source.content_video[0].text, anchor: source.content_video[0].anchor },
        },
      },
    });
    expect(result.results[0].contentVideo?.compatibleGeneratorIds).toContain('kling-3.0');
    expect(result.results[0].contentVideo?.intensities.high.shots[0]).toMatchObject({
      id: 'shot-1-high-1',
      energy: 0.9,
    });
    expect(result.results[0].id).toMatch(/^prompt-100-/);
    expect(result.visualAnalysis.actors).toEqual([]);
    expect(result.visualAnalysis.extractedStyle).toEqual(
      validVisualAnalysisOutput.visualAnalysis.extractedStyle,
    );
    expect(result.elements[0]).toMatchObject({
      kind: 'object',
      label: 'Papel',
      selected: true,
      origin: 'analysis',
      generations: [],
      box_2d: [100, 150, 900, 850],
    });
    expect(result.elements[0].id).toMatch(/^element-100-/);
    expect(result.provenance).toEqual({
      schemaVersion: 2,
      providerId: 'claude-code',
      analyzedAt: 100,
    });
    result.visualAnalysis.palette[0].hex = '#000000';
    expect(validVisualAnalysisOutput.visualAnalysis.palette[0].hex).toBe('#EEE8DD');
  });

  it('keeps image prompts on the image and Cozy cards when the complete report includes a video alternative', () => {
    const raw = structuredClone(validVisualAnalysisOutput);
    raw.prompts = [raw.prompts![0], structuredClone(raw.prompts![0])];
    const result = normalizeVisualAnalysisOutput(raw, {
      providerId: 'codex',
      expectedPromptCount: 2,
      formats: [PromptFormat.NATURAL, PromptFormat.VIDEO],
    });
    expect(result.results[0].contentVideo).toBeTruthy();
    expect(isVideoGenerationPrompt(result.results[0])).toBe(false);
    expect(isVideoGenerationPrompt(result.results[1])).toBe(true);
    expect(result.results[1].origin?.format).toBe(PromptFormat.VIDEO);
    expect(isVideoGenerationPrompt({ ...result.results[0], title: 'BUCLE INFINITO' })).toBe(true);
    expect(isVideoGenerationPrompt({ ...result.results[0], trace: { templateId: 'I2V' } })).toBe(
      true,
    );
  });

  it.each([
    [
      'missing report',
      (value: any) => {
        delete value.technicalAnalysis;
      },
    ],
    [
      'missing nested section',
      (value: any) => {
        delete value.visualAnalysis.extractedStyle.visual_dna;
      },
    ],
    [
      'wrong palette value',
      (value: any) => {
        value.visualAnalysis.palette[0].hex = 'javascript:alert(1)';
      },
    ],
    [
      'out-of-range box',
      (value: any) => {
        value.elements[0].box_2d = [-1, 0, 900, 900];
      },
    ],
    [
      'inverted box',
      (value: any) => {
        value.elements[0].box_2d = [900, 0, 200, 900];
      },
    ],
    [
      'video text as a plain string',
      (value: any) => {
        value.prompts[0].content_video = 'A shadow moves.';
      },
    ],
    [
      'two shots in a prose take',
      (value: any) => {
        value.prompts[0].content_video[0].shots.push(value.prompts[0].content_video[0].shots[0]);
      },
    ],
    [
      'shot energy above 1',
      (value: any) => {
        value.prompts[0].content_video[1].shots[0].energy = 1.5;
      },
    ],
    [
      'a repeated intensity',
      (value: any) => {
        value.prompts[0].content_video[2].intensity = 'low';
      },
    ],
    [
      'NaN physical parameter',
      (value: any) => {
        value.visualAnalysis.surfaces[0].roughness = NaN;
      },
    ],
    [
      'unknown output field',
      (value: any) => {
        value.prompts[0].generatedImage = 'file:///secret.png';
      },
    ],
    [
      'inherited schema key',
      (value: any) => {
        value.prompts[0].toString = 'invalid field';
      },
    ],
    [
      'broken scene relationship',
      (value: any) => {
        value.visualAnalysis.sceneGraph.relationships = [
          { source: 'absent', target: 'paper', type: 'holds' },
        ];
      },
    ],
    [
      'sparse prompts',
      (value: any) => {
        const sparse: unknown[] = [];
        sparse.length = 1;
        value.prompts = sparse;
      },
    ],
  ])('rejects %s before results can be persisted', (_name, mutate) => {
    const raw = structuredClone(validVisualAnalysisOutput);
    mutate(raw);
    expect(() => normalizeVisualAnalysisOutput(raw)).toThrow(VisualAnalysisValidationError);
  });

  it('rejects a truncated response, accessors and the wrong prompt count without repairing content', () => {
    const raw = JSON.stringify(validVisualAnalysisOutput);
    expect(() => normalizeVisualAnalysisOutput(raw.slice(0, -1))).toThrow(/JSON completo/);
    expect(() => normalizeVisualAnalysisOutput(`Explanation before JSON\n${raw}`)).toThrow();
    expect(() => normalizeVisualAnalysisOutput(raw, { expectedPromptCount: 3 })).toThrow(/faltan/);
    const accessor = Object.defineProperty({}, 'sessionTitle', {
      enumerable: true,
      get: () => {
        throw new Error('must not run');
      },
    });
    expect(() => normalizeVisualAnalysisOutput(accessor)).toThrow(/propiedad no JSON/);
  });

  it('allows one complete fenced JSON response and optional report omissions only when requested', () => {
    expect(
      normalizeVisualAnalysisOutput(
        `\`\`\`json\n${JSON.stringify(validVisualAnalysisOutput)}\n\`\`\``,
      ).results,
    ).toHaveLength(1);
    const raw = structuredClone(validVisualAnalysisOutput);
    delete raw.technicalAnalysis;
    delete raw.prompts;
    expect(
      normalizeVisualAnalysisOutput(raw, {
        generateTechnicalReport: false,
        generateGeneralPrompts: false,
        expectedPromptCount: 0,
      }).results,
    ).toEqual([]);
  });
});
