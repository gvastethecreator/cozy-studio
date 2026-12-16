import { Button } from '@/components/ui/button';
import type { LibraryFilters } from '../../hooks/useLibraryUrlState';
import type { SemanticQuery } from '../../packages/shared/src/catalogSemantic';
import React, { useCallback, useRef, useState } from 'react';

import type { CatalogTrashSummaryFacet } from '../../packages/shared/src';
import type { WorkspaceAccent } from '../../packages/shared/src/workspaceContracts';
import type { AspectRatio, GeneratedImage, GeneratedImageWithConfig, Workspace } from '../../types';
import { getCatalogRegenerateIssue } from '../../utils/catalogImageGenerationConfig';
import { downloadMultipleImagesAsZip } from '../../utils/fileUtils';
import { useToastUi } from '../../contexts/GlobalContext';
import { ErrorBoundary } from '../ErrorBoundary';
import { t } from '../../lib/i18n';
import { FormatPreview } from '../FormatPreview';
import { ImageGrid } from '../ImageGrid';
import { COMPARE_MAX_IMAGES, ImageComparison } from '../ImageComparison';

export interface StudioGridSurfaceProps {
  semantic?: SemanticQuery;
  onSemanticChange?: (query: SemanticQuery | null) => void;
  libraryFilters: LibraryFilters;
  onLibraryFiltersChange: (filters: Partial<LibraryFilters>) => void;
  onCreate?: () => void;
  onOpenJobs?: () => void;
  activeWorkspaceId: string;
  activeWorkspaceAccent?: WorkspaceAccent | null;
  workspaces?: Workspace[];
  allImages: GeneratedImage[];
  imagesWithConfig: GeneratedImageWithConfig[];
  selectedImageIds: string[];
  selectedImages: GeneratedImageWithConfig[];
  openModal: (image: GeneratedImageWithConfig) => void;
  handleSelectionChange: (id: string, selected: boolean) => void;
  handleSelectIds: (ids: string[], mode: 'replace' | 'add') => void;
  handleGenerate: (
    promptOverride?: string,
    configOverrides?: Partial<GeneratedImageWithConfig['config']>,
    options?: { preventModal?: boolean; useCurrentAttachments?: boolean },
  ) => void;
  handleAddToContext: (image: GeneratedImageWithConfig) => void;
  handleUseAsSource: (image: GeneratedImageWithConfig) => void;
  handleLoadRecipe: (config: GeneratedImageWithConfig['config']) => void;
  handleLoadRecipeFromImage?: (imageId: string) => Promise<boolean> | void;
  handleDelete: (imageId: string) => void;
  handleToggleFavorite: (imageId: string) => void;
  transitioningImageId: string | null;
  activeModalImageId: string | null;
  handleSelectAll: (images: GeneratedImageWithConfig[]) => void;
  handleDeselectAll: () => void;
  handleDeleteSelected: (imageIds?: string[]) => void | Promise<unknown>;
  handleRestoreSelected?: (imageIds: string[]) => Promise<number | null>;
  handlePurgeSelected?: (imageIds: string[]) => Promise<boolean>;
  handleEmptyTrash?: () => void;
  trashSummary?: CatalogTrashSummaryFacet | null;
  handleClearWorkspace: (workspaceId: string) => void;
  /** The Library details panel setting and its save. */
  libraryDetailsPanel?: boolean;
  onLibraryDetailsPanelChange?: (next: boolean) => void;
  chrome: {
    isModalOpen: boolean;
    isInteractingWithToolbar: boolean;
    previewRatio: AspectRatio | null;
    generationAspectRatio: AspectRatio;
  };
  generation: {
    isGenerating: boolean;
    placeholders?: React.ComponentProps<typeof ImageGrid>['generationPlaceholders'];
  };
  catalog: {
    total: number;
    colorPending?: number;
    hasMore: boolean;
    isLoading: boolean;
    error: string | null;
    loadMore: () => void | Promise<void>;
    refresh: () => void;
    otherWorkspaceImageCount?: number;
  };
}

const EMPTY_WORKSPACES: Workspace[] = [];

export const StudioGridSurface: React.FC<StudioGridSurfaceProps> = ({
  semantic,
  onSemanticChange,
  libraryFilters,
  onLibraryFiltersChange,
  onCreate,
  onOpenJobs,
  activeWorkspaceId,
  activeWorkspaceAccent = null,
  workspaces = EMPTY_WORKSPACES,
  allImages,
  imagesWithConfig,
  selectedImageIds,
  selectedImages,
  openModal,
  handleSelectionChange,
  handleSelectIds,
  handleGenerate,
  handleAddToContext,
  handleLoadRecipe,
  handleLoadRecipeFromImage,
  handleDelete,
  handleToggleFavorite,
  transitioningImageId,
  activeModalImageId,
  handleSelectAll,
  handleDeselectAll,
  handleDeleteSelected,
  handleRestoreSelected,
  handlePurgeSelected,
  handleEmptyTrash,
  trashSummary = null,
  handleClearWorkspace,
  libraryDetailsPanel = true,
  onLibraryDetailsPanelChange,
  chrome,
  generation,
  catalog,
}) => {
  const { addToast } = useToastUi();
  const exportLock = useRef(false);
  // Images in selection order at open, the ones the grid showed then and the grid size then.
  const [comparison, setComparison] = useState<{
    images: GeneratedImageWithConfig[];
    inGrid: Set<string>;
    gridSize: number;
  } | null>(null);
  // A refresh reloads only the first page, so a missing image counts as archived, deleted or
  // moved only when the grid showed it at open and still holds as many entries, or all of them.
  // ponytail: grid membership only. A grid loaded past its first page misses removals, and a
  // batch landing mid-comparison can push an image off the page; ask the server if that matters.
  const gridComplete = !catalog.hasMore || imagesWithConfig.length >= (comparison?.gridSize ?? 0);
  const comparedImages = comparison?.images.flatMap((image) => {
    // The live grid entry wins so favorite marks stay current.
    const live = imagesWithConfig.find((entry) => entry.id === image.id);
    if (live) return [live];
    return gridComplete && comparison.inGrid.has(image.id) ? [] : [image];
  });
  if (comparedImages && comparedImages.length < 2) setComparison(null);
  const [exportState, setExportState] = useState<{
    message: string;
    running: boolean;
    failedImages: GeneratedImageWithConfig[];
  } | null>(null);
  const exportImages = useCallback(async (images: GeneratedImageWithConfig[]) => {
    if (exportLock.current || images.length === 0) return;
    exportLock.current = true;
    setExportState({
      message: `Preparing images: 0 of ${images.length}…`,
      running: true,
      failedImages: [],
    });
    try {
      const result = await downloadMultipleImagesAsZip(
        images,
        `assets-${Date.now()}.zip`,
        ({ completed, total }) => {
          setExportState({
            message:
              completed === total
                ? 'Building ZIP archive…'
                : `Preparing images: ${completed} of ${total}…`,
            running: true,
            failedImages: [],
          });
        },
      );
      setExportState({
        message:
          result.exported === 0
            ? `No ZIP was downloaded. Could not load ${result.requested} image${result.requested === 1 ? '' : 's'}.`
            : result.failedImages.length
              ? `Partial ZIP downloaded: ${result.exported} of ${result.requested} images. Retry downloads the missing images in a separate ZIP.`
              : `ZIP downloaded: ${result.exported} image${result.exported === 1 ? '' : 's'}.`,
        running: false,
        failedImages: result.failedImages,
      });
    } catch {
      setExportState({
        message: 'The ZIP could not be created. Retry the download.',
        running: false,
        failedImages: images,
      });
    } finally {
      exportLock.current = false;
    }
  }, []);
  // Regenerate reuses the result's own saved sources, never the composer's current references.
  const handleGridRegenerate = useCallback(
    (config: GeneratedImageWithConfig['config']) => {
      const issue = getCatalogRegenerateIssue(config);
      if (issue) {
        addToast(issue.message, 'info');
        return;
      }
      handleGenerate(config.prompt, config, { preventModal: true });
    },
    [addToast, handleGenerate],
  );

  const handleGridSelectAll = useCallback(
    (visibleImages: GeneratedImageWithConfig[]) => {
      handleSelectAll(visibleImages);
    },
    [handleSelectAll],
  );

  const handleGridDownloadSelected = useCallback(
    (images: GeneratedImageWithConfig[]) => {
      void exportImages(images);
    },
    [exportImages],
  );

  const handleGridDownloadAll = useCallback(
    (visibleImages: GeneratedImageWithConfig[]) => {
      void exportImages(visibleImages);
    },
    [exportImages],
  );

  const handleGridDeleteSelected = useCallback(
    (imageIds: string[]) => handleDeleteSelected(imageIds),
    [handleDeleteSelected],
  );

  const handleGridClearWorkspace = useCallback(() => {
    handleClearWorkspace(activeWorkspaceId);
  }, [activeWorkspaceId, handleClearWorkspace]);

  const libraryScopeKey =
    libraryFilters.scope === 'trash'
      ? '@trash'
      : libraryFilters.scope === 'all'
        ? '@all'
        : activeWorkspaceId;

  return (
    <div className="flex-1 h-full relative overflow-hidden flex flex-col">
      {exportState && (
        <div
          role={exportState.failedImages.length ? 'alert' : 'status'}
          className="flex flex-wrap items-center gap-3 border-b border-[color:var(--wb-line)] px-4 py-3 text-sm"
        >
          <span>{exportState.message}</span>
          {exportState.failedImages.length > 0 && (
            <Button
              variant="secondary"
              type="button"
              onClick={() => void exportImages(exportState.failedImages)}
              className=" rounded px-3 py-2"
            >
              {t('grid.retryMissing')}
            </Button>
          )}
          {!exportState.running && (
            <Button
              variant="secondary"
              type="button"
              onClick={() => setExportState(null)}
              className=" rounded px-3 py-2"
            >
              {t('settings.inputNotice.dismiss')}
            </Button>
          )}
        </div>
      )}
      <div className="flex-1 relative min-h-0">
        <ErrorBoundary fallbackMessage={t('errorBoundary.grid')}>
          <ImageGrid
            semantic={semantic}
            onSemanticChange={onSemanticChange}
            libraryFilters={libraryFilters}
            onLibraryFiltersChange={onLibraryFiltersChange}
            workspaceId={libraryScopeKey}
            workspaceAccent={activeWorkspaceAccent}
            workspaces={workspaces}
            onCreate={onCreate}
            onOpenJobs={onOpenJobs}
            key={libraryScopeKey}
            images={imagesWithConfig}
            selectedImageIds={selectedImageIds}
            selectedImages={selectedImages}
            isExporting={exportState?.running}
            onCompareSelected={() => {
              if (selectedImages.length >= 2 && selectedImages.length <= COMPARE_MAX_IMAGES)
                setComparison({
                  images: selectedImages,
                  inGrid: new Set(
                    selectedImages
                      .filter((image) => imagesWithConfig.some((entry) => entry.id === image.id))
                      .map((image) => image.id),
                  ),
                  gridSize: imagesWithConfig.length,
                });
            }}
            onImageClick={openModal}
            onSelectionChange={handleSelectionChange}
            onSelectIds={handleSelectIds}
            onRegenerate={handleGridRegenerate}
            onAddToContext={handleAddToContext}
            onLoadConfig={handleLoadRecipe}
            onLoadFromImage={handleLoadRecipeFromImage}
            onDelete={handleDelete}
            onToggleFavorite={handleToggleFavorite}
            isGenerating={generation.isGenerating}
            transitioningImageId={transitioningImageId}
            activeModalImageId={activeModalImageId}
            generationPlaceholders={generation.placeholders}
            onSelectAll={handleGridSelectAll}
            onDeselectAll={handleDeselectAll}
            onDownloadSelected={handleGridDownloadSelected}
            onDownloadAll={handleGridDownloadAll}
            onDeleteSelected={handleGridDeleteSelected}
            onRestoreSelected={handleRestoreSelected}
            onPurgeSelected={handlePurgeSelected}
            onEmptyTrash={handleEmptyTrash}
            trashSummary={trashSummary}
            onClearWorkspace={handleGridClearWorkspace}
            catalogTotal={catalog.total}
            catalogColorPending={catalog.colorPending}
            hasMore={catalog.hasMore}
            isCatalogLoading={catalog.isLoading}
            catalogError={catalog.error}
            onLoadMore={catalog.loadMore}
            onRetryCatalog={catalog.refresh}
            otherWorkspaceImageCount={catalog.otherWorkspaceImageCount}
            detailsPanel={libraryDetailsPanel}
            onDetailsPanelChange={onLibraryDetailsPanelChange}
          />
        </ErrorBoundary>
      </div>
      {comparedImages && comparedImages.length >= 2 && (
        <ImageComparison
          images={comparedImages}
          workspaceId={activeWorkspaceId}
          onToggleFavorite={handleToggleFavorite}
          onClose={() => setComparison(null)}
        />
      )}
      {libraryFilters.scope !== 'trash' && (
        <FormatPreview
          ratio={chrome.previewRatio || chrome.generationAspectRatio}
          isVisible={
            !chrome.isModalOpen && (chrome.isInteractingWithToolbar || !!chrome.previewRatio)
          }
          isWorkspaceEmpty={allImages.length === 0}
        />
      )}
    </div>
  );
};
