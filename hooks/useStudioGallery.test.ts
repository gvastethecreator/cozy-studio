import { act, cleanup, renderHook } from '@testing-library/react';
/** @vitest-environment jsdom */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CatalogImage } from '../packages/shared/src';
import { materializeCatalogEntryImageWithConfig } from '../lib/studioCatalogImageAdapter';
import { createCatalogView } from '../lib/studioCatalogView';
import { librarySelectionKey } from './useImageManager';
import { useStudioGallery } from './useStudioGallery';

const events = vi.hoisted(() => ({ gap: vi.fn() }));
vi.mock('../services/studioEventSource', () => ({
  createStudioEventStream: () => ({
    onRevisionGap: events.gap,
    onCatalogChanged: () => () => {},
    close: () => {},
  }),
}));

function catalogImage(overrides: Partial<CatalogImage> = {}): CatalogImage {
  const id = overrides.id ?? 'catalog-image';

  return {
    id,
    libraryId: overrides.libraryId ?? 'library-1',
    filePath: overrides.filePath ?? `C:/library/assets/${id}.png`,
    thumbnailPath: overrides.thumbnailPath ?? null,
    publicUrl: overrides.publicUrl ?? `/library/assets/${id}.png`,
    thumbnailUrl: overrides.thumbnailUrl ?? null,
    prompt: overrides.prompt ?? 'Catalog prompt',
    negativePrompt: overrides.negativePrompt ?? null,
    aspectRatio: overrides.aspectRatio ?? '1:1',
    imageSize: overrides.imageSize ?? '1K',
    width: overrides.width ?? null,
    height: overrides.height ?? null,
    mimeType: overrides.mimeType ?? 'image/png',
    fileSizeBytes: overrides.fileSizeBytes ?? null,
    jobId: overrides.jobId ?? 'job-1',
    workspaceId: overrides.workspaceId ?? 'default',
    batchId: overrides.batchId ?? 'catalog-batch',
    recipeId: overrides.recipeId ?? null,
    isFavorite: overrides.isFavorite ?? false,
    isDeleted: overrides.isDeleted ?? false,
    deletedAt: overrides.deletedAt ?? null,
    origin: overrides.origin ?? 'generated',
    tags: overrides.tags ?? [],
    generationConfig: overrides.generationConfig ?? null,
    createdAt: overrides.createdAt ?? '2026-05-24T00:00:00.000Z',
  };
}

afterEach(cleanup);
it('keeps selection unique across empty searches and workspaces, including actions on hidden images', () => {
  const view = createCatalogView([catalogImage({ id: 'one' }), catalogImage({ id: 'two' })]);
  const props = {
    similarImages: [materializeCatalogEntryImageWithConfig(catalogImage({ id: 'match' }))],
    selectionKey: 'default',
    deleteImage: vi.fn(),
    deleteImages: vi.fn(),
    toggleImageFavorite: vi.fn(),
    clearWorkspace: vi.fn(),
    log: vi.fn(),
    modalImage: null,
    closeModal: vi.fn(),
  };
  const { result, rerender } = renderHook(
    ({ catalogView, selectionKey }) => useStudioGallery({ ...props, catalogView, selectionKey }),
    { initialProps: { catalogView: view, selectionKey: 'default' } },
  );
  const images = result.current.imagesWithConfig;
  // A panel match is actionable even when the Library has not loaded its page.
  expect(images.map((image) => image.id)).toEqual(['one', 'two']);
  act(() => result.current.handleSelectionChange('match', true));
  expect(result.current.selectedImages).toEqual(props.similarImages);
  act(() => result.current.handleDelete('match'));
  expect(props.deleteImage).toHaveBeenCalledWith('match');
  expect(result.current.selectedImageIds).toEqual([]);
  act(() => {
    result.current.handleSelectionChange('one', true);
    result.current.handleSelectionChange('one', true);
  });
  expect(result.current.selectedImageIds).toEqual(['one']);
  rerender({ catalogView: { ...view }, selectionKey: 'default' });
  expect(result.current.imagesWithConfig).toBe(images);
  rerender({ catalogView: createCatalogView([]), selectionKey: 'default' });
  expect(result.current.selectedImageIds).toEqual(['one']);
  expect(result.current.selectedImages[0].config.prompt).toBe('Catalog prompt');
  rerender({
    catalogView: createCatalogView([catalogImage({ id: 'two' })]),
    selectionKey: 'default',
  });
  act(() => result.current.handleSelectAll(result.current.imagesWithConfig));
  expect(result.current.selectedImageIds).toEqual(['one', 'two']);
  rerender({ catalogView: createCatalogView([]), selectionKey: 'other' });
  expect(result.current.selectedImageIds).toEqual([]);
  rerender({ catalogView: createCatalogView([]), selectionKey: 'default' });
  expect(result.current.selectedImageIds).toEqual(['one', 'two']);
  act(() => result.current.handleSelectIds(['one', 'two'], 'replace'));
  expect(result.current.selectedImageIds).toEqual(['one', 'two']);
  act(() => result.current.handleSelectIds(['two', 'three'], 'add'));
  expect(result.current.selectedImageIds).toEqual(['one', 'two', 'three']);
  act(() => result.current.handleSelectIds(['one', 'two'], 'replace'));
  act(() => {
    void result.current.handleDeleteSelected(['one', 'two', 'two', 'unknown']);
  });
  expect(props.deleteImages).toHaveBeenCalledWith(['one', 'two']);
  expect(result.current.selectedImageIds).toEqual([]);

  // The Trash never shows a Library selection and forgets its own, even when another view removes
  // the image or the user comes back.
  const filters = { q: '', favorites: false };
  const trash = librarySelectionKey('default', { ...filters, scope: 'trash' });
  act(() => result.current.handleSelectIds(['one', 'two'], 'replace'));
  // Selecting ids again before their page loads must not revive old image details.
  expect(result.current.selectedImages).toEqual([]);
  rerender({ catalogView: view, selectionKey: trash });
  expect(result.current.selectedImageIds).toEqual([]);
  const selectInTrash = result.current.handleSelectIds;
  act(() => {
    selectInTrash(['one'], 'replace');
    result.current.forgetImages(['two']);
  });
  expect(result.current.selectedImageIds).toEqual(['one']);
  rerender({ catalogView: view, selectionKey: 'default' });
  expect(result.current.selectedImageIds).toEqual(['one']);
  act(() => selectInTrash(['one'], 'replace'));
  rerender({ catalogView: view, selectionKey: trash });
  expect(result.current.selectedImageIds).toEqual([]);

  act(() => result.current.handleSelectIds(['two'], 'replace'));
  act(() => {
    events.gap.mock.calls.at(-1)![0]();
  });
  expect(result.current.selectedImageIds).toEqual([]);
  rerender({ catalogView: view, selectionKey: 'default' });
  expect(result.current.selectedImageIds).toEqual([]);
});
