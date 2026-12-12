import { describe, expect, it } from 'vitest';

import { DEFAULT_GENERATION_CONFIG } from '../../constants';
import { applyWorkflowContribution } from '../../packages/shared/src/extensionApi/workflows';
import {
  providerMeetsRequirements,
  type ProviderFeature,
} from '../../packages/shared/src/providers/manifest';
import {
  buildGenerationTaskSpecFromRecipe,
  buildRecipeProviderDirectives,
  createRecipeDefaultParams,
  getRecipeModule,
  getRecipeParameterOptions,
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
      if (recipeId === 'spritesheet') {
        // A sprite sheet keeps its chosen sheet fill. The reference sets identity only.
        expect(maintained.output.background).toBe('opaque');
        expect(maintained.quality?.constraints.join(' ')).toContain(
          'use the explicitly selected solid background',
        );
      } else {
        expect(maintained.output.background).toBe('auto');
        expect(maintained.quality?.constraints.join(' ')).toContain(
          'maintain the primary input background',
        );
        expect(maintained.quality?.constraints.join(' ')).toContain(
          'Follow explicit background or environment changes',
        );
      }
      expect(
        JSON.stringify([maintained.metadata.recipeProviderDirectives, maintained.quality]),
      ).not.toMatch(
        /NEUTRAL_STUDIO_WHITE_OR_GREY|SOLID_GREEN_|Legacy key color|NATIVE_TRANSPARENT_ALPHA/,
      );
      if (recipeId === 'sprite-atlas')
        expect(maintained.metadata.spriteAtlas).toMatchObject({ transparent: false });
      const textOnly = buildGenerationTaskSpecFromRecipe({
        id: 'text-background',
        providerId,
        config: { ...config, outputBackground: 'workflow', prompt: 'A castle on a moonlit hill' },
      });
      if (recipeId !== 'spritesheet') {
        expect(textOnly.output.background).toBe('auto');
        expect(textOnly.quality?.constraints.join(' ')).toContain(
          'follow the background or environment described in the user request',
        );
      }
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
    const modules = listRecipeModules();
    const styles = getRecipeModule('styles');
    const spritesheet = getRecipeModule('spritesheet');

    expect(modules.map((module) => module.id)).toEqual([
      'animation-sequence',
      'styles',
      'remaster',
      'visual-perception',
      'parallax',
      'relight',
      'layers',
      'new-view',
      'spritesheet',
      'sprite-atlas',
      'cinematic',
      'character-lab',
      'character',
      'camera',
      'timeline',
    ]);
    expect(getRecipeModule('animation-sequence')).toMatchObject({
      title: 'Animation Sequence',
      defaultTask: 'image_generate',
      supportedTasks: ['image_generate', 'image_edit'],
    });
    expect(styles).toMatchObject({
      title: 'Styles',
      defaultTask: 'image_generate',
      supportedTasks: ['image_generate', 'image_edit', 'style_preset_card'],
      supportedProviders: ['codex', 'chatgpt', 'grok', 'google', 'antigravity', 'dry_run'],
    });
    expect(styles?.parameters.map((parameter) => parameter.id)).toContain('presetId');
    expect(spritesheet?.defaultTask).toBe('sprite_sheet');
    expect(spritesheet && getRecipeParameterOptions(spritesheet, 'grid')).toContain('4x2');
    expect(getRecipeModule('sprite-atlas')).toMatchObject({
      title: 'Sprite Atlas',
      defaultTask: 'sprite_sheet',
      supportedTasks: ['sprite_sheet', 'texture_generate', 'image_generate'],
    });
  });

  it('exposes defaults, controls, and ranges as part of the Recipe Module interface', () => {
    const remaster = getRecipeModule('remaster');
    const camera = getRecipeModule('camera');

    expect(remaster && createRecipeDefaultParams(remaster)).toMatchObject({
      style: 'Archive Restoration',
      lighting: 'Preserve Lighting',
      camera: 'Preserve Detail',
      anatomy: 'Preserve Geometry and Identity',
      text: 'Keep Original',
      color: 'Preserve Colors',
      fidelity: 100,
    });
    expect(camera?.parameters.find((parameter) => parameter.id === 'azimuth')).toMatchObject({
      control: 'slider',
      group: 'orbit',
      min: -180,
      max: 180,
    });
  });

  it('validates recipe params before building a Generation Task Spec', () => {
    const camera = getRecipeModule('camera');
    const spritesheet = getRecipeModule('spritesheet');
    const styles = getRecipeModule('styles');

    expect(camera && validateRecipeParams(camera, { azimuth: 400 }).errors).toEqual([
      'Workflow camera parameter azimuth is above maximum 180.',
    ]);
    expect(spritesheet && validateRecipeParams(spritesheet, { grid: '13x13' }).errors).toEqual([
      'Workflow spritesheet parameter grid has unsupported option: 13x13.',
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
    const visualPerception = getRecipeModule('visual-perception');
    expect(styles).toBeTruthy();
    expect(styles && isRecipeTaskSupported(styles, 'style_preset_card')).toBe(true);
    expect(styles && isRecipeProviderSupported(styles, 'codex')).toBe(true);
    expect(styles && isRecipeProviderSupported(styles, 'grok')).toBe(true);
    expect(styles && isRecipeProviderSupported(styles, 'fal')).toBe(false);
    expect(visualPerception).toBeTruthy();
    expect(visualPerception && isRecipeProviderSupported(visualPerception, 'google')).toBe(true);
    expect(visualPerception && isRecipeProviderSupported(visualPerception, 'antigravity')).toBe(
      true,
    );
    expect(visualPerception && isRecipeProviderSupported(visualPerception, 'chatgpt')).toBe(false);
    expect(visualPerception && isRecipeProviderSupported(visualPerception, 'codex')).toBe(false);
  });

  it('derives the provider lists the workflows had before they declared requirements', () => {
    const editProviders = ['chatgpt', 'dry_run', 'google'];
    const multiImageProviders = ['antigravity', 'chatgpt', 'codex', 'dry_run', 'google'];
    const before: Record<string, string[]> = {
      'animation-sequence': ['chatgpt', 'codex', 'dry_run'],
      'sprite-atlas': ['chatgpt', 'codex', 'dry_run'],
      spritesheet: ['chatgpt', 'codex', 'dry_run'],
      'character-lab': ['chatgpt', 'codex', 'dry_run'],
      camera: multiImageProviders,
      character: multiImageProviders,
      cinematic: multiImageProviders,
      remaster: multiImageProviders,
      timeline: multiImageProviders,
      layers: editProviders,
      'new-view': editProviders,
      parallax: editProviders,
      relight: editProviders,
      'visual-perception': ['antigravity', 'dry_run', 'google'],
      styles: ['antigravity', 'chatgpt', 'codex', 'dry_run', 'google', 'grok'],
    };
    expect(
      Object.fromEntries(
        listRecipeModules().map((module) => [module.id, [...module.supportedProviders].sort()]),
      ),
    ).toEqual(before);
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
          supportedProviders: ['codex', 'chatgpt', 'grok', 'google', 'antigravity', 'dry_run'],
        },
      },
    });
    expect(spec.metadata.recipeProviderDirectives).toMatchObject({
      protocol: 'recipe-provider-directives/v1',
      recipeId: 'styles',
    });
  });

  it('builds a provider-independent Generation Task Spec from recipe params', () => {
    const spec = buildGenerationTaskSpecFromRecipe({
      id: 'spec-1',
      providerId: 'codex',
      config: {
        ...DEFAULT_GENERATION_CONFIG,
        prompt: 'a careful camera study of a ceramic bird',
        recipeId: 'camera',
        recipeParams: {
          azimuth: 45,
          elevation: 15,
          distance: 120,
        },
        negativePrompt: 'text, watermark',
        aspectRatio: '2:3',
        imageSize: '1K',
      },
    });

    expect(spec).toMatchObject({
      id: 'spec-1',
      task: 'image_generate',
      providerId: 'codex',
      prompt: 'a careful camera study of a ceramic bird',
      negativePrompt: 'text, watermark',
      recipeId: 'camera',
      recipeParams: {
        azimuth: 45,
        elevation: 15,
        distance: 120,
      },
      output: {
        aspectRatio: '2:3',
        imageSize: '1024x1536',
        requiresCatalogEntry: true,
      },
    });
    expect(spec.metadata.recipeProviderDirectives).toMatchObject({
      protocol: 'recipe-provider-directives/v1',
      recipeId: 'camera',
      title: 'Camera View',
    });
    expect(spec.metadata.recipeModule).toMatchObject({
      id: 'camera',
      defaultTask: 'image_generate',
      supportedProviders: ['codex', 'chatgpt', 'google', 'antigravity', 'dry_run'],
    });
    expect(spec.quality).toMatchObject({
      qualityPresetId: 'image_general',
      subject: null,
      negative: [],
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

  it('uses recipe-specific default tasks without encoding providers into task names', () => {
    const spec = buildGenerationTaskSpecFromRecipe({
      id: 'spec-sprite',
      providerId: 'codex',
      config: {
        ...DEFAULT_GENERATION_CONFIG,
        prompt: 'a tiny side-view hero run cycle',
        recipeId: 'spritesheet',
        recipeParams: {
          grid: '4x2',
        },
      },
    });

    expect(spec.task).toBe('sprite_sheet');
    expect(spec.providerId).toBe('codex');
    expect(spec.quality?.qualityPresetId).toBe('sprite_sheet');

    // Create starts with Default. A checked contribution must change its quality and fill too.
    const module = getRecipeModule('spritesheet')!;
    const base = buildGenerationTaskSpecFromRecipe({
      id: spec.id,
      providerId: spec.providerId,
      config: { ...DEFAULT_GENERATION_CONFIG, prompt: spec.prompt, recipeId: null },
    });
    const contributed = applyWorkflowContribution(
      base,
      {
        recipeId: module.id,
        labels: { en: { title: module.title, description: module.description } },
        paramsVersion: 1,
        parameters: 'schemas/sheet.json',
        tasks: { default: module.defaultTask, supported: module.supportedTasks },
        requires: module.requires,
        output: { fidelity: 'source', sheetFill: true },
        mcp: 'generate',
      },
      spec.recipeParams!,
      {
        task: 'sprite_sheet',
        prompt: spec.prompt,
        directives: buildRecipeProviderDirectives(module, spec.recipeParams)!,
      },
    );
    expect(contributed).toEqual(spec);
  });

  it('builds Sprite Atlas specs with normalized atlas metadata and directives', () => {
    const spec = buildGenerationTaskSpecFromRecipe({
      id: 'spec-sprite-atlas',
      providerId: 'codex',
      config: {
        ...DEFAULT_GENERATION_CONFIG,
        prompt: 'a side-view courier with crisp readable motion',
        recipeId: 'sprite-atlas',
        recipeParams: {
          presetId: 'platformer-character',
          stylePreset: 'pixel-art',
          backgroundRemoval: 'chroma',
          chromaKey: '#00FF00',
        },
      },
    });

    expect(spec.task).toBe('sprite_sheet');
    expect(spec.metadata.spriteAtlas).toMatchObject({
      presetId: 'platformer-character',
      assetKind: 'sprite',
      extractionMode: 'components',
    });
    expect(
      (spec.metadata.spriteAtlas as { rows: Array<{ id: string; frames: number }> }).rows,
    ).toContainEqual(expect.objectContaining({ id: 'idle', frames: 6 }));
    expect(spec.metadata.recipeProviderDirectives).toMatchObject({
      recipeId: 'sprite-atlas',
      title: 'Sprite Atlas',
    });
    expect(spec.quality).toMatchObject({
      qualityPresetId: 'sprite_sheet',
      style: 'pixel-art',
      color: '#00FF00',
      materials: 'sprite',
    });
  });

  it('builds Animation Sequence specs with selected frame metadata and no video task', () => {
    const spec = buildGenerationTaskSpecFromRecipe({
      id: 'spec-animation-sequence',
      providerId: 'codex',
      config: {
        ...DEFAULT_GENERATION_CONFIG,
        prompt: 'a ceramic fox waves in a tiny loop',
        recipeId: 'animation-sequence',
        recipeParams: {
          runId: 'anim-1',
          frameCount: 5,
          fps: 10,
          method: 'recursive',
          continuity: 'strict',
          frameIndex: 2,
        },
      },
    });

    expect(spec.task).toBe('image_generate');
    expect(spec.metadata.animationSequence).toMatchObject({
      contract: {
        frameCount: 5,
        fps: 10,
        method: 'recursive',
        continuity: 'strict',
      },
      frame: {
        id: 'frame-0003',
        ordinal: 3,
      },
    });
    expect(spec.metadata.recipeProviderDirectives).toMatchObject({
      recipeId: 'animation-sequence',
      title: 'Animation Sequence',
    });
    expect(spec.quality).toMatchObject({
      qualityPresetId: 'image_general',
      style: 'Style-locked animation frame sequence',
    });
    expect(spec.quality?.constraints.join(' ')).toContain('single frame');
  });

  it('lets Character Lab actions request supported task kinds and source/reference roles', () => {
    const spec = buildGenerationTaskSpecFromRecipe({
      id: 'spec-character-lab-sprite',
      providerId: 'codex',
      config: {
        ...DEFAULT_GENERATION_CONFIG,
        prompt: 'a compact walk cycle',
        recipeId: 'character-lab',
        recipeParams: {
          mode: 'spritesheets',
          actionId: 'spritesheets:walk',
          actionLabel: 'Walk',
          category: 'Movement',
          actionPrompt: 'a concise, 4-frame walking cycle showing the key poses of the movement.',
          task: 'sprite_sheet',
          mediaType: 'spritesheet',
          frames: 4,
          isCouplesPose: false,
          capability: 'ready',
          subject: 'compact courier',
          style: 'Pixel Art (16-bit): Retro console style, limited palette.',
          backgroundColor: '#000000',
          referencesCount: 1,
          hasSource: true,
        },
        attachments: [
          { id: 'source', name: 'source.png', dataUrl: 'data:image/png;base64,aaa', strength: 0.8 },
          { id: 'ref', name: 'style.png', dataUrl: 'data:image/png;base64,bbb', strength: 0.5 },
        ],
      },
    });

    expect(spec.task).toBe('sprite_sheet');
    expect(spec.assets.map((asset) => asset.role)).toEqual(['input', 'reference']);
    // The Lab prompt carries subject, style, and color once; quality intent does not repeat them.
    expect(spec.quality).toMatchObject({
      qualityPresetId: 'sprite_sheet',
      subject: null,
      style: null,
      color: null,
    });
    expect(spec.quality?.referenceRoles.map((role) => role.instruction)).toEqual([
      'Use as the primary character identity source.',
      'Style, detail, or accessory reference for the same character.',
    ]);
    expect(JSON.stringify(spec.metadata.recipeProviderDirectives)).toContain('spritesheets:walk');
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
