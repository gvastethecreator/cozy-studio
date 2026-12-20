import manifest from '../apps/local-server/test-fixtures/extensions/example.fixture-workflow/extension.json';
import type { CodeExtensionListWorkflow } from '../packages/shared/src/extensionApi/api';
import { setExtensionRecipes } from './recipeIds';
import { describe, expect, it } from 'vitest';

import { DEFAULT_GENERATION_CONFIG } from '../constants';
import type { Attachment } from '../types';
import {
  prepareStudioGenerationRequest,
  resolveStudioGenerateRecipeId,
} from './studioGenerationRequest';

function attachment(id: string): Attachment {
  return {
    id,
    name: `${id}.png`,
    dataUrl: `data:image/png;base64,${id}`,
    strength: 0.5,
  };
}

const poster = {
  ...manifest.code.contributes.workflows[0],
  schema: null,
  references: { max: 4 },
} as CodeExtensionListWorkflow;

describe('prepareStudioGenerationRequest', () => {
  it('limits references by the workflow and selected Google model', ({ onTestFinished }) => {
    const board = {
      ...poster,
      recipeId: 'example.fixture-workflow/board',
      references: { max: 14 },
    };
    setExtensionRecipes([{ state: 'enabled', workflows: [poster, board] }]);
    onTestFinished(() => setExtensionRecipes([]));
    const config = {
      ...DEFAULT_GENERATION_CONFIG,
      prompt: 'A walk cycle',
      attachments: Array.from({ length: 15 }, (_, index) => attachment(String(index))),
      aspectRatio: '21:9' as const,
      imageSize: '4K' as const,
      googleImageOptions: { thinkingLevel: 'high' as const },
      outputBackground: 'workflow' as const,
    };
    for (const [recipeId, limit] of [
      [null, 10],
      [poster.recipeId, 4],
      [board.recipeId, 10],
    ] as const) {
      const request = prepareStudioGenerationRequest({
        providerId: 'google',
        defaultGoogleImageModel: 'gemini-3.1-flash-lite-image',
        generationConfig: { ...config, recipeId },
      });
      expect(request).toMatchObject({
        ok: true,
        finalConfig: { aspectRatio: '21:9', imageSize: '1K', googleImageOptions: undefined },
      });
      expect(request.ok && request.finalConfig.attachments).toHaveLength(limit);
    }
    const atlas = {
      ...config,
      recipeId: board.recipeId,
      outputBackground: 'transparent' as const,
      outputMimeType: 'image/jpeg' as const,
    };
    expect(
      prepareStudioGenerationRequest({ providerId: 'google', generationConfig: atlas }),
    ).toMatchObject({
      ok: false,
      message: expect.stringContaining('Nano Banana 3'),
    });
    const native = prepareStudioGenerationRequest({
      providerId: 'google',
      generationConfig: atlas,
      defaultGoogleImageModel: 'gemini-nano-banana-3',
    });
    expect(native).toMatchObject({
      ok: true,
      finalConfig: {
        imageSize: '4K',
        outputMimeType: 'image/png',
        googleImageOptions: { thinkingLevel: 'high' },
      },
    });
    expect(native.ok && native.finalConfig.attachments).toHaveLength(14);
  });

  it('preserves Nano Banana 3 native upscaling options and all fourteen references', () => {
    const request = prepareStudioGenerationRequest({
      providerId: 'google',
      defaultGoogleImageModel: 'gemini-nano-banana-3',
      generationConfig: {
        ...DEFAULT_GENERATION_CONFIG,
        prompt: '',
        aspectRatio: '1:8',
        imageSize: '8K',
        googleImageOptions: { operation: 'upscale' },
        attachments: Array.from({ length: 14 }, (_, index) => attachment(String(index))),
      },
    });
    expect(request).toMatchObject({
      ok: true,
      finalConfig: {
        googleImageModel: 'gemini-nano-banana-3',
        googleImageOptions: { operation: 'upscale' },
        aspectRatio: '1:8',
        imageSize: '8K',
      },
    });
    expect(request.ok && request.finalConfig.attachments).toHaveLength(14);
    const noSources = prepareStudioGenerationRequest({
      providerId: 'google',
      defaultGoogleImageModel: 'gemini-nano-banana-3',
      generationConfig: {
        ...DEFAULT_GENERATION_CONFIG,
        googleImageOptions: { operation: 'upscale' },
      },
    });
    expect(noSources).toMatchObject({
      ok: false,
      message: 'Add images or a previous interaction ID to upscale.',
    });
    const continuation = prepareStudioGenerationRequest({
      providerId: 'google',
      defaultGoogleImageModel: 'gemini-nano-banana-3',
      generationConfig: {
        ...DEFAULT_GENERATION_CONFIG,
        prompt: '',
        googleImageOptions: {
          operation: 'upscale',
          previousInteractionId: 'interaction-42',
          thinkingLevel: 'high',
        },
      },
    });
    expect(continuation).toMatchObject({
      ok: true,
      finalConfig: {
        googleImageOptions: { operation: 'upscale', previousInteractionId: 'interaction-42' },
        imageSize: '2K',
      },
    });
  });

  it('uses the same reference influence from the Styles button and the composer', () => {
    const generationConfig = {
      ...DEFAULT_GENERATION_CONFIG,
      prompt: 'red cube',
      recipeId: 'styles' as const,
      attachments: [attachment('current')],
    };
    const composer = prepareStudioGenerationRequest({ generationConfig });
    const recipe = prepareStudioGenerationRequest({
      generationConfig,
      configOverrides: { attachments: generationConfig.attachments },
    });
    expect(composer.ok && composer.finalConfig.attachments).toEqual(
      recipe.ok && recipe.finalConfig.attachments,
    );
    expect(composer.ok && composer.finalConfig.attachments[0]?.strength).toBe(0.15);
    expect(generationConfig.attachments[0]?.strength).toBe(0.5);
  });

  it('holds a preserved reference more strongly than a reinterpreted one', () => {
    const generationConfig = {
      ...DEFAULT_GENERATION_CONFIG,
      prompt: 'red cube',
      recipeId: 'styles' as const,
      attachments: [attachment('current')],
    };
    const preserved = prepareStudioGenerationRequest({
      generationConfig: {
        ...generationConfig,
        recipeParams: { styleReferenceMode: 'preserve' },
      },
    });
    const reinterpreted = prepareStudioGenerationRequest({
      generationConfig: {
        ...generationConfig,
        recipeParams: { styleReferenceMode: 'reinterpret' },
      },
    });
    expect(preserved.ok && preserved.finalConfig.attachments[0]?.strength).toBe(0.85);
    expect(reinterpreted.ok && reinterpreted.finalConfig.attachments[0]?.strength).toBe(0.35);
  });
  it('captures the displayed HTTP default while preserving an explicit transport choice', () => {
    const generationConfig = { ...DEFAULT_GENERATION_CONFIG, prompt: 'red cube' };
    const request = prepareStudioGenerationRequest({
      generationConfig,
      defaultCodexTransport: 'subscription_http',
    });
    expect(request.ok && request.finalConfig.codexTransport).toBe('subscription_http');
    const explicit = prepareStudioGenerationRequest({
      generationConfig: { ...generationConfig, codexTransport: 'codex_app_server' },
      defaultCodexTransport: 'subscription_http',
    });
    expect(explicit.ok && explicit.finalConfig.codexTransport).toBe('codex_app_server');
  });
  it('keeps the source plus three references and omits private drafts', ({ onTestFinished }) => {
    setExtensionRecipes([{ state: 'enabled', workflows: [poster] }]);
    onTestFinished(() => setExtensionRecipes([]));
    const request = prepareStudioGenerationRequest({
      generationConfig: {
        ...DEFAULT_GENERATION_CONFIG,
        prompt: 'Draw a poster',
        recipeId: poster.recipeId,
        characterLabDraft: { subject: 'draft-only', activeMode: 'poses', views: {} },
        workflowViews: { other: { prompt: 'private draft', aspectRatio: '1:1', batchCount: 2 } },
        attachments: ['source', 'ref-1', 'ref-2', 'ref-3', 'extra'].map(attachment),
      },
    });

    expect(request.ok).toBe(true);
    if (!request.ok) return;
    expect(request.finalConfig).not.toHaveProperty('characterLabDraft');
    expect(request.finalConfig).not.toHaveProperty('workflowViews');
    expect(request.finalConfig.attachments.map((item) => item.id)).toEqual([
      'source',
      'ref-1',
      'ref-2',
      'ref-3',
    ]);
  });

  it('keeps an explicit Home recipeId even when the current route is a recipe', () => {
    expect(resolveStudioGenerateRecipeId({ recipeId: null }, 'styles')).toBeNull();
    expect(resolveStudioGenerateRecipeId(undefined, 'styles')).toBe('styles');
    expect(resolveStudioGenerateRecipeId({ prompt: 'boat' }, null)).toBeNull();
  });

  it('uses an explicit Home recipe override instead of a persisted Camera recipe', () => {
    const request = prepareStudioGenerationRequest({
      generationConfig: {
        ...DEFAULT_GENERATION_CONFIG,
        prompt: 'a red paper boat',
        recipeId: 'camera',
        aspectRatio: '1:1',
      },
      configOverrides: { recipeId: null },
      providerId: 'grok',
    });

    expect(request.ok).toBe(true);
    if (!request.ok) return;
    expect(request.finalConfig.recipeId).toBeNull();
    expect(request.finalConfig.prompt).toBe('a red paper boat');
  });

  it('blocks a Grok request for an unsupported recipe before the API call', () => {
    const request = prepareStudioGenerationRequest({
      generationConfig: {
        ...DEFAULT_GENERATION_CONFIG,
        prompt: 'orbit the subject',
        recipeId: 'camera',
        aspectRatio: '1:1',
      },
      providerId: 'grok',
    });

    expect(request).toEqual({
      ok: false,
      message: 'This workflow uses Codex. Switch provider or open a Grok workflow.',
    });
  });
});
