/** @vitest-environment jsdom */
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { useLayoutEffect, useRef, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_GENERATION_CONFIG } from '../constants';
import type { GeneratedImageWithConfig, ImageGenerationConfig } from '../types';
import type { ToastUiActionsValue } from '../contexts/ToastUiContext';
import type {
  StyleRuntimePack,
  StyleRuntimePreset,
} from '../components/recipes/styles/runtimeTypes';
import { useExtensionOpenRequests, useSavedSettingsRequests } from './useExtensionOpenRequests';
import { requestStudioOpen } from './useStudioOpenRequest';

const loadStyleRuntimePack = vi.hoisted(() => vi.fn());
vi.mock('../components/recipes/stylesData', () => ({ loadStyleRuntimePack }));

const getStudioJobDetail = vi.hoisted(() => vi.fn());
vi.mock('../services/studio-api/jobs', () => ({ getStudioJobDetail }));

const getCatalogImageDetail = vi.hoisted(() => vi.fn());
vi.mock('../services/studio-api/catalog', () => ({ getCatalogImageDetail }));

function dna(text: string): StyleRuntimePreset['style'] {
  return {
    aesthetic: text,
    subject_treatment: text,
    color_and_tone: text,
    lighting_and_shadow: text,
    texture_and_material: text,
    camera_and_composition: text,
    atmosphere_and_mood: text,
    rendering_and_quality: text,
  };
}

function fixturePack(count: number): StyleRuntimePack {
  return {
    id: 'fixture-pack',
    name: 'Fixture pack',
    description: 'Fixture pack',
    presets: Array.from({ length: count }, (_, index) => ({
      id: `preset-${index + 1}`,
      name: `Preset ${index + 1}`,
      style: dna(`style ${index + 1}`),
    })),
  };
}

function catalogDetail(id: string) {
  return {
    id,
    libraryId: 'library-1',
    filePath: `/library/${id}.png`,
    thumbnailPath: null,
    publicUrl: `/library/${id}.png`,
    thumbnailUrl: null,
    prompt: 'catalog prompt',
    negativePrompt: null,
    aspectRatio: '1:1',
    imageSize: '1K',
    width: 1024,
    height: 1024,
    mimeType: 'image/png',
    fileSizeBytes: 1,
    jobId: null,
    workspaceId: 'default',
    batchId: null,
    recipeId: null,
    isFavorite: false,
    isDeleted: false,
    deletedAt: null,
    origin: 'generated',
    tags: [],
    generationConfig: null,
    createdAt: '2026-01-01T00:00:00.000Z',
  };
}

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

function useOpenRequestsHarness(
  addToast: ReturnType<typeof vi.fn>,
  openCreate: ReturnType<typeof vi.fn>,
  initialConfig?: Partial<ImageGenerationConfig>,
  openModal: ReturnType<typeof vi.fn> = vi.fn(),
) {
  const [generationConfig, setGenerationConfig] = useState<ImageGenerationConfig>({
    ...DEFAULT_GENERATION_CONFIG,
    ...initialConfig,
    attachments: [],
  });
  const generationConfigRef = useRef(generationConfig);
  useLayoutEffect(() => {
    generationConfigRef.current = generationConfig;
  }, [generationConfig]);
  useExtensionOpenRequests({
    isModalOpen: false,
    openModal: openModal as unknown as (image: GeneratedImageWithConfig) => void,
    addToast: addToast as ToastUiActionsValue['addToast'],
    setGenerationConfig,
    generationConfigRef,
    maxAttachments: 4,
    openCreate: openCreate as () => void,
  });
  return generationConfig;
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('useExtensionOpenRequests style handoff', () => {
  it('applies one multi-style batch to the committed mix and reports only the styles that fit', async () => {
    loadStyleRuntimePack.mockResolvedValue(fixturePack(6));
    const addToast = vi.fn();
    const openCreate = vi.fn();
    const { result } = renderHook(() => useOpenRequestsHarness(addToast, openCreate));

    act(() => {
      for (let index = 1; index <= 6; index++)
        requestStudioOpen({
          kind: 'style',
          packId: 'fixture-pack',
          presetId: `preset-${index}`,
        });
    });

    await waitFor(() => expect(result.current.recipeParams?.selectedStyleDraft).toHaveLength(5));
    const successes = addToast.mock.calls.filter(([, type]) => type === 'success');
    const warnings = addToast.mock.calls.filter(([, type]) => type === 'warning');
    expect(successes).toHaveLength(5);
    expect(warnings).toHaveLength(1);
    expect(openCreate).toHaveBeenCalledTimes(1);
  });

  it('applies append handoffs in click order when catalog reads resolve out of order', async () => {
    const first = deferred<ReturnType<typeof catalogDetail>>();
    const second = deferred<ReturnType<typeof catalogDetail>>();
    getCatalogImageDetail.mockImplementation((id: string) =>
      id === 'first-image' ? first.promise : second.promise,
    );
    const addToast = vi.fn();
    const openCreate = vi.fn();
    const { result } = renderHook(() =>
      useOpenRequestsHarness(addToast, openCreate, { prompt: 'base' }),
    );

    act(() => {
      requestStudioOpen({
        kind: 'create',
        prompt: 'one',
        referenceIds: ['first-image'],
        referenceUrls: [],
        mode: 'append',
      });
      requestStudioOpen({
        kind: 'create',
        prompt: 'two',
        referenceIds: ['second-image'],
        referenceUrls: [],
        mode: 'append',
      });
    });

    await waitFor(() => expect(getCatalogImageDetail).toHaveBeenCalledTimes(1));
    first.resolve(catalogDetail('first-image'));
    await waitFor(() => expect(getCatalogImageDetail).toHaveBeenCalledTimes(2));
    second.resolve(catalogDetail('second-image'));

    await waitFor(() => expect(result.current.prompt).toBe('base, one, two'));
  });

  it('opens only the newest image handoff when an older catalog read finishes later', async () => {
    const first = deferred<ReturnType<typeof catalogDetail>>();
    const second = deferred<ReturnType<typeof catalogDetail>>();
    getCatalogImageDetail.mockImplementation((id: string) =>
      id === 'first-image' ? first.promise : second.promise,
    );
    const addToast = vi.fn();
    const openCreate = vi.fn();
    const openModal = vi.fn();
    renderHook(() => useOpenRequestsHarness(addToast, openCreate, undefined, openModal));

    act(() => {
      requestStudioOpen({ kind: 'image', imageId: 'first-image' });
      requestStudioOpen({ kind: 'image', imageId: 'second-image' });
    });
    second.resolve(catalogDetail('second-image'));
    await waitFor(() => expect(openModal).toHaveBeenCalledTimes(1));
    first.resolve(catalogDetail('first-image'));
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(openModal).toHaveBeenCalledTimes(1);
    expect(openModal.mock.calls[0][0].id).toBe('second-image');
    expect(addToast).not.toHaveBeenCalled();
  });

  it('opens only the newest variation when an older catalog read finishes later', async () => {
    const first = deferred<ReturnType<typeof catalogDetail>>();
    const second = deferred<ReturnType<typeof catalogDetail>>();
    getCatalogImageDetail.mockImplementation((id: string) =>
      id === 'first-image' ? first.promise : second.promise,
    );
    const loadSettings = vi.fn();
    const addToast = vi.fn();
    renderHook(() =>
      useSavedSettingsRequests(
        loadSettings,
        addToast as ToastUiActionsValue['addToast'],
        'default',
      ),
    );

    act(() => {
      requestStudioOpen({ kind: 'variation', sourceImageId: 'first-image', prompt: 'old' });
      requestStudioOpen({ kind: 'variation', sourceImageId: 'second-image', prompt: 'new' });
    });
    second.resolve(catalogDetail('second-image'));
    await waitFor(() => expect(loadSettings).toHaveBeenCalledTimes(1));
    first.resolve(catalogDetail('first-image'));
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(loadSettings).toHaveBeenCalledTimes(1);
    expect(loadSettings.mock.calls[0][0]).toMatchObject({ prompt: 'new' });

    getStudioJobDetail.mockResolvedValueOnce({
      job: {
        id: 'failed',
        providerId: 'custom.fixture',
        execution: { model: 'second' },
        originalPrompt: 'sky',
      },
    });
    act(() => {
      requestStudioOpen({ kind: 'job', jobId: 'failed' });
    });
    await waitFor(() => expect(loadSettings).toHaveBeenCalledTimes(2));
    expect(loadSettings.mock.calls[1][0]).toMatchObject({
      prompt: 'sky',
      draftProviderId: 'custom.fixture',
      customModel: 'second',
    });
    expect(addToast).not.toHaveBeenCalled();
  });
});
