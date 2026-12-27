import { useState, useCallback, useEffect, useMemo } from 'react';
import type { GeneratedImageWithConfig } from '../types';
import { createStudioEventStream } from '../services/studioEventSource';
import type { LibraryFilters } from './useLibraryUrlState';

/** Every selection key of the Trash starts with this. */
export const TRASH_SELECTION_KEY = '@trash';

/**
 * The view a selection belongs to. In the Library, search and filters narrow a view and keep its
 * selection. In the Trash they start a new one: it never deletes an image it does not list.
 */
export function librarySelectionKey(
  workspaceId: string,
  {
    scope,
    trashWorkspace,
    collection,
    q,
    favorites,
  }: Pick<LibraryFilters, 'scope' | 'trashWorkspace' | 'collection' | 'q' | 'favorites'>,
) {
  if (scope === 'trash')
    return TRASH_SELECTION_KEY + JSON.stringify([trashWorkspace ?? null, q, favorites]);
  if (scope === 'all') return '@all';
  return collection ? `${workspaceId}/${collection}` : workspaceId;
}

interface UseImageManagerProps {
  similarImages?: GeneratedImageWithConfig[];
  restrictSelectionToLoaded?: boolean;
  /** The view on screen, from `librarySelectionKey`. */
  selectionKey: string;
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
 * Selection is a list of ids per view, in selection order. An id can stand for an image that
 * is not loaded (select all by query); `selectedImages` holds the entries this window has seen.
 * Library views remember their selection. The Trash offers permanent deletion, so it forgets.
 */
export const useImageManager = ({
  similarImages,
  restrictSelectionToLoaded,
  selectionKey,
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
  const [selectionByView, setSelectionByView] = useState<Record<string, string[]>>({});
  // Last seen entry of each selected id, so a selected image that a search hides keeps its data.
  const [seenEntries, setSeenEntries] = useState<ReadonlyMap<string, GeneratedImageWithConfig>>(
    () => new Map(),
  );

  const allImages = useMemo(() => {
    return images ?? [];
  }, [images]);

  const imagesById = useMemo(() => {
    const known = new Map(allImages.map((image) => [image.id, image] as const));
    for (const image of similarImages ?? []) if (!known.has(image.id)) known.set(image.id, image);
    return known;
  }, [allImages, similarImages]);
  const availableIds = imagesById;
  // Also drops a late "select all" that answers after the user left the Trash.
  const leftTrash = Object.keys(selectionByView).filter(
    (key) => key.startsWith(TRASH_SELECTION_KEY) && key !== selectionKey,
  );
  if (leftTrash.length) {
    setSelectionByView(
      Object.fromEntries(
        Object.entries(selectionByView).filter(([key]) => !leftTrash.includes(key)),
      ),
    );
  }
  const selection = selectionByView[selectionKey] ?? EMPTY_IDS;
  const selectedImageIds = useMemo(
    () => (restrictSelectionToLoaded ? selection.filter((id) => availableIds.has(id)) : selection),
    [availableIds, restrictSelectionToLoaded, selection],
  );
  if (!leftTrash.length && selection.length !== selectedImageIds.length) {
    setSelectionByView({ ...selectionByView, [selectionKey]: selectedImageIds });
  }
  const retainedIds = useMemo(
    () => new Set(Object.values(selectionByView).flat()),
    [selectionByView],
  );
  useEffect(() => {
    setSeenEntries((previous) => {
      let next: Map<string, GeneratedImageWithConfig> | null = null;
      for (const id of previous.keys()) {
        if (!retainedIds.has(id)) {
          next ??= new Map(previous);
          next.delete(id);
        }
      }
      for (const id of selectedImageIds) {
        const entry = imagesById.get(id);
        if (entry && previous.get(id) !== entry) {
          next ??= new Map(previous);
          next.set(id, entry);
        }
      }
      return next ?? previous;
    });
  }, [imagesById, selectedImageIds, retainedIds]);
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
      setSelectionByView((previous) => {
        const current = previous[selectionKey] ?? EMPTY_IDS;
        const next = update(current);
        return next === current ? previous : { ...previous, [selectionKey]: next };
      });
    },
    [selectionKey],
  );
  /** Images that were trashed, restored, deleted or moved leave the selection of every view. */
  const forgetImages = useCallback((imageIds: readonly string[]) => {
    const gone = new Set(imageIds);
    setSelectionByView((previous) =>
      Object.values(previous).some((ids) => ids.some((id) => gone.has(id)))
        ? Object.fromEntries(
            Object.entries(previous).map(([key, ids]) => [key, ids.filter((id) => !gone.has(id))]),
          )
        : previous,
    );
  }, []);

  // Selection survives filtering and pagination. Only drop an id when Studio
  // reports that it left this view, including changes made in another window.
  useEffect(() => {
    const stream = createStudioEventStream();
    const unsubscribe = stream.onCatalogChanged((event) => {
      if (event.type === 'catalog.batch_changed') {
        const { relocatedIds, action, scope } = event.batch;
        if (relocatedIds) forgetImages(relocatedIds);
        else if (action === 'archive' || action === 'restore' || action === 'purge') {
          // An oversized change has no complete id list. Drop selections on the
          // source side only, so hidden images cannot be acted on later.
          setSelectionByView((previous) =>
            Object.fromEntries(
              Object.entries(previous).filter(([key]) => {
                const trash = key.startsWith(TRASH_SELECTION_KEY);
                if (action !== 'archive') return !trash;
                if (trash) return true;
                return (
                  scope.kind === 'workspace' &&
                  key !== '@all' &&
                  key !== scope.workspaceId &&
                  !key.startsWith(scope.workspaceId + '/')
                );
              }),
            ),
          );
        }
        return;
      }
      if (event.type !== 'catalog.updated') return;
      const { id, workspaceId, isDeleted } = event.image;
      const workspace = workspaceId ?? 'default';
      setSelectionByView((previous) => {
        let next = previous;
        for (const [key, ids] of Object.entries(previous)) {
          if (!ids.includes(id)) continue;
          const belongs = isDeleted
            ? key.startsWith(TRASH_SELECTION_KEY)
            : key === '@all' || key === workspace || key.startsWith(workspace + '/');
          if (belongs) continue;
          if (next === previous) next = { ...previous };
          next[key] = ids.filter((selected) => selected !== id);
        }
        return next;
      });
    });
    // A restart can lose the entire list of relocated ids, including off-page selections.
    const unsubscribeGap = stream.onRevisionGap?.(() => setSelectionByView({}));
    return () => {
      unsubscribeGap?.();
      unsubscribe();
      stream.close();
    };
  }, [forgetImages]);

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
      if (!availableIds.has(imageId)) return;

      deleteImage(imageId);

      forgetImages([imageId]);
      if (modalImage?.id === imageId) {
        handleCloseModal();
      }
      log(`Moved image ${imageId} to Trash`);
    },
    [availableIds, modalImage, deleteImage, handleCloseModal, log, forgetImages],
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
      forgetImages(imageIds);
      return archived;
    },
    [selectedImageIds, availableIds, deleteImages, log, modalImage, handleCloseModal, forgetImages],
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
    setSelectionByView((previous) =>
      Object.fromEntries(
        Object.entries(previous).filter(
          ([key]) => key !== '@all' && key !== workspaceId && !key.startsWith(`${workspaceId}/`),
        ),
      ),
    );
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
};
