/** @vitest-environment jsdom */
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { toStudioAssetUrl } from '../services/studio-api/assetUrls';
import { DEFAULT_GENERATION_CONFIG } from '../constants';
import { selectProviderReadiness } from '../lib/providerReadiness';
import { prepareStudioGenerationRequest } from '../lib/studioGenerationRequest';
import {
  buildGenerateOverridesWithCurrentAttachments,
  buildRecipeRestoreConfig,
  useStudioGenerationActions,
} from './useStudioGenerationActions';

vi.mock('../lib/codeExtensionState', () => ({
  currentCodeExtensions: async () => [
    { state: 'enabled', workflows: [{ recipeId: 'relight', sourcePixels: 'input' }] },
  ],
}));

describe('prepareStudioGenerationRequest', () => {
  it('copies execution attachments and preserves the composer attachment state', () => {
    const attachment = {
      id: 'att-1',
      name: 'ref.png',
      dataUrl: 'data:image/png;base64,AAAA',
      strength: 0.15,
    };

    const request = prepareStudioGenerationRequest({
      generationConfig: {
        ...DEFAULT_GENERATION_CONFIG,
        prompt: '',
        attachments: [attachment],
      },
    });

    expect(request.ok).toBe(true);
    if (!request.ok) return;

    attachment.strength = 0.75;

    expect(request.shouldClearComposerAttachments).toBe(false);
    expect(request.finalConfig.attachments).toEqual([
      {
        id: 'att-1',
        name: 'ref.png',
        dataUrl: 'data:image/png;base64,AAAA',
        strength: 0.15,
      },
    ]);
  });

  it('uses style override attachments without mutating the active config object', () => {
    const request = prepareStudioGenerationRequest({
      generationConfig: {
        ...DEFAULT_GENERATION_CONFIG,
        prompt: 'base prompt',
        attachments: [],
      },
      configOverrides: {
        recipeId: 'styles',
        attachments: [
          {
            id: 'fallback-1',
            name: 'style-base.jpg',
            dataUrl: 'data:image/jpeg;base64,BBBB',
            strength: 0.5,
          },
          {
            id: 'fallback-2',
            name: 'style-detail.jpg',
            dataUrl: 'data:image/jpeg;base64,CCCC',
            strength: 0.3,
          },
        ],
      },
    });

    expect(request.ok).toBe(true);
    if (!request.ok) return;

    expect(request.finalConfig.recipeId).toBe('styles');
    expect(request.finalConfig.attachments).toHaveLength(2);
    expect(request.shouldClearComposerAttachments).toBe(false);
  });

  it('keeps multiple references on the default Create request up to the provider cap', () => {
    const request = prepareStudioGenerationRequest({
      generationConfig: {
        ...DEFAULT_GENERATION_CONFIG,
        prompt: 'multi ref expected',
        attachments: [
          {
            id: 'att-1',
            name: 'one.png',
            dataUrl: 'data:image/png;base64,AAAA',
            strength: 0.5,
          },
          {
            id: 'att-2',
            name: 'two.png',
            dataUrl: 'data:image/png;base64,BBBB',
            strength: 0.5,
          },
        ],
      },
    });

    expect(request.ok).toBe(true);
    if (!request.ok) return;

    expect(request.finalConfig.attachments.map((item) => item.id)).toEqual(['att-1', 'att-2']);
  });

  it('preserves timeline multi-image attachment payloads', () => {
    const request = prepareStudioGenerationRequest({
      generationConfig: {
        ...DEFAULT_GENERATION_CONFIG,
        prompt: 'timeline run',
        recipeId: 'timeline',
        attachments: [
          {
            id: 'att-1',
            name: 'one.png',
            dataUrl: 'data:image/png;base64,AAAA',
            strength: 0.5,
          },
          {
            id: 'att-2',
            name: 'two.png',
            dataUrl: 'data:image/png;base64,BBBB',
            strength: 0.5,
          },
        ],
      },
    });

    expect(request.ok).toBe(true);
    if (!request.ok) return;

    expect(request.finalConfig.attachments).toHaveLength(2);
  });

  it('preserves up to ten style reference images', () => {
    const attachments = Array.from({ length: 11 }, (_, index) => ({
      id: `att-${index + 1}`,
      name: `ref-${index + 1}.png`,
      dataUrl: `data:image/png;base64,REF${index + 1}`,
      strength: 0.5,
    }));

    const request = prepareStudioGenerationRequest({
      generationConfig: {
        ...DEFAULT_GENERATION_CONFIG,
        prompt: 'style blend',
        recipeId: 'styles',
        attachments,
      },
    });

    expect(request.ok).toBe(true);
    if (!request.ok) return;

    expect(request.finalConfig.attachments.map((attachment) => attachment.id)).toEqual(
      Array.from({ length: 10 }, (_, index) => `att-${index + 1}`),
    );
  });

  it('rejects empty generation without prompt or reference image', () => {
    const request = prepareStudioGenerationRequest({
      generationConfig: {
        ...DEFAULT_GENERATION_CONFIG,
        prompt: '   ',
        attachments: [],
      },
    });

    expect(request).toEqual({
      ok: false,
      message: 'Type a prompt before generating',
    });
  });
});

describe('useStudioGenerationActions attachment reuse helpers', () => {
  it('replaces stale regenerate attachments with the current composer attachments', () => {
    const currentAttachment = {
      id: 'current-ref',
      name: 'current.png',
      dataUrl: 'data:image/png;base64,CURRENT',
      strength: 0.25,
    };
    const currentAttachments = [currentAttachment];

    const overrides = buildGenerateOverridesWithCurrentAttachments(
      {
        prompt: 'reuse config',
        attachments: [
          {
            id: 'stale-ref',
            name: 'stale.png',
            dataUrl: 'data:image/png;base64,STALE',
            strength: 0.9,
          },
        ],
      },
      currentAttachments,
    );

    expect(overrides).toEqual({
      prompt: 'reuse config',
      attachments: [currentAttachment],
    });
    expect(overrides?.attachments).not.toBe(currentAttachments);

    currentAttachment.strength = 0.8;
    expect(overrides?.attachments?.[0]?.strength).toBe(0.25);
  });

  it('preserves current composer attachments when loading a saved recipe config', () => {
    const currentAttachment = {
      id: 'live-ref',
      name: 'live.png',
      dataUrl: 'data:image/png;base64,LIVE',
      strength: 0.4,
    };
    const currentAttachments = [currentAttachment];

    const restoredConfig = buildRecipeRestoreConfig(
      {
        ...DEFAULT_GENERATION_CONFIG,
        prompt: 'saved recipe',
        recipeId: 'styles',
        negativePrompt: 'text, watermark',
        recipeParams: { baseNegativePrompt: 'text' },
        attachments: [
          {
            id: 'old-ref',
            name: 'old.png',
            dataUrl: 'data:image/png;base64,OLD',
            strength: 0.95,
          },
        ],
      },
      currentAttachments,
    );

    expect(restoredConfig.negativePrompt).toBe('text');
    expect(restoredConfig.attachments).toEqual([currentAttachment]);
    expect(restoredConfig.attachments).not.toBe(currentAttachments);

    currentAttachment.strength = 0.7;
    expect(restoredConfig.attachments[0]?.strength).toBe(0.4);
  });

  it('restores original references only when explicitly selected and clones them', () => {
    const original = {
      id: 'original',
      name: 'source.png',
      dataUrl: '/library/source.png',
      strength: 0.9,
    };
    const config = { ...DEFAULT_GENERATION_CONFIG, attachments: [original] };
    const restored = buildRecipeRestoreConfig(config, [], true);
    expect(restored.attachments).toEqual([original]);
    expect(restored.attachments[0]).not.toBe(original);
    expect(buildRecipeRestoreConfig(config, []).attachments).toEqual([]);
  });

  it('restores references after a readable retry but waits for the saved provider to submit', async () => {
    const source = {
      id: 'original',
      name: 'source.png',
      dataUrl: '/library/source.png',
      strength: 1,
    };
    const config = { ...DEFAULT_GENERATION_CONFIG, attachments: [source] };
    const setRecipeDraft = vi.fn();
    const addToast = vi.fn();
    const executeEdit = vi.fn(async () => {});
    const executeGeneration = vi.fn(async () => {});
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response('', { status: 404 }))
      .mockResolvedValueOnce(new Response('image', { headers: { 'Content-Type': 'image/png' } }));
    vi.stubGlobal('fetch', fetch);
    const { result, unmount } = renderHook(() =>
      useStudioGenerationActions({
        generationConfigRef: { current: { ...DEFAULT_GENERATION_CONFIG, attachments: [] } },
        activeWorkspaceId: 'default',
        setGenerationConfig: vi.fn(),
        setRecipeDraft,
        updateGenerationConfig: vi.fn(),
        executeEdit,
        executeGeneration,
        addToast,
        closeModal: vi.fn(),
        closeOverlay: vi.fn(),
        isModalOpen: false,
        onRecipeSelection: vi.fn(),
        onViewChange: vi.fn(),
        activeProviderId: 'chatgpt',
        activeProviderReadiness: selectProviderReadiness(
          { capabilities: null, runtimePreflight: null },
          null,
        ),
        activeRecipe: null,
      }),
    );
    try {
      await act(async () =>
        expect(
          await result.current.handleLoadRecipe(config, { restoreOriginalReferences: true }),
        ).toBe(false),
      );
      expect(setRecipeDraft).not.toHaveBeenCalled();
      expect(addToast).toHaveBeenLastCalledWith(
        'Original references could not be read. Current references were kept.',
        'warning',
      );
      await act(async () =>
        expect(
          await result.current.handleLoadRecipe(config, { restoreOriginalReferences: true }),
        ).toBe(true),
      );
      expect(setRecipeDraft).toHaveBeenLastCalledWith(
        null,
        expect.objectContaining({ attachments: [source] }),
      );
      const original = { ...source, dataUrl: toStudioAssetUrl('/library/old/input.webp') };
      fetch.mockResolvedValueOnce({
        ok: true,
        blob: async () => new Blob(['pixels'], { type: 'image/webp' }),
      });
      await act(async () => {
        await result.current.handleLoadRecipe(
          { ...config, recipeId: 'relight', attachments: [original] },
          { restoreOriginalReferences: true },
        );
      });
      expect(setRecipeDraft).toHaveBeenLastCalledWith(
        'relight',
        expect.objectContaining({
          attachments: [{ ...source, dataUrl: 'data:image/webp;base64,cGl4ZWxz' }],
        }),
      );
      expect(original.dataUrl).toBe(toStudioAssetUrl('/library/old/input.webp'));
      await act(async () => {
        await result.current.handleGenerate('Use the restored image', config);
        await result.current.handleExecuteEdit(source, '', 'Change the background');
      });
      expect(executeGeneration).not.toHaveBeenCalled();
      expect(executeEdit).not.toHaveBeenCalled();
    } finally {
      unmount();
      vi.unstubAllGlobals();
    }
  });
});

describe('handleExecuteEdit re-entry', () => {
  it('ignores a second edit while the first one is still running', async () => {
    const source = {
      id: 'original',
      name: 'source.png',
      dataUrl: '/library/source.png',
      strength: 1,
    };
    let finish!: () => void;
    const executeEdit = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    const closeOverlay = vi.fn();
    const onEditSettled = vi.fn();
    const { result, unmount } = renderHook(() =>
      useStudioGenerationActions({
        generationConfigRef: { current: { ...DEFAULT_GENERATION_CONFIG, attachments: [] } },
        activeWorkspaceId: 'default',
        setGenerationConfig: vi.fn(),
        setRecipeDraft: vi.fn(),
        updateGenerationConfig: vi.fn(),
        executeEdit,
        executeGeneration: vi.fn(async () => {}),
        addToast: vi.fn(),
        closeModal: vi.fn(),
        closeOverlay,
        isModalOpen: false,
        onRecipeSelection: vi.fn(),
        onViewChange: vi.fn(),
        onEditSettled,
        activeProviderId: 'chatgpt',
        activeProviderReadiness: { canExecute: true },
        activeRecipe: null,
      }),
    );
    try {
      let first!: Promise<unknown>;
      let second!: Promise<unknown>;
      act(() => {
        first = result.current.handleExecuteEdit(source, '', 'one');
        second = result.current.handleExecuteEdit(source, '', 'two');
      });
      expect(executeEdit).toHaveBeenCalledTimes(1);
      await act(async () => {
        finish();
        await first;
        await second;
      });
      expect(closeOverlay).toHaveBeenCalledTimes(1);
      expect(onEditSettled).toHaveBeenCalledTimes(1);
    } finally {
      unmount();
    }
  });
});
