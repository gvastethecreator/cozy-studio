import { Button } from '@/components/ui/button';
import Tooltip from '@/components/StudioTooltip';
import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { t } from '../lib/i18n';
import { useToastUi } from '../contexts/GlobalContext';
import { useWorkspaceState } from '../contexts/WorkspaceContext';
import { useImageConversion } from '../contexts/ImageConversionContext';
import {
  IconChevronLeft as ChevronLeft,
  IconChevronRight as ChevronRight,
  IconX as X,
  IconDownloadFilled as Download,
  IconCirclePlusFilled as PlusCircle,
  IconRefresh as RefreshCw,
  IconTrashFilled as Trash2,
  IconArrowsMaximize as Maximize2,
  IconArrowsMinimize as Minimize2,
  IconHistory as ClockRotateRight,
  IconPhotoPlus as MediaImagePlus,
  IconCheck as Check,
  IconHeart as Heart,
  IconHeartFilled as HeartSolid,
  IconLayoutColumns as SplitSquareHorizontal,
  IconPlus as Plus,
  IconMinus as Minus,
  IconCopyFilled as Copy,
  IconPencilFilled as Brush,
  IconPhotoFilled as Photo,
  IconLayoutSidebarLeftCollapseFilled as SidebarCollapse,
  IconSparklesFilled as Sparks,
  IconSunFilled as Sun,
} from '@tabler/icons-react';
import type { GeneratedImageWithConfig, ImageGenerationConfig } from '../types';
import { RecipeWorkbenchContext } from './recipes/recipeWorkbenchContextState';
import { ImageActionsMenu } from './ImageActionsMenu';
import { CarouselImageDetails } from './CarouselImageDetails';
import { NormalMapRelightInspector } from './NormalMapRelightInspector';
import { copyImageToClipboard, downloadImage, generateSmartFilename } from '../utils/fileUtils';
import {
  buildCarouselThumbnailWindow,
  type CarouselThumbnailWindowItem,
} from '../lib/imageCarouselThumbnails';

import { TopToolbar } from './ui/TopToolbar';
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

interface ImageCarouselProps {
  activeImage: GeneratedImageWithConfig | null;
  allImages: GeneratedImageWithConfig[];
  activeGenerationConfig: ImageGenerationConfig | null;
  onClose: () => void;
  onDelete: (id: string) => void;
  onRegenerate: (config: ImageGenerationConfig) => void;
  /** Names what "Generate variation" runs on: count, provider and usage state. */
  describeVariation?: (config: ImageGenerationConfig) => string;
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
    const settleOriginal = (src: string, state: 'loaded' | 'error') =>
      setOriginalState((current) =>
        current[src] === state ? current : { ...current, [src]: state },
      );
    const panZoom = useImagePanZoom(true, layer.originalSrc);
    // A failed thumbnail does not condemn the original; it still loads and reports its own error.
    const originalFailed =
      originalState[layer.originalSrc] === 'error' || (failed && layer.src === layer.originalSrc);

    return (
      <div
        ref={panZoom.viewportRef}
        className="size-full flex items-center justify-center relative overflow-hidden touch-none select-none"
        data-viewer-background={background}
        role="group"
        tabIndex={0}
        aria-label="Image pan and zoom area. Use plus and minus to zoom, arrows to pan, zero to fit."
        {...panZoom.viewportProps}
        onDoubleClick={panZoom.fit}
      >
        {controlsTarget &&
          createPortal(
            <>
              <div
                role="group"
                aria-label="Canvas background"
                className="carousel-background-controls"
                onPointerDown={(event) => event.stopPropagation()}
                onDoubleClick={(event) => event.stopPropagation()}
              >
                {['dark', 'light', 'checkered'].map((value) => (
                  <Button
                    variant="ghost"
                    size="icon"
                    key={value}
                    type="button"
                    aria-label={`${value[0].toUpperCase() + value.slice(1)} background`}
                    aria-pressed={background === value}
                    data-viewer-background={value}
                    onClick={() => setBackground(value)}
                  />
                ))}
              </div>
              <div
                role="group"
                aria-label="Zoom controls"
                className="carousel-zoom-controls"
                onPointerDown={(event) => event.stopPropagation()}
                onDoubleClick={(event) => event.stopPropagation()}
              >
                <Tooltip content="Zoom out" position="top">
                  <Button
                    type="button"
                    variant="secondary"
                    size="icon"
                    aria-label="Zoom out"
                    aria-pressed={false}
                    onClick={(event) => {
                      event.stopPropagation();
                      panZoom.zoomOut();
                    }}
                  >
                    {<Minus width={16} height={16} />}
                  </Button>
                </Tooltip>
                <Button
                  variant="ghost"
                  type="button"
                  aria-label="Reset zoom to 100%"
                  data-tooltip="Reset zoom to 100%"
                  onClick={panZoom.actualSize}
                  className="carousel-zoom-level"
                >
                  {Math.round(panZoom.scale * 100)}%
                </Button>
                <Button
                  variant="ghost"
                  type="button"
                  aria-label="Fit image"
                  data-tooltip="Fit image"
                  onClick={panZoom.fit}
                  className="carousel-zoom-level"
                >
                  Fit
                </Button>
                <Tooltip content="Zoom in" position="top">
                  <Button
                    type="button"
                    variant="secondary"
                    size="icon"
                    aria-label="Zoom in"
                    aria-pressed={false}
                    onClick={(event) => {
                      event.stopPropagation();
                      panZoom.zoomIn();
                    }}
                  >
                    {<Plus width={16} height={16} />}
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
            className="pointer-events-none absolute bottom-24 left-1/2 z-20 -translate-x-1/2 rounded-full border border-amber-300/2 bg-amber-500/10 px-3 py-1 text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-warning)]"
          >
            {isComparing ? 'Reference image unavailable.' : 'Original image unavailable.'}
          </div>
        )}
      </div>
    );
  },
);
interface CarouselTopBarProps {
  actions: React.ReactNode;
  setControlsTarget: (element: HTMLDivElement | null) => void;
  activeIndex: number;
  total: number;
  loading: boolean;
  error: boolean;
  onRetry: () => void;
  isFullscreen: boolean;
  detailsOpen: boolean;
  onToggleDetails: () => void;
  onClose: () => void;
  onToggleFullscreen: () => void;
}

function CarouselTopBar({
  actions,
  setControlsTarget,
  activeIndex,
  total,
  loading,
  error,
  onRetry,
  isFullscreen,
  detailsOpen,
  onToggleDetails,
  onClose,
  onToggleFullscreen,
}: CarouselTopBarProps) {
  return (
    <TopToolbar
      className="carousel-top-toolbar"
      role="toolbar"
      aria-label="Selected image actions and view"
    >
      <div className="carousel-image-actions">{actions}</div>
      <span className="carousel-count" role="status">
        {activeIndex + 1} / {total}
        {loading ? ' · Loading…' : ''}
      </span>
      {error && (
        <Button variant="ghost" type="button" onClick={onRetry} aria-label="Retry loading history">
          Retry
        </Button>
      )}
      <div className="carousel-view-tools" ref={setControlsTarget} />
      <div className="carousel-window-actions">
        <Button
          variant="secondary"
          size="icon"
          type="button"
          onClick={onToggleDetails}
          aria-label={detailsOpen ? 'Hide image details' : 'Show image details'}
          data-tooltip={detailsOpen ? 'Hide image details' : 'Show image details'}
          aria-expanded={detailsOpen}
          aria-controls="carousel-image-details"
          className="studio-icon-action "
        >
          <SidebarCollapse width={16} height={16} />
        </Button>
        <Button
          variant="ghost"
          type="button"
          onClick={onToggleFullscreen}
          aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
          data-tooltip={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
          className="min-h-8 min-w-8 rounded-[var(--wb-radius)] bg-[color-mix(in_srgb,var(--wb-ink)_6%,transparent)] p-1.5 text-[color:var(--wb-muted)] transition-[background-color,color,transform] hover:bg-[color-mix(in_srgb,var(--wb-ink)_8%,transparent)] hover:text-[color:var(--wb-ink)] cursor-pointer"
        >
          {isFullscreen ? (
            <Minimize2 width={15} height={15} />
          ) : (
            <Maximize2 width={15} height={15} />
          )}
        </Button>
        <Button
          variant="ghost"
          type="button"
          onClick={onClose}
          aria-label="Close image carousel"
          data-tooltip="Close"
          className="min-h-8 min-w-8 rounded-[var(--wb-radius)] bg-[color:var(--wb-panel)] p-1.5 text-[color:var(--wb-ink)] shadow-xl transition-[background-color,color,transform] hover:bg-red-500/20 hover:text-red-500 cursor-pointer"
        >
          <X width={15} height={15} />
        </Button>
      </div>
    </TopToolbar>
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
      aria-label="Image thumbnails"
      role="toolbar"
      className="carousel-filmstrip custom-scrollbar"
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
            aria-label={`Open image ${idx + 1} of ${total}`}
            aria-pressed={idx === activeIndex}
            onClick={() => onJumpTo(idx)}
            className={`carousel-thumbnail relative shrink-0 rounded-[var(--wb-radius)] overflow-hidden border snap-center cursor-pointer transition-[border-color,box-shadow,opacity] duration-150
                            ${
                              idx === activeIndex
                                ? 'bg-accent-tint border-transparent opacity-100'
                                : 'opacity-60 hover:opacity-100 border-transparent'
                            }
                        `}
          >
            <img
              src={img.thumbnail || img.src}
              draggable={false}
              alt=""
              width={96}
              height={74}
              className="size-full object-contain"
              loading="lazy"
              decoding="async"
            />
            {img.isFavorite && (
              <div className="absolute top-1 right-1">
                <Heart width={8} height={8} className="text-accent-400 fill-accent-400" />
              </div>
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
    activeGenerationConfig,
    onClose: onClosed,
    onDelete,
    onRegenerate,
    describeVariation,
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
  });
  const { isFullscreen, copiedPrompt, isComparing, detailsOpen } = carouselState;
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
      void document.exitFullscreen().catch(() => addToast('Could not exit fullscreen.', 'error'));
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
  const onCloseRef = useLatestRef(onClose);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target instanceof Element ? e.target : null;
      if (
        e.defaultPrevented ||
        containerRef.current?.closest('[inert]') ||
        (target?.closest('dialog, [role="dialog"]') &&
          target.closest('dialog, [role="dialog"]') !== containerRef.current) ||
        target?.closest('input, textarea, select, [contenteditable="true"]')
      )
        return;
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        e.preventDefault();
        if (e.key === 'ArrowRight') handleNextRef.current();
        else handlePrevRef.current();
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
  }, [handleNextRef, handlePrevRef, onCloseRef, containerRef]);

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
      addToast('Could not download image.', 'error');
    } finally {
      isProcessingDownloadRef.current = false;
    }
  };

  const handleDownloadClick = () => {
    void executeDownload();
  };

  const handleCopyPrompt = async () => {
    if (!currentImage || copiedPrompt) return;
    try {
      if (!navigator.clipboard?.writeText)
        throw new Error('Clipboard is not available in this browser.');
      await navigator.clipboard.writeText(currentImage.config.prompt || '');
      setCarouselState((prev) => ({ ...prev, copiedPrompt: true }));
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
      timeoutRef.current = window.setTimeout(
        () => setCarouselState((prev) => ({ ...prev, copiedPrompt: false })),
        2000,
      );
    } catch (error) {
      addToast(error instanceof Error ? error.message : 'Could not copy prompt.', 'error');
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
    setControlsTarget,
    handleDownloadClick,
    executeDownload,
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
    describeVariation,
    onDelete,
    handleCopyPrompt,
    copiedPrompt,
  };
}
type ImageCarouselModel = ReturnType<typeof useImageCarousel>;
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
      addToast('Could not change fullscreen mode.', 'error');
    }
  };

  const detailsImage =
    originalSize?.src === imageLayer.originalSrc && !presentation.value.isComparing
      ? { ...currentImage, width: originalSize.width, height: originalSize.height }
      : currentImage;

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
        aria-label="Image viewer"
        aria-busy={presentation.pending}
        style={{ viewTransitionName: 'modal-backdrop' }}
        className="inset-0 m-0 h-dvh w-screen max-h-none max-w-none sm:max-w-none rounded-none border-none gap-0 p-0 bg-transparent overflow-hidden"
      >
        <div
          ref={fullscreenRef}
          className="carousel-viewer fixed inset-0 z-100 flex flex-col studio-scrim overflow-hidden"
          data-image-transition={Boolean(presentation.previousSrc)}
          data-details-open={detailsOpen}
        >
          <CarouselTopBar
            setControlsTarget={setControlsTarget}
            actions={
              <CarouselTopBarActionGroup
                model={{ ...model, currentImage }}
                workspaceId={activeWorkspaceId}
                canRelightNormals={canRelightNormals}
                isRelighting={isRelighting}
                onToggleRelight={() =>
                  setRelightingImageId((active) =>
                    active === currentImage.id ? null : currentImage.id,
                  )
                }
                menuRef={menuRef}
                contextTriggerRef={contextTriggerRef}
                menuOpen={menuOpen}
                menuImage={menuImage}
                menuAnchorPoint={menuTarget?.point}
                onToggleMenuButton={() => {
                  contextTriggerRef.current = null;
                  setMenuTarget(null);
                  setMenuOpen((open) => !open);
                }}
                onMenuOpenChange={(open) => {
                  setMenuOpen(open);
                  if (!open) setMenuTarget(null);
                }}
              />
            }
            activeIndex={Math.max(0, displayedIndex)}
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
            onClose={onClose}
            onToggleFullscreen={handleToggleFullscreen}
          />

          <div className="carousel-body">
            <div className="carousel-canvas-column">
              <CarouselStage
                canNavigate={allImages.length > 1}
                isRelighting={isRelighting}
                onCloseRelight={() => setRelightingImageId(null)}
                onContextMenu={(event) => openImageMenu(currentImage, event)}
                onPrev={handlePrev}
                onNext={handleNext}
                controlsTarget={controlsTarget}
                imageLayer={imageLayer}
                previousImageLayer={previousImageLayer}
                onTransitionEnd={presentation.finishTransition}
                transitionName={transitionName}
                failed={presentation.failed}
                isComparing={presentation.value.isComparing}
                onOriginalSize={handleOriginalSize}
              />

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
            >
              <CarouselDetailActions model={{ ...model, currentImage }} />
            </CarouselImageDetails>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function CarouselTopBarActionGroup({
  model,
  workspaceId,
  canRelightNormals,
  isRelighting,
  onToggleRelight,
  menuRef,
  contextTriggerRef,
  menuOpen,
  menuImage,
  menuAnchorPoint,
  onToggleMenuButton,
  onMenuOpenChange,
}: {
  model: ImageCarouselModel & { currentImage: GeneratedImageWithConfig };
  workspaceId: string;
  canRelightNormals: boolean;
  isRelighting: boolean;
  onToggleRelight: () => void;
  menuRef: React.RefObject<HTMLButtonElement | null>;
  contextTriggerRef: React.RefObject<HTMLElement | null>;
  menuOpen: boolean;
  menuImage: GeneratedImageWithConfig;
  menuAnchorPoint: { x: number; y: number } | null | undefined;
  onToggleMenuButton: () => void;
  onMenuOpenChange: (open: boolean) => void;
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
      addToast('Could not complete image action. Please try again.', 'error');
    }
  };

  return (
    <>
      <CarouselImageActions model={model} />
      {canRelightNormals ? (
        <Tooltip content="Interactive 2D relighting (camera-space normal map)" position="bottom">
          {/* Icon-only like its neighbours: a text label does not fit the square action. */}
          <Button
            variant={isRelighting ? 'default' : 'secondary'}
            size="icon"
            type="button"
            aria-label="Relight normal map"
            aria-pressed={isRelighting}
            onClick={onToggleRelight}
          >
            <Sun width={16} height={16} aria-hidden="true" />
          </Button>
        </Tooltip>
      ) : null}
      <Button
        variant="secondary"
        ref={menuRef}
        type="button"
        aria-label="More image actions"
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        onClick={onToggleMenuButton}
        className="studio-icon-action "
      >
        •••
      </Button>
      <ImageActionsMenu
        image={menuImage}
        workspaceId={workspaceId}
        open={menuOpen}
        onOpenChange={onMenuOpenChange}
        triggerRef={menuAnchorPoint !== undefined ? contextTriggerRef : menuRef}
        anchorPoint={menuAnchorPoint}
        onReference={() => model.onAddToContext(menuImage)}
        onEditImage={
          model.onEditImage && menuImage.mimeType !== 'image/svg+xml'
            ? () => model.onEditImage!(menuImage)
            : undefined
        }
        onContinueGoogle={
          model.onContinueGoogleInteraction && menuImage.googleInteractionId
            ? () => model.onContinueGoogleInteraction!(menuImage)
            : undefined
        }
        onUpscaleGoogle={
          model.onUpscaleWithGoogle && menuImage.mimeType !== 'image/svg+xml'
            ? () => model.onUpscaleWithGoogle!(menuImage)
            : undefined
        }
        onFavorite={() => model.onToggleFavorite(menuImage.id)}
        onDownload={() => void model.executeDownload(menuImage)}
        onDownloadWithoutMetadata={() => void model.executeDownload(menuImage, true)}
        onCopyPrompt={() =>
          void withMenuConfig(async (config) => {
            await navigator.clipboard.writeText(config.prompt ?? '');
            addToast('Prompt copied', 'success');
          })
        }
        onCopyImage={() => {
          void copyImageToClipboard(menuImage.sourceUrl ?? menuImage.src).then(
            () => addToast(t('image.copiedToClipboard'), 'success'),
            (error: unknown) =>
              addToast(error instanceof Error ? error.message : 'Could not copy image', 'error'),
          );
        }}
        onConvert={model.openConversion ? () => model.openConversion!([menuImage]) : undefined}
        onLoadConfig={() => void withMenuConfig(model.onLoadConfig)}
        onLoadFromImage={
          model.onLoadFromImage ? () => void model.onLoadFromImage!(menuImage.id) : undefined
        }
        onRegenerate={() =>
          void withMenuConfig((config) => {
            const issue = getCatalogRegenerateIssue(config);
            if (issue) addToast(issue, 'info');
            else model.onRegenerate(config);
          })
        }
        onDelete={() => model.onDelete(menuImage.id)}
      />
    </>
  );
}

function CarouselStage({
  canNavigate,
  isRelighting,
  onCloseRelight,
  onContextMenu,
  onPrev,
  onNext,
  controlsTarget,
  imageLayer,
  previousImageLayer,
  onTransitionEnd,
  transitionName,
  failed,
  isComparing,
  onOriginalSize,
}: {
  canNavigate: boolean;
  isRelighting: boolean;
  onCloseRelight: () => void;
  onContextMenu: (event: React.MouseEvent<HTMLElement>) => void;
  onPrev: () => void;
  onNext: () => void;
  controlsTarget: HTMLDivElement | null;
  imageLayer: NonNullable<ImageCarouselModel['imageLayer']>;
  previousImageLayer: ImageCarouselModel['previousImageLayer'];
  onTransitionEnd: () => void;
  transitionName: string | undefined;
  failed: boolean;
  isComparing: boolean;
  onOriginalSize: ImageCarouselModel['handleOriginalSize'];
}) {
  return (
    <section
      aria-label="Full image preview"
      onContextMenu={onContextMenu}
      className="flex-1 min-h-0 relative overflow-hidden flex items-center justify-center"
    >
      {canNavigate && (
        <>
          <Button
            variant="secondary"
            size="icon"
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onPrev();
            }}
            aria-label="Previous image"
            className=" absolute left-4 z-50 size-10 bg-[color:var(--wb-panel)] group cursor-pointer"
          >
            <ChevronLeft
              width={40}
              height={40}
              className="group-hover:-translate-x-1 transition-transform"
            />
          </Button>
          <Button
            variant="secondary"
            size="icon"
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onNext();
            }}
            aria-label="Next image"
            className=" absolute right-4 z-50 size-10 bg-[color:var(--wb-panel)] group cursor-pointer"
          >
            <ChevronRight
              width={40}
              height={40}
              className="group-hover:translate-x-1 transition-transform"
            />
          </Button>
        </>
      )}
      {isRelighting ? (
        <NormalMapRelightInspector src={imageLayer.originalSrc} onClose={onCloseRelight} />
      ) : (
        <CarouselImageItem
          controlsTarget={controlsTarget}
          layer={imageLayer}
          previousLayer={previousImageLayer}
          onTransitionEnd={onTransitionEnd}
          transitionName={transitionName}
          failed={failed}
          isComparing={isComparing}
          onOriginalSize={onOriginalSize}
        />
      )}
    </section>
  );
}

function CarouselImageActions({
  model,
}: {
  model: ImageCarouselModel & { currentImage: GeneratedImageWithConfig };
}) {
  const {
    currentImage,
    addToast,
    handleDownloadClick,
    openConversion,
    onToggleFavorite,
    onAddToContext,
  } = model;
  return (
    <>
      <Tooltip content="Copy image" position="bottom">
        <Button
          type="button"
          variant="secondary"
          size="icon"
          aria-label="Copy image"
          aria-pressed={false}
          onClick={(event) => {
            event.stopPropagation();
            (() => {
              void copyImageToClipboard(currentImage.sourceUrl ?? currentImage.src).then(
                () => addToast(t('image.copiedToClipboard'), 'success'),
                (error: unknown) =>
                  addToast(
                    error instanceof Error ? error.message : 'Could not copy image',
                    'error',
                  ),
              );
            })();
          }}
        >
          {<Copy width={16} height={16} />}
        </Button>
      </Tooltip>
      <Tooltip content="Download image" position="bottom">
        <Button
          type="button"
          variant="secondary"
          size="icon"
          aria-label="Download image"
          aria-pressed={false}
          onClick={(event) => {
            event.stopPropagation();
            handleDownloadClick();
          }}
        >
          {<Download width={16} height={16} />}
        </Button>
      </Tooltip>
      {openConversion && (
        <Tooltip content="Convert or compress image" position="bottom">
          <Button
            type="button"
            variant="secondary"
            size="icon"
            aria-label="Convert or compress image"
            aria-pressed={false}
            onClick={(event) => {
              event.stopPropagation();
              (() => openConversion([currentImage]))();
            }}
          >
            {<Photo width={16} height={16} />}
          </Button>
        </Tooltip>
      )}
      <Tooltip
        content={currentImage.isFavorite ? 'Remove from favorites' : 'Add to favorites'}
        position="bottom"
      >
        <Button
          type="button"
          variant={currentImage.isFavorite ? 'default' : 'secondary'}
          size="icon"
          aria-label={currentImage.isFavorite ? 'Remove from favorites' : 'Add to favorites'}
          aria-pressed={currentImage.isFavorite}
          onClick={(event) => {
            event.stopPropagation();
            (() => onToggleFavorite(currentImage.id))();
          }}
        >
          {currentImage.isFavorite ? (
            <HeartSolid width={16} height={16} />
          ) : (
            <Heart width={16} height={16} />
          )}
          {currentImage.isFavorite && (
            <span className="absolute -top-0.5 -right-0.5 size-1.5 rounded-full bg-signal" />
          )}
        </Button>
      </Tooltip>
      <Tooltip content="Use as reference" position="bottom">
        <Button
          type="button"
          variant="secondary"
          size="icon"
          aria-label="Use as reference"
          aria-pressed={false}
          onClick={(event) => {
            event.stopPropagation();
            (() => onAddToContext(currentImage))();
          }}
        >
          {<PlusCircle width={16} height={16} />}
        </Button>
      </Tooltip>
    </>
  );
}

function CarouselDetailActions({
  model,
}: {
  model: ImageCarouselModel & { currentImage: GeneratedImageWithConfig };
}) {
  const {
    hasReference,
    isComparing,
    setCarouselState,
    onLoadConfig,
    currentImage,
    onRegenerate,
    describeVariation,
    onEditImage,
    onContinueGoogleInteraction,
    onDelete,
  } = model;
  const isSvg = currentImage.mimeType === 'image/svg+xml';
  return (
    <div className="carousel-detail-actions">
      <Tooltip
        content={
          describeVariation
            ? `Generate ${describeVariation(currentImage.config)}`
            : 'Generate variation'
        }
        position="top"
      >
        <Button
          type="button"
          variant="default"
          className="w-full justify-center"
          aria-label={
            describeVariation
              ? `Generate ${describeVariation(currentImage.config)}`
              : 'Generate variation'
          }
          onClick={(event) => {
            event.stopPropagation();
            (() => onRegenerate(currentImage.config))();
          }}
        >
          <RefreshCw width={15} height={15} />
          <span>Generate variation</span>
        </Button>
      </Tooltip>

      {onContinueGoogleInteraction && currentImage.googleInteractionId && (
        <Button
          type="button"
          variant="secondary"
          className="w-full justify-center text-xs"
          onClick={(event) => {
            event.stopPropagation();
            onContinueGoogleInteraction(currentImage);
          }}
        >
          <Sparks width={14} height={14} />
          <span>{t('imageMenu.continueGoogle')}</span>
        </Button>
      )}

      <div className="carousel-detail-secondary-actions">
        <Tooltip content="Reuse settings · keep current references" position="top">
          <Button
            type="button"
            variant="secondary"
            className="flex-1 justify-center text-xs"
            aria-label="Reuse settings · keep current references"
            onClick={(event) => {
              event.stopPropagation();
              (() => onLoadConfig(currentImage.config))();
            }}
          >
            <ClockRotateRight width={14} height={14} />
            <span>Reuse settings</span>
          </Button>
        </Tooltip>
        {onEditImage && !isSvg && (
          <Tooltip content={t('imageMenu.editMask')} position="top">
            <Button
              type="button"
              variant="secondary"
              size="icon"
              aria-label={t('imageMenu.editMask')}
              onClick={(event) => {
                event.stopPropagation();
                onEditImage(currentImage);
              }}
            >
              <Brush width={15} height={15} />
            </Button>
          </Tooltip>
        )}
        {currentImage.config.attachments.length > 0 && (
          <Tooltip content="Reuse settings and original references" position="top">
            <Button
              type="button"
              variant="secondary"
              size="icon"
              aria-label="Reuse settings and original references"
              onClick={(event) => {
                event.stopPropagation();
                (() => onLoadConfig(currentImage.config, { restoreOriginalReferences: true }))();
              }}
            >
              <MediaImagePlus width={15} height={15} />
            </Button>
          </Tooltip>
        )}
        {hasReference && (
          <Button
            variant="secondary"
            size="icon"
            type="button"
            aria-label="Compare with original"
            aria-pressed={isComparing}
            onKeyDown={(event) => {
              if (event.key === ' ' || event.key === 'Enter') {
                event.preventDefault();
                setCarouselState((prev) => ({ ...prev, isComparing: true }));
              }
            }}
            onKeyUp={(event) => {
              if (event.key === ' ' || event.key === 'Enter')
                setCarouselState((prev) => ({ ...prev, isComparing: false }));
            }}
            onBlur={() => setCarouselState((prev) => ({ ...prev, isComparing: false }))}
            onPointerDown={() => setCarouselState((prev) => ({ ...prev, isComparing: true }))}
            onPointerUp={() => setCarouselState((prev) => ({ ...prev, isComparing: false }))}
            onPointerLeave={() => setCarouselState((prev) => ({ ...prev, isComparing: false }))}
            data-tooltip="Hold to Compare with Original"
            className={`studio-icon-action ${isComparing ? 'is-active' : ''}`}
          >
            <SplitSquareHorizontal width={15} height={15} />
          </Button>
        )}
        <Tooltip content="Move to trash" position="top">
          <Button
            type="button"
            variant="secondary"
            size="icon"
            className="text-destructive hover:text-destructive"
            aria-label="Move to trash"
            onClick={(event) => {
              event.stopPropagation();
              (() => onDelete(currentImage.id))();
            }}
          >
            <Trash2 width={15} height={15} />
          </Button>
        </Tooltip>
      </div>
    </div>
  );
}
