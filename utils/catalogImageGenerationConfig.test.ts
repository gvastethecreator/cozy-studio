import { describe, expect, it } from 'vitest';

import type { CatalogImage } from '../packages/shared/src';
import { resolveStudioApiBase } from '../services/studioRuntime';
import { DEFAULT_GENERATION_CONFIG } from '../constants';
import { buildGenerationTaskSpecFromRecipe } from '../lib/recipeModules';
import { collectDirectGifJobIssues } from '../packages/shared/src/openaiImageContract';
import {
  buildGenerationConfigFromCatalogImage,
  getCatalogRegenerateIssue,
} from './catalogImageGenerationConfig';

function createCatalogImage(overrides: Partial<CatalogImage> = {}): CatalogImage {
  return {
    id: 'asset-1',
    libraryId: 'library-1',
    filePath: 'D:/tmp/asset.png',
    thumbnailPath: null,
    publicUrl: '/library/assets/asset.png',
    thumbnailUrl: null,
    prompt: 'Plain prompt',
    negativePrompt: null,
    aspectRatio: null,
    imageSize: null,
    width: 1024,
    height: 1024,
    mimeType: 'image/png',
    fileSizeBytes: 1234,
    jobId: 'job-1',
    workspaceId: 'workspace-1',
    batchId: null,
    recipeId: null,
    isFavorite: false,
    isDeleted: false,
    deletedAt: null,
    origin: 'generated',
    tags: [],
    generationConfig: null,
    createdAt: new Date().toISOString(),
    ...overrides,
  };
}

describe('buildGenerationConfigFromCatalogImage', () => {
  it('rehydrates recipe identity and transport fields from final prompts', () => {
    const recipeContext = [
      '--- CODEX RECIPE CONTEXT ---',
      'protocol: codex-recipe-v1',
      'recipe: styles',
      'title: STYLE TRANSFER PROTOCOL',
      '',
      'TARGET STYLE: NEO NOIR',
      '--- END CODEX RECIPE CONTEXT ---',
    ].join('\n');

    const asset = createCatalogImage({
      prompt: [
        'Create a neon alley portrait of a masked courier.',
        ['Recipe instructions:', recipeContext].join('\n'),
        'Avoid:\nlow quality, blurry',
        'ImageGen output size: 1024x1536',
        'Aspect ratio: 2:3 (portrait)',
      ].join('\n\n'),
    });

    const config = buildGenerationConfigFromCatalogImage(asset);

    expect(config.prompt).toBe('Create a neon alley portrait of a masked courier.');
    expect(config.recipeId).toBe('styles');
    expect(config).not.toHaveProperty('recipeContext');
    expect(config.negativePrompt).toBe('low quality, blurry');
    expect(config.aspectRatio).toBe('2:3');
  });

  it('prefers persisted generationConfig when available', () => {
    const asset = createCatalogImage({
      generationConfig: {
        prompt: 'Recovered prompt',
        recipeContext:
          '--- CODEX RECIPE CONTEXT ---\nprotocol: codex-recipe-v1\nrecipe: timeline\n--- END CODEX RECIPE CONTEXT ---',
        aspectRatio: '3:2',
        negativePrompt: 'noise',
        batchCount: 3,
      },
    });

    const config = buildGenerationConfigFromCatalogImage(asset);

    expect(config.prompt).toBe('Recovered prompt');
    expect(config.recipeId).toBe('timeline');
    expect(config.aspectRatio).toBe('3:2');
    expect(config.negativePrompt).toBe('noise');
    expect(config.batchCount).toBe(3);
  });

  it('rehydrates execution choices and direct GIF output for Regenerate', () => {
    const config = buildGenerationConfigFromCatalogImage(
      createCatalogImage({
        mimeType: 'image/gif',
        generationConfig: {
          prompt: 'Hero portrait',
          aspectRatio: '1:1',
          imageSize: '1K',
          model: 'codex-imagegen',
          executionModel: 'gpt-5.3-codex-spark',
          executionReasoningEffort: 'medium',
          executionSpeed: 'fast',
        },
      }),
    );

    expect(config.executionModel).toBe('gpt-5.3-codex-spark');
    expect(config.executionReasoningEffort).toBe('medium');
    expect(config.executionSpeed).toBe('fast');
    const alias = buildGenerationConfigFromCatalogImage(
      createCatalogImage({
        providerId: 'chatgpt',
        generationConfig: { codexImageModel: 'gpt-image-2.6-sunburst' },
      }),
    );
    expect(alias.codexImageModel).toBe('gpt-image-2.6-sunburst');
    expect(
      buildGenerationConfigFromCatalogImage(
        createCatalogImage({
          providerId: 'custom.example',
          generationConfig: {
            executionModel: 'workflow',
            workflowControls: { steps: 31, tiled: false },
          },
        }),
      ),
    ).toMatchObject({
      draftProviderId: 'custom.example',
      customModel: 'workflow',
      workflowControlValues: { 'custom.example': { steps: 31, tiled: false } },
    });
    const nanoBanana = buildGenerationConfigFromCatalogImage(
      createCatalogImage({
        providerId: 'google',
        generationConfig: {
          googleImageModel: 'gemini-nano-banana-3',
          googleImageOptions: { operation: 'svg_layering', thinkingLevel: 'high' },
          aspectRatio: '8:1',
          imageSize: '8K',
        },
      }),
    );
    expect(nanoBanana).toMatchObject({
      googleImageModel: 'gemini-nano-banana-3',
      googleImageOptions: { operation: 'svg_layering', thinkingLevel: 'high' },
      aspectRatio: '8:1',
      imageSize: '8K',
    });
    expect(config.outputMimeType).toBe('image/gif');
    const sourceSpec = buildGenerationTaskSpecFromRecipe({
      id: 'regenerate-gif',
      providerId: 'openai',
      config,
    });
    expect(sourceSpec.output.mimeType).toBe('image/gif');
    expect(
      collectDirectGifJobIssues({
        providerId: 'openai',
        imageModel: 'gpt-image-2.6-sunburst',
        sourceSpec,
      }),
    ).toEqual([]);
    expect(
      collectDirectGifJobIssues({
        providerId: 'chatgpt',
        imageModel: 'gpt-image-2',
        sourceSpec,
      })[0]?.code,
    ).toBe('gif_output_unavailable');
    const saved = buildGenerationConfigFromCatalogImage(
      createCatalogImage({
        jobId: null,
        generationConfig: { outputMimeType: 'image/gif' },
      }),
    );
    expect(saved.outputMimeType).toBe('image/gif');
    expect(
      buildGenerationConfigFromCatalogImage(
        createCatalogImage({
          jobId: null,
          mimeType: 'image/gif',
        }),
      ).outputMimeType,
    ).toBe('image/png');
  });

  it('replays the saved source assets and stops Regenerate when a required source is gone', () => {
    const config = buildGenerationConfigFromCatalogImage(
      createCatalogImage({
        generationConfig: {
          prompt: 'Restore it',
          recipeId: 'styles',
          recipeParams: {
            presetId: 'fixture',
            presetName: 'Fixture',
            styleReferenceMode: 'preserve',
          },
          attachments: [
            {
              role: 'input',
              name: 'old-photo.webp',
              localPath: 'D:/library/references/old-photo.webp',
              strength: 1,
            },
            { role: 'reference', name: 'detail.webp', sourceUrl: '/library/inputs/detail.webp' },
            { role: 'mask', name: 'mask.png', localPath: 'D:/library/masks/mask.png' },
          ],
        },
      }),
    );

    expect(config.attachments).toEqual([
      {
        id: 'source-asset-1-0',
        name: 'old-photo.webp',
        dataUrl: '',
        localPath: 'D:/library/references/old-photo.webp',
        strength: 1,
      },
      {
        id: 'source-asset-1-1',
        name: 'detail.webp',
        sourceUrl: '/library/inputs/detail.webp',
        dataUrl: `${resolveStudioApiBase()}/library/inputs/detail.webp`,
        strength: 0.5,
      },
    ]);
    expect(getCatalogRegenerateIssue(config)).toBeNull();
    expect(getCatalogRegenerateIssue({ ...config, attachments: [] })).toEqual({
      field: 'source',
      message: 'Source unavailable. Add it again in Create.',
    });
  });

  it('blocks a variation of an import that only has a placeholder title', () => {
    const config = buildGenerationConfigFromCatalogImage(
      createCatalogImage({
        origin: 'imported',
        prompt: 'Imported from Inbox: photo.png',
        generationConfig: { importedFromExternalOutputSource: { sourceId: 's1' } },
      }),
    );

    expect(config.prompt).toBe('');
    expect(getCatalogRegenerateIssue(config)).toEqual({
      field: 'prompt',
      message: 'No prompt saved.',
    });
  });

  it('falls back to generation defaults when execution fields are missing', () => {
    const config = buildGenerationConfigFromCatalogImage(createCatalogImage());

    expect(config.executionModel).toBe(DEFAULT_GENERATION_CONFIG.executionModel);
    expect(config.executionReasoningEffort).toBe(
      DEFAULT_GENERATION_CONFIG.executionReasoningEffort,
    );
    expect(config.executionSpeed).toBe(DEFAULT_GENERATION_CONFIG.executionSpeed);
  });
});
