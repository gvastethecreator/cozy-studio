import { describe, expect, it } from 'vitest';
import type { CodeExtensionListWorkflow } from '../packages/shared/src/extensionApi/api';
import { setExtensionRecipes } from './recipeIds';
import { CODEX_HTTP_MODEL } from '../packages/shared/src/codexExecutionContract';
import {
  buildComposerProviderProjection,
  resolveProviderImageSize,
  resolveProviderMaxInputImages,
  resolveRecipeProviderBlock,
  resolveProviderSupportsTransparentBackground,
} from './composerProviderProjection';

const emptyAttachments: never[] = [];
const maps: CodeExtensionListWorkflow = {
  recipeId: 'example.fixture-workflow/maps',
  labels: { en: { title: 'Maps', description: 'Prepare maps' } },
  tasks: { default: 'image_generate', supported: ['image_generate'] },
  requires: { features: ['perception_maps'] },
  output: { fidelity: 'registered' },
  paramsVersion: 1,
  parameters: 'maps.json',
  schema: { type: 'object' },
  mcp: 'generate',
};

describe('composerProviderProjection', () => {
  it('keeps Codex generate unblocked and shows Codex chrome', () => {
    const projection = buildComposerProviderProjection({
      providerId: 'codex',
      codexTransport: 'codex_app_server',
      recipeId: null,
      aspectRatio: '2:3',
      attachments: emptyAttachments,
      providerReadiness: { canExecute: false },
      codexModelCatalog: {
        models: [
          {
            ...CODEX_HTTP_MODEL,
            id: 'gpt-5.4-mini',
            supportedReasoningEfforts: [{ reasoningEffort: 'low', description: null }],
          },
        ],
        source: 'app-server',
        authMode: 'chatgpt',
        fetchedAt: '2026-09-05',
        planType: null,
        error: null,
        recommendedDefaultModel: 'gpt-5.4-mini',
      },
      executionModel: 'gpt-5.4-mini',
      executionReasoningEffort: 'low',
      executionSpeed: 'standard',
      catalogError: null,
    });

    expect(projection.kind).toBe('codex');
    expect(projection.showCodexModelChrome).toBe(true);
    expect(projection.showCodexPromptTools).toBe(true);
    expect(projection.tuningControls).toEqual(['reasoning', 'speed']);
    expect(projection.maxOutputCount).toBe(10);
    expect(projection.generateBlock).toBeNull();
    expect(resolveProviderMaxInputImages('codex')).toBe(10);
    expect(resolveProviderMaxInputImages('grok')).toBe(5);
    expect(resolveProviderMaxInputImages('grok', 'grok-imagine-image-2.0')).toBe(3);
    expect(resolveProviderMaxInputImages('openai', 'gpt-image-2.6-flare')).toBe(16);
    expect(resolveProviderMaxInputImages('openai', 'dall-e-3')).toBe(0);
    expect(resolveProviderMaxInputImages('replicate', 'black-forest-labs/flux-schnell')).toBe(0);
    expect(resolveProviderMaxInputImages('replicate', 'fixture/edit')).toBe(10);
    expect(resolveProviderMaxInputImages('comfy')).toBe(0);
  });

  it('blocks Grok generate for an unsupported recipe and hides Codex chrome', () => {
    const projection = buildComposerProviderProjection({
      providerId: 'grok',
      recipeId: 'example.fixture-workflow/sketch',
      aspectRatio: '1:1',
      attachments: emptyAttachments,
      providerReadiness: { canExecute: true },
      codexModelCatalog: null,
      executionModel: 'gpt-5.4-mini',
      executionReasoningEffort: 'low',
      executionSpeed: 'standard',
      catalogError: null,
    });

    expect(projection.kind).toBe('grok');
    expect(projection.showCodexModelChrome).toBe(false);
    expect(projection.showCodexPromptTools).toBe(false);
    expect(projection.controls).toEqual(['ratio']);
    expect(projection.tuningControls).toEqual([]);
    expect(projection.maxOutputCount).toBe(1);
    expect(projection.generateBlock).toMatchObject({ code: 'unsupported_grok_recipe' });
  });
  it('projects ChatGPT independently of the Codex catalog and keeps app-server settings', () => {
    const input = {
      providerId: 'chatgpt' as const,
      codexTransport: 'subscription_http' as const,
      codexAvailableTransports: ['subscription_http'] as const,
      recipeId: null,
      aspectRatio: '16:9' as const,
      attachments: [],
      providerReadiness: { canExecute: false },
      codexModelCatalog: null,
      executionModel: 'gpt-5.6-luna',
      executionReasoningEffort: 'max',
      executionSpeed: 'fast' as const,
      catalogError: null,
    };
    const projection = buildComposerProviderProjection(input);
    expect(projection.generateBlock).toBeNull();
    expect(projection.tuningControls).toEqual(['background']);
    expect(projection.execution.selectedModel?.id).toBe('gpt-6-sol');
    expect(projection.execution.summary).toContain('Flare');
    expect(projection.execution.selectedImageModel?.id).toBe('gpt-image-2.5-flare');
    expect(projection.execution.imageModels.map((model) => model.id)).toEqual([
      'gpt-image-2.6-flare',
      'gpt-image-2.6-sunburst',
      'gpt-image-2.5-flare',
      'gpt-image-2.5-sunburst',
      'gpt-image-2',
    ]);
    expect(projection.execution.showImageSizeControl).toBe(false);
    expect(projection.execution.imageSizeOptions.map((option) => option.tier)).toEqual([
      '1K',
      '2K',
      '4K',
    ]);
    expect(projection.execution.selectedImageSize).toMatchObject({
      tier: '1K',
      size: '1536x864',
    });
    expect(projection.execution.summary).not.toContain('1K');
    expect(projection.execution.reasoningOptions).toEqual(['provider_default']);
    expect(projection.execution.speedOptions).toEqual(['standard']);
    expect(projection.execution.availableTransports).toEqual(['subscription_http']);

    const appProjection = buildComposerProviderProjection({
      ...input,
      providerId: 'codex',
      codexAvailableTransports: ['codex_app_server'],
      codexTransport: 'codex_app_server',
      codexModelCatalog: {
        models: [
          {
            ...CODEX_HTTP_MODEL,
            id: 'gpt-5.6-luna',
            displayName: 'GPT-5.6-LUNA',
            supportedReasoningEfforts: [{ reasoningEffort: 'max', description: null }],
            additionalSpeedTiers: ['fast'],
          },
        ],
        source: 'app-server',
        authMode: 'chatgpt',
        fetchedAt: '2026-09-05',
        planType: 'pro',
        error: null,
        recommendedDefaultModel: 'gpt-5.6-luna',
      },
    });
    expect(appProjection.generateBlock).toBeNull();
    expect(appProjection.execution.selectedModel?.id).toBe('gpt-5.6-luna');
    expect(appProjection.execution.summary).toContain('MAX');
    expect(appProjection.execution.showImageSizeControl).toBe(false);
    expect(appProjection.execution.imageSizeOptions).toEqual([]);

    expect(
      buildComposerProviderProjection({ ...input, codexAvailableTransports: ['codex_app_server'] })
        .generateBlock?.code,
    ).toBe('codex_transport_unavailable');
  });

  it('blocks Generate before the job when the recipe does not run on the provider', ({
    onTestFinished,
  }) => {
    onTestFinished(() => setExtensionRecipes([]));
    setExtensionRecipes([{ state: 'enabled', workflows: [maps] }]);
    const input = {
      providerId: 'fal' as const,
      recipeId: 'styles' as const,
      aspectRatio: '1:1' as const,
      attachments: emptyAttachments,
      providerReadiness: { canExecute: false },
      codexModelCatalog: null,
      executionModel: 'gpt-5.4-mini',
      executionReasoningEffort: 'low',
      executionSpeed: 'standard' as const,
      catalogError: null,
    };
    expect(buildComposerProviderProjection(input).generateBlock).toEqual({
      code: 'unsupported_recipe_provider',
      message:
        'Styles does not run on fal.ai. Switch provider to Codex, ChatGPT, Grok, Google, Antigravity, Neon or OpenAI.',
    });
    expect(resolveRecipeProviderBlock('openai', 'styles')).toBeNull();
    expect(
      buildComposerProviderProjection({
        ...input,
        providerId: 'chatgpt',
        codexAvailableTransports: ['subscription_http'],
        recipeId: maps.recipeId,
      }).generateBlock,
    ).toEqual({
      code: 'unsupported_recipe_provider',
      message: 'Maps does not run on ChatGPT. Switch provider to Google or Antigravity.',
    });
    setExtensionRecipes([
      { state: 'enabled', workflows: [{ ...maps, requires: { features: ['model_output'] } }] },
    ]);
    expect(resolveRecipeProviderBlock('chatgpt', maps.recipeId)?.message).toBe(
      'Set up a compatible provider to use Maps.',
    );
    const defaultProjection = buildComposerProviderProjection({
      ...input,
      providerId: 'comfy',
      codexTransport: 'codex_app_server',
      recipeId: null,
      catalogError: 'Codex offline',
    });
    expect(defaultProjection.generateBlock).toBeNull();
    expect(defaultProjection.execution.selectedModel).toBeNull();
    expect(defaultProjection.execution.selectedTransport).toBeNull();
    expect(defaultProjection.execution.summary).toBe('ComfyUI');
    expect(defaultProjection.execution.sourceMessage).toBeNull();
    expect(buildComposerProviderProjection({ ...input, recipeId: null }).generateBlock).toBeNull();
    expect(resolveProviderImageSize('codex', '4K')).toBe('1K');
    expect(resolveProviderImageSize('chatgpt', '4K')).toBe('4K');
  });

  it('caps fal output count at 4 and google at 1', () => {
    expect(
      buildComposerProviderProjection({
        providerId: 'fal',
        recipeId: null,
        aspectRatio: '1:1',
        attachments: emptyAttachments,
        providerReadiness: { canExecute: false },
        codexModelCatalog: null,
        executionModel: 'gpt-5.4-mini',
        executionReasoningEffort: 'low',
        executionSpeed: 'standard',
        catalogError: null,
      }).maxOutputCount,
    ).toBe(4);
    expect(
      buildComposerProviderProjection({
        providerId: 'google',
        recipeId: null,
        aspectRatio: '1:1',
        attachments: emptyAttachments,
        providerReadiness: { canExecute: false },
        codexModelCatalog: null,
        executionModel: 'gpt-5.4-mini',
        executionReasoningEffort: 'low',
        executionSpeed: 'standard',
        catalogError: null,
      }).maxOutputCount,
    ).toBe(1);
  });

  it('projects Google image models, resolution tiers, and readiness blocks', ({
    onTestFinished,
  }) => {
    onTestFinished(() => setExtensionRecipes([]));
    setExtensionRecipes([{ state: 'enabled', workflows: [maps] }]);
    const ready = buildComposerProviderProjection({
      providerId: 'google',
      recipeId: 'example.fixture-workflow/sketch',
      aspectRatio: '16:9',
      attachments: emptyAttachments,
      providerReadiness: { canExecute: true },
      codexModelCatalog: null,
      executionModel: 'gpt-5.4-mini',
      executionReasoningEffort: 'low',
      executionSpeed: 'standard',
      googleImageModel: 'gemini-3.1-flash-image',
      imageSize: '512px',
      catalogError: null,
    });
    expect(ready.kind).toBe('google');
    expect(ready.showGoogleModelChrome).toBe(true);
    expect(ready.tuningControls).toEqual(['size']);
    expect(ready.generateBlock).toBeNull();
    expect(ready.execution.selectedGoogleImageModel?.id).toBe('gemini-3.1-flash-image');
    expect(ready.execution.selectedGoogleImageSize).toBe('512px');
    expect(ready.execution.summary).toBe('Gemini 3.1 Flash Image · 512px');
    expect(resolveProviderImageSize('google', '512px')).toBe('512px');
    expect(resolveProviderImageSize('google', '4K')).toBe('4K');
    expect(resolveProviderImageSize('google', '8K', 'gemini-nano-banana-3')).toBe('8K');
    expect(resolveProviderImageSize('google', '8K', 'gemini-nano-banana-2.1')).toBe('1K');
    expect(resolveProviderMaxInputImages('google', 'gemini-nano-banana-3')).toBe(14);
    expect(resolveRecipeProviderBlock('google', maps.recipeId, 'gemini-3-pro-image')).toMatchObject(
      {
        code: 'google_map_model',
        message: expect.stringContaining('Nano Banana 3'),
      },
    );
    expect(resolveRecipeProviderBlock('google', maps.recipeId, 'gemini-nano-banana-3')).toBeNull();
    expect(
      resolveRecipeProviderBlock(
        'google',
        'example.fixture-workflow/board',
        'gemini-nano-banana-3',
        {
          operation: 'upscale',
        },
      ),
    ).toMatchObject({ code: 'google_workflow_operation' });
    expect(resolveProviderSupportsTransparentBackground('google', 'gemini-nano-banana-3')).toBe(
      true,
    );
    expect(resolveProviderSupportsTransparentBackground('google', 'gemini-nano-banana-2.1')).toBe(
      false,
    );

    const google = {
      providerId: 'google',
      recipeId: null,
      googleImageModel: 'gemini-nano-banana-3',
      aspectRatio: '1:1',
      attachments: emptyAttachments,
      providerReadiness: { canExecute: false },
      codexModelCatalog: null,
      executionModel: 'gpt-5.4-mini',
      executionReasoningEffort: 'low',
      executionSpeed: 'standard',
      catalogError: null,
    } as const;
    const unready = buildComposerProviderProjection(google);
    expect(unready.generateBlock?.code).toBe('google_not_ready');
    expect(unready.tuningControls).toContain('outputFormat');
    expect(
      buildComposerProviderProjection({ ...google, recipeId: 'example.fixture-workflow/board' })
        .tuningControls,
    ).toContain('outputFormat');
  });

  it('projects Antigravity CLI models, reasoning effort, and quota exhaustion blocks', () => {
    const models = [
      { id: 'gemini-4-hydrogen-low', label: 'Gemini 4 Hydrogen (Low)' },
      { id: 'gemini-4-carbon-high', label: 'Gemini 4 Carbon (High)' },
    ];
    const ready = buildComposerProviderProjection({
      providerId: 'antigravity',
      recipeId: null,
      aspectRatio: '1:1',
      attachments: emptyAttachments,
      providerReadiness: { canExecute: true },
      codexModelCatalog: null,
      executionModel: 'gpt-5.4-mini',
      executionReasoningEffort: 'low',
      executionSpeed: 'standard',
      antigravityModels: models,
      antigravityDefaultModel: 'gemini-4-hydrogen-low',
      antigravityModel: 'gemini-4-carbon-high',
      antigravityReasoningEffort: 'xhigh',
      catalogError: null,
    });
    expect(ready.showAntigravityModelChrome).toBe(true);
    expect(ready.tuningControls).toEqual(['reasoning']);
    expect(ready.generateBlock).toBeNull();
    expect(ready.execution.selectedAntigravityModel?.label).toBe('Gemini 4 Carbon (High)');
    expect(ready.execution.antigravityReasoningEffort).toBe('xhigh');
    expect(ready.execution.summary).toBe('Gemini 4 Carbon (High) · XHIGH');

    const exhausted = buildComposerProviderProjection({
      providerId: 'antigravity',
      recipeId: null,
      aspectRatio: '1:1',
      attachments: emptyAttachments,
      providerReadiness: { canExecute: true, antigravityExhausted: true },
      codexModelCatalog: null,
      executionModel: 'gpt-5.4-mini',
      executionReasoningEffort: 'low',
      executionSpeed: 'standard',
      catalogError: null,
    });
    expect(exhausted.generateBlock?.code).toBe('antigravity_quota_exhausted');
  });
});
