import { neonProviderManifest } from '../../packages/shared/src/providers/neon';
import { describe, expect, it } from 'vitest';

import { createRecipeProviderDirectives } from '../../packages/shared/src/recipeProviderDirectives';
import { DEFAULT_GENERATION_CONFIG } from '../../constants';
import { applyWorkflowContribution } from '../../packages/shared/src/extensionApi/workflows';
import {
  providerMeetsRequirements,
  type ProviderFeature,
} from '../../packages/shared/src/providers/manifest';
import {
  builtInProvidersFor,
  buildGenerationTaskSpecFromRecipe,
  createRecipeDefaultParams,
  getRecipeModule,
  isRecipeProviderSupported,
  isRecipeTaskSupported,
  listRecipeModules,
  validateRecipeParams,
} from './index';

describe('recipeModules', () => {
  it('keeps one background choice consistent for image and text requests in every workflow', () => {
    for (const recipeId of [null, ...listRecipeModules().map((module) => module.id)]) {
      const module = recipeId ? getRecipeModule(recipeId) : null;
      const providerId =
        module?.supportedProviders.find((id) => id !== 'dry_run') ?? ('chatgpt' as const);
      const recipeParams = module ? createRecipeDefaultParams(module) : null;
      if (recipeId === 'styles' && recipeParams)
        Object.assign(recipeParams, { presetId: 'alpha-fixture', presetName: 'Alpha fixture' });
      const config = {
        ...DEFAULT_GENERATION_CONFIG,
        recipeId,
        recipeParams,
        outputBackground: 'transparent' as const,
      };
      const saved = structuredClone(config);
      const spec = buildGenerationTaskSpecFromRecipe({
        id: 'alpha',
        providerId,
        config,
      });
      expect(spec.output).toMatchObject({ background: 'transparent', mimeType: 'image/png' });
      const instructions = JSON.stringify([spec.metadata.recipeProviderDirectives, spec.quality]);
      expect(instructions).not.toMatch(
        /NEUTRAL_STUDIO_WHITE_OR_GREY|SOLID_GREEN_|Legacy key color/,
      );
      expect(config).toEqual(saved);
      expect(spec.recipeParams).toEqual(recipeParams);
      const maintained = buildGenerationTaskSpecFromRecipe({
        id: 'maintain',
        providerId,
        config: {
          ...config,
          outputBackground: 'workflow',
          attachments: [
            {
              id: 'source',
              name: 'source.png',
              dataUrl: 'data:image/png;base64,fixture',
              strength: 1,
            },
          ],
        },
      });
      expect(maintained.output.background).toBe('auto');
      expect(maintained.quality?.constraints.join(' ')).toContain(
        'maintain the primary input background',
      );
      expect(maintained.quality?.constraints.join(' ')).toContain(
        'Follow explicit background or environment changes',
      );
      expect(
        JSON.stringify([maintained.metadata.recipeProviderDirectives, maintained.quality]),
      ).not.toMatch(
        /NEUTRAL_STUDIO_WHITE_OR_GREY|SOLID_GREEN_|Legacy key color|NATIVE_TRANSPARENT_ALPHA/,
      );
      const textOnly = buildGenerationTaskSpecFromRecipe({
        id: 'text-background',
        providerId,
        config: { ...config, outputBackground: 'workflow', prompt: 'A castle on a moonlit hill' },
      });
      expect(textOnly.output.background).toBe('auto');
      expect(textOnly.quality?.constraints.join(' ')).toContain(
        'follow the background or environment described in the user request',
      );
      expect(config).toEqual(saved);
    }
    const edit = buildGenerationTaskSpecFromRecipe({
      id: 'unmasked-edit',
      providerId: 'chatgpt',
      task: 'image_edit',
      config: { ...DEFAULT_GENERATION_CONFIG, outputBackground: 'workflow', attachments: [] },
    });
    expect(edit.quality?.constraints.join(' ')).toContain('maintain the primary input background');
    const gif = buildGenerationTaskSpecFromRecipe({
      id: 'native-gif',
      providerId: 'openai',
      config: { ...DEFAULT_GENERATION_CONFIG, outputMimeType: 'image/gif' },
    });
    expect(gif.output).toMatchObject({ mimeType: 'image/gif', imageSize: null, count: 1 });
    expect(gif.quality?.constraints.join(' ')).toContain('animated GIF');
  });

  it('exposes declarative recipe modules with stable metadata', () => {
    const [styles] = listRecipeModules();
    expect(styles).toMatchObject({
      id: 'styles',
      title: 'Styles',
      defaultTask: 'image_generate',
      supportedTasks: ['image_generate', 'image_edit', 'style_preset_card'],
      supportedProviders: [
        'codex',
        'chatgpt',
        'grok',
        'google',
        'antigravity',
        'neon',
        'openai',
        'dry_run',
      ],
    });
    expect(styles?.parameters.map((parameter) => parameter.id)).toContain('presetId');
  });

  it('validates ranges, options and required params before building a task', () => {
    const styles = getRecipeModule('styles')!;
    const sample = {
      ...styles,
      id: 'example.fixture-workflow/board',
      parameters: [
        { id: 'count', label: 'Count', kind: 'number' as const, min: 1, max: 4, defaultValue: 2 },
        { id: 'layout', label: 'Layout', kind: 'enum' as const, options: ['wide', 'tall'] },
      ],
    };
    expect(createRecipeDefaultParams(sample)).toEqual({ count: 2 });
    expect(validateRecipeParams(sample, { count: 5, layout: 'square' }).errors).toEqual([
      'Workflow example.fixture-workflow/board parameter count is above maximum 4.',
      'Workflow example.fixture-workflow/board parameter layout has unsupported option: square.',
    ]);
    expect(styles && validateRecipeParams(styles, { presetId: 'SPXA-001' }).errors).toEqual([
      'Workflow styles requires parameter presetName.',
    ]);
    expect(
      styles &&
        validateRecipeParams(styles, {
          presetId: 'SPXA-001',
          presetName: 'Kodak Portra 400',
          mode: 'PRESERVE_REFERENCE',
        }).errors,
    ).toEqual([]);
  });

  it('checks task and provider compatibility at the module seam', () => {
    const styles = getRecipeModule('styles');
    expect(styles).toBeTruthy();
    expect(styles && isRecipeTaskSupported(styles, 'style_preset_card')).toBe(true);
    expect(styles && isRecipeProviderSupported(styles, 'codex')).toBe(true);
    expect(styles && isRecipeProviderSupported(styles, 'grok')).toBe(true);
    expect(styles && isRecipeProviderSupported(styles, 'fal')).toBe(false);
    expect(styles && isRecipeProviderSupported(styles, 'openai')).toBe(true);
    expect(builtInProvidersFor({})).not.toContain('openai');
  });

  it('derives workflow availability from editing, identity, layout and map support', () => {
    expect(builtInProvidersFor({ features: ['precise_edit'] }).sort()).toEqual([
      'chatgpt',
      'dry_run',
      'google',
      'neon',
    ]);
    expect(builtInProvidersFor({ features: ['multi_reference'] }).sort()).toEqual([
      'antigravity',
      'chatgpt',
      'codex',
      'dry_run',
      'google',
      'neon',
    ]);
    expect(builtInProvidersFor({ features: ['exact_layout'] }).sort()).toEqual([
      'chatgpt',
      'codex',
      'dry_run',
      'google',
      'neon',
    ]);
    expect(builtInProvidersFor({ features: ['perception_maps'] }).sort()).toEqual([
      'antigravity',
      'dry_run',
      'google',
    ]);
    expect(
      providerMeetsRequirements(
        neonProviderManifest,
        { features: ['precise_edit'] },
        'gemini-nano-banana-2-1',
      ),
    ).toBe(true);
    expect(
      providerMeetsRequirements(
        neonProviderManifest,
        { features: ['precise_edit'] },
        'gpt-image-2',
      ),
    ).toBe(false);
    expect(
      providerMeetsRequirements(
        neonProviderManifest,
        { features: ['exact_layout'] },
        'gpt-image-2',
      ),
    ).toBe(true);
    expect(
      providerMeetsRequirements(neonProviderManifest, { features: ['exact_layout'] }, 'new-model'),
    ).toBe(false);
    // A custom provider has only the features it declares.
    const custom = {
      tested: true,
      facts: { features: [] as ProviderFeature[], maxInputImages: 4 },
    };
    expect(providerMeetsRequirements(custom, { features: ['multi_reference'] })).toBe(false);
    expect(
      providerMeetsRequirements(
        { ...custom, facts: { ...custom.facts, features: ['multi_reference'] } },
        { features: ['multi_reference'] },
      ),
    ).toBe(true);
  });

  it('builds a complete Styles task for Grok without changing the provider-independent recipe contract', () => {
    const spec = buildGenerationTaskSpecFromRecipe({
      id: 'spec-style-grok',
      providerId: 'grok',
      config: {
        ...DEFAULT_GENERATION_CONFIG,
        prompt: 'a ceramic bird in a quiet studio',
        negativePrompt: 'watermark',
        recipeId: 'styles',
        recipeParams: {
          presetId: 'SPXA-001',
          presetName: 'Studio Headshot + Film Noir',
          mode: 'CREATIVE_REIMAGINING',
          negativePrompt: 'watermark, muddy shadows',
          selectedStyles: [
            {
              slot: 1,
              presetId: 'SPXA-001',
              presetName: 'Studio Headshot',
              packName: 'Sample Pack A',
              strength: 0.7,
            },
            {
              slot: 2,
              presetId: 'SPXB-010',
              presetName: 'Film Noir',
              packName: 'Sample Pack B',
              strength: 0.4,
            },
          ],
        },
        attachments: [
          {
            id: 'ref-grok',
            name: 'bird.png',
            dataUrl: 'http://127.0.0.1:4317/library/references/bird.png',
            localPath: 'D:/AI-Studio-Library/references/bird.png',
            strength: 0.15,
          },
        ],
        aspectRatio: '1:1',
        batchCount: 1,
      },
    });

    expect(spec).toMatchObject({
      providerId: 'grok',
      task: 'image_generate',
      recipeId: 'styles',
      negativePrompt: 'watermark, muddy shadows',
      stylePresetId: 'SPXA-001',
      assets: [
        {
          role: 'reference',
          name: 'bird.png',
          localPath: 'D:/AI-Studio-Library/references/bird.png',
        },
      ],
      output: { count: 1, aspectRatio: '1:1' },
      metadata: {
        recipeModule: {
          supportedProviders: [
            'codex',
            'chatgpt',
            'grok',
            'google',
            'antigravity',
            'neon',
            'openai',
            'dry_run',
          ],
        },
      },
    });
    expect(spec.metadata.recipeProviderDirectives).toMatchObject({
      protocol: 'recipe-provider-directives/v1',
      recipeId: 'styles',
    });
  });

  it('keeps a stored id and controls without supplying an implementation', () => {
    const recipeId = 'example.fixture-workflow/board';
    const recipeParams = { count: 3 };
    const spec = buildGenerationTaskSpecFromRecipe({
      id: 'spec-1',
      providerId: 'codex',
      config: {
        ...DEFAULT_GENERATION_CONFIG,
        prompt: 'a ceramic bird',
        recipeId,
        recipeParams,
        negativePrompt: 'text, watermark',
        aspectRatio: '2:3',
        imageSize: '1K',
      },
    });
    expect(spec).toMatchObject({
      id: 'spec-1',
      task: 'image_generate',
      providerId: 'codex',
      prompt: 'a ceramic bird',
      negativePrompt: 'text, watermark',
      recipeId,
      recipeParams,
      output: {
        aspectRatio: '2:3',
        imageSize: '1024x1536',
        requiresCatalogEntry: true,
        fidelity: 'standard',
      },
      metadata: { recipeProviderDirectives: null, recipeModule: null },
      quality: { qualityPresetId: 'image_general', subject: null, negative: [] },
    });
  });

  it('maps ChatGPT 2K and 4K size choices onto exact pixel output and keeps custom tiers', () => {
    const wide2k = buildGenerationTaskSpecFromRecipe({
      id: 'spec-2k',
      providerId: 'codex',
      config: {
        ...DEFAULT_GENERATION_CONFIG,
        prompt: 'a ceramic bird',
        aspectRatio: '16:9',
        imageSize: '2K',
      },
    });
    expect(wide2k.output.imageSize).toBe('2048x1152');

    const wide4k = buildGenerationTaskSpecFromRecipe({
      id: 'spec-4k',
      providerId: 'codex',
      config: {
        ...DEFAULT_GENERATION_CONFIG,
        prompt: 'a ceramic bird',
        aspectRatio: '16:9',
        imageSize: '4K',
      },
    });
    expect(wide4k.output.imageSize).toBe('3840x2160');
  });

  it('derives workflow availability from editing, identity, layout and map support', () => {
    expect(builtInProvidersFor({ features: ['precise_edit'] }).sort()).toEqual([
      'chatgpt',
      'dry_run',
      'google',
      'neon',
    ]);
    expect(builtInProvidersFor({ features: ['multi_reference'] }).sort()).toEqual([
      'antigravity',
      'chatgpt',
      'codex',
      'dry_run',
      'google',
      'neon',
    ]);
    expect(builtInProvidersFor({ features: ['exact_layout'] }).sort()).toEqual([
      'chatgpt',
      'codex',
      'dry_run',
      'google',
      'neon',
    ]);
    expect(builtInProvidersFor({ features: ['perception_maps'] }).sort()).toEqual([
      'antigravity',
      'dry_run',
      'google',
    ]);
    // A custom provider sizes from the tier, so 512px stays 512px.
    const custom = buildGenerationTaskSpecFromRecipe({
      id: 'spec-custom',
      providerId: 'custom.example-workflow',
      config: {
        ...DEFAULT_GENERATION_CONFIG,
        prompt: 'a ceramic bird',
        aspectRatio: '3:4',
        imageSize: '512px',
      },
    });
    expect(custom.output.imageSize).toBe('512px');
  });

  it('sends only compact provider directives for style preset specs', () => {
    const spec = buildGenerationTaskSpecFromRecipe({
      id: 'spec-style',
      providerId: 'codex',
      config: {
        ...DEFAULT_GENERATION_CONFIG,
        prompt: 'a glass owl on a plinth',
        recipeId: 'styles',
        recipeParams: {
          presetId: 'SPXI-006',
          presetName: 'Glass Owl',
          mode: 'DIRECT_STYLE_SYNTHESIS',
          aesthetic: 'polished glass object study',
          colorTone: 'cool mineral blues',
        },
      },
      task: 'style_preset_card',
    });

    expect(spec.metadata).not.toHaveProperty('recipeContext');
    expect(spec.metadata.recipeProviderDirectives).toMatchObject({
      protocol: 'recipe-provider-directives/v1',
      recipeId: 'styles',
      title: 'Styles',
    });
    expect(spec.quality).toMatchObject({
      qualityPresetId: 'product_or_ui_asset',
      style: null,
      color: 'cool mineral blues',
    });
  });

  it('builds style specs with multiple selected styles and references', () => {
    const spec = buildGenerationTaskSpecFromRecipe({
      id: 'spec-style-blend',
      providerId: 'codex',
      config: {
        ...DEFAULT_GENERATION_CONFIG,
        prompt: 'a ceramic bird',
        recipeId: 'styles',
        recipeParams: {
          presetId: 'SPXA-001',
          presetName: 'Studio Headshot + Film Noir',
          negativePrompt: 'watermark, muddy shadows',
          selectedStyles: [
            {
              slot: 1,
              presetId: 'SPXA-001',
              presetName: 'Studio Headshot',
              packName: 'Sample Pack A',
              strength: 0.7,
            },
            {
              slot: 2,
              presetId: 'SPXB-010',
              presetName: 'Film Noir',
              packName: 'Sample Pack B',
              strength: 0.4,
            },
          ],
        },
        attachments: [
          { id: 'ref-1', name: 'one.png', dataUrl: 'data:image/png;base64,aaa', strength: 0.15 },
          { id: 'ref-2', name: 'two.png', dataUrl: 'data:image/png;base64,bbb', strength: 0.15 },
        ],
      },
    });

    expect(spec.stylePresetId).toBe('SPXA-001');
    expect(spec.negativePrompt).toBe('watermark, muddy shadows');
    expect(spec.assets).toHaveLength(2);
    expect(spec.quality).toMatchObject({
      qualityPresetId: 'style_reference',
      style: null,
    });
    expect(JSON.stringify(spec.metadata.recipeProviderDirectives)).toContain('Style Slot 2');
    expect(spec.quality!.referenceRoles[0]?.instruction).toBe(
      'Use as source/reference material while applying the selected style layers.',
    );
  });

  it('tells each Styles reference whether to preserve or reinterpret it', () => {
    const instruction = (mode: string, index: number) => {
      const spec = buildGenerationTaskSpecFromRecipe({
        id: 'spec-style-mode',
        providerId: 'codex',
        config: {
          ...DEFAULT_GENERATION_CONFIG,
          prompt: 'a ceramic bird',
          recipeId: 'styles',
          recipeParams: {
            presetId: 'SPXA-001',
            presetName: 'Studio Headshot',
            styleReferenceMode: mode,
          },
          attachments: [
            { id: 'ref-1', name: 'one.png', dataUrl: 'data:image/png;base64,aaa', strength: 0.15 },
            { id: 'ref-2', name: 'two.png', dataUrl: 'data:image/png;base64,bbb', strength: 0.15 },
          ],
        },
      });
      return spec.quality!.referenceRoles[index]?.instruction;
    };

    expect(instruction('preserve', 0)).toBe(
      'Keep the subject, pose, framing and camera in this image. Apply only the selected visual treatment.',
    );
    expect(instruction('preserve', 1)).toBe(
      'Use this as more of the same subject. Do not take a style sample or a new scene from it.',
    );
    expect(instruction('reinterpret', 0)).toBe(
      'Keep the subject identity in this image. Change pose, framing and camera only where the prompt asks.',
    );
  });

  it('applies the extension task, reference roles, dimensions and sheet fill to Default', () => {
    const recipeId = 'example.fixture-workflow/board';
    const base = buildGenerationTaskSpecFromRecipe({
      id: 'sheet',
      providerId: 'codex',
      config: {
        ...DEFAULT_GENERATION_CONFIG,
        prompt: 'A bird',
        attachments: [
          {
            id: 'source',
            name: 'source.png',
            dataUrl: 'data:image/png;base64,fixture',
            strength: 1,
          },
        ],
      },
    });
    const directives = createRecipeProviderDirectives({
      recipeId,
      title: 'Board',
      sections: [{ title: 'Layout', directives: [{ label: 'Columns', value: '2' }] }],
    });
    const spec = applyWorkflowContribution(
      base,
      {
        recipeId,
        labels: { en: { title: 'Board', description: 'Arrange a board' } },
        paramsVersion: 1,
        parameters: 'schemas/board.json',
        tasks: { default: 'sprite_sheet', supported: ['sprite_sheet'] },
        references: { max: 1 },
        requires: { features: ['exact_layout'] },
        output: { fidelity: 'source', sheetFill: true },
        mcp: 'generate',
      },
      { columns: 2 },
      {
        task: 'sprite_sheet',
        prompt: 'Two views',
        directives,
        dimensions: { width: 1024, height: 512 },
        references: [{ role: 'input', instruction: 'Use the source subject.' }],
      },
    );
    expect(spec).toMatchObject({
      recipeId,
      recipeParams: { columns: 2 },
      task: 'sprite_sheet',
      providerId: 'codex',
      prompt: 'Two views',
      assets: [{ role: 'input' }],
      quality: {
        qualityPresetId: 'sprite_sheet',
        referenceRoles: [{ role: 'input', instruction: 'Use the source subject.' }],
      },
      output: {
        background: 'opaque',
        fidelity: 'source',
        dimensions: { width: 1024, height: 512 },
      },
      metadata: {
        recipeProviderDirectives: directives,
        recipeModule: {
          id: recipeId,
          title: 'Board',
          supportedProviders: ['codex', 'chatgpt', 'google', 'neon', 'dry_run'],
        },
      },
    });
    expect(spec.quality?.constraints.join(' ')).toContain(
      'use the explicitly selected solid background',
    );
  });

  it('rejects unsupported provider pairings before provider compilation', () => {
    expect(() =>
      buildGenerationTaskSpecFromRecipe({
        id: 'spec-fal-style',
        providerId: 'fal',
        config: {
          ...DEFAULT_GENERATION_CONFIG,
          prompt: 'a precise mineral study',
          recipeId: 'styles',
          recipeParams: {
            presetId: 'SPXA-001',
            presetName: 'Studio Headshot',
          },
        },
      }),
    ).toThrow('Workflow styles does not support provider fal.');
  });
});
