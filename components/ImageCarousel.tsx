import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import Tooltip from '@/components/StudioTooltip';
import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { formatPercent, t } from '../lib/i18n';
import { useToastUi } from '../contexts/GlobalContext';
import { useWorkspaceState } from '../contexts/WorkspaceContext';
import { useImageConversion } from '../contexts/ImageConversionContext';
import {
  IconChevronLeft as ChevronLeft,
  IconChevronRight as ChevronRight,
  IconX as X,
  IconDownload as Download,
  IconRefresh as RefreshCw,
  IconTrash as Trash2,
  IconArrowsMaximize as Maximize2,
  IconArrowsMinimize as Minimize2,
  IconArrowBackUp as Restore,
  IconHistory as ClockRotateRight,
  IconPhotoPlus as MediaImagePlus,
  IconHeart as Heart,
  IconHeartFilled as HeartSolid,
  IconLayoutColumns as SplitSquareHorizontal,
  IconLayoutSidebarRight as SidebarRight,
  IconPlus as Plus,
  IconMinus as Minus,
  IconCopy as Copy,
  IconDots as Dots,
  IconKeyboard as Keyboard,
  IconPencil as Brush,
  IconPhoto as Photo,
  IconSparkles as Sparks,
  IconSun as Sun,
} from '@tabler/icons-react';
import type { GeneratedImageWithConfig, ImageGenerationConfig } from '../types';
import { RecipeWorkbenchContext } from './recipes/recipeWorkbenchContextState';
import { ImageActionsMenu } from './ImageActionsMenu';
import { CarouselImageDetails } from './CarouselImageDetails';
import { formatRelativeDeletedLabel } from './ImageGrid';
import { NormalMapRelightInspector } from './NormalMapRelightInspector';
import { copyImageToClipboard, downloadImage, generateSmartFilename } from '../utils/fileUtils';
import {
  buildCarouselThumbnailWindow,
  type CarouselThumbnailWindowItem,
} from '../lib/imageCarouselThumbnails';
import { libraryCardTitle } from '../lib/libraryCardTitle';
import {
  resolveStudioCarouselDisplaySrc,
  resolveStudioCarouselPreviewSrc,
} from '../lib/studioCarouselImage';
import { useLatestRef } from '../hooks/useLatestRef';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { useHorizontalDragScroll } from '../hooks/useHorizontalDragScroll';
import { writeCatalogImageDrag } from '../lib/catalogImageDrag';
import { useImagePanZoom } from '../lib/imagePanZoom';
import { useImagePresentation } from '../hooks/useImagePresentation';
import { prefersReducedMotion } from '../lib/motionPreference';
import { getCatalogImageDetail } from '../services/studio-api/catalog';
import { catalogImageOriginalUrl } from '../services/studio-api/imageRecipe';
import {
  buildGenerationConfigFromCatalogImage,
  getCatalogRegenerateIssue,
} from '../utils/catalogImageGenerationConfig';

const ComfyStartButton = React.lazy(() =>
  import('./ComfyStartButton').then((module) => ({ default: module.ComfyStartButton })),
);

/** What "Generate variation" runs on and spends, and why it cannot run now, if it cannot. */
export interface VariationPlan {
  /** "1 variation · ChatGPT · uses credits". */
  summary: string;
  /** The provider whose usage the variation spends. */
  provider: string;
  /** Set when it cannot run: the reason in the user's words, and what is missing decides the fix. */
  blocked: { field: 'prompt' | 'source' | 'comfy' | 'provider'; message: string } | null;
}

interface ImageCarouselProps {
  activeImage: GeneratedImageWithConfig | null;
  allImages: GeneratedImageWithConfig[];
  activeGenerationConfig: ImageGenerationConfig | null;
  onClose: () => void;
  onDelete: (id: string) => void;
  /** Restores a trashed image; resolves to the number of restored images, or null on failure. */
  onRestore?: (id: string) => Promise<number | null>;
  /** Deletes a trashed image from disk; resolves to whether it succeeded. */
  onPurge?: (id: string) => Promise<boolean>;
  onRegenerate: (config: ImageGenerationConfig) => void;
  planVariation?: (config: ImageGenerationConfig) => VariationPlan;
  onOpenSettings?: () => void;
  onAddToContext: (image: GeneratedImageWithConfig) => void;
  onEditImage?: (image: GeneratedImageWithConfig) => void;
  onContinueGoogleInteraction?: (image: GeneratedImageWithConfig) => void;
  onUpscaleWithGoogle?: (image: GeneratedImageWithConfig) => void;
  onLoadConfig: (
    config: ImageGenerationConfig,
    options?: { restoreOriginalReferences?: boolean },
  ) => void;
  onLoadFromImage?: (id: string) => void | Promise<unknown>;
  onToggleFavorite: (id: string) => void;
  onActiveImageChange: (id: string) => void;
  transitionName?: string;
}

interface CarouselImageLayer {
  /** The presented source: the cached thumbnail, or the original when there is none. */
  src: string;
  /** The full original shown over it once loaded. */
  originalSrc: string;
}

const CarouselImageItem: React.FC<{
  layer: CarouselImageLayer;
  previousLayer?: CarouselImageLayer;
  onTransitionEnd: () => void;
  transitionName?: string;
  failed: boolean;
  isComparing: boolean;
  controlsTarget: HTMLElement | null;
  onOriginalSize: (src: string, width: number, height: number) => void;
}> = React.memo(
  ({
    layer,
    previousLayer,
    onTransitionEnd,
    transitionName,
    failed,
    isComparing,
    controlsTarget,
    onOriginalSize,
  }) => {
    const [background, setBackground] = useState('dark');
    const [originalState, setOriginalState] = useState<Record<string, 'loaded' | 'error'>>({});
    const [attempt, setAttempt] = useState(0);
    const settleOriginal = (src: string, state: 'loaded' | 'error') =>
      setOriginalState((current) =>
        current[src] === state ? current : { ...current, [src]: state },
      );
    const panZoom = useImagePanZoom(true, layer.originalSrc);
    // A failed thumbnail does not condemn the original; it still loads and reports its own error.
    const originalFailed =
      originalState[layer.originalSrc] === 'error' || (failed && layer.src === layer.originalSrc);
    const originalLoaded = originalState[layer.originalSrc] === 'loaded';
    const showsThumbnail = layer.src !== layer.originalSrc && !failed;
    const retryOriginal = () => {
      setOriginalState((current) => {
        const next = { ...current };
        delete next[layer.originalSrc];
        return next;
      });
      setAttempt((value) => value + 1);
    };
    // A fitted image gives the arrows back to navigation and Escape back to closing the viewer.
    const { onKeyDown: panZoomKeyDown, ...viewportProps } = panZoom.viewportProps;

    return (
      <div
        ref={panZoom.viewportRef}
        className="viewer-canvas size-full flex items-center justify-center relative overflow-hidden touch-none select-none"
        data-viewer-background={background}
        data-viewer-canvas
        role="group"
        tabIndex={0}
        aria-label={t('viewer.panZoom')}
        {...viewportProps}
        onKeyDown={(event) => {
          if (
            panZoom.isFitted &&
            (event.key === 'ArrowLeft' || event.key === 'ArrowRight' || event.key === 'Escape')
          )
            return;
          panZoomKeyDown(event);
        }}
        onDoubleClick={panZoom.fit}
      >
        {controlsTarget &&
          createPortal(
            <>
              <div
                role="group"
                aria-label={t('viewer.background')}
                className="viewer-background-controls"
                onPointerDown={(event) => event.stopPropagation()}
                onDoubleClick={(event) => event.stopPropagation()}
              >
                {(['dark', 'light', 'checkered'] as const).map((value) => (
                  <Tooltip key={value} content={t(`viewer.background.${value}`)} position="top">
                    <Button
                      variant="ghost"
                      size="icon"
                      type="button"
                      aria-label={t(`viewer.background.${value}`)}
                      aria-pressed={background === value}
                      data-viewer-background={value}
                      onClick={() => setBackground(value)}
                    />
                  </Tooltip>
                ))}
              </div>
              <div
                role="group"
                aria-label={t('viewer.zoomControls')}
                className="viewer-zoom-controls"
                onPointerDown={(event) => event.stopPropagation()}
                onDoubleClick={(event) => event.stopPropagation()}
              >
                <Tooltip content={t('viewer.zoomOut')} position="top">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={t('viewer.zoomOut')}
                    disabled={!originalLoaded}
                    onClick={(event) => {
                      event.stopPropagation();
                      panZoom.zoomOut();
                    }}
                  >
                    <Minus width={16} height={16} />
                  </Button>
                </Tooltip>
                <Button
                  variant="ghost"
                  type="button"
                  aria-label={originalLoaded ? t('viewer.zoomReset') : t('viewer.loadingOriginal')}
                  data-tooltip={originalLoaded ? t('viewer.zoomReset') : undefined}
                  disabled={!originalLoaded}
                  onClick={panZoom.actualSize}
                  className="viewer-zoom-level"
                >
                  {originalLoaded ? formatPercent(panZoom.scale * 100) : '—'}
                </Button>
                <Button
                  variant="ghost"
                  type="button"
                  aria-label={t('viewer.fitImage')}
                  data-tooltip={t('viewer.fitImage')}
                  disabled={!originalLoaded}
                  onClick={panZoom.fit}
                  className="viewer-zoom-level"
                >
                  {t('viewer.fit')}
                </Button>
                <Tooltip content={t('viewer.zoomIn')} position="top">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={t('viewer.zoomIn')}
                    disabled={!originalLoaded}
                    onClick={(event) => {
                      event.stopPropagation();
                      panZoom.zoomIn();
                    }}
                  >
                    <Plus width={16} height={16} />
                  </Button>
                </Tooltip>
              </div>
            </>,
            controlsTarget,
          )}
        {[previousLayer, layer]
          .filter((entry): entry is CarouselImageLayer => Boolean(entry))
          .map((entry) => {
            const isCurrent = entry === layer;
            const showThumbnail =
              entry.src !== entry.originalSrc &&
              originalState[entry.originalSrc] !== 'loaded' &&
              !(isCurrent && failed);
            return (
              <div
                key={entry.src}
                aria-hidden={!isCurrent || undefined}
                onTransitionEnd={isCurrent ? onTransitionEnd : undefined}
                className={`image-presentation-layer ${isCurrent ? 'image-swap-enter' : 'image-swap-previous'}`}
              >
                {showThumbnail && (
                  <img
                    src={entry.src}
                    alt=""
                    draggable={false}
                    data-viewer-thumbnail
                    className="pointer-events-none absolute inset-0 size-full object-contain"
                  />
                )}
                <img
                  key={isCurrent ? attempt : undefined}
                  ref={isCurrent ? panZoom.contentRef : undefined}
                  src={entry.originalSrc}
                  alt=""
                  draggable={false}
                  fetchPriority={isCurrent ? 'high' : undefined}
                  onLoad={(event) => {
                    settleOriginal(entry.originalSrc, 'loaded');
                    if (!isCurrent) return;
                    const image = event.currentTarget;
                    onOriginalSize(entry.originalSrc, image.naturalWidth, image.naturalHeight);
                    panZoom.onImageLoad();
                  }}
                  onError={() => settleOriginal(entry.originalSrc, 'error')}
                  hidden={isCurrent && originalFailed}
                  className="object-contain shadow-[0_2px_12px_#0002]"
                  style={{
                    viewTransitionName:
                      isCurrent && !isComparing ? transitionName || 'master-canvas' : 'none',
                  }}
                />
              </div>
            );
          })}

        {originalFailed && (
          <div
            role="alert"
            className="viewer-error-card"
            onPointerDown={(event) => event.stopPropagation()}
            onDoubleClick={(event) => event.stopPropagation()}
          >
            <strong>
              {isComparing ? t('viewer.referenceUnavailable') : t('viewer.originalUnavailable')}
            </strong>
            <span>
              {showsThumbnail ? t('viewer.showingThumbnail') : t('viewer.originalUnavailableHint')}
            </span>
            {!isComparing ? (
              <Button type="button" size="sm" variant="secondary" onClick={retryOriginal}>
                <RefreshCw width={15} height={15} aria-hidden="true" />
                {t('viewer.retry')}
              </Button>
            ) : null}
          </div>
        )}
      </div>
    );
  },
);

const SHORTCUTS = [
  ['← →', 'viewer.shortcut.navigate'],
  ['+ −', 'viewer.shortcut.zoom'],
  ['0', 'viewer.shortcut.fit'],
  ['↑ ↓ ← →', 'viewer.shortcut.pan'],
  ['Space', 'viewer.shortcut.compare'],
  ['Esc', 'viewer.shortcut.close'],
  ['?', 'viewer.shortcut.help'],
] as const;

function ViewerShortcuts({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const onOpenChangeRef = useLatestRef(onOpenChange);
  useEffect(() => {
    if (!open) return;
    // The list closes first, wherever focus is; the next Escape closes the viewer. The capture
    // phase on window runs before the dialog's own Escape handling.
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      onOpenChangeRef.current(false);
    };
    window.addEventListener('keydown', closeOnEscape, true);
    return () => window.removeEventListener('keydown', closeOnEscape, true);
  }, [open, onOpenChangeRef]);
  return (
    <div className="viewer-shortcuts">
      <Button
        variant="ghost"
        size="icon"
        type="button"
        aria-label={t('viewer.shortcuts')}
        data-tooltip={t('viewer.shortcuts')}
        aria-expanded={open}
        aria-controls="viewer-shortcuts-list"
        onClick={() => onOpenChange(!open)}
        className="viewer-hide-narrow"
      >
        <Keyboard width={17} height={17} />
      </Button>
      {open ? (
        <section
          id="viewer-shortcuts-list"
          className="viewer-shortcuts-panel"
          aria-label={t('viewer.shortcuts')}
        >
          <h3>{t('viewer.shortcuts')}</h3>
          <dl>
            {SHORTCUTS.map(([keys, label]) => (
              <div key={label}>
                <dt>
                  {keys.split(' ').map((key) => (
                    <kbd key={key}>{key}</kbd>
                  ))}
                </dt>
                <dd>{t(label)}</dd>
              </div>
            ))}
          </dl>
        </section>
      ) : null}
    </div>
  );
}

function ViewerHeader({
  image,
  position,
  total,
  loading,
  error,
  onRetry,
  isFullscreen,
  detailsOpen,
  onToggleDetails,
  shortcutsOpen,
  onShortcutsOpenChange,
  onClose,
  onToggleFullscreen,
}: {
  image: GeneratedImageWithConfig;
  position: number;
  total: number;
  loading: boolean;
  error: boolean;
  onRetry: () => void;
  isFullscreen: boolean;
  detailsOpen: boolean;
  onToggleDetails: () => void;
  shortcutsOpen: boolean;
  onShortcutsOpenChange: (open: boolean) => void;
  onClose: () => void;
  onToggleFullscreen: () => void;
}) {
  return (
    <header className="viewer-header">
      <div className="viewer-header-title">
        <span className="viewer-position" role="status">
          {t('viewer.position', { index: String(position + 1), total: String(total) })}
          {loading ? ` · ${t('viewer.loading')}` : ''}
        </span>
        {error && (
          <Button
            variant="ghost"
            size="sm"
            type="button"
            onClick={onRetry}
            aria-label={t('viewer.retryHistory')}
          >
            {t('viewer.retry')}
          </Button>
        )}
        {image.deletedAt ? <Badge tone="danger">{t('viewer.inTrash')}</Badge> : null}
        <h2 title={image.config.prompt || undefined}>{libraryCardTitle(image)}</h2>
      </div>
      <div className="viewer-header-actions">
        <Button
          variant="ghost"
          size="sm"
          type="button"
          onClick={onToggleDetails}
          aria-label={detailsOpen ? t('viewer.hideDetails') : t('viewer.showDetails')}
          aria-expanded={detailsOpen}
          aria-controls="carousel-image-details"
          className="viewer-details-toggle"
        >
          <SidebarRight width={16} height={16} aria-hidden="true" />
          <span className="viewer-hide-narrow">{t('viewer.detailsShort')}</span>
        </Button>
        <ViewerShortcuts open={shortcutsOpen} onOpenChange={onShortcutsOpenChange} />
        <Button
          variant="ghost"
          size="icon"
          type="button"
          onClick={onToggleFullscreen}
          aria-label={isFullscreen ? t('viewer.exitFullscreen') : t('viewer.enterFullscreen')}
          data-icon-action=""
          data-tooltip={isFullscreen ? t('viewer.exitFullscreen') : t('viewer.enterFullscreen')}
          className="viewer-hide-narrow"
        >
          {isFullscreen ? (
            <Minimize2 width={16} height={16} />
          ) : (
            <Maximize2 width={16} height={16} />
          )}
        </Button>
        <Button
          variant="ghost"
          size="icon"
          type="button"
          onClick={onClose}
          aria-label={t('viewer.close')}
          data-icon-action=""
          data-tooltip={`${t('viewer.closeShort')} (Esc)`}
        >
          <X width={16} height={16} aria-hidden="true" />
        </Button>
      </div>
    </header>
  );
}

function CarouselFilmstrip({
  navScrollRef,
  thumbnailWindow,
  activeIndex,
  total,
  onJumpTo,
  onImageMenu,
}: {
  navScrollRef: React.RefObject<HTMLDivElement | null>;
  thumbnailWindow: CarouselThumbnailWindowItem<GeneratedImageWithConfig>[];
  activeIndex: number;
  total: number;
  onJumpTo: (index: number) => void;
  onImageMenu: (image: GeneratedImageWithConfig, event: React.MouseEvent<HTMLElement>) => void;
}) {
  const thumbnailDrag = useHorizontalDragScroll(navScrollRef);
  return (
    <div
      ref={navScrollRef}
      aria-label={t('viewer.thumbnails')}
      role="toolbar"
      className="viewer-filmstrip custom-scrollbar"
      {...thumbnailDrag}
    >
      {thumbnailWindow.map(({ item: img, index: idx }) => (
        <div
          key={img.id}
          className="relative shrink-0 first:ml-auto last:mr-auto"
          onContextMenu={(event) => onImageMenu(img, event)}
        >
          <Button
            variant="ghost"
            type="button"
            data-carousel-index={idx}
            draggable
            onDragStart={(event) => writeCatalogImageDrag(event, img.id)}
            aria-label={t('viewer.openImage', { index: String(idx + 1), total: String(total) })}
            aria-pressed={idx === activeIndex}
            // One stop for the strip in the Tab order: arrows move the image, Tab moves on.
            tabIndex={idx === activeIndex ? 0 : -1}
            onClick={() => onJumpTo(idx)}
            className="viewer-thumbnail"
          >
            <img
              src={img.thumbnail || img.src}
              draggable={false}
              alt=""
              width={96}
              height={74}
              loading="lazy"
              decoding="async"
            />
            {img.isFavorite && (
              <span className="viewer-thumbnail-favorite" aria-hidden="true">
                <HeartSolid width={10} height={10} />
              </span>
            )}
          </Button>
        </div>
      ))}
    </div>
  );
}

const ImageCarousel: React.FC<ImageCarouselProps> = (props) => {
  const model = useImageCarousel(props);
  return <ImageCarouselView model={model} />;
};

export default ImageCarousel;

function useImageCarousel(props: ImageCarouselProps) {
  const {
    activeImage,
    allImages,
    onClose: onClosed,
    onDelete,
    onRestore,
    onPurge,
    onRegenerate,
    planVariation,
    onOpenSettings,
    onAddToContext,
    onEditImage,
    onContinueGoogleInteraction,
    onUpscaleWithGoogle,
    onLoadConfig,
    onLoadFromImage,
    onToggleFavorite,
    onActiveImageChange,
    transitionName,
  } = props;
  const [dialogOpen, setDialogOpen] = useState(true);
  const onClose = useCallback(() => setDialogOpen(false), []);
  const { addToast } = useToastUi();
  const openConversion = useImageConversion();
  const [controlsTarget, setControlsTarget] = useState<HTMLDivElement | null>(null);
  const { history } = React.useContext(RecipeWorkbenchContext);
  const activeIndex = useMemo(() => {
    if (!activeImage || allImages.length === 0) return 0;
    const idx = allImages.findIndex((img) => img.id === activeImage.id);
    return idx !== -1 ? idx : 0;
  }, [activeImage, allImages]);

  useEffect(() => {
    if (
      history?.hasMore &&
      !history.isLoading &&
      !history.error &&
      activeIndex >= allImages.length - 12
    )
      void history.loadMore();
  }, [history, activeIndex, allImages.length]);

  const lastSetIndexRef = useRef(activeIndex);

  React.useLayoutEffect(() => {
    if (!allImages.some((image) => image.id === activeImage?.id)) return;
    lastSetIndexRef.current = activeIndex;
  }, [activeImage?.id, activeIndex, allImages]);

  const [carouselState, setCarouselState] = useState({
    isFullscreen: false,
    copiedPrompt: false,
    isComparing: false,
    detailsOpen: true,
    shortcutsOpen: false,
  });
  const { isFullscreen, copiedPrompt, isComparing, detailsOpen, shortcutsOpen } = carouselState;
  const timeoutRef = useRef<number | null>(null);

  React.useEffect(() => {
    return () => {
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
      }
    };
  }, []);
  const isProcessingDownloadRef = useRef(false);

  const containerRef = useRef<HTMLDivElement>(null);
  const requestDialogClose = () => {
    if (document.fullscreenElement)
      void document
        .exitFullscreen()
        .catch(() => addToast(t('viewer.exitFullscreenFailed'), 'error'));
    else onClose();
  };
  const navScrollRef = useRef<HTMLDivElement>(null);
  const fullscreenRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const syncFullscreen = () => {
      const fullscreen = document.fullscreenElement === fullscreenRef.current;
      setCarouselState((current) =>
        current.isFullscreen === fullscreen ? current : { ...current, isFullscreen: fullscreen },
      );
    };
    document.addEventListener('fullscreenchange', syncFullscreen);
    return () => document.removeEventListener('fullscreenchange', syncFullscreen);
  }, []);

  useEffect(() => {
    if (allImages.length === 0 && !history?.isLoading && !history?.error) {
      onClose();
      return;
    }
    if (
      !activeImage ||
      allImages.some((image) => image.id === activeImage.id) ||
      allImages.length === 0
    )
      return;
    const clampedIndex = Math.min(lastSetIndexRef.current, allImages.length - 1);
    lastSetIndexRef.current = clampedIndex;
    onActiveImageChange(allImages[clampedIndex].id);
  }, [activeImage, allImages, onActiveImageChange, onClose, history?.isLoading, history?.error]);

  const handleJumpTo = useCallback(
    (index: number) => {
      if (index === lastSetIndexRef.current || index < 0 || index >= allImages.length) return;
      setCarouselState((prev) => ({
        ...prev,
        copiedPrompt: false,
        isComparing: false,
      }));
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
      lastSetIndexRef.current = index;
      onActiveImageChange(allImages[index].id);
    },
    [allImages, onActiveImageChange],
  );

  const handleNext = useCallback(() => {
    if (allImages.length === 0) return;
    const nextIndex = (lastSetIndexRef.current + 1) % allImages.length;
    handleJumpTo(nextIndex);
  }, [allImages.length, handleJumpTo]);

  const handlePrev = useCallback(() => {
    if (allImages.length === 0) return;
    const prevIndex = (lastSetIndexRef.current - 1 + allImages.length) % allImages.length;
    handleJumpTo(prevIndex);
  }, [allImages.length, handleJumpTo]);

  const handleNextRef = useLatestRef(handleNext);
  const handlePrevRef = useLatestRef(handlePrev);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target instanceof Element ? e.target : null;
      if (
        e.defaultPrevented ||
        containerRef.current?.closest('[inert]') ||
        (target?.closest('dialog, [role="dialog"]') &&
          target.closest('dialog, [role="dialog"]') !== containerRef.current) ||
        target?.closest('input, textarea, select, [contenteditable="true"], [role="menu"]')
      )
        return;
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        e.preventDefault();
        if (e.key === 'ArrowRight') handleNextRef.current();
        else handlePrevRef.current();
      }
      if (e.key === '?') {
        e.preventDefault();
        setCarouselState((prev) => ({ ...prev, shortcutsOpen: !prev.shortcutsOpen }));
      }
      if (e.code === 'Space' && !e.repeat && !target?.closest('button'))
        setCarouselState((prev) => ({ ...prev, isComparing: true }));
    };
    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') setCarouselState((prev) => ({ ...prev, isComparing: false }));
    };
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
    };
  }, [handleNextRef, handlePrevRef, containerRef]);

  const requestedImage =
    activeIndex >= 0 && activeIndex < allImages.length ? allImages[activeIndex] : activeImage;
  const presentation = useImagePresentation(
    { image: requestedImage, isComparing },
    requestedImage
      ? resolveStudioCarouselPreviewSrc({ image: requestedImage, isComparing })
      : undefined,
    history?.scopeKey,
  );
  const currentImage = presentation.value.image;
  // The retained previous layer keeps its original; a thumbnail maps back to the image it belongs to.
  const originalByPreviewSrc = useMemo(() => {
    const originals = new Map<string, string>();
    for (const image of allImages) {
      const original = resolveStudioCarouselDisplaySrc({ image, isComparing: false });
      if (image.thumbnail && image.thumbnail !== original) originals.set(image.thumbnail, original);
    }
    return originals;
  }, [allImages]);
  const layerSrc = presentation.src;
  const layerOriginalSrc = currentImage
    ? resolveStudioCarouselDisplaySrc({
        image: currentImage,
        isComparing: presentation.value.isComparing,
      })
    : undefined;
  const imageLayer = useMemo(
    () => (layerSrc && layerOriginalSrc ? { src: layerSrc, originalSrc: layerOriginalSrc } : null),
    [layerSrc, layerOriginalSrc],
  );
  const previousSrc = presentation.previousSrc;
  const previousOriginalSrc = previousSrc
    ? (originalByPreviewSrc.get(previousSrc) ?? previousSrc)
    : undefined;
  const previousImageLayer = useMemo(
    () =>
      previousSrc && previousOriginalSrc
        ? { src: previousSrc, originalSrc: previousOriginalSrc }
        : undefined,
    [previousSrc, previousOriginalSrc],
  );
  const [originalSize, setOriginalSize] = useState<{
    src: string;
    width: number;
    height: number;
  } | null>(null);
  const handleOriginalSize = useCallback(
    (src: string, width: number, height: number) => setOriginalSize({ src, width, height }),
    [],
  );
  const displayedIndex = currentImage
    ? allImages.findIndex((image) => image.id === currentImage.id)
    : activeIndex;
  useEffect(() => {
    const strip = navScrollRef.current;
    const scrollActive = (behavior: ScrollBehavior) =>
      strip?.querySelector(`[data-carousel-index="${activeIndex}"]`)?.scrollIntoView({
        behavior,
        block: 'nearest',
        inline: 'center',
      });
    scrollActive(prefersReducedMotion() ? 'instant' : 'smooth');
    if (!strip || typeof ResizeObserver === 'undefined') return;
    let width = strip.clientWidth;
    const observer = new ResizeObserver(() => {
      if (strip.clientWidth === width) return;
      width = strip.clientWidth;
      scrollActive('instant');
    });
    observer.observe(strip);
    return () => observer.disconnect();
  }, [activeIndex]);
  const thumbnailWindow = useMemo(
    () => buildCarouselThumbnailWindow(allImages, activeIndex),
    [activeIndex, allImages],
  );

  const executeDownload = async (image = currentImage, stripMetadata = false) => {
    if (!image || isProcessingDownloadRef.current) return;
    isProcessingDownloadRef.current = true;

    try {
      const promptSlug = image.config.prompt ? image.config.prompt : 'image';
      const smartName = generateSmartFilename(
        promptSlug,
        image.id,
        image.config.model,
        image.config.aspectRatio,
        undefined,
        image.mimeType,
        image.localPath,
      );
      const source = stripMetadata
        ? catalogImageOriginalUrl(image.id, { stripMetadata: true })
        : (image.sourceUrl ?? image.src);
      await downloadImage(source, smartName);
    } catch {
      addToast(t('viewer.downloadFailed'), 'error');
    } finally {
      isProcessingDownloadRef.current = false;
    }
  };

  const copyImage = (image: GeneratedImageWithConfig) =>
    void copyImageToClipboard(image.sourceUrl ?? image.src).then(
      () => addToast(t('image.copiedToClipboard'), 'success'),
      (error: unknown) =>
        addToast(error instanceof Error ? error.message : t('viewer.copyImageFailed'), 'error'),
    );

  const handleCopyPrompt = async () => {
    if (!currentImage || copiedPrompt) return;
    try {
      if (!navigator.clipboard?.writeText) throw new Error(t('viewer.clipboardUnavailable'));
      await navigator.clipboard.writeText(currentImage.config.prompt || '');
      setCarouselState((prev) => ({ ...prev, copiedPrompt: true }));
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
      timeoutRef.current = window.setTimeout(
        () => setCarouselState((prev) => ({ ...prev, copiedPrompt: false })),
        2000,
      );
    } catch (error) {
      addToast(error instanceof Error ? error.message : t('viewer.copyPromptFailed'), 'error');
    }
  };

  // Saved sources may carry only a local path. Compare needs an image the browser can show.
  const hasReference = Boolean(currentImage?.config.attachments?.[0]?.dataUrl);

  return {
    currentImage,
    dialogOpen,
    onClosed,
    requestDialogClose,
    containerRef,
    fullscreenRef,
    addToast,
    presentation,
    imageLayer,
    previousImageLayer,
    originalSize,
    handleOriginalSize,
    detailsOpen,
    shortcutsOpen,
    setControlsTarget,
    executeDownload,
    copyImage,
    openConversion,
    onToggleFavorite,
    onAddToContext,
    onEditImage,
    onContinueGoogleInteraction,
    onUpscaleWithGoogle,
    activeIndex,
    displayedIndex,
    history,
    allImages,
    isFullscreen,
    setCarouselState,
    onClose,
    handlePrev,
    handleNext,
    controlsTarget,
    transitionName,
    isComparing,
    navScrollRef,
    thumbnailWindow,
    handleJumpTo,
    hasReference,
    onLoadConfig,
    onLoadFromImage,
    onRegenerate,
    planVariation,
    onOpenSettings,
    onDelete,
    onRestore,
    onPurge,
    handleCopyPrompt,
    copiedPrompt,
  };
}
type ImageCarouselModel = ReturnType<typeof useImageCarousel>;
type CurrentImageModel = ImageCarouselModel & { currentImage: GeneratedImageWithConfig };
type CarouselMenuTarget = {
  image: GeneratedImageWithConfig;
  point: { x: number; y: number } | null;
};

function ImageCarouselView({ model }: { model: ImageCarouselModel }) {
  const { activeWorkspaceId } = useWorkspaceState();
  const {
    currentImage,
    dialogOpen,
    onClosed,
    requestDialogClose,
    containerRef,
    fullscreenRef,
    addToast,
    presentation,
    imageLayer,
    previousImageLayer,
    originalSize,
    handleOriginalSize,
    detailsOpen,
    shortcutsOpen,
    setControlsTarget,
    activeIndex,
    displayedIndex,
    history,
    allImages,
    isFullscreen,
    setCarouselState,
    onClose,
    handlePrev,
    handleNext,
    controlsTarget,
    transitionName,
    navScrollRef,
    thumbnailWindow,
    handleJumpTo,
  } = model;
  const [menuOpen, setMenuOpen] = useState(false);
  const [relightingImageId, setRelightingImageId] = useState<string | null>(null);
  const menuRef = useRef<HTMLButtonElement>(null);
  const contextTriggerRef = useRef<HTMLElement>(null);
  const [menuTarget, setMenuTarget] = useState<CarouselMenuTarget | null>(null);
  if (!currentImage || !imageLayer) return null;

  const canRelightNormals = currentImage.mimeType !== 'image/svg+xml';
  const isRelighting = canRelightNormals && relightingImageId === currentImage.id;
  const menuImage =
    allImages.find((image) => image.id === menuTarget?.image.id) ??
    menuTarget?.image ??
    currentImage;
  const openImageMenu = (image: GeneratedImageWithConfig, event: React.MouseEvent<HTMLElement>) => {
    event.preventDefault();
    event.stopPropagation();
    contextTriggerRef.current = event.currentTarget.querySelector('button') ?? event.currentTarget;
    setMenuTarget({
      image,
      point: event.clientX || event.clientY ? { x: event.clientX, y: event.clientY } : null,
    });
    setMenuOpen(true);
  };

  const handleToggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) await fullscreenRef.current?.requestFullscreen();
      else await document.exitFullscreen();
    } catch {
      addToast(t('viewer.fullscreenFailed'), 'error');
    }
  };

  const detailsImage =
    originalSize?.src === imageLayer.originalSrc && !presentation.value.isComparing
      ? { ...currentImage, width: originalSize.width, height: originalSize.height }
      : currentImage;
  const trashed = Boolean(currentImage.deletedAt);
  const current: CurrentImageModel = { ...model, currentImage };

  return (
    <Dialog
      open={dialogOpen}
      closeOnOutsidePress={false}
      onOpenChange={(open) => {
        if (!open) requestDialogClose();
      }}
      onOpenChangeComplete={(open) => {
        if (!open) onClosed();
      }}
    >
      <DialogContent
        showCloseButton={false}
        ref={containerRef}
        aria-label={t('viewer.label')}
        aria-busy={presentation.pending}
        // Open on the image, so no toolbar tooltip greets the user and the arrows move at once.
        initialFocus="[data-viewer-canvas]"
        style={{ viewTransitionName: 'modal-backdrop' }}
        className="inset-0 m-0 h-dvh w-screen max-h-none max-w-none sm:max-w-none rounded-none border-none gap-0 p-0 bg-transparent overflow-hidden"
      >
        <div
          ref={fullscreenRef}
          className="carousel-viewer fixed inset-0 z-100 flex flex-col studio-scrim overflow-hidden"
          data-image-transition={Boolean(presentation.previousSrc)}
          data-details-open={detailsOpen}
        >
          <ViewerHeader
            image={currentImage}
            position={Math.max(0, displayedIndex)}
            total={history?.total ?? allImages.length}
            loading={history?.isLoading ?? false}
            error={Boolean(history?.error)}
            onRetry={() => {
              void history?.refresh().catch(() => undefined);
            }}
            isFullscreen={isFullscreen}
            detailsOpen={detailsOpen}
            onToggleDetails={() =>
              setCarouselState((prev) => ({ ...prev, detailsOpen: !prev.detailsOpen }))
            }
            shortcutsOpen={shortcutsOpen}
            onShortcutsOpenChange={(open) =>
              setCarouselState((prev) => ({ ...prev, shortcutsOpen: open }))
            }
            onClose={onClose}
            onToggleFullscreen={handleToggleFullscreen}
          />

          <div className="viewer-body">
            <div className="viewer-stage-column">
              <section
                aria-label={t('viewer.preview')}
                onContextMenu={(event) => openImageMenu(currentImage, event)}
                className="viewer-stage"
              >
                {allImages.length > 1 && (
                  <>
                    <Button
                      variant="secondary"
                      size="icon"
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        handlePrev();
                      }}
                      aria-label={t('viewer.previous')}
                      className="viewer-nav is-prev"
                    >
                      <ChevronLeft width={22} height={22} />
                    </Button>
                    <Button
                      variant="secondary"
                      size="icon"
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        handleNext();
                      }}
                      aria-label={t('viewer.next')}
                      className="viewer-nav is-next"
                    >
                      <ChevronRight width={22} height={22} />
                    </Button>
                  </>
                )}
                {isRelighting ? (
                  <NormalMapRelightInspector
                    src={imageLayer.originalSrc}
                    onClose={() => setRelightingImageId(null)}
                  />
                ) : (
                  <CarouselImageItem
                    controlsTarget={controlsTarget}
                    layer={imageLayer}
                    previousLayer={previousImageLayer}
                    onTransitionEnd={presentation.finishTransition}
                    transitionName={transitionName}
                    failed={presentation.failed}
                    isComparing={presentation.value.isComparing}
                    onOriginalSize={handleOriginalSize}
                  />
                )}
                <div
                  className="viewer-view-tools"
                  role="toolbar"
                  aria-label={t('viewer.toolbar')}
                  ref={setControlsTarget}
                >
                  <ViewModeButtons
                    model={current}
                    canRelightNormals={canRelightNormals}
                    isRelighting={isRelighting}
                    onToggleRelight={() =>
                      setRelightingImageId((active) =>
                        active === currentImage.id ? null : currentImage.id,
                      )
                    }
                  />
                </div>
              </section>

              <CarouselFilmstrip
                navScrollRef={navScrollRef}
                thumbnailWindow={thumbnailWindow}
                activeIndex={activeIndex}
                total={history?.total ?? allImages.length}
                onJumpTo={handleJumpTo}
                onImageMenu={openImageMenu}
              />
            </div>
            <CarouselImageDetails
              onCopyPrompt={model.handleCopyPrompt}
              copiedPrompt={model.copiedPrompt}
              workspaceId={activeWorkspaceId}
              hidden={!detailsOpen}
              image={detailsImage}
              readOnly={trashed}
              banner={trashed ? <TrashBanner model={current} /> : null}
              favorite={trashed ? null : <FavoriteButton model={current} />}
              promptActions={trashed ? null : <PromptActions model={current} />}
              exportActions={<ExportActions model={current} />}
              footer={
                <footer className="viewer-inspector-footer">
                  {trashed ? (
                    <span />
                  ) : (
                    <Button
                      variant="ghost"
                      size="sm"
                      type="button"
                      className="viewer-danger-quiet"
                      onClick={() => model.onDelete(currentImage.id)}
                    >
                      <Trash2 width={15} height={15} aria-hidden="true" />
                      {t('viewer.moveToTrash')}
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="sm"
                    ref={menuRef}
                    type="button"
                    aria-label={t('viewer.moreActions')}
                    aria-haspopup="menu"
                    aria-expanded={menuOpen}
                    onClick={() => {
                      contextTriggerRef.current = null;
                      setMenuTarget(null);
                      setMenuOpen((open) => !open);
                    }}
                  >
                    <Dots width={16} height={16} aria-hidden="true" />
                    {t('viewer.more')}
                  </Button>
                </footer>
              }
            >
              {trashed ? null : <KeepCreating model={current} />}
            </CarouselImageDetails>
          </div>
          <CarouselImageMenu
            model={current}
            workspaceId={activeWorkspaceId}
            menuImage={menuImage}
            // The More button lists only what the panel does not already show.
            fromPanel={menuTarget === null}
            open={menuOpen}
            onOpenChange={(open) => {
              setMenuOpen(open);
              if (!open) setMenuTarget(null);
            }}
            triggerRef={menuTarget ? contextTriggerRef : menuRef}
            anchorPoint={menuTarget?.point}
          />
        </div>
      </DialogContent>
    </Dialog>
  );
}

function ViewModeButtons({
  model,
  canRelightNormals,
  isRelighting,
  onToggleRelight,
}: {
  model: CurrentImageModel;
  canRelightNormals: boolean;
  isRelighting: boolean;
  onToggleRelight: () => void;
}) {
  const { hasReference, isComparing, setCarouselState } = model;
  const compare = (value: boolean) => setCarouselState((prev) => ({ ...prev, isComparing: value }));
  if (!hasReference && !canRelightNormals) return null;
  return (
    <div
      className="viewer-mode-controls"
      onPointerDown={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
    >
      {hasReference && (
        <Tooltip content={t('viewer.compareHint')} position="top">
          <Button
            variant="ghost"
            size="icon"
            type="button"
            aria-label={t('viewer.compare')}
            aria-pressed={isComparing}
            onKeyDown={(event) => {
              if (event.key === ' ' || event.key === 'Enter') {
                event.preventDefault();
                compare(true);
              }
            }}
            onKeyUp={(event) => {
              if (event.key === ' ' || event.key === 'Enter') compare(false);
            }}
            onBlur={() => compare(false)}
            onPointerDown={() => compare(true)}
            onPointerUp={() => compare(false)}
            onPointerLeave={() => compare(false)}
          >
            <SplitSquareHorizontal width={16} height={16} />
          </Button>
        </Tooltip>
      )}
      {canRelightNormals ? (
        <Tooltip content={t('viewer.relightHint')} position="top">
          <Button
            variant="ghost"
            size="icon"
            type="button"
            aria-label={t('viewer.relight')}
            aria-pressed={isRelighting}
            onClick={onToggleRelight}
          >
            <Sun width={16} height={16} aria-hidden="true" />
          </Button>
        </Tooltip>
      ) : null}
    </div>
  );
}

function FavoriteButton({ model }: { model: CurrentImageModel }) {
  const { currentImage, onToggleFavorite } = model;
  const favorite = Boolean(currentImage.isFavorite);
  return (
    <Button
      variant="ghost"
      size="sm"
      type="button"
      aria-pressed={favorite}
      aria-label={favorite ? t('viewer.removeFavorite') : t('viewer.addFavorite')}
      className="viewer-favorite"
      data-active={favorite || undefined}
      onClick={() => onToggleFavorite(currentImage.id)}
    >
      {favorite ? (
        <HeartSolid width={16} height={16} aria-hidden="true" />
      ) : (
        <Heart width={16} height={16} aria-hidden="true" />
      )}
      {t('viewer.favorite')}
    </Button>
  );
}

function PromptActions({ model }: { model: CurrentImageModel }) {
  const { currentImage, onLoadConfig } = model;
  return (
    <div className="viewer-prompt-actions">
      <Button
        type="button"
        variant="secondary"
        className="viewer-wide"
        onClick={() => onLoadConfig(currentImage.config)}
      >
        <ClockRotateRight width={16} height={16} aria-hidden="true" />
        {t('viewer.reusePrompt')}
      </Button>
      {currentImage.config.attachments.length > 0 && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="viewer-wide"
          onClick={() => onLoadConfig(currentImage.config, { restoreOriginalReferences: true })}
        >
          <MediaImagePlus width={15} height={15} aria-hidden="true" />
          {t('viewer.reuseWithReferences')}
        </Button>
      )}
    </div>
  );
}

function KeepCreating({ model }: { model: CurrentImageModel }) {
  const {
    currentImage,
    onRegenerate,
    planVariation,
    onOpenSettings,
    onEditImage,
    onContinueGoogleInteraction,
    onAddToContext,
  } = model;
  const isSvg = currentImage.mimeType === 'image/svg+xml';
  const plan = planVariation?.(currentImage.config) ?? null;
  const blocked = plan?.blocked ?? null;
  return (
    <section className="viewer-section" aria-labelledby="viewer-create-heading">
      <h3 id="viewer-create-heading">{t('viewer.section.keepCreating')}</h3>
      <Button
        type="button"
        className="viewer-wide"
        variant={blocked ? 'secondary' : 'default'}
        disabled={Boolean(blocked)}
        aria-describedby="viewer-variation-note"
        onClick={() => onRegenerate(currentImage.config)}
      >
        <RefreshCw width={16} height={16} aria-hidden="true" />
        {t('viewer.generateVariation')}
      </Button>
      {blocked ? (
        <p
          id="viewer-variation-note"
          className={`viewer-note ${blocked.field === 'provider' ? 'is-warning' : 'is-reason'}`}
          role="status"
        >
          {blocked.message}
          {blocked.field === 'prompt' ? (
            <>
              {' '}
              {/* Opens Create with this image as the reference, where the prompt is written. */}
              <button
                type="button"
                className="viewer-link"
                onClick={() => onAddToContext(currentImage)}
              >
                {t('viewer.writePrompt')}
              </button>
            </>
          ) : blocked.field === 'comfy' ? (
            <span className="mt-2 flex flex-wrap items-center justify-center gap-2">
              <React.Suspense fallback={null}>
                <ComfyStartButton />
              </React.Suspense>
            </span>
          ) : blocked.field === 'provider' && onOpenSettings ? (
            <>
              {' '}
              <button type="button" className="viewer-link" onClick={onOpenSettings}>
                {t('viewer.openSettings')}
              </button>
            </>
          ) : null}
        </p>
      ) : plan ? (
        <p id="viewer-variation-note" className="viewer-note">
          <span>{plan.summary}</span>
          <span>{t('viewer.variationSpends', { provider: plan.provider })}</span>
        </p>
      ) : null}
      {onContinueGoogleInteraction && currentImage.googleInteractionId && (
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="viewer-wide"
          onClick={() => onContinueGoogleInteraction(currentImage)}
        >
          <Sparks width={15} height={15} aria-hidden="true" />
          {t('imageMenu.continueGoogle')}
        </Button>
      )}
      <div className="viewer-button-row">
        {onEditImage && !isSvg && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => onEditImage(currentImage)}
          >
            <Brush width={15} height={15} aria-hidden="true" />
            {t('imageMenu.editMask')}
          </Button>
        )}
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() => onAddToContext(currentImage)}
        >
          <MediaImagePlus width={15} height={15} aria-hidden="true" />
          {t('imageMenu.useAsReference')}
        </Button>
      </div>
    </section>
  );
}

function ExportActions({ model }: { model: CurrentImageModel }) {
  const { currentImage, executeDownload, copyImage, openConversion } = model;
  return (
    <div className="viewer-button-row">
      <Button
        type="button"
        variant="secondary"
        size="sm"
        aria-label={t('viewer.downloadImage')}
        onClick={() => void executeDownload()}
      >
        <Download width={15} height={15} aria-hidden="true" />
        {t('imageMenu.download')}
      </Button>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        aria-label={t('viewer.copyImage')}
        onClick={() => copyImage(currentImage)}
      >
        <Copy width={15} height={15} aria-hidden="true" />
        {t('viewer.copyShort')}
      </Button>
      {openConversion && (
        <Button
          type="button"
          variant="secondary"
          size="sm"
          aria-label={t('viewer.convertImage')}
          onClick={() => openConversion([currentImage])}
        >
          <Photo width={15} height={15} aria-hidden="true" />
          {t('viewer.convertShort')}
        </Button>
      )}
    </div>
  );
}

function TrashBanner({ model }: { model: CurrentImageModel }) {
  const { currentImage, onRestore, onPurge, addToast } = model;
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState<'restore' | 'purge' | null>(null);
  useEffect(() => {
    setConfirming(false);
    setPending(null);
  }, [currentImage.id]);
  const deleted = formatRelativeDeletedLabel(currentImage.deletedAt);
  const restore = async () => {
    if (!onRestore) return;
    setPending('restore');
    const restored = await onRestore(currentImage.id);
    setPending(null);
    if (restored) addToast(t('viewer.restored'), 'success');
  };
  const purge = async () => {
    if (!onPurge) return;
    setPending('purge');
    await onPurge(currentImage.id);
    setPending(null);
    setConfirming(false);
  };
  return (
    <section className="viewer-trash" aria-labelledby="viewer-trash-heading">
      <p>
        <strong id="viewer-trash-heading">{t('viewer.inTrash')}</strong>
        <span>
          {[
            deleted,
            currentImage.deletedWorkspaceName
              ? t('viewer.trashedFrom', { workspace: currentImage.deletedWorkspaceName })
              : null,
          ]
            .filter(Boolean)
            .join(' · ')}
        </span>
      </p>
      {confirming ? (
        <div className="viewer-trash-confirm" role="group" aria-label={t('viewer.purgeConfirm')}>
          <p>
            <strong>{t('viewer.purgeConfirm')}</strong> {t('library.trash.purgeBody')}
          </p>
          <div className="viewer-button-row">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={pending !== null}
              onClick={() => setConfirming(false)}
            >
              {t('library.trash.cancel')}
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              disabled={pending !== null}
              onClick={() => void purge()}
            >
              {pending === 'purge'
                ? t('library.trash.deleting')
                : t('library.trash.deletePermanently')}
            </Button>
          </div>
        </div>
      ) : (
        <div className="viewer-button-row">
          {onRestore ? (
            <Button
              type="button"
              size="sm"
              disabled={pending !== null}
              onClick={() => void restore()}
            >
              <Restore width={15} height={15} aria-hidden="true" />
              {t('library.trash.restore')}
            </Button>
          ) : null}
          {onPurge ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="viewer-danger-quiet"
              disabled={pending !== null}
              onClick={() => setConfirming(true)}
            >
              <Trash2 width={15} height={15} aria-hidden="true" />
              {t('library.trash.deletePermanently')}
            </Button>
          ) : null}
        </div>
      )}
    </section>
  );
}

function CarouselImageMenu({
  model,
  workspaceId,
  menuImage,
  fromPanel,
  open,
  onOpenChange,
  triggerRef,
  anchorPoint,
}: {
  model: CurrentImageModel;
  workspaceId: string;
  menuImage: GeneratedImageWithConfig;
  fromPanel: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  triggerRef: React.RefObject<HTMLElement | null>;
  anchorPoint: { x: number; y: number } | null | undefined;
}) {
  const { addToast } = model;
  const withMenuConfig = async (
    action: (config: ImageGenerationConfig) => void | Promise<void>,
  ) => {
    try {
      await action(
        buildGenerationConfigFromCatalogImage(await getCatalogImageDetail(menuImage.id)),
      );
    } catch {
      addToast(t('viewer.actionFailed'), 'error');
    }
  };
  const isSvg = menuImage.mimeType === 'image/svg+xml';
  // A trashed image can only be looked at, exported or restored.
  const full = !fromPanel && !menuImage.deletedAt;
  return (
    <ImageActionsMenu
      image={menuImage}
      workspaceId={workspaceId}
      open={open}
      onOpenChange={onOpenChange}
      triggerRef={triggerRef}
      anchorPoint={anchorPoint}
      showOrganize={full}
      onReference={full ? () => model.onAddToContext(menuImage) : undefined}
      onEditImage={
        full && model.onEditImage && !isSvg ? () => model.onEditImage!(menuImage) : undefined
      }
      onContinueGoogle={
        full && model.onContinueGoogleInteraction && menuImage.googleInteractionId
          ? () => model.onContinueGoogleInteraction!(menuImage)
          : undefined
      }
      onUpscaleGoogle={
        !menuImage.deletedAt && model.onUpscaleWithGoogle && !isSvg
          ? () => model.onUpscaleWithGoogle!(menuImage)
          : undefined
      }
      onFavorite={full ? () => model.onToggleFavorite(menuImage.id) : undefined}
      onDownload={fromPanel ? undefined : () => void model.executeDownload(menuImage)}
      onDownloadWithoutMetadata={() => void model.executeDownload(menuImage, true)}
      onCopyPrompt={
        fromPanel
          ? undefined
          : () =>
              void withMenuConfig(async (config) => {
                await navigator.clipboard.writeText(config.prompt ?? '');
                addToast(t('viewer.promptCopied'), 'success');
              })
      }
      onCopyImage={fromPanel ? undefined : () => model.copyImage(menuImage)}
      onConvert={
        !fromPanel && model.openConversion ? () => model.openConversion!([menuImage]) : undefined
      }
      onLoadConfig={full ? () => void withMenuConfig(model.onLoadConfig) : undefined}
      onLoadFromImage={
        !menuImage.deletedAt && model.onLoadFromImage
          ? () => void model.onLoadFromImage!(menuImage.id)
          : undefined
      }
      onRegenerate={
        full
          ? () =>
              void withMenuConfig((config) => {
                const issue = getCatalogRegenerateIssue(config);
                if (issue) addToast(issue.message, 'info');
                else model.onRegenerate(config);
              })
          : undefined
      }
      onDelete={full ? () => model.onDelete(menuImage.id) : undefined}
    />
  );
}
