/** @vitest-environment jsdom */
import React, { useContext, useState } from 'react';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { CatalogImage } from '../../packages/shared/src';
import type { ImageGenerationConfig } from '../../types';
import { DEFAULT_GENERATION_CONFIG } from '../../constants';
import { useCatalogPage } from '../../hooks/useCatalogPage';
import { RecipeWorkbenchContext } from './recipeWorkbenchContextState';
import { useFrameSequence } from './useFrameSequence';

const api = vi.hoisted(() => ({ query: vi.fn(), detail: vi.fn() }));
vi.mock('../../services/studio-api/catalog', () => ({
  queryCatalog: api.query,
  getCatalogImageDetail: api.detail,
}));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

const summary: CatalogImage = {
  id: 'frame-1',
  libraryId: 'library',
  filePath: 'frame-1.svg',
  thumbnailPath: null,
  publicUrl: '/frame-1.svg',
  thumbnailUrl: null,
  prompt: 'A robot waves',
  negativePrompt: null,
  aspectRatio: '1:1',
  imageSize: '1K',
  width: 1024,
  height: 1024,
  mimeType: 'image/svg+xml',
  fileSizeBytes: null,
  jobId: null,
  workspaceId: 'default',
  batchId: null,
  recipeId: 'example.fixture/sequence',
  isFavorite: false,
  isDeleted: false,
  deletedAt: null,
  origin: 'generated',
  tags: [],
  generationConfig: null,
  detailLevel: 'summary',
  createdAt: '2026-10-02T12:00:00Z',
};

it('retries stale details, holds the selected frame across refreshes and pages only its sequence', async () => {
  // Older entries in the default workspace have a null workspace id.
  const second = {
    ...summary,
    workspaceId: null,
    id: 'frame-2',
    filePath: 'frame-2.svg',
    publicUrl: '/frame-2.svg',
  };
  const unrelated = { ...summary, id: 'style-image', recipeId: 'styles' };
  const otherStory = { ...summary, id: 'story-b', filePath: 'b.svg', publicUrl: '/b.svg' };
  api.query.mockImplementation(async ({ offset = 0 }) => ({
    images: offset === 0 ? [summary, unrelated, otherStory] : [second],
    total: 4,
    hasMore: offset === 0,
  }));
  const detailFor = (id: string) => ({
    ...[summary, second, otherStory].find((image) => image.id === id)!,
    detailLevel: 'detail',
    generationConfig: {
      recipeId: 'example.fixture/sequence',
      recipeParams:
        id === otherStory.id
          ? { nextIndex: 1, sequenceId: 'another-origin' }
          : { nextIndex: id === summary.id ? 1 : 2, sequenceId: 'origin' },
    },
  });
  let releaseStaleDetail = () => {};
  api.detail.mockImplementation(async (id: string) => detailFor(id));
  api.detail.mockRejectedValueOnce(new Error('Temporary detail failure'));
  api.detail.mockImplementationOnce(
    (id: string) =>
      new Promise((resolve) => {
        releaseStaleDetail = () => resolve(detailFor(id));
      }),
  );

  let refresh: () => void;
  function Catalog({ children }: React.PropsWithChildren) {
    const history = useCatalogPage({ workspaceId: 'default', preserveLoadedPages: true });
    refresh = () => void history.refresh();
    const workbench = useContext(RecipeWorkbenchContext);
    return (
      <RecipeWorkbenchContext value={{ ...workbench, history }}>{children}</RecipeWorkbenchContext>
    );
  }
  const { result } = renderHook(
    () => {
      const [config, setConfig] = useState<ImageGenerationConfig>({
        ...DEFAULT_GENERATION_CONFIG,
        recipeId: 'example.fixture/sequence',
        attachments: [
          { id: 'origin', name: 'Origin', dataUrl: 'blob:origin', strength: 1, isProcessing: true },
        ],
      });
      const state = useFrameSequence({
        config,
        recipeId: 'example.fixture/sequence',
        onFileSelect: vi.fn(),
        updateConfig: (key, value) => setConfig((old) => ({ ...old, [key]: value })),
      });
      return { ...state, attachments: config.attachments };
    },
    { wrapper: Catalog },
  );
  await waitFor(() => expect(result.current.frames.hasError).toBe(true));
  act(() => result.current.frames.retry());
  await waitFor(() => expect(api.detail).toHaveBeenCalledTimes(2));
  act(() => refresh());
  await act(async () => releaseStaleDetail());
  await waitFor(() =>
    expect(result.current.timelineItems.map((item) => item.id)).toEqual(['origin', 'frame-1']),
  );
  act(() => result.current.select('frame-1'));
  expect(result.current.currentRefIndex).toBe(1);
  act(() => refresh());
  await waitFor(() => expect(api.query).toHaveBeenCalledTimes(3));
  await waitFor(() => expect(result.current.frames.isLoading).toBe(false));
  expect(result.current.currentRefIndex).toBe(1);
  expect(result.current.frames.hasMore).toBe(true);
  act(() => result.current.frames.loadMore());
  await waitFor(() =>
    expect(result.current.timelineItems.map((item) => item.index)).toEqual([0, 1, 2]),
  );
  expect(result.current.activeFrame).toMatchObject({ index: 1, sourceFrameId: 'frame-1' });
  expect(result.current.sequenceId).toBe('origin');
  act(() => result.current.select('frame-2'));
  expect(result.current.currentRefIndex).toBe(2);
  expect(result.current.attachments).toEqual([
    expect.objectContaining({
      localPath: 'frame-2.svg',
      sourceUrl: expect.stringContaining('/frame-2.svg'),
    }),
    expect.objectContaining({ id: 'origin', dataUrl: 'blob:origin', isProcessing: true }),
  ]);
  act(() => result.current.select('origin'));
  expect(result.current.currentRefIndex).toBe(0);
  expect(result.current.attachments).toEqual([
    expect.objectContaining({ id: 'origin', dataUrl: 'blob:origin', isProcessing: true }),
  ]);
  expect(result.current.frames.hasMore).toBe(false);
  expect(api.detail.mock.calls.map(([id]) => id)).toEqual([
    'frame-1',
    'frame-1',
    'frame-1',
    'story-b',
    'frame-2',
  ]);
});

it('forwards the first keyframe at full strength', () => {
  const onFileSelect = vi.fn();
  const { result } = renderHook(() =>
    useFrameSequence({
      config: DEFAULT_GENERATION_CONFIG,
      recipeId: 'example.fixture/sequence',
      updateConfig: vi.fn(),
      onFileSelect,
    }),
  );
  const file = new File(['image'], 'frame.png', { type: 'image/png' });
  act(() => result.current.handleLocalUpload([file]));
  expect(onFileSelect).toHaveBeenCalledWith([file], undefined, { strength: 1 });
});
