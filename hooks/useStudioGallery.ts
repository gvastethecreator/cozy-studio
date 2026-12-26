import { useEffect, useMemo, useRef } from 'react';
import type { StudioCatalogView } from '../lib/studioCatalogView';
import { materializeCatalogEntryImageWithConfig } from '../lib/studioCatalogImageAdapter';
import type { GeneratedImageWithConfig } from '../types';
import { useImageManager } from './useImageManager';

interface UseStudioGalleryProps {
  similarImages?: GeneratedImageWithConfig[];
  restrictSelectionToLoaded?: boolean;
  catalogView?: StudioCatalogView;
  selectionKey: string;
  deleteImage: (imageId: string) => void;
  deleteImages: (imageIds: string[]) => void | Promise<unknown>;
  toggleImageFavorite: (imageId: string) => void;
  clearWorkspace: (workspaceId: string) => void;
  log: (message: string) => void;
  modalImage: GeneratedImageWithConfig | null;
  closeModal: () => void;
  /** The viewer browses the images of this view, so it closes when another view opens. */
  viewerFollowsView?: boolean;
  onRequestClearWorkspace?: (workspaceId: string) => void | Promise<void>;
}

/**
 * Build the Studio's visual image grid from Catalog Entries.
 */
export function useStudioGallery({
  similarImages,
  restrictSelectionToLoaded,
  catalogView,
  selectionKey,
  deleteImage,
  deleteImages,
  toggleImageFavorite,
  clearWorkspace,
  log,
  modalImage,
  closeModal,
  viewerFollowsView = false,
  onRequestClearWorkspace,
}: UseStudioGalleryProps) {
  const viewerKey = useRef(selectionKey);
  useEffect(() => {
    if (viewerKey.current === selectionKey) return;
    viewerKey.current = selectionKey;
    if (modalImage && viewerFollowsView) closeModal();
  }, [closeModal, modalImage, selectionKey, viewerFollowsView]);
  const catalogEntries = catalogView?.entries;
  const catalogImagesWithConfig = useMemo(
    () => catalogEntries?.map(materializeCatalogEntryImageWithConfig) ?? [],
    [catalogEntries],
  );

  const {
    allImages,
    selectedImageIds,
    selectedImages,
    clearWorkspaceSelection,
    forgetImages,
    handleSelectionChange,
    handleSelectIds,
    handleDelete,
    handleDeleteSelected,
    handleSelectAll,
    handleDeselectAll,
    handleToggleFavorite,
    handleClearWorkspace,
  } = useImageManager({
    similarImages,
    restrictSelectionToLoaded,
    selectionKey,
    images: catalogImagesWithConfig,
    deleteImage,
    deleteImages,
    toggleImageFavorite,
    clearWorkspace,
    log,
    modalImage,
    handleCloseModal: closeModal,
    onRequestClearWorkspace,
  });

  return {
    allImages,
    imagesWithConfig: catalogImagesWithConfig,
    selectedImageIds,
    selectedImages,
    clearWorkspaceSelection,
    forgetImages,
    handleSelectionChange,
    handleSelectIds,
    handleDelete,
    handleDeleteSelected,
    handleSelectAll,
    handleDeselectAll,
    handleToggleFavorite,
    handleClearWorkspace,
  };
}
