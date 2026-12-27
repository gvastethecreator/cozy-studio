import { ProviderBadge } from './ProviderBadge';
import { imageProvider } from '../lib/providerBrand';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import Tooltip from '@/components/StudioTooltip';
import React, {
  useCallback,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { formatNumber, t } from '../lib/i18n';
import { useToastUi } from '../contexts/GlobalContext';
import { useWorkspaceState } from '../contexts/WorkspaceContext';
import { useImageConversion } from '../contexts/ImageConversionContext';
import {
  IconChevronLeft as ChevronLeft,
  IconChevronRight as ChevronRight,
  IconX as X,
  IconDownload as Download,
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
  IconCopy as Copy,
  IconDots as Dots,
  IconKeyboard as Keyboard,
  IconPencil as Brush,
  IconPhoto as Photo,
  IconPhotoOff as PhotoOff,
  IconSparkles as Sparks,
  IconSun as Sun,
  IconCube as Cube,
  IconViewfinder as ResetView,
} from '@tabler/icons-react';
import type { GeneratedImageWithConfig, ImageGenerationConfig } from '../types';
import { ImageActionsMenu } from './ImageActionsMenu';
import { CarouselImageDetails } from './CarouselImageDetails';
import { formatRelativeDeletedLabel } from './ImageGrid';
import { NormalMapRelightInspector } from './NormalMapRelightInspector';
import { ModelViewer } from './model/ModelViewer';
import { Toggle, ToggleGroup } from '@/components/ui/toggle';
import { ViewerPicture } from './ViewerPicture';
import { copyImageToClipboard, downloadImage, generateSmartFilename } from '../utils/fileUtils';
import { buildCarouselThumbnailWindow } from '../lib/imageCarouselThumbnails';
import { libraryCardTitle, storedWorkflowTitle } from '../lib/libraryCardTitle';
import { canUseRecipe } from '../lib/recipeIdentity';
import { useCodeExtensions } from '../lib/codeExtensionState';
import { resolveStudioCarouselDisplaySrc } from '../lib/studioCarouselImage';
import { isPictureLifted } from '../lib/viewerFlight';
import { keepPicturesReady, preferPicture, resolveViewerThumbnail } from '../lib/viewerPictures';
import type { UseCatalogResult } from '../hooks/useCatalogPage';
import { useLatestRef } from '../hooks/useLatestRef';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { useHorizontalDragScroll } from '../hooks/useHorizontalDragScroll';
import { writeCatalogImageDrag } from '../lib/catalogImageDrag';
import { useIdleControls } from '../hooks/useIdleControls';
import { useViewerPresentation } from '../hooks/useViewerPresentation';
import { isPromptPending } from '../hooks/usePromptImage';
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

export type ViewerImageList = Pick<
  UseCatalogResult,
  'total' | 'hasMore' | 'isLoading' | 'error' | 'loadMore' | 'refresh' | 'scopeKey'
>;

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
    options?: { imageId?: string; restoreOriginalReferences?: boolean },
  ) => void;
  onLoadFromImage?: (id: string) => void | Promise<unknown>;
  onToggleFavorite: (id: string) => void;
  onActiveImageChange: (id: string) => void;
  /** The list behind `allImages`: how long it really is, and how to load the rest of it. */
  list?: ViewerImageList;
}

/** How long the strip and the panel wait for the sharp picture when the viewer opens. */
const PICTURE_FIRST_MS = 300;

/** The pause after a step that counts as the end of a run. */
const REPORT_STEP_MS = 250;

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
  hasReference,
  onOpenChange,
}: {
  open: boolean;
  hasReference: boolean;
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
            {SHORTCUTS.filter(
              ([, label]) => hasReference || label !== 'viewer.shortcut.compare',
            ).map(([keys, label]) => (
              <div key={label}>
                <dt>
                  {keys.split(' ').map((key) => (
                    <kbd key={key}>{key === 'Space' ? t('viewer.shortcut.space') : key}</kbd>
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

const ViewerHeader = React.memo(function ViewerHeader({
  image,
  hasReference,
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
  hasReference: boolean;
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
          {t('viewer.position', {
            index: formatNumber(position + 1),
            total: formatNumber(total),
          })}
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
        <ProviderBadge {...imageProvider(image)} iconOnly />
        {image.deletedAt ? <Badge tone="danger">{t('viewer.inTrash')}</Badge> : null}
        <h2 data-tooltip={image.config.prompt || undefined}>{libraryCardTitle(image)}</h2>
      </div>
      <div className="viewer-header-actions">
        <Button
          variant="ghost"
          size="sm"
          type="button"
          onClick={onToggleDetails}
          aria-label={detailsOpen ? t('viewer.hideDetails') : t('viewer.showDetails')}
          data-tooltip={detailsOpen ? t('viewer.hideDetails') : t('viewer.showDetails')}
          aria-expanded={detailsOpen}
          aria-controls="carousel-image-details"
          className="viewer-details-toggle"
        >
          <SidebarRight width={16} height={16} aria-hidden="true" />
          <span className="viewer-hide-narrow">{t('viewer.detailsShort')}</span>
        </Button>
        <ViewerShortcuts
          open={shortcutsOpen}
          hasReference={hasReference}
          onOpenChange={onShortcutsOpenChange}
        />
        {document.fullscreenEnabled && (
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
        )}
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
});

/** One thumbnail. Its box comes from the saved dimensions, so loading never moves the strip. */
const FilmstripThumbnail = React.memo(function FilmstripThumbnail({
  image,
  index,
  total,
  active,
  onJumpTo,
  onImageMenu,
}: {
  image: GeneratedImageWithConfig;
  index: number;
  total: number;
  active: boolean;
  onJumpTo: (index: number) => void;
  onImageMenu: (image: GeneratedImageWithConfig, event: React.MouseEvent<HTMLElement>) => void;
}) {
  const [broken, setBroken] = useState(false);
  return (
    <div
      className="viewer-thumbnail-slot"
      style={
        {
          '--thumbnail-ratio': image.width && image.height ? image.width / image.height : 1,
        } as React.CSSProperties
      }
      onContextMenu={(event) => onImageMenu(image, event)}
    >
      <Button
        variant="ghost"
        type="button"
        data-carousel-index={index}
        draggable
        onDragStart={(event) => writeCatalogImageDrag(event, image.id)}
        aria-label={t('viewer.openImage', {
          index: formatNumber(index + 1),
          total: formatNumber(total),
        })}
        aria-pressed={active}
        // One stop for the strip in the Tab order: arrows move the image, Tab moves on.
        tabIndex={active ? 0 : -1}
        onClick={() => onJumpTo(index)}
        className="viewer-thumbnail"
      >
        {broken ? (
          <PhotoOff width={18} height={18} aria-hidden="true" />
        ) : (
          <img
            src={resolveViewerThumbnail(image) ?? image.src}
            draggable={false}
            alt=""
            decoding="async"
            onError={() => setBroken(true)}
          />
        )}
        {image.isFavorite && (
          <span className="viewer-thumbnail-favorite" aria-hidden="true">
            <HeartSolid width={10} height={10} />
          </span>
        )}
      </Button>
    </div>
  );
});

const CarouselFilmstrip = React.memo(function CarouselFilmstrip({
  images,
  activeIndex,
  total,
  onJumpTo,
  onImageMenu,
}: {
  images: GeneratedImageWithConfig[];
  activeIndex: number;
  total: number;
  onJumpTo: (index: number) => void;
  onImageMenu: (image: GeneratedImageWithConfig, event: React.MouseEvent<HTMLElement>) => void;
}) {
  const stripRef = useRef<HTMLDivElement>(null);
  const thumbnailDrag = useHorizontalDragScroll(stripRef);
  const thumbnails = useMemo(
    () => buildCarouselThumbnailWindow(images, activeIndex),
    [activeIndex, images],
  );
  // The strip appears centred on its image and glides from there.
  const placed = useRef(false);
  useLayoutEffect(() => {
    const strip = stripRef.current;
    const scrollActive = (behavior: ScrollBehavior) =>
      strip?.querySelector(`[data-carousel-index="${activeIndex}"]`)?.scrollIntoView({
        behavior,
        block: 'nearest',
        inline: 'center',
      });
    scrollActive(placed.current && !prefersReducedMotion() ? 'smooth' : 'instant');
    placed.current = true;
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
  return (
    <div
      ref={stripRef}
      aria-label={t('viewer.thumbnails')}
      role="toolbar"
      className="viewer-filmstrip"
      // A hint here would only cover the pictures.
      data-tooltip-off=""
      {...thumbnailDrag}
    >
      {thumbnails.map(({ item, index }) => (
        <FilmstripThumbnail
          key={item.id}
          image={item}
          index={index}
          total={total}
          active={index === activeIndex}
          onJumpTo={onJumpTo}
          onImageMenu={onImageMenu}
        />
      ))}
    </div>
  );
});

/** Functions that keep one identity and always run their newest version. */
function useStableActions<T extends Record<string, ((...args: never[]) => unknown) | undefined>>(
  actions: T,
): T {
  const latest = useLatestRef(actions);
  const present = Object.keys(actions)
    .filter((name) => actions[name])
    .join();
  return useMemo(
    () =>
      Object.fromEntries(
        present
          .split(',')
          .map((name) => [name, (...args: never[]) => latest.current[name]?.(...args)]),
      ) as T,
    [latest, present],
  );
}

const ImageCarousel: React.FC<ImageCarouselProps> = (props) => {
  const model = useImageCarousel(props);
  return <ImageCarouselView model={model} />;
};

export default React.memo(ImageCarousel);

function useImageCarousel(props: ImageCarouselProps) {
  const {
    activeImage,
    allImages,
    list,
    onClose: onClosed,
    onActiveImageChange,
    planVariation,
  } = props;
  const [dialogOpen, setDialogOpen] = useState(true);
  const { addToast } = useToastUi();
  const openConversion = useImageConversion();
  // A step shows here at once. The rest of Studio learns about it when the user stops, so the
  // page behind the viewer does no work between two pictures.
  const requestedId = activeImage?.id ?? null;
  const [activeId, setActiveId] = useState(requestedId);
  const reportedId = useRef(requestedId);
  const reportTimer = useRef<number | null>(null);
  const unreportedId = useRef<string | null>(null);
  const reportStep = useCallback(() => {
    const id = unreportedId.current;
    if (reportTimer.current) clearTimeout(reportTimer.current);
    if (!id) return;
    unreportedId.current = null;
    reportedId.current = id;
    React.startTransition(() => onActiveImageChange(id));
  }, [onActiveImageChange]);
  const onClose = useCallback(() => {
    reportStep();
    setDialogOpen(false);
  }, [reportStep]);
  useLayoutEffect(() => {
    if (requestedId === reportedId.current) return;
    reportedId.current = requestedId;
    setActiveId(requestedId);
  }, [requestedId]);
  const activeIndex = useMemo(
    () =>
      Math.max(
        0,
        allImages.findIndex((image) => image.id === activeId),
      ),
    [activeId, allImages],
  );

  useEffect(() => {
    if (list?.hasMore && !list.isLoading && !list.error && activeIndex >= allImages.length - 12)
      void list.loadMore();
  }, [list, activeIndex, allImages.length]);

  const lastSetIndexRef = useRef(activeIndex);
  const directionRef = useRef(1);

  useLayoutEffect(() => {
    if (!allImages.some((image) => image.id === activeId)) return;
    lastSetIndexRef.current = activeIndex;
  }, [activeId, activeIndex, allImages]);

  const [carouselState, setCarouselState] = useState({
    isFullscreen: false,
    copiedPrompt: false,
    isComparing: false,
    detailsOpen: true,
    shortcutsOpen: false,
  });
  const { isFullscreen, copiedPrompt, isComparing, detailsOpen, shortcutsOpen } = carouselState;
  const timeoutRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
      }
      if (reportTimer.current) clearTimeout(reportTimer.current);
      keepPicturesReady([]);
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

  const selectImage = useCallback(
    (id: string) => {
      setActiveId(id);
      unreportedId.current = id;
      if (reportTimer.current) clearTimeout(reportTimer.current);
      reportTimer.current = window.setTimeout(reportStep, REPORT_STEP_MS);
    },
    [reportStep],
  );

  useEffect(() => {
    if (allImages.length === 0) {
      if (!list?.isLoading && !list?.error) onClose();
      return;
    }
    if (!activeId || allImages.some((image) => image.id === activeId)) return;
    const clampedIndex = Math.min(lastSetIndexRef.current, allImages.length - 1);
    lastSetIndexRef.current = clampedIndex;
    selectImage(allImages[clampedIndex].id);
  }, [activeId, allImages, selectImage, onClose, list?.isLoading, list?.error]);

  const handleJumpTo = useCallback(
    (index: number) => {
      if (index === lastSetIndexRef.current || index < 0 || index >= allImages.length) return;
      setCarouselState((prev) =>
        prev.copiedPrompt || prev.isComparing
          ? { ...prev, copiedPrompt: false, isComparing: false }
          : prev,
      );
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
      lastSetIndexRef.current = index;
      preferPicture(
        resolveStudioCarouselDisplaySrc({ image: allImages[index], isComparing: false }),
      );
      selectImage(allImages[index].id);
    },
    [allImages, selectImage],
  );

  const step = useCallback(
    (direction: 1 | -1) => {
      const index = lastSetIndexRef.current + direction;
      // More images follow the loaded ones, so the ends do not join until the list is complete.
      if (allImages.length === 0 || (list?.hasMore && !allImages[index])) return;
      directionRef.current = direction;
      handleJumpTo((index + allImages.length) % allImages.length);
    },
    [allImages, handleJumpTo, list?.hasMore],
  );
  const handleNext = useCallback(() => step(1), [step]);
  const handlePrev = useCallback(() => step(-1), [step]);

  const presentation = useViewerPresentation(allImages[activeIndex] ?? activeImage, list?.scopeKey);
  // The image that left the list stays on screen while the viewer closes.
  const lastImageRef = useRef(presentation.image);
  const currentImage = presentation.image ?? lastImageRef.current;
  useLayoutEffect(() => {
    lastImageRef.current = currentImage;
  }, [currentImage]);
  // Saved sources may carry only a local path. Compare needs an image the browser can show.
  const referenceSrc = currentImage?.config.attachments?.[0]?.dataUrl || null;

  const handleNextRef = useLatestRef(handleNext);
  const handlePrevRef = useLatestRef(handlePrev);
  const hasReferenceRef = useLatestRef(Boolean(referenceSrc));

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
      if (
        e.code === 'Space' &&
        !e.repeat &&
        hasReferenceRef.current &&
        !target?.closest('button, summary, a')
      )
        setCarouselState((prev) => ({ ...prev, isComparing: true }));
    };
    const stopComparing = () =>
      setCarouselState((prev) => (prev.isComparing ? { ...prev, isComparing: false } : prev));
    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') stopComparing();
    };
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    // A key released in another window sends nothing here.
    window.addEventListener('blur', stopComparing);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', stopComparing);
    };
  }, [handleNextRef, handlePrevRef, hasReferenceRef, containerRef]);

  // Once the picture is sharp its neighbours get ready, first the one in the direction of travel.
  const allImagesRef = useLatestRef(allImages);
  const handleSettled = useCallback(
    (imageId: string) => {
      const images = allImagesRef.current;
      const index = images.findIndex((image) => image.id === imageId);
      if (index < 0) return;
      keepPicturesReady(
        [0, directionRef.current, -directionRef.current].map((offset) =>
          resolveStudioCarouselDisplaySrc({
            image: images[(index + offset + images.length) % images.length],
            isComparing: false,
          }),
        ),
      );
    },
    [allImagesRef],
  );
  const [originalSize, setOriginalSize] = useState<{
    src: string;
    width: number;
    height: number;
  } | null>(null);
  const handleOriginalSize = useCallback(
    (src: string, width: number, height: number) =>
      setOriginalSize((current) => (current?.src === src ? current : { src, width, height })),
    [],
  );
  const displayedIndex = currentImage
    ? allImages.findIndex((image) => image.id === currentImage.id)
    : activeIndex;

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

  const actions = useStableActions({
    delete: props.onDelete,
    restore: props.onRestore,
    purge: props.onPurge,
    regenerate: props.onRegenerate,
    openSettings: props.onOpenSettings,
    addToContext: props.onAddToContext,
    editImage: props.onEditImage,
    continueGoogle: props.onContinueGoogleInteraction,
    upscaleGoogle: props.onUpscaleWithGoogle,
    loadConfig: props.onLoadConfig,
    loadFromImage: props.onLoadFromImage,
    toggleFavorite: props.onToggleFavorite,
    download: executeDownload,
    copyImage,
    convert: openConversion
      ? (image: GeneratedImageWithConfig) => openConversion([image])
      : undefined,
    copyPrompt: handleCopyPrompt,
    compare: (comparing: boolean) =>
      setCarouselState((prev) =>
        prev.isComparing === comparing ? prev : { ...prev, isComparing: comparing },
      ),
    toggleDetails: () => setCarouselState((prev) => ({ ...prev, detailsOpen: !prev.detailsOpen })),
    setShortcutsOpen: (open: boolean) =>
      setCarouselState((prev) => ({ ...prev, shortcutsOpen: open })),
    retryList: () => void list?.refresh().catch(() => undefined),
    toggleFullscreen: async () => {
      try {
        if (!document.fullscreenElement) await fullscreenRef.current?.requestFullscreen();
        else await document.exitFullscreen();
      } catch {
        addToast(t('viewer.fullscreenFailed'), 'error');
      }
    },
  });

  return {
    actions,
    currentImage,
    pending: presentation.pending,
    dialogOpen,
    onClosed,
    requestDialogClose,
    containerRef,
    fullscreenRef,
    originalSize,
    handleOriginalSize,
    handleSettled,
    detailsOpen,
    shortcutsOpen,
    activeIndex,
    displayedIndex,
    list,
    allImages,
    isFullscreen,
    onClose,
    handlePrev,
    handleNext,
    isComparing,
    referenceSrc,
    handleJumpTo,
    planVariation,
    copiedPrompt,
  };
}
type ImageCarouselModel = ReturnType<typeof useImageCarousel>;
type ViewerActions = ImageCarouselModel['actions'];
type CarouselMenuTarget = {
  image: GeneratedImageWithConfig;
  point: { x: number; y: number } | null;
};

function ImageCarouselView({ model }: { model: ImageCarouselModel }) {
  const { activeWorkspaceId } = useWorkspaceState();
  const {
    actions,
    currentImage,
    dialogOpen,
    onClosed,
    requestDialogClose,
    containerRef,
    fullscreenRef,
    originalSize,
    detailsOpen,
    activeIndex,
    displayedIndex,
    list,
    allImages,
    referenceSrc,
  } = model;
  const [controlsTarget, setControlsTarget] = useState<HTMLDivElement | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  useIdleControls(fullscreenRef, dialogOpen);
  const [modelViewImageId, setModelViewImageId] = useState<string | null>(null);
  const [resetModelView, setResetModelView] = useState<(() => void) | null>(null);
  const onResetViewChange = useCallback((reset: (() => void) | null) => {
    setResetModelView(() => reset);
  }, []);
  const [relightingImageId, setRelightingImageId] = useState<string | null>(null);
  const menuRef = useRef<HTMLButtonElement>(null);
  const contextTriggerRef = useRef<HTMLElement>(null);
  const [menuTarget, setMenuTarget] = useState<CarouselMenuTarget | null>(null);
  const [narrow, setNarrow] = useState(false);
  useLayoutEffect(() => {
    if (!menuOpen || menuTarget) return;
    // More is portalled outside the viewer. Follow its container rule, including live resizes.
    const shortcutButton = fullscreenRef.current?.querySelector(
      '.viewer-shortcuts .viewer-hide-narrow',
    );
    if (!shortcutButton) return;
    const sync = () => setNarrow(getComputedStyle(shortcutButton).display === 'none');
    sync();
    const observer = new ResizeObserver(sync);
    observer.observe(shortcutButton);
    return () => observer.disconnect();
  }, [menuOpen, menuTarget, fullscreenRef, currentImage?.id]);
  const openImageMenu = useCallback(
    (image: GeneratedImageWithConfig, event: React.MouseEvent<HTMLElement>) => {
      event.preventDefault();
      event.stopPropagation();
      contextTriggerRef.current =
        event.currentTarget.querySelector('button') ?? event.currentTarget;
      setMenuTarget({
        image,
        point: event.clientX || event.clientY ? { x: event.clientX, y: event.clientY } : null,
      });
      setMenuOpen(true);
    },
    [],
  );
  const openPanelMenu = useCallback(() => {
    contextTriggerRef.current = null;
    setMenuTarget(null);
    setMenuOpen((open) => !open);
  }, []);
  // The picture opens first. The strip and the panel fill in when it is sharp, or soon after.
  const [pictureFirst, setPictureFirst] = useState(isPictureLifted);
  useEffect(() => {
    if (!pictureFirst) return;
    const timer = window.setTimeout(() => setPictureFirst(false), PICTURE_FIRST_MS);
    return () => window.clearTimeout(timer);
  }, [pictureFirst]);
  const { handleSettled } = model;
  const onSettled = useCallback(
    (imageId: string) => {
      handleSettled(imageId);
      // After the frame that paints the sharp picture.
      requestAnimationFrame(() => window.setTimeout(() => setPictureFirst(false)));
    },
    [handleSettled],
  );
  const complete = useDeferredValue(!pictureFirst, false);
  const originalSrc =
    currentImage && resolveStudioCarouselDisplaySrc({ image: currentImage, isComparing: false });
  const detailsImage = useMemo(
    () =>
      currentImage &&
      originalSize?.src === originalSrc &&
      (currentImage.width !== originalSize?.width || currentImage.height !== originalSize?.height)
        ? { ...currentImage, width: originalSize?.width, height: originalSize?.height }
        : currentImage,
    [currentImage, originalSize, originalSrc],
  );
  if (!currentImage || !detailsImage || !originalSrc) return null;

  const isModelView = Boolean(
    dialogOpen && currentImage.hasModel && modelViewImageId === currentImage.id,
  );
  const canRelightNormals = !isModelView && currentImage.mimeType !== 'image/svg+xml';
  const isRelighting = canRelightNormals && relightingImageId === currentImage.id;
  const menuImage =
    allImages.find((image) => image.id === menuTarget?.image.id) ??
    menuTarget?.image ??
    currentImage;
  const total = Math.max(list?.total ?? 0, allImages.length);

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
        aria-busy={model.pending}
        // Open on the image, so no toolbar tooltip greets the user and the arrows move at once.
        initialFocus="[data-viewer-canvas]"
        // The picture carries the motion, from its card and back; the panel itself never moves.
        motion={false}
        className="inset-0 m-0 h-dvh w-screen max-h-none max-w-none sm:max-w-none rounded-none border-none gap-0 p-0 bg-transparent shadow-none overflow-hidden data-ending-style:opacity-100! data-ending-style:scale-100!"
      >
        <div
          ref={fullscreenRef}
          className="carousel-viewer"
          data-details-open={detailsOpen}
          data-closing={!dialogOpen || undefined}
        >
          <ViewerHeader
            hasReference={Boolean(referenceSrc)}
            image={currentImage}
            position={Math.max(0, displayedIndex)}
            total={total}
            loading={Boolean(list?.isLoading && activeIndex >= allImages.length - 1)}
            error={Boolean(list?.error)}
            onRetry={actions.retryList}
            isFullscreen={model.isFullscreen}
            detailsOpen={detailsOpen}
            onToggleDetails={actions.toggleDetails}
            shortcutsOpen={model.shortcutsOpen}
            onShortcutsOpenChange={actions.setShortcutsOpen}
            onClose={model.onClose}
            onToggleFullscreen={actions.toggleFullscreen}
          />

          <div className="viewer-body">
            <div className="viewer-stage-column">
              <section
                aria-label={t('viewer.preview')}
                onContextMenu={(event) => openImageMenu(currentImage, event)}
                className="viewer-stage"
              >
                {allImages.length > 1 && (
                  <ViewerSteps onPrevious={model.handlePrev} onNext={model.handleNext} />
                )}
                {isModelView ? (
                  <ModelViewer
                    imageId={currentImage.id}
                    model={currentImage.model}
                    preview={originalSrc}
                    onResetViewChange={onResetViewChange}
                  />
                ) : isRelighting ? (
                  <NormalMapRelightInspector
                    src={originalSrc}
                    onClose={() => setRelightingImageId(null)}
                  />
                ) : (
                  <ViewerPicture
                    controlsTarget={controlsTarget}
                    image={currentImage}
                    comparing={model.isComparing ? referenceSrc : null}
                    closing={!dialogOpen}
                    onOriginalSize={model.handleOriginalSize}
                    onSettled={onSettled}
                  />
                )}
                <div
                  className="viewer-view-tools"
                  role="toolbar"
                  aria-label={t('viewer.toolbar')}
                  data-relighting={isRelighting || undefined}
                >
                  <ViewModeButtons
                    actions={actions}
                    hasModel={Boolean(currentImage.hasModel)}
                    isModelView={isModelView}
                    resetModelView={resetModelView}
                    onModelViewChange={(active) => {
                      setRelightingImageId(null);
                      setModelViewImageId(active ? currentImage.id : null);
                    }}
                    hasReference={Boolean(referenceSrc) && !isRelighting && !isModelView}
                    isComparing={model.isComparing}
                    canRelightNormals={canRelightNormals}
                    isRelighting={isRelighting}
                    onToggleRelight={() =>
                      setRelightingImageId((active) =>
                        active === currentImage.id ? null : currentImage.id,
                      )
                    }
                  />
                  {/* The picture puts its zoom controls here, always after the buttons above. */}
                  <div ref={setControlsTarget} className="contents" />
                </div>
              </section>

              {complete ? (
                <CarouselFilmstrip
                  images={allImages}
                  activeIndex={activeIndex}
                  total={total}
                  onJumpTo={model.handleJumpTo}
                  onImageMenu={openImageMenu}
                />
              ) : (
                <div className="viewer-filmstrip" aria-hidden="true" />
              )}
            </div>
            {complete ? (
              <ViewerInspector
                actions={actions}
                image={detailsImage}
                workspaceId={activeWorkspaceId}
                hidden={!detailsOpen}
                copiedPrompt={model.copiedPrompt}
                planVariation={model.planVariation}
                menuRef={menuRef}
                menuOpen={menuOpen}
                onOpenMenu={openPanelMenu}
              />
            ) : detailsOpen ? (
              <aside className="viewer-inspector" aria-hidden="true" />
            ) : null}
          </div>
          {complete ? (
            <CarouselImageMenu
              actions={actions}
              workspaceId={activeWorkspaceId}
              menuImage={menuImage}
              // The More button lists only what the panel does not already show.
              fromPanel={menuTarget === null}
              fullscreen={
                !menuTarget && narrow && document.fullscreenEnabled
                  ? { active: model.isFullscreen, toggle: actions.toggleFullscreen }
                  : undefined
              }
              onRelight={
                !menuTarget && narrow && canRelightNormals && !isRelighting
                  ? () => {
                      setRelightingImageId(currentImage.id);
                      actions.toggleDetails();
                    }
                  : undefined
              }
              open={menuOpen}
              onOpenChange={(open) => {
                setMenuOpen(open);
                if (!open) setMenuTarget(null);
              }}
              triggerRef={menuTarget ? contextTriggerRef : menuRef}
              anchorPoint={menuTarget?.point}
            />
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}

const ViewerSteps = React.memo(function ViewerSteps({
  onPrevious,
  onNext,
}: {
  onPrevious: () => void;
  onNext: () => void;
}) {
  return (
    <>
      <Button
        variant="secondary"
        size="icon"
        type="button"
        onClick={onPrevious}
        aria-label={t('viewer.previous')}
        className="viewer-nav is-prev"
      >
        <ChevronLeft width={22} height={22} />
      </Button>
      <Button
        variant="secondary"
        size="icon"
        type="button"
        onClick={onNext}
        aria-label={t('viewer.next')}
        className="viewer-nav is-next"
      >
        <ChevronRight width={22} height={22} />
      </Button>
    </>
  );
});

/** The panel beside the image. It renders again only when its image or its state changes. */
const ViewerInspector = React.memo(function ViewerInspector({
  actions,
  image,
  workspaceId,
  hidden,
  copiedPrompt,
  planVariation,
  menuRef,
  menuOpen,
  onOpenMenu,
}: {
  actions: ViewerActions;
  image: GeneratedImageWithConfig;
  workspaceId: string;
  hidden: boolean;
  copiedPrompt: boolean;
  planVariation: ImageCarouselProps['planVariation'];
  menuRef: React.RefObject<HTMLButtonElement | null>;
  menuOpen: boolean;
  onOpenMenu: () => void;
}) {
  const trashed = Boolean(image.deletedAt);
  return (
    <CarouselImageDetails
      onCopyPrompt={actions.copyPrompt}
      copiedPrompt={copiedPrompt}
      workspaceId={workspaceId}
      hidden={hidden}
      image={image}
      readOnly={trashed}
      banner={trashed ? <TrashBanner key={image.id} image={image} actions={actions} /> : null}
      favorite={trashed ? null : <FavoriteButton image={image} actions={actions} />}
      promptActions={trashed ? null : <PromptActions image={image} actions={actions} />}
      exportActions={<ExportActions image={image} actions={actions} />}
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
              onClick={() => actions.delete(image.id)}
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
            onClick={onOpenMenu}
          >
            <Dots width={16} height={16} aria-hidden="true" />
            {t('viewer.more')}
          </Button>
        </footer>
      }
    >
      {trashed ? null : (
        <KeepCreating image={image} actions={actions} planVariation={planVariation} />
      )}
    </CarouselImageDetails>
  );
});

function ViewModeButtons({
  hasModel,
  isModelView,
  onModelViewChange,
  resetModelView,
  actions,
  hasReference,
  isComparing,
  canRelightNormals,
  isRelighting,
  onToggleRelight,
}: {
  actions: ViewerActions;
  hasModel: boolean;
  isModelView: boolean;
  onModelViewChange: (active: boolean) => void;
  resetModelView: (() => void) | null;
  hasReference: boolean;
  isComparing: boolean;
  canRelightNormals: boolean;
  isRelighting: boolean;
  onToggleRelight: () => void;
}) {
  const { compare } = actions;
  if (!hasModel && !hasReference && !canRelightNormals) return null;
  return (
    <div
      className="viewer-mode-controls"
      onPointerDown={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
    >
      {hasModel && (
        <ToggleGroup
          className="viewer-model-switch"
          aria-label={t('model.view')}
          size="sm"
          required
          value={[isModelView ? 'model' : 'picture']}
          onValueChange={(next: string[]) => onModelViewChange(next[0] === 'model')}
        >
          <Toggle value="picture">{t('model.picture')}</Toggle>
          <Toggle value="model">
            <Cube aria-hidden="true" />
            {t('model.view3d')}
          </Toggle>
        </ToggleGroup>
      )}
      {isModelView && resetModelView && (
        <Tooltip content={t('model.reset')} position="top">
          <Button
            type="button"
            size="icon"
            variant="ghost"
            aria-label={t('model.reset')}
            onClick={resetModelView}
          >
            <ResetView width={16} height={16} aria-hidden="true" />
          </Button>
        </Tooltip>
      )}
      {hasReference && (
        <Tooltip content={t('viewer.compareHint')} position="top">
          <Button
            variant="ghost"
            size="icon"
            type="button"
            className="viewer-compare"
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
            onContextMenu={(event) => {
              event.preventDefault();
              event.stopPropagation();
            }}
            onPointerDown={(event) => {
              if (!event.isPrimary || event.button !== 0) return;
              event.currentTarget.setPointerCapture(event.pointerId);
              compare(true);
            }}
            onPointerUp={(event) => {
              if (event.isPrimary) compare(false);
            }}
            onPointerCancel={() => compare(false)}
            onLostPointerCapture={() => compare(false)}
          >
            <SplitSquareHorizontal width={16} height={16} />
          </Button>
        </Tooltip>
      )}
      {canRelightNormals ? (
        <Tooltip content={t('viewer.relightHint')} position="top" className="viewer-hide-narrow">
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

interface ViewerSectionProps {
  image: GeneratedImageWithConfig;
  actions: ViewerActions;
}

function FavoriteButton({ image, actions }: ViewerSectionProps) {
  const favorite = Boolean(image.isFavorite);
  return (
    <Button
      variant="ghost"
      size="sm"
      type="button"
      aria-pressed={favorite}
      aria-label={favorite ? t('viewer.removeFavorite') : t('viewer.addFavorite')}
      className="viewer-favorite"
      data-active={favorite || undefined}
      onClick={() => actions.toggleFavorite(image.id)}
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

function PromptActions({ image, actions }: ViewerSectionProps) {
  return (
    <div className="viewer-prompt-actions">
      <Button
        type="button"
        variant="secondary"
        className="viewer-wide"
        disabled={isPromptPending(image)}
        onClick={() => actions.loadConfig(image.config, { imageId: image.id })}
      >
        <ClockRotateRight width={16} height={16} aria-hidden="true" />
        {t('viewer.reusePrompt')}
      </Button>
      {image.config.attachments.length > 0 && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="viewer-wide"
          onClick={() =>
            actions.loadConfig(image.config, { imageId: image.id, restoreOriginalReferences: true })
          }
        >
          <MediaImagePlus width={15} height={15} aria-hidden="true" />
          {t('viewer.reuseWithReferences')}
        </Button>
      )}
    </div>
  );
}

function KeepCreating({
  image,
  actions,
  planVariation,
}: ViewerSectionProps & { planVariation: ImageCarouselProps['planVariation'] }) {
  const isSvg = image.mimeType === 'image/svg+xml';
  useCodeExtensions();
  const { recipeId } = image.config;
  const unavailable = recipeId && !canUseRecipe(recipeId);
  const plan = unavailable ? null : planVariation?.(image.config);
  const blocked = unavailable
    ? {
        field: 'workflow',
        message: t('extensions.view.workflowMissing', {
          name: storedWorkflowTitle(recipeId) ?? recipeId,
        }),
      }
    : plan?.blocked;
  const waitingForPrompt = blocked?.field === 'prompt' && isPromptPending(image);
  return (
    <section className="viewer-section" aria-labelledby="viewer-create-heading">
      <h3 id="viewer-create-heading">{t('viewer.section.keepCreating')}</h3>
      <Button
        type="button"
        className="viewer-wide"
        variant={blocked ? 'secondary' : 'default'}
        disabled={Boolean(blocked)}
        aria-describedby={waitingForPrompt ? 'viewer-prompt-text' : 'viewer-variation-note'}
        onClick={() => actions.regenerate(image.config)}
      >
        <Sparks width={16} height={16} aria-hidden="true" />
        {t('viewer.generateVariation')}
      </Button>
      {waitingForPrompt ? null : blocked ? (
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
                onClick={() => actions.addToContext(image)}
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
          ) : blocked.field === 'provider' && actions.openSettings ? (
            <>
              {' '}
              <button type="button" className="viewer-link" onClick={actions.openSettings}>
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
      {actions.continueGoogle && image.googleInteractionId && (
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="viewer-wide"
          onClick={() => actions.continueGoogle?.(image)}
        >
          <Sparks width={15} height={15} aria-hidden="true" />
          {t('imageMenu.continueGoogle')}
        </Button>
      )}
      <div className="viewer-button-row">
        {actions.editImage && !isSvg && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => actions.editImage?.(image)}
          >
            <Brush width={15} height={15} aria-hidden="true" />
            {t('imageMenu.editMask')}
          </Button>
        )}
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() => actions.addToContext(image)}
        >
          <MediaImagePlus width={15} height={15} aria-hidden="true" />
          {t('imageMenu.useAsReference')}
        </Button>
      </div>
    </section>
  );
}

function ExportActions({ image, actions }: ViewerSectionProps) {
  return (
    <div className="viewer-button-row">
      <Button
        type="button"
        variant="secondary"
        size="sm"
        aria-label={t('viewer.downloadImage')}
        onClick={() => void actions.download(image)}
      >
        <Download width={15} height={15} aria-hidden="true" />
        {t('imageMenu.download')}
      </Button>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        aria-label={t('viewer.copyImage')}
        onClick={() => actions.copyImage(image)}
      >
        <Copy width={15} height={15} aria-hidden="true" />
        {t('viewer.copyShort')}
      </Button>
      {actions.convert && (
        <Button
          type="button"
          variant="secondary"
          size="sm"
          aria-label={t('viewer.convertImage')}
          onClick={() => actions.convert?.(image)}
        >
          <Photo width={15} height={15} aria-hidden="true" />
          {t('viewer.convertShort')}
        </Button>
      )}
    </div>
  );
}

function TrashBanner({ image, actions }: ViewerSectionProps) {
  const { addToast } = useToastUi();
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState<'restore' | 'purge' | null>(null);
  const run = async (kind: 'restore' | 'purge', action: () => Promise<unknown>) => {
    setPending(kind);
    try {
      return await action();
    } catch {
      addToast(t('viewer.actionFailed'), 'error');
      return null;
    } finally {
      setPending(null);
    }
  };
  const deleted = formatRelativeDeletedLabel(image.deletedAt);
  const restore = async () => {
    if (await run('restore', async () => actions.restore?.(image.id)))
      addToast(t('viewer.restored'), 'success');
  };
  const purge = async () => {
    if (await run('purge', async () => actions.purge?.(image.id))) setConfirming(false);
  };
  return (
    <section className="viewer-trash" aria-labelledby="viewer-trash-heading">
      <p>
        <strong id="viewer-trash-heading">{t('viewer.inTrash')}</strong>
        <span>
          {[
            deleted,
            image.deletedWorkspaceName
              ? t('viewer.trashedFrom', { workspace: image.deletedWorkspaceName })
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
          {actions.restore ? (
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
          {actions.purge ? (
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
  actions,
  workspaceId,
  menuImage,
  fromPanel,
  fullscreen,
  onRelight,
  open,
  onOpenChange,
  triggerRef,
  anchorPoint,
}: {
  actions: ViewerActions;
  workspaceId: string;
  menuImage: GeneratedImageWithConfig;
  fromPanel: boolean;
  fullscreen?: React.ComponentProps<typeof ImageActionsMenu>['fullscreen'];
  onRelight?: () => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  triggerRef: React.RefObject<HTMLElement | null>;
  anchorPoint: { x: number; y: number } | null | undefined;
}) {
  const { addToast } = useToastUi();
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
      fullscreen={fullscreen}
      onRelight={onRelight}
      onReference={full ? () => actions.addToContext(menuImage) : undefined}
      onEditImage={
        full && actions.editImage && !isSvg ? () => actions.editImage?.(menuImage) : undefined
      }
      onContinueGoogle={
        full && actions.continueGoogle && menuImage.googleInteractionId
          ? () => actions.continueGoogle?.(menuImage)
          : undefined
      }
      onUpscaleGoogle={
        !menuImage.deletedAt && actions.upscaleGoogle && !isSvg
          ? () => actions.upscaleGoogle?.(menuImage)
          : undefined
      }
      onFavorite={full ? () => actions.toggleFavorite(menuImage.id) : undefined}
      onDownload={fromPanel ? undefined : () => void actions.download(menuImage)}
      onDownloadWithoutMetadata={() => void actions.download(menuImage, true)}
      onCopyPrompt={
        fromPanel
          ? undefined
          : () =>
              void withMenuConfig(async (config) => {
                await navigator.clipboard.writeText(config.prompt ?? '');
                addToast(t('viewer.promptCopied'), 'success');
              })
      }
      onCopyImage={fromPanel ? undefined : () => actions.copyImage(menuImage)}
      onConvert={!fromPanel && actions.convert ? () => actions.convert?.(menuImage) : undefined}
      onLoadConfig={
        full
          ? () =>
              void withMenuConfig((config) => actions.loadConfig(config, { imageId: menuImage.id }))
          : undefined
      }
      onLoadFromImage={
        !menuImage.deletedAt && actions.loadFromImage
          ? () => void actions.loadFromImage?.(menuImage.id)
          : undefined
      }
      onRegenerate={
        full
          ? () =>
              void withMenuConfig((config) => {
                const issue = getCatalogRegenerateIssue(config);
                if (issue) addToast(issue.message, 'info');
                else actions.regenerate(config);
              })
          : undefined
      }
      onDelete={full ? () => actions.delete(menuImage.id) : undefined}
    />
  );
}
