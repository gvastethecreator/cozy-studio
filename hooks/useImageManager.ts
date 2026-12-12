import { useState, useCallback, useEffect, useMemo } from 'react';
import type { GeneratedImageWithConfig } from '../types';

interface UseImageManagerProps {
  restrictSelectionToLoaded?: boolean;
  activeWorkspaceId: string;
  log: (message: string) => void;
  handleCloseModal: () => void;
  modalImage?: GeneratedImageWithConfig | null;
  images?: GeneratedImageWithConfig[];
  deleteImage: (imageId: string) => void;
  deleteImages: (imageIds: string[]) => void | Promise<unknown>;
  toggleImageFavorite: (imageId: string) => void;
  clearWorkspace: (workspaceId: string) => void;
  onRequestClearWorkspace?: (workspaceId: string) => void | Promise<void>;
}

const EMPTY_IDS: string[] = [];

/**
 * A custom hook to manage the state and actions related to the image gallery.
 * Selection is a list of ids per workspace, in selection order. An id can stand for an image that
 * is not loaded (select all by query); `selectedImages` holds the entries this window has seen.
 */
export const useImageManager = ({
  restrictSelectionToLoaded,
  activeWorkspaceId,
  log,
  handleCloseModal,
  modalImage,
  images,
  deleteImage,
  deleteImages,
  toggleImageFavorite,
  clearWorkspace,
  onRequestClearWorkspace,
}: UseImageManagerProps) => {
  const [selectionByWorkspace, setSelectionByWorkspace] = useState<Record<string, string[]>>({});
  // Last seen entry of each selected id, so a selected image that a search hides keeps its data.
  const [seenEntries, setSeenEntries] = useState<ReadonlyMap<string, GeneratedImageWithConfig>>(
    () => new Map(),
  );

  const allImages = useMemo(() => {
    return images ?? [];
  }, [images]);

  const imagesById = useMemo(
    () => new Map(allImages.map((image) => [image.id, image] as const)),
    [allImages],
  );
  const availableIds = imagesById;
  const selection = selectionByWorkspace[activeWorkspaceId] ?? EMPTY_IDS;
  const selectedImageIds = useMemo(
    () => (restrictSelectionToLoaded ? selection.filter((id) => availableIds.has(id)) : selection),
    [availableIds, restrictSelectionToLoaded, selection],
  );
  if (selection.length !== selectedImageIds.length) {
    setSelectionByWorkspace({ ...selectionByWorkspace, [activeWorkspaceId]: selectedImageIds });
  }
  useEffect(() => {
    setSeenEntries((previous) => {
      let next: Map<string, GeneratedImageWithConfig> | null = null;
      for (const id of selectedImageIds) {
        const entry = imagesById.get(id);
        if (entry && previous.get(id) !== entry) {
          next ??= new Map(previous);
          next.set(id, entry);
        }
      }
      return next ?? previous;
    });
  }, [imagesById, selectedImageIds]);
  const selectedImages = useMemo(
    () =>
      selectedImageIds.flatMap((id) => {
        const entry = imagesById.get(id) ?? seenEntries.get(id);
        return entry ? [entry] : [];
      }),
    [imagesById, seenEntries, selectedImageIds],
  );
  const updateSelection = useCallback(
    (update: (previous: string[]) => string[]) => {
      setSelectionByWorkspace((previous) => {
        const current = previous[activeWorkspaceId] ?? EMPTY_IDS;
        const next = update(current);
        return next === current ? previous : { ...previous, [activeWorkspaceId]: next };
      });
    },
    [activeWorkspaceId],
  );

  const handleSelectionChange = useCallback(
    (id: string, selected: boolean) => {
      updateSelection((prev) =>
        selected
          ? prev.includes(id) || !availableIds.has(id)
            ? prev
            : [...prev, id]
          : prev.includes(id)
            ? prev.filter((selectedId) => selectedId !== id)
            : prev,
      );
    },
    [availableIds, updateSelection],
  );

  /** Replace the selection, or add to it, keeping selection order and no duplicates. */
  const handleSelectIds = useCallback(
    (ids: string[], mode: 'replace' | 'add') => {
      updateSelection((prev) => {
        const next = [...new Set(mode === 'add' ? [...prev, ...ids] : ids)];
        return next.length === prev.length && next.every((id, index) => id === prev[index])
          ? prev
          : next;
      });
    },
    [updateSelection],
  );

  const handleDelete = useCallback(
    (imageId: string) => {
      if (!allImages.some((image) => image.id === imageId)) return;

      deleteImage(imageId);

      updateSelection((prev) => prev.filter((id) => id !== imageId));
      if (modalImage?.id === imageId) {
        handleCloseModal();
      }
      log(`Moved image ${imageId} to Trash`);
    },
    [allImages, modalImage, deleteImage, handleCloseModal, log, updateSelection],
  );

  const handleDeleteSelected = useCallback(
    (imageIds = selectedImageIds) => {
      const selectedIds = new Set(selectedImageIds);
      imageIds = [...new Set(imageIds)].filter((id) => availableIds.has(id) || selectedIds.has(id));
      if (imageIds.length === 0) return undefined;
      const imageIdSet = new Set(imageIds);
      const archived = deleteImages(imageIds);
      log(`Moved ${imageIds.length} selected images to Trash.`);
      if (modalImage && imageIdSet.has(modalImage.id)) {
        handleCloseModal();
      }
      updateSelection((prev) => prev.filter((id) => !imageIdSet.has(id)));
      return archived;
    },
    [
      selectedImageIds,
      availableIds,
      deleteImages,
      log,
      modalImage,
      handleCloseModal,
      updateSelection,
    ],
  );

  const handleSelectAll = useCallback(
    (images: GeneratedImageWithConfig[]) => {
      handleSelectIds(
        images.filter((image) => availableIds.has(image.id)).map((image) => image.id),
        'add',
      );
      log(`Selected all ${images.length} images.`);
    },
    [log, availableIds, handleSelectIds],
  );

  const handleDeselectAll = useCallback(() => {
    updateSelection((prev) => (prev.length ? [] : prev));
    log('Deselected all images.');
  }, [log, updateSelection]);

  const clearWorkspaceSelection = useCallback((workspaceId: string) => {
    setSelectionByWorkspace((previous) => ({ ...previous, [workspaceId]: [] }));
  }, []);

  const handleToggleFavorite = useCallback(
    (imgId: string) => {
      toggleImageFavorite(imgId);
    },
    [toggleImageFavorite],
  );

  const handleClearWorkspace = useCallback(
    (activeWorkspaceId: string) => {
      if (onRequestClearWorkspace) {
        void onRequestClearWorkspace(activeWorkspaceId);
        return;
      }

      clearWorkspace(activeWorkspaceId);
      updateSelection(() => []);
      log(`Moved workspace ${activeWorkspaceId} images to Trash.`);
    },
    [clearWorkspace, log, onRequestClearWorkspace, updateSelection],
  );

  return {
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
  };
};
