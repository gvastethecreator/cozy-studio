import { useMemo } from 'react';
import type { StudioCatalogView } from '../lib/studioCatalogView';
import { materializeCatalogEntryImageWithConfig } from '../lib/studioCatalogImageAdapter';
import type { GeneratedImageWithConfig } from '../types';
import { useImageManager } from './useImageManager';

interface UseStudioGalleryProps {
  restrictSelectionToLoaded?: boolean;
  catalogView?: StudioCatalogView;
  activeWorkspaceId: string;
  deleteImage: (imageId: string) => void;
  deleteImages: (imageIds: string[]) => void | Promise<unknown>;
  toggleImageFavorite: (imageId: string) => void;
  clearWorkspace: (workspaceId: string) => void;
  log: (message: string) => void;
  modalImage: GeneratedImageWithConfig | null;
  closeModal: () => void;
  onRequestClearWorkspace?: (workspaceId: string) => void | Promise<void>;
}

/**
 * Build the Studio's visual image grid from Catalog Entries.
 */
export function useStudioGallery({
  restrictSelectionToLoaded,
  catalogView,
  activeWorkspaceId,
  deleteImage,
  deleteImages,
  toggleImageFavorite,
  clearWorkspace,
  log,
  modalImage,
  closeModal,
  onRequestClearWorkspace,
}: UseStudioGalleryProps) {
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
    handleSelectionChange,
    handleSelectIds,
    handleDelete,
    handleDeleteSelected,
    handleSelectAll,
    handleDeselectAll,
    handleToggleFavorite,
    handleClearWorkspace,
  } = useImageManager({
    restrictSelectionToLoaded,
    activeWorkspaceId,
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
