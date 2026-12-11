import { describe, expect, it } from 'vitest';
import { AnalysisPreset, PromptFormat, PromptStyle } from '../../types/ai';
import {
  buildVisualAnalysisRequest,
  getExpectedPromptCount,
  STILL_IMAGE_RULE,
} from '../../services/ai/analysisRequest';
import {
  normalizeAnalysisOutput,
  normalizeVisualAnalysisOutput,
  VisualAnalysisValidationError,
} from './validation';
import { validVisualAnalysisOutput } from '../../test/fixtures/visualAnalysis';
import { isVideoGenerationPrompt } from './promptPresentation';
import { createRequestOutputSchema } from './schema';
import { MAX_ANALYSIS_SCHEMA_BYTES } from './limits';
import { validateVisualRequest } from '../../server/visual/requestValidation';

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
    expect(request.schemaVersion).toBe(3);
    expect(request.providerId).toBe('claude-code');
    expect(request.image).toEqual(image);
    expect(request.outputSchema.type).toBe('object');
    expect(request.outputSchema.properties?.prompts).toMatchObject({ minItems: 3, maxItems: 3 });
    // AGENTS.md: Natural without parameters or Markdown, Midjourney with --v and --ar, anti-slop.
    expect(request.systemInstruction).toContain('Do NOT use command-line parameters');
    expect(request.systemInstruction).toContain('Do NOT use Markdown code blocks');
    expect(request.systemInstruction).toContain('--v 7 and --ar 9:16');
    expect(request.systemInstruction).toContain(PromptStyle.LINE_ART);
    expect(request.systemInstruction).toContain('trending on artstation');
    expect(request.systemInstruction).toContain('4k');
    expect(request.systemInstruction).not.toContain('[AVAILABLE IMAGE TOOLS]');
    // A still prompt is one frame; only a video prompt may describe camera moves.
    expect(request.systemInstruction).toContain(STILL_IMAGE_RULE);
    const chatTurn = (format: 'natural' | 'video') =>
      buildVisualAnalysisRequest({
        providerId: 'claude-code',
        scope: 'compose',
        chat: { message: 'A lighthouse in a storm', format },
      }).systemInstruction;
    expect(chatTurn('natural')).toContain(STILL_IMAGE_RULE);
    expect(chatTurn('video')).not.toContain(STILL_IMAGE_RULE);
    // The chat follows the number the user asks for, else 3, capped by the card limit.
    expect(chatTurn('natural')).toMatch(/asks for.*or 3 when it names no number.*more than 8/);
    expect(
      buildVisualAnalysisRequest({
        providerId: 'claude-code',
        scope: 'compose',
        chat: { message: 'A lighthouse', count: 2 },
      }).systemInstruction,
    ).toContain('Return exactly 2 prompt cards');
    expect(JSON.stringify(request)).not.toContain('apiKey');
    // One owner of the instruction; the legacy composer's contract is gone.
    expect(request.systemInstruction).not.toMatch(/OUTPUT CONTRACT|visualAnalysis\.temporal/);
    expect(request.outputSchema.properties?.visualAnalysis.properties).not.toHaveProperty(
      'temporal',
    );
    // The report's text follows the UI language; prompts stay English.
    expect(request.systemInstruction).toContain('Write the text a person reads in English');
    const spanish = buildVisualAnalysisRequest({
      providerId: 'claude-code',
      image,
      language: 'es',
    });
    expect(spanish.systemInstruction).toContain('Write the text a person reads in Spanish');
    expect(spanish.systemInstruction).toContain(
      'Write every prompt and every style field in English',
    );
  });

  it.each([
    [
      'element' as const,
      { element: { kind: 'object' as const, label: 'Brass lantern' } },
      { prompt: 'A brass lantern alone on a neutral grey background.', box_2d: [10, 20, 300, 400] },
      'named "Brass lantern"',
    ],
    [
      'transferable_style' as const,
      { styleFields: ['aesthetic' as const] },
      Object.fromEntries(
        [
          'aesthetic',
          'subject_treatment',
          'color_and_tone',
          'lighting_and_shadow',
          'camera_and_composition',
          'texture_and_material',
          'atmosphere_and_mood',
          'rendering_and_quality',
        ].map((field) => [field, `${field} text`]),
      ),
      'The user needs these fields most: aesthetic',
    ],
    [
      'comparison' as const,
      {
        comparison: { prompt: 'A paper sheet.', reference: 'Palette: #EEE8DD paper 80%' },
        // The result is `image`, the reference travels as a second image.
        referenceImage: image,
      },
      {
        palette_diff: 'Warmer.',
        light_diff: 'Harder.',
        composition_diff: 'Tighter.',
        corrected_prompt: 'A paper sheet, cooler cream.',
      },
      'Keep its syntax and its parameters',
    ],
  ])(
    'runs a bounded %s analysis with its own instruction and schema',
    (scope, input, answer, task) => {
      const request = buildVisualAnalysisRequest({
        providerId: 'claude-code',
        image,
        scope,
        ...input,
      });
      expect(request.scope).toBe(scope);
      expect(request.systemInstruction).toContain(task);
      expect(request.systemInstruction).not.toContain('[PROMPT CONTENT]');
      // The route accepts it: the schema is the one it rebuilds from the scope.
      // The browser sends the image by id.
      const call = {
        ...structuredClone(request),
        image: { catalogImageId: 'cat-1' },
        ...(request.referenceImage ? { referenceImage: { catalogImageId: 'cat-2' } } : {}),
      };
      expect(validateVisualRequest(call).scope).toBe(scope);
      // Only a comparison carries a reference, and it must.
      if (scope === 'comparison') {
        const { referenceImage: _dropped, ...without } = call;
        expect(() => validateVisualRequest(without)).toThrow(/referenceImage/);
      } else {
        expect(() =>
          validateVisualRequest({ ...call, referenceImage: { catalogImageId: 'cat-2' } }),
        ).toThrow(/referenceImage/);
      }
      expect(normalizeAnalysisOutput(answer, scope)).toMatchObject({ scope });
      expect(() => normalizeAnalysisOutput({ ...answer, extra: true }, scope)).toThrow(
        VisualAnalysisValidationError,
      );
      // A piece or a comparison cannot be asked without saying which one.
      if (scope !== 'transferable_style')
        expect(() =>
          buildVisualAnalysisRequest({ providerId: 'claude-code', image, scope }),
        ).toThrow(/invalid_scope_input/);
    },
  );

  it('keeps every schema under 90 % of the Claude Code argv limit', () => {
    const largest = buildVisualAnalysisRequest({
      providerId: 'claude-code',
      image,
      count: 24,
      selectedVariants: ['replica', 'action', 'loop', 'character_sheet', 'inversion', 'time_lapse'],
      video: { generatorId: 'wan-3.0' },
    });
    expect(
      largest.outputSchema.properties?.prompts.items?.properties?.content_video.items,
    ).toMatchObject({ properties: { shots: { maxItems: 6 } } });
    for (const schema of [
      largest.outputSchema,
      createRequestOutputSchema('element'),
      createRequestOutputSchema('transferable_style'),
      createRequestOutputSchema('comparison'),
      createRequestOutputSchema('question'),
      createRequestOutputSchema('compose'),
      createRequestOutputSchema('variations'),
    ]) {
      expect(new TextEncoder().encode(JSON.stringify(schema)).byteLength).toBeLessThanOrEqual(
        0.9 * MAX_ANALYSIS_SCHEMA_BYTES,
      );
    }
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
    ).toThrow(/image_type_mismatch/);
    expect(() =>
      buildVisualAnalysisRequest({
        providerId: 'codex',
        image: { ...image, mimeType: 'video/mp4' },
      }),
    ).toThrow(/unsupported_media/);
    expect(() => buildVisualAnalysisRequest({ providerId: 'codex', image, count: 0 })).toThrow(
      /invalid_count/,
    );
    expect(() =>
      buildVisualAnalysisRequest({ providerId: 'codex', image, selectedVariants: ['unsupported'] }),
    ).toThrow(/invalid_variants/);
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
    expect(result.visualAnalysis).not.toHaveProperty('actors');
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
      schemaVersion: 3,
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
    // A motion variant is marked by the variant it answers, whatever its localized title.
    const withLoop = normalizeVisualAnalysisOutput(raw, {
      expectedPromptCount: 2,
      selectedVariants: ['loop'],
    });
    expect(withLoop.results[1].trace).toMatchObject({ variant: 'loop' });
    expect(isVideoGenerationPrompt(withLoop.results[0])).toBe(false);
    expect(isVideoGenerationPrompt(withLoop.results[1])).toBe(true);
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
    expect(() => normalizeVisualAnalysisOutput(raw.slice(0, -1))).toThrow(
      /one complete JSON document/,
    );
    expect(() => normalizeVisualAnalysisOutput(`Explanation before JSON\n${raw}`)).toThrow();
    expect(() => normalizeVisualAnalysisOutput(raw, { expectedPromptCount: 3 })).toThrow(
      /too few items/,
    );
    const accessor = Object.defineProperty({}, 'sessionTitle', {
      enumerable: true,
      get: () => {
        throw new Error('must not run');
      },
    });
    expect(() => normalizeVisualAnalysisOutput(accessor)).toThrow(/non-JSON property/);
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
