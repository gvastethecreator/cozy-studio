import { Toggle } from '@/components/ui/toggle';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Slider } from '@/components/ui/Slider';
import { formatNumber, t, useT } from '../lib/i18n';
import { OPEN_WORKSPACE_SWITCHER } from '../lib/workspaceLifecycle';
import type { MessageKey } from '../lib/i18n/en';
import type { LibraryFilters } from '../hooks/useLibraryUrlState';
import { CozyLoader as Loader2 } from './CozyMascot';
import React, {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  useMemo,
  useSyncExternalStore,
} from 'react';
import type {
  GeneratedImageWithConfig,
  ImageGenerationConfig,
  StudioGenerationPlaceholder,
} from '../types';
import {
  Download,
  PlusCircle,
  Refresh as RefreshCw,
  Trash as Trash2,
  Check,
  Copy,
  Heart,
  HeartSolid,
  Label,
  MediaImageXmark as ImageOff,
  MediaImage as Photo,
  Sort as ArrowUpDown,
  ViewGrid as LayoutGrid,
  ViewColumns3 as LayoutCollage,
  List as LayoutList,
  ViewStructureUp as LayoutCards,
  CheckSquare,
  Square,
  ViewColumns2,
  FolderPlus,
  ArrowRight,
} from 'iconoir-react';
import { ImageActionsMenu } from './ImageActionsMenu';
import { COMPARE_MAX_IMAGES } from './ImageComparison';
import { ImageTagsMenu, ImageCollectionsMenu } from './ImageCollectionsMenu';
import { parseCatalogSearch } from '../packages/shared/src';
import { ImageOrganizationDialog } from './ImageOrganizationDialog';
import { MoveToWorkspaceDialog } from './MoveToWorkspaceDialog';
import { OrganizeSuggestionsDialog } from './OrganizeSuggestionsDialog';
import { DemandMountedGsapDropdown } from './ui/DemandMountedGsapDropdown';
import { copyImageToClipboard, downloadImage, generateSmartFilename } from '../utils/fileUtils';
import Tooltip from './Tooltip';
import { getCatalogImageDetail } from '../services/studio-api/catalog';
import { STUDIO_OFFLINE_MESSAGE } from '../services/studio-api/http';
import { buildGenerationConfigFromCatalogImage } from '../utils/catalogImageGenerationConfig';
import { useToastUi } from '../contexts/GlobalContext';
import { useImageConversion } from '../contexts/ImageConversionContext';
import { libraryCardTitle } from '../lib/libraryCardTitle';
import { useLatestRef } from '../hooks/useLatestRef';
import { providerBrandChipLabel } from '../lib/providerBrand';
import {
  shouldAlwaysShowCatalogCardActions,
  shouldMountCatalogCardActions,
} from '../lib/catalogCardActionSurface';
import {
  DEFAULT_THUMBNAIL_SIZE,
  DEFAULT_IMAGE_GRID_VIEW_MODE,
  IMAGE_GRID_COLUMN_GAP,
  IMAGE_GRID_VIRTUAL_OVERSCAN_PX,
  MAX_THUMBNAIL_SIZE,
  MIN_THUMBNAIL_SIZE,
  THUMBNAIL_SIZE_STEP,
  estimateImageGridCardItemHeight,
  estimateImageGridItemHeight,
  estimateImageGridListItemHeight,
  IMAGE_GRID_CAPTION_HEIGHT,
  resolveImageGridCaptionHeight,
  isWideImageGridFrame,
  resolveImageGridColumnCount,
  resolveImageGridAspectRatio,
  resolveImageGridIntrinsicSize,
  resolveImageGridItemWidth,
  resolveImageGridTemplateColumns,
  resolveImageGridVirtualWindow,
  shouldPriorityLoadImageGridItem,
  type ImageGridSortOption,
  type ImageGridViewMode,
} from '../lib/imageGridPresentation';

interface ImageItemProps {
  workspaceId: string;
  image: GeneratedImageWithConfig;
  isSelected: boolean;
  onImageClick: (image: GeneratedImageWithConfig, rect: DOMRect) => void;
  onSelectionChange: (id: string, selected: boolean) => void;
  onRegenerate: (config: ImageGenerationConfig) => void;
  onAddToContext: (image: GeneratedImageWithConfig) => void;
  onLoadConfig: (config: ImageGenerationConfig) => void;
  onDelete: (id: string) => void;
  onToggleFavorite: (id: string) => void;
  transitionName?: string;
  alwaysShowActions?: boolean;
  priorityLoad?: boolean;
  viewMode: ImageGridViewMode;
  thumbnailSize: number;
}

interface CompactActionButtonProps {
  onClick: (event: React.MouseEvent) => void;
  icon: React.ReactNode;
  label: string;
  isActive?: boolean;
  variant?: 'default' | 'danger' | 'primary';
}

const CompactActionButton: React.FC<CompactActionButtonProps> = ({
  onClick,
  icon,
  label,
  isActive = false,
  variant = 'default',
}) => {
  const toneClass =
    variant === 'danger'
      ? 'text-[color:var(--wb-danger)] hover:bg-red-500/12 hover:text-[color:var(--wb-danger)] '
      : variant === 'primary' || isActive
        ? 'border-[color:var(--wb-line)] bg-[color:var(--wb-segment-selected)] text-accent-ink'
        : 'text-[color:var(--wb-muted)] hover:bg-[color-mix(in_srgb,var(--wb-ink)_8%,transparent)] hover:text-[color:var(--wb-ink)]';

  return (
    <Tooltip content={label} position="bottom">
      <Button
        variant="ghost"
        type="button"
        onClick={(event) => {
          event.stopPropagation();
          onClick(event);
        }}
        aria-label={label}
        aria-pressed={isActive}
        className={`relative flex min-h-8 min-w-8 touch-manipulation items-center justify-center rounded-[var(--wb-radius)] border border-transparent transition-[background-color,border-color,color,scale] studio-pressable ${toneClass}`}
      >
        {icon}
        {isActive && variant !== 'primary' && (
          <span className="absolute right-1 top-1 size-1.5 rounded-full bg-current" />
        )}
      </Button>
    </Tooltip>
  );
};

const ImageItem: React.FC<ImageItemProps> = React.memo((props) => {
  const model = useImageItem(props);
  return <ImageItemView model={model} />;
});

const EMPTY_GENERATION_PLACEHOLDERS: StudioGenerationPlaceholder[] = [];
const IMAGE_GRID_SORT_OPTIONS = [
  {
    value: 'desc',
    labelKey: 'library.sort.newest',
    descriptionKey: 'library.sort.newestDescription',
  },
  {
    value: 'asc',
    labelKey: 'library.sort.oldest',
    descriptionKey: 'library.sort.oldestDescription',
  },
  {
    value: 'prompt',
    labelKey: 'library.sort.prompt',
    descriptionKey: 'library.sort.promptDescription',
  },
  {
    value: 'prompt_desc',
    labelKey: 'library.sort.promptDesc',
    descriptionKey: 'library.sort.promptDescDescription',
  },
  {
    value: 'ratio',
    labelKey: 'library.sort.ratio',
    descriptionKey: 'library.sort.ratioDescription',
  },
  {
    value: 'id',
    labelKey: 'library.sort.id',
    descriptionKey: 'library.sort.idDescription',
  },
] satisfies Array<{
  value: ImageGridSortOption;
  labelKey: MessageKey;
  descriptionKey: MessageKey;
}>;

const IMAGE_GRID_VIEW_OPTIONS = [
  {
    value: 'grid',
    labelKey: 'library.view.grid',
    descriptionKey: 'library.view.gridDescription',
    Icon: LayoutGrid,
  },
  {
    value: 'mosaic',
    labelKey: 'library.view.mosaic',
    descriptionKey: 'library.view.mosaicDescription',
    Icon: LayoutCollage,
  },
  {
    value: 'list',
    labelKey: 'library.view.list',
    descriptionKey: 'library.view.listDescription',
    Icon: LayoutList,
  },
  {
    value: 'cards',
    labelKey: 'library.view.cards',
    descriptionKey: 'library.view.cardsDescription',
    Icon: LayoutCards,
  },
] satisfies Array<{
  value: ImageGridViewMode;
  labelKey: MessageKey;
  descriptionKey: MessageKey;
  Icon: React.ElementType<{ size?: number; className?: string }>;
}>;

type GridItem =
  | { type: 'placeholder'; placeholder: StudioGenerationPlaceholder }
  | { type: 'image'; image: GeneratedImageWithConfig };

type GridRow = {
  key: string;
  items: GridItem[];
  estimatedHeight: number;
};

function getGridItemKey(item: GridItem) {
  return item.type === 'image' ? item.image.id : item.placeholder.id;
}

function toCssAspectRatio(aspectRatio: string) {
  return /^\d+:\d+$/.test(aspectRatio) ? aspectRatio.replace(':', ' / ') : '1 / 1';
}

const GenerationPlaceholderItem: React.FC<{
  placeholder: StudioGenerationPlaceholder;
  viewMode: ImageGridViewMode;
}> = React.memo(({ placeholder, viewMode }) => (
  <div
    className={`masonry-item overflow-hidden rounded-[var(--wb-radius)] border border-accent-400/2 bg-[color:var(--wb-panel)] ${viewMode === 'mosaic' ? 'mb-4' : ''}`}
  >
    <output
      aria-label={`Generation job ${placeholder.status}`}
      className="relative block overflow-hidden rounded-[var(--wb-radius)] bg-[color:var(--wb-panel)]"
      style={
        viewMode === 'list'
          ? { minHeight: 104 }
          : {
              aspectRatio:
                viewMode === 'grid' ? '1 / 1' : toCssAspectRatio(placeholder.aspectRatio),
            }
      }
    >
      <div className="absolute inset-0 bg-linear-to-br from-[color:var(--wb-segment-selected)] to-[color:var(--wb-well)] motion-safe:animate-pulse" />
      <div className="absolute left-2 top-2 flex max-w-[calc(100%-1rem)] items-center gap-1.5 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-bar)] px-2 py-1 text-[length:var(--wbp-label)] font-semibold text-[color:var(--wb-ink)]">
        <Loader2
          size={12}
          className={placeholder.status === 'running' ? 'motion-safe:animate-spin' : ''}
        />
        <span className="truncate">{placeholder.status}</span>
      </div>
      <div className="absolute inset-x-2 bottom-2 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] px-2 py-1.5 text-[length:var(--wbp-label)] font-semibold text-[color:var(--wb-ink)] backdrop-blur-md">
        <div className="truncate">{placeholder.prompt}</div>
      </div>
    </output>
  </div>
));

export interface ImageGridProps {
  images: GeneratedImageWithConfig[];
  generationPlaceholders?: StudioGenerationPlaceholder[];
  selectedImageIds: string[];
  selectedImages: GeneratedImageWithConfig[];
  isExporting?: boolean;
  onCompareSelected?: () => void;
  onImageClick: (image: GeneratedImageWithConfig, rect: DOMRect) => void;
  onSelectionChange: (id: string, selected: boolean) => void;
  onRegenerate: (config: ImageGenerationConfig) => void;
  onAddToContext: (image: GeneratedImageWithConfig) => void;
  onLoadConfig: (config: ImageGenerationConfig) => void;
  onDelete: (id: string) => void;
  onToggleFavorite: (id: string) => void;
  isGenerating: boolean;
  transitioningImageId: string | null;
  activeModalImageId?: string | null;
  onSelectAll: (images: GeneratedImageWithConfig[]) => void;
  onDeselectAll: () => void;
  onDownloadSelected: (images: GeneratedImageWithConfig[]) => void;
  onDownloadAll: (images: GeneratedImageWithConfig[]) => void;
  onDeleteSelected: (images: GeneratedImageWithConfig[]) => void;
  onClearWorkspace: () => void;
  workspaceId: string;
  libraryFilters: LibraryFilters;
  onLibraryFiltersChange: (filters: Partial<LibraryFilters>) => void;
  onCreate?: () => void;
  catalogTotal?: number;
  hasMore?: boolean;
  isCatalogLoading?: boolean;
  catalogError?: string | null;
  onLoadMore?: () => void | Promise<void>;
  onRetryCatalog?: () => void;
  /** Images in the other workspaces; an empty workspace then says so instead of "first run". */
  otherWorkspaceImageCount?: number;
}

function subscribeViewportSize(onStoreChange: () => void) {
  if (typeof window === 'undefined') {
    return () => undefined;
  }

  window.addEventListener('resize', onStoreChange);
  return () => {
    window.removeEventListener('resize', onStoreChange);
  };
}

function getViewportWidthSnapshot() {
  if (typeof window === 'undefined') return 1280;
  return window.innerWidth;
}

function getViewportHeightSnapshot() {
  if (typeof window === 'undefined') return 900;
  return window.innerHeight;
}

export const ImageGrid: React.FC<ImageGridProps> = React.memo((props) => {
  const model = useImageGrid(props);
  return <ImageGridView model={model} />;
});

function useImageItem(props: ImageItemProps) {
  const {
    image,
    isSelected,
    onImageClick,
    onSelectionChange,
    onRegenerate,
    onAddToContext,
    onLoadConfig,
    onDelete,
    onToggleFavorite,
    transitionName,
    alwaysShowActions = false,
    priorityLoad = false,
    viewMode,
    thumbnailSize,
  } = props;
  const itemRef = useRef<HTMLDivElement>(null);
  const { addToast } = useToastUi();
  const openConversion = useImageConversion();
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [isActionSurfaceActive, setIsActionSurfaceActive] = useState(false);
  const [isActionSurfaceFocused, setIsActionSurfaceFocused] = useState(false);
  const [isActionMenuOpen, setIsActionMenuOpen] = useState(false);
  const [actionMenuPoint, setActionMenuPoint] = useState<{ x: number; y: number } | null>(null);
  const actionMenuTriggerRef = useRef<HTMLButtonElement>(null);
  const [isCoarsePointer] = useState(
    () => typeof window !== 'undefined' && !!window.matchMedia?.('(hover: none)').matches,
  );
  const timeoutRef = useRef<number | null>(null);
  const primaryImageSrc = image.thumbnail || image.src;
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const imageSrc = primaryImageSrc;
  const imageLoadFailed = failedSrc === primaryImageSrc;
  const imageAspectRatio = resolveImageGridAspectRatio(image);
  const imageIntrinsicSize = resolveImageGridIntrinsicSize(image);
  const shouldMountActions = shouldMountCatalogCardActions({
    alwaysShowActions,
    isActionSurfaceActive: isActionSurfaceActive || isActionSurfaceFocused || isActionMenuOpen,
    isSelected,
  });
  const isGridView = viewMode === 'grid';
  const isListView = viewMode === 'list';
  const frameAspectRatio = isGridView || isListView ? '1 / 1' : imageAspectRatio;
  const listThumbnailSize = Math.max(88, Math.min(136, Math.round(thumbnailSize * 0.66)));
  const promptText = image.config.prompt?.trim() || 'Untitled image';
  const titleText = libraryCardTitle(image);
  const dimensionsLabel =
    typeof image.width === 'number' &&
    Number.isFinite(image.width) &&
    image.width > 0 &&
    typeof image.height === 'number' &&
    Number.isFinite(image.height) &&
    image.height > 0
      ? `${image.width}x${image.height}`
      : null;
  const metaItems = [
    image.providerId ? providerBrandChipLabel(image.providerId) : null,
    // An imported image has no generation config: its default ratio is not a real size.
    dimensionsLabel || (image.providerId ? image.config.aspectRatio : null),
    image.mimeType?.split('/')[1]?.toUpperCase(),
  ].filter(Boolean);

  React.useEffect(() => {
    const timeout = timeoutRef.current;
    return () => {
      if (timeout) {
        clearTimeout(timeout);
      }
    };
  }, []);

  const handleImageError = () => {
    setFailedSrc(primaryImageSrc);
  };

  const handleSelectClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    onSelectionChange(image.id, !isSelected);
  };

  const handleImageClick = () => {
    if (itemRef.current) {
      onImageClick(image, itemRef.current.getBoundingClientRect());
    }
  };

  const handleContextMenu = (event: React.MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    setActionMenuPoint(
      event.clientX || event.clientY ? { x: event.clientX, y: event.clientY } : null,
    );
    setIsActionMenuOpen(true);
  };

  const handleCardKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
      event.preventDefault();
      actionMenuTriggerRef.current?.focus();
      setActionMenuPoint(null);
      setIsActionMenuOpen(true);
    }
  };

  const handleFocusCapture = () => {
    setIsActionSurfaceFocused(true);
  };

  const handleBlurCapture = (event: React.FocusEvent<HTMLDivElement>) => {
    if (event.currentTarget.contains(event.relatedTarget)) {
      return;
    }

    setIsActionSurfaceFocused(false);
  };

  const handleDownload = () => {
    const smartName = generateSmartFilename(
      image.config.prompt,
      image.id,
      image.config.model,
      image.config.aspectRatio,
      undefined,
      image.mimeType,
      image.localPath,
    );
    void downloadImage(image.sourceUrl ?? image.src, smartName).catch(() =>
      addToast('Could not download image.', 'error'),
    );
  };

  const withFullConfig = async (
    action: (config: ImageGenerationConfig) => void | Promise<void>,
  ) => {
    try {
      const detail = await getCatalogImageDetail(image.id);
      await action(buildGenerationConfigFromCatalogImage(detail));
    } catch {
      addToast('Could not complete image action. Please try again.', 'error');
    }
  };

  const handleCopyPrompt = () => {
    if (copiedPrompt) return;
    void withFullConfig(async (config) => {
      await navigator.clipboard.writeText(config.prompt || '');
      setCopiedPrompt(true);
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
      timeoutRef.current = window.setTimeout(() => setCopiedPrompt(false), 2000);
    });
  };

  return {
    frameAspectRatio,
    workspaceId: props.workspaceId,
    transitionName,
    imageLoadFailed,
    imageSrc,
    imageIntrinsicSize,
    priorityLoad,
    handleImageError,
    metaItems,
    onAddToContext,
    image,
    handleCopyPrompt,
    copiedPrompt,
    handleDownload,
    addToast,
    onToggleFavorite,
    handleSelectClick,
    isSelected,
    actionMenuTriggerRef,
    actionMenuPoint,
    setActionMenuPoint,
    isActionMenuOpen,
    setIsActionMenuOpen,
    viewMode,
    openConversion,
    withFullConfig,
    onLoadConfig,
    onRegenerate,
    onDelete,
    isListView,
    itemRef,
    handleContextMenu,
    handleCardKeyDown,
    setIsActionSurfaceActive,
    handleFocusCapture,
    handleBlurCapture,
    handleImageClick,
    listThumbnailSize,
    promptText,
    titleText,
    shouldMountActions,
    isCoarsePointer,
  };
}
type ImageItemModel = ReturnType<typeof useImageItem>;
function ImageItemView({ model }: { model: ImageItemModel }) {
  const {
    frameAspectRatio,
    transitionName,
    imageLoadFailed,
    imageSrc,
    imageIntrinsicSize,
    priorityLoad,
    handleImageError,
    metaItems,
    isListView,
    itemRef,
    handleContextMenu,
    handleCardKeyDown,
    setIsActionSurfaceActive,
    handleFocusCapture,
    handleBlurCapture,
    isSelected,
    handleImageClick,
    image,
    listThumbnailSize,
    promptText,
    titleText,
    viewMode,
    isActionMenuOpen,
    shouldMountActions,
    isCoarsePointer,
  } = model;
  const renderImageFrame = ({
    frameClassName,
    imageClassName = 'block h-full w-full cursor-pointer object-cover',
    style,
  }: {
    frameClassName: string;
    imageClassName?: string;
    style?: React.CSSProperties;
  }) => {
    const frameStyle = {
      aspectRatio: frameAspectRatio,
      viewTransitionName: transitionName,
      ...style,
    };

    return imageLoadFailed ? (
      <div
        className={`${frameClassName} flex items-center justify-center text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-dim)]`}
        style={frameStyle}
        aria-label="Image unavailable"
      >
        <ImageOff width={20} height={20} aria-hidden="true" />
      </div>
    ) : (
      <span className={frameClassName} style={frameStyle}>
        <img
          src={imageSrc}
          alt=""
          width={imageIntrinsicSize.width}
          height={imageIntrinsicSize.height}
          loading={priorityLoad ? 'eager' : 'lazy'}
          fetchPriority={priorityLoad ? 'high' : 'auto'}
          decoding="async"
          onError={handleImageError}
          className={imageClassName}
        />
      </span>
    );
  };

  const metadataLine = (
    <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-dim)]">
      {metaItems.map((item) => (
        <span key={String(item)} className="max-w-36 truncate">
          {item}
        </span>
      ))}
    </div>
  );

  if (isListView) {
    return (
      <div
        ref={itemRef}
        data-catalog-image-id={image.id}
        onContextMenu={handleContextMenu}
        onKeyDown={handleCardKeyDown}
        onMouseEnter={() => setIsActionSurfaceActive(true)}
        onMouseLeave={() => setIsActionSurfaceActive(false)}
        onFocusCapture={handleFocusCapture}
        onBlurCapture={handleBlurCapture}
        className={`group flex min-w-0 flex-col gap-3 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] p-2 text-left transition-[border-color,background-color,opacity,transform,box-shadow] sm:flex-row sm:items-center
          ${isSelected ? 'bg-accent-tint ring-1 ring-[color:var(--control-edge)]' : 'bg-[color:var(--wb-panel)] hover:border-[color:var(--wb-border)] hover:bg-[color:var(--wb-panel)]/85'}
        `}
      >
        <Button
          variant="ghost"
          type="button"
          onClick={handleImageClick}
          aria-label={`Open image preview: ${image.config.prompt?.slice(0, 80) || image.id}`}
          className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 appearance-none border-none bg-transparent p-0 text-left"
        >
          {renderImageFrame({
            frameClassName:
              'block shrink-0 overflow-hidden rounded-[var(--wb-radius)] bg-[color:var(--wb-panel)] ring-1 ring-white/10',
            style: { width: listThumbnailSize, height: listThumbnailSize },
          })}
          <span className="min-w-0 flex-1">
            <span
              data-tooltip={promptText}
              className="line-clamp-2 max-w-[72ch] text-sm font-semibold leading-5 text-[color:var(--wb-ink)]"
            >
              {titleText}
            </span>
            <span className="mt-2 block">{metadataLine}</span>
          </span>
        </Button>
        <div className="flex shrink-0 justify-end sm:max-w-[17.25rem]">
          {<ImageItemActions model={model} compact={false} />}
        </div>
      </div>
    );
  }

  const isMosaicView = viewMode === 'mosaic';
  const captionHeight = resolveImageGridCaptionHeight(viewMode);
  const compactCaption = viewMode !== 'cards';
  const toolbarPlacement = isWideImageGridFrame(image, viewMode) ? 'caption' : 'image';

  return (
    <div
      ref={itemRef}
      data-catalog-image-id={image.id}
      onContextMenu={handleContextMenu}
      onKeyDown={handleCardKeyDown}
      onMouseEnter={() => setIsActionSurfaceActive(true)}
      onMouseLeave={() => setIsActionSurfaceActive(false)}
      onFocusCapture={handleFocusCapture}
      onBlurCapture={handleBlurCapture}
      data-toolbar={toolbarPlacement}
      data-menu-open={isActionMenuOpen}
      data-caption={compactCaption ? 'compact' : 'full'}
      className={`catalog-art-card library-card group relative flex min-w-0 flex-col rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] text-left transition-[border-color,box-shadow]
        ${isMosaicView ? 'masonry-item mb-4' : ''}
        ${isSelected ? 'bg-accent-tint ring-1 ring-[color:var(--control-edge)] z-10' : 'bg-[color:var(--wb-panel)] hover:border-[color:var(--wb-border)]'}
      `}
      style={{
        ['--library-caption-height' as string]: `${captionHeight}px`,
      }}
    >
      <div className="relative overflow-hidden rounded-t-[var(--wb-radius)]">
        <Button
          variant="ghost"
          type="button"
          onClick={handleImageClick}
          aria-label={`Open image preview: ${image.config.prompt?.slice(0, 80) || image.id}`}
          data-tooltip-off
          className="block w-full cursor-pointer appearance-none border-none bg-transparent p-0 text-left"
        >
          {renderImageFrame({
            frameClassName:
              'block w-full overflow-hidden bg-[color:var(--wb-well)] ring-1 ring-inset ring-white/10',
            imageClassName: 'block h-full w-full cursor-pointer object-contain',
          })}
        </Button>
        {isSelected ? (
          <span className="catalog-selected-mark" aria-label="Selected">
            <Check width={14} height={14} />
          </span>
        ) : null}
      </div>
      <div className="library-card-toolbar">
        {shouldMountActions || isCoarsePointer ? <ImageItemActions model={model} compact /> : null}
      </div>
      <div
        className="library-card-caption"
        style={{ height: captionHeight }}
        data-tooltip={promptText}
      >
        <span className="library-card-caption-title">{titleText}</span>
        {compactCaption ? <div className="library-card-meta">{metadataLine}</div> : metadataLine}
      </div>
    </div>
  );
}

function ImageItemActions({ model, compact }: { model: ImageItemModel; compact: boolean }) {
  const {
    onAddToContext,
    image,
    handleCopyPrompt,
    copiedPrompt,
    handleDownload,
    onToggleFavorite,
    handleSelectClick,
    isSelected,
    actionMenuTriggerRef,
    actionMenuPoint,
    setActionMenuPoint,
    isActionMenuOpen,
    setIsActionMenuOpen,
    viewMode,
    openConversion,
    withFullConfig,
    onLoadConfig,
    onRegenerate,
    onDelete,
  } = model;
  return (
    <div className="library-card-actions catalog-hover-actions">
      <CompactActionButton
        onClick={() => onAddToContext(image)}
        icon={<PlusCircle width={14} height={14} />}
        label="Use as reference"
        variant="primary"
      />
      {compact ? null : (
        <>
          <CompactActionButton
            onClick={handleCopyPrompt}
            icon={copiedPrompt ? <Check width={14} height={14} /> : <Copy width={14} height={14} />}
            label={copiedPrompt ? 'Prompt copied' : 'Copy prompt'}
          />
          <CompactActionButton
            onClick={handleDownload}
            icon={<Download width={14} height={14} />}
            label="Download"
          />
        </>
      )}
      {
        <CompactActionButton
          onClick={() => onToggleFavorite(image.id)}
          icon={
            image.isFavorite ? (
              <HeartSolid width={14} height={14} />
            ) : (
              <Heart width={14} height={14} />
            )
          }
          label={image.isFavorite ? 'Remove favorite' : 'Add favorite'}
          isActive={image.isFavorite}
        />
      }
      {
        <CompactActionButton
          onClick={handleSelectClick}
          icon={<Check width={14} height={14} />}
          label={isSelected ? 'Deselect' : 'Select'}
          isActive={isSelected}
        />
      }
      <div className="library-card-menu">
        <Button
          variant="ghost"
          ref={actionMenuTriggerRef}
          type="button"
          aria-label="More image actions"
          aria-haspopup="menu"
          aria-expanded={isActionMenuOpen}
          data-tooltip="More image actions"
          onClick={(event) => {
            event.stopPropagation();
            setActionMenuPoint(null);
            setIsActionMenuOpen((open) => !open);
          }}
        >
          •••
        </Button>
        <ImageActionsMenu
          image={image}
          workspaceId={model.workspaceId}
          open={isActionMenuOpen}
          onOpenChange={setIsActionMenuOpen}
          triggerRef={actionMenuTriggerRef}
          anchorPoint={actionMenuPoint}
          onReference={() => onAddToContext(image)}
          onFavorite={() => onToggleFavorite(image.id)}
          onDownload={handleDownload}
          onCopyPrompt={handleCopyPrompt}
          onCopyImage={() => {
            void copyImageToClipboard(image.sourceUrl ?? image.src).then(
              () => model.addToast(t('image.copiedToClipboard'), 'success'),
              (error: unknown) =>
                model.addToast(
                  error instanceof Error ? error.message : 'Could not copy image.',
                  'error',
                ),
            );
          }}
          onConvert={openConversion ? () => openConversion([image]) : undefined}
          onLoadConfig={() => void withFullConfig(onLoadConfig)}
          onRegenerate={() => void withFullConfig(onRegenerate)}
          onDelete={() => onDelete(image.id)}
        />
      </div>
    </div>
  );
}

function useImageGrid(props: ImageGridProps) {
  const {
    images,
    selectedImageIds,
    selectedImages,
    isExporting = false,
    onCompareSelected,
    onImageClick,
    onSelectionChange,
    onRegenerate,
    onAddToContext,
    onLoadConfig,
    onDelete,
    onToggleFavorite,
    transitioningImageId,
    activeModalImageId,
    onSelectAll,
    onDeselectAll,
    onDownloadSelected,
    onDownloadAll,
    onDeleteSelected,
    onClearWorkspace,
    workspaceId,
    libraryFilters: {
      q: searchQuery,
      sort: sortOrder,
      favorites: showFavoritesOnly,
      unorganized: showUnorganizedOnly = false,
      collection: collectionId = null,
    },
    onLibraryFiltersChange,
    onCreate,
    catalogTotal,
    hasMore = false,
    isCatalogLoading = false,
    catalogError = null,
    onLoadMore,
    onRetryCatalog,
    otherWorkspaceImageCount = 0,
    generationPlaceholders = EMPTY_GENERATION_PLACEHOLDERS,
  } = props;
  // Cards are memoized, but parents rebuild these handlers when modal or route state changes.
  // Stable wrappers keep opening the image viewer from re-rendering every visible card.
  const latestItemHandlers = useLatestRef({
    onImageClick,
    onSelectionChange,
    onRegenerate,
    onAddToContext,
    onLoadConfig,
    onDelete,
    onToggleFavorite,
  });
  const itemHandlers = useMemo(
    () => ({
      onImageClick: (image: GeneratedImageWithConfig, rect: DOMRect) =>
        latestItemHandlers.current.onImageClick(image, rect),
      onSelectionChange: (id: string, selected: boolean) =>
        latestItemHandlers.current.onSelectionChange(id, selected),
      onRegenerate: (config: ImageGenerationConfig) =>
        latestItemHandlers.current.onRegenerate(config),
      onAddToContext: (image: GeneratedImageWithConfig) =>
        latestItemHandlers.current.onAddToContext(image),
      onLoadConfig: (config: ImageGenerationConfig) =>
        latestItemHandlers.current.onLoadConfig(config),
      onDelete: (id: string) => latestItemHandlers.current.onDelete(id),
      onToggleFavorite: (id: string) => latestItemHandlers.current.onToggleFavorite(id),
    }),
    [latestItemHandlers],
  );
  const [isSortMenuOpen, setIsSortMenuOpen] = useState(false);
  const [organizationSelection, setOrganizationSelection] = useState<{
    workspaceId: string;
    images: GeneratedImageWithConfig[];
  } | null>(null);
  if (organizationSelection && organizationSelection.workspaceId !== workspaceId)
    setOrganizationSelection(null);
  const organizationImages = organizationSelection?.images ?? null;
  const setOrganizationImages = (images: GeneratedImageWithConfig[] | null) =>
    setOrganizationSelection(images ? { workspaceId, images } : null);
  const openConversion = useImageConversion();
  const [thumbnailSize, setThumbnailSize] = useState(DEFAULT_THUMBNAIL_SIZE);
  const [viewMode, setViewMode] = useState<ImageGridViewMode>(DEFAULT_IMAGE_GRID_VIEW_MODE);
  const sortButtonRef = useRef<HTMLButtonElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const autoLoadSentinelRef = useRef<HTMLDivElement | null>(null);
  const scrollRafRef = useRef<number | null>(null);
  const autoLoadPendingRef = useRef(false);
  const sortMenuId = React.useId();
  const [scrollTop, setScrollTop] = useState(0);
  const [scrollViewportHeight, setScrollViewportHeight] = useState(getViewportHeightSnapshot);
  const viewportWidth = useSyncExternalStore(
    subscribeViewportSize,
    getViewportWidthSnapshot,
    () => 1280,
  );
  const viewportHeight = useSyncExternalStore(
    subscribeViewportSize,
    getViewportHeightSnapshot,
    () => 900,
  );
  const gridMeasureRef = useRef<HTMLDivElement>(null);
  const [gridMeasuredWidth, setGridMeasuredWidth] = useState(0);
  const catalogScope = JSON.stringify([
    workspaceId,
    searchQuery,
    sortOrder,
    showFavoritesOnly,
    showUnorganizedOnly,
    collectionId,
    viewMode,
    thumbnailSize,
  ]);
  const columnAssignmentsRef = useRef({ scope: '', count: 0, columns: new Map<string, number>() });
  const browsingAnchorRef = useRef<{ scope: string; id: string; offset: number } | null>(null);
  const pendingAnchorRef = useRef<{ scope: string; id: string; offset: number } | null>(null);
  const committedItemsRef = useRef<GridItem[] | null>(null);
  const anchorScopeRef = useRef(catalogScope);

  const sourceImageCount = images.length;
  const imageCount = images.length;
  const alwaysShowCardActions = shouldAlwaysShowCatalogCardActions(viewportWidth);
  const totalCount = catalogTotal ?? sourceImageCount;
  const isPartialCatalog = hasMore || totalCount > sourceImageCount;
  const visibleImageIds = useMemo(() => new Set(images.map((image) => image.id)), [images]);
  const selectedImageIdSet = useMemo(() => new Set(selectedImageIds), [selectedImageIds]);
  const selectedImageCount = selectedImageIds.length;
  const visibleSelectedImageCount = selectedImageIds.filter((id) => visibleImageIds.has(id)).length;
  const hiddenSelectedImageCount = selectedImageCount - visibleSelectedImageCount;
  const isAllSelected = imageCount > 0 && visibleSelectedImageCount === imageCount;
  const activeSortOption =
    IMAGE_GRID_SORT_OPTIONS.find((option) => option.value === sortOrder) ??
    IMAGE_GRID_SORT_OPTIONS[0];
  const activeViewOption =
    IMAGE_GRID_VIEW_OPTIONS.find((option) => option.value === viewMode) ??
    IMAGE_GRID_VIEW_OPTIONS[0];

  const sortedImages = images;

  const gridItems = useMemo<GridItem[]>(
    () => [
      ...generationPlaceholders.map((placeholder) => ({
        type: 'placeholder' as const,
        placeholder,
      })),
      ...sortedImages.map((image) => ({ type: 'image' as const, image })),
    ],
    [generationPlaceholders, sortedImages],
  );

  React.useEffect(() => {
    const element = gridMeasureRef.current;
    if (!element) {
      setGridMeasuredWidth(0);
      return;
    }

    const updateGridWidth = () => {
      setGridMeasuredWidth(element.clientWidth);
    };

    updateGridWidth();

    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', updateGridWidth);
      return () => window.removeEventListener('resize', updateGridWidth);
    }

    const resizeObserver = new ResizeObserver(updateGridWidth);
    resizeObserver.observe(element);
    return () => resizeObserver.disconnect();
  }, [gridItems.length, viewportWidth]);

  React.useEffect(() => {
    const element = scrollContainerRef.current;
    if (!element) {
      setScrollTop(0);
      setScrollViewportHeight(viewportHeight);
      return;
    }

    const updateScrollViewport = () => {
      setScrollTop(element.scrollTop);
      setScrollViewportHeight(element.clientHeight || viewportHeight);
    };

    updateScrollViewport();

    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', updateScrollViewport);
      return () => window.removeEventListener('resize', updateScrollViewport);
    }

    const resizeObserver = new ResizeObserver(updateScrollViewport);
    resizeObserver.observe(element);
    return () => resizeObserver.disconnect();
  }, [viewportHeight]);

  React.useEffect(() => {
    return () => {
      if (scrollRafRef.current !== null) {
        cancelAnimationFrame(scrollRafRef.current);
      }
    };
  }, []);

  const columnCount = useMemo(() => {
    const measuredGridWidth = gridMeasuredWidth || viewportWidth;
    return resolveImageGridColumnCount({
      viewportWidth: measuredGridWidth,
      thumbnailSize,
      itemCount: gridItems.length,
      horizontalPadding: gridMeasuredWidth > 0 ? 0 : undefined,
      viewMode,
    });
  }, [gridMeasuredWidth, viewportWidth, thumbnailSize, gridItems.length, viewMode]);

  const columnLayout = useMemo(() => {
    const safeColumnCount = Math.max(1, columnCount);
    const buckets: GridItem[][] = Array.from({ length: safeColumnCount }, () => []);
    const previous = columnAssignmentsRef.current;
    const existing =
      previous.scope === catalogScope && previous.count === safeColumnCount
        ? previous.columns
        : new Map<string, number>();
    const firstKnownIndex = gridItems.findIndex((item) => existing.has(getGridItemKey(item)));
    let nextColumn =
      firstKnownIndex < 0
        ? 0
        : (((existing.get(getGridItemKey(gridItems[firstKnownIndex]))! - firstKnownIndex) %
            safeColumnCount) +
            safeColumnCount) %
          safeColumnCount;
    const columns = new Map<string, number>();
    for (const item of gridItems) {
      const key = getGridItemKey(item);
      const column = existing.get(key) ?? nextColumn;
      columns.set(key, column);
      buckets[column].push(item);
      nextColumn = (column + 1) % safeColumnCount;
    }
    return { buckets, columns };
  }, [gridItems, columnCount, catalogScope]);
  const columnBuckets = columnLayout.buckets;
  React.useLayoutEffect(() => {
    columnAssignmentsRef.current = {
      scope: catalogScope,
      count: columnCount,
      columns: columnLayout.columns,
    };
  }, [catalogScope, columnCount, columnLayout]);

  const gridItemWidth = useMemo(
    () =>
      resolveImageGridItemWidth({
        containerWidth: gridMeasuredWidth || viewportWidth,
        columnCount,
        thumbnailSize,
      }),
    [columnCount, gridMeasuredWidth, thumbnailSize, viewportWidth],
  );

  const estimateGridItemRenderHeight = React.useCallback(
    (item: GridItem) => {
      if (viewMode === 'list') {
        return estimateImageGridListItemHeight({
          thumbnailSize,
          viewportWidth,
        });
      }

      if (item.type === 'placeholder') {
        return viewMode === 'grid' ? gridItemWidth : gridItemWidth + 112;
      }

      return estimateImageGridCardItemHeight({
        image: item.image,
        itemWidth: gridItemWidth,
        viewMode,
      });
    },
    [gridItemWidth, thumbnailSize, viewportWidth, viewMode],
  );

  const estimateMosaicItemHeight = React.useCallback(
    (item: GridItem) =>
      item.type === 'placeholder'
        ? gridItemWidth + IMAGE_GRID_COLUMN_GAP
        : estimateImageGridItemHeight({ image: item.image, thumbnailSize: gridItemWidth }) +
          IMAGE_GRID_CAPTION_HEIGHT +
          IMAGE_GRID_COLUMN_GAP,
    [gridItemWidth],
  );

  const gridRows = useMemo<GridRow[]>(() => {
    if (viewMode === 'mosaic') return [];

    const safeColumnCount = Math.max(1, columnCount);
    const rows: GridRow[] = [];
    for (let index = 0; index < gridItems.length; index += safeColumnCount) {
      const items = gridItems.slice(index, index + safeColumnCount);
      rows.push({
        key: items.map(getGridItemKey).join(':'),
        items,
        estimatedHeight:
          Math.max(...items.map(estimateGridItemRenderHeight), MIN_THUMBNAIL_SIZE) +
          IMAGE_GRID_COLUMN_GAP,
      });
    }
    return rows;
  }, [columnCount, estimateGridItemRenderHeight, gridItems, viewMode]);

  const virtualGridWindow = useMemo(
    () =>
      resolveImageGridVirtualWindow({
        itemSizes: gridRows.map((row) => row.estimatedHeight),
        scrollTop,
        viewportHeight: scrollViewportHeight,
        overscanPx: IMAGE_GRID_VIRTUAL_OVERSCAN_PX,
      }),
    [gridRows, scrollTop, scrollViewportHeight],
  );

  const virtualColumnBuckets = useMemo(() => {
    if (viewMode !== 'mosaic') return [];

    return columnBuckets.map((bucket) => {
      const itemSizes = bucket.map(estimateMosaicItemHeight);
      const window = resolveImageGridVirtualWindow({
        itemSizes,
        scrollTop,
        viewportHeight: scrollViewportHeight,
        overscanPx: IMAGE_GRID_VIRTUAL_OVERSCAN_PX,
      });

      return {
        window,
        visibleItems: bucket.slice(window.startIndex, window.endIndex),
      };
    });
  }, [columnBuckets, scrollTop, scrollViewportHeight, estimateMosaicItemHeight, viewMode]);

  const estimatedImageTops = useMemo(() => {
    const tops = new Map<string, number>();
    if (viewMode === 'mosaic') {
      for (const bucket of columnBuckets) {
        let top = 0;
        for (const item of bucket) {
          if (item.type === 'image') tops.set(item.image.id, top);
          top += estimateMosaicItemHeight(item);
        }
      }
    } else {
      let top = 0;
      for (const row of gridRows) {
        for (const item of row.items) if (item.type === 'image') tops.set(item.image.id, top);
        top += row.estimatedHeight;
      }
    }
    return tops;
  }, [columnBuckets, estimateMosaicItemHeight, gridRows, viewMode]);

  const rememberBrowsingAnchor = React.useCallback(
    (element: HTMLDivElement) => {
      if (element.scrollTop <= 0) {
        browsingAnchorRef.current = null;
        return;
      }
      const viewport = element.getBoundingClientRect();
      const visible = Array.from(element.querySelectorAll<HTMLElement>('[data-catalog-image-id]'))
        .map((node) => ({ node, rect: node.getBoundingClientRect() }))
        .filter(({ rect }) => rect.bottom > viewport.top && rect.top < viewport.bottom)
        .sort((a, b) => a.rect.top - b.rect.top || a.rect.left - b.rect.left)[0];
      browsingAnchorRef.current = visible
        ? {
            scope: catalogScope,
            id: visible.node.dataset.catalogImageId!,
            offset: visible.rect.top - viewport.top,
          }
        : null;
    },
    [catalogScope],
  );

  React.useLayoutEffect(() => {
    const element = scrollContainerRef.current;
    if (!element) return;
    if (anchorScopeRef.current !== catalogScope) {
      anchorScopeRef.current = catalogScope;
      browsingAnchorRef.current = null;
      pendingAnchorRef.current = null;
      committedItemsRef.current = gridItems;
      return;
    }
    const previous = browsingAnchorRef.current;
    if (committedItemsRef.current !== gridItems) {
      pendingAnchorRef.current =
        previous?.scope === catalogScope && estimatedImageTops.has(previous.id) ? previous : null;
      committedItemsRef.current = gridItems;
    }
    const anchor = pendingAnchorRef.current;
    if (anchor?.scope === catalogScope) {
      const node = Array.from(
        element.querySelectorAll<HTMLElement>('[data-catalog-image-id]'),
      ).find((candidate) => candidate.dataset.catalogImageId === anchor.id);
      if (node) {
        const delta =
          node.getBoundingClientRect().top - element.getBoundingClientRect().top - anchor.offset;
        element.scrollTop += delta;
        const currentTop = element.scrollTop;
        if (Math.abs(scrollTop - currentTop) > 0.5) {
          // A new virtual start can replace a spacer after this correction. Keep the same anchor
          // until that render has settled instead of treating an intermediate position as final.
          setScrollTop(currentTop);
          return;
        }
        pendingAnchorRef.current = null;
      } else {
        // Restore the virtual window first, then correct the exact rendered offset before paint.
        const top = estimatedImageTops.get(anchor.id);
        const grid = gridMeasureRef.current;
        if (top !== undefined && grid) {
          const origin =
            grid.getBoundingClientRect().top -
            element.getBoundingClientRect().top +
            element.scrollTop;
          element.scrollTop = origin + top - anchor.offset;
          setScrollTop(element.scrollTop);
          return;
        }
        pendingAnchorRef.current = null;
      }
    } else {
      pendingAnchorRef.current = null;
    }
    rememberBrowsingAnchor(element);
  }, [catalogScope, estimatedImageTops, gridItems, rememberBrowsingAnchor, scrollTop]);

  const priorityImageIds = useMemo(() => {
    const ids = new Set<string>();

    if (viewMode !== 'mosaic') {
      const safeColumnCount = Math.max(1, columnCount);
      const estimatedItemHeight =
        viewMode === 'list' ? Math.max(104, thumbnailSize * 0.72) : thumbnailSize;
      const priorityRows = Math.ceil(
        (viewportHeight + IMAGE_GRID_COLUMN_GAP * 2) /
          Math.max(MIN_THUMBNAIL_SIZE, estimatedItemHeight),
      );
      const priorityItemLimit = Math.max(safeColumnCount, safeColumnCount * priorityRows);

      gridItems.slice(0, priorityItemLimit).forEach((item) => {
        if (item.type === 'image') {
          ids.add(item.image.id);
        }
      });

      return ids;
    }

    for (const bucket of columnBuckets) {
      let estimatedTop = 0;

      for (const item of bucket) {
        if (item.type === 'image') {
          if (shouldPriorityLoadImageGridItem({ estimatedTop, viewportHeight })) {
            ids.add(item.image.id);
          }

          estimatedTop +=
            estimateImageGridItemHeight({
              image: item.image,
              thumbnailSize: gridItemWidth,
            }) +
            IMAGE_GRID_CAPTION_HEIGHT +
            IMAGE_GRID_COLUMN_GAP;
          continue;
        }

        estimatedTop += gridItemWidth + IMAGE_GRID_COLUMN_GAP;
      }
    }

    return ids;
  }, [
    columnBuckets,
    columnCount,
    gridItems,
    thumbnailSize,
    gridItemWidth,
    viewportHeight,
    viewMode,
  ]);

  const requestAutoLoadMore = React.useCallback(() => {
    if (!hasMore || isCatalogLoading || !onLoadMore || autoLoadPendingRef.current) return;

    autoLoadPendingRef.current = true;
    const result = onLoadMore();
    if (result && typeof result === 'object' && 'finally' in result) {
      void result.finally(() => {
        autoLoadPendingRef.current = false;
      });
      return;
    }

    window.setTimeout(() => {
      autoLoadPendingRef.current = false;
    }, 350);
  }, [hasMore, isCatalogLoading, onLoadMore]);

  const handleViewModeChange = React.useCallback((nextViewMode: ImageGridViewMode) => {
    setViewMode(nextViewMode);
    setScrollTop(0);
    scrollContainerRef.current?.scrollTo({ top: 0 });
  }, []);

  const handleScroll = React.useCallback(
    (event: React.UIEvent<HTMLDivElement>) => {
      const element = event.currentTarget;
      rememberBrowsingAnchor(element);
      if (scrollRafRef.current !== null) return;

      scrollRafRef.current = requestAnimationFrame(() => {
        scrollRafRef.current = null;
        setScrollTop(element.scrollTop);

        const distanceToEnd = element.scrollHeight - element.scrollTop - element.clientHeight;
        if (distanceToEnd < IMAGE_GRID_VIRTUAL_OVERSCAN_PX * 1.4) {
          requestAutoLoadMore();
        }
      });
    },
    [requestAutoLoadMore, rememberBrowsingAnchor],
  );

  React.useEffect(() => {
    const root = scrollContainerRef.current;
    const target = autoLoadSentinelRef.current;
    if (!root || !target || !hasMore) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          requestAutoLoadMore();
        }
      },
      { root, rootMargin: `${IMAGE_GRID_VIRTUAL_OVERSCAN_PX}px 0px` },
    );

    observer.observe(target);
    return () => observer.disconnect();
  }, [hasMore, requestAutoLoadMore, gridItems.length, viewMode]);

  return {
    selectedImageIdSet,
    organizationImages,
    setOrganizationImages,
    viewMode,
    activeModalImageId,
    selectedImageIds,
    selectedImages,
    isExporting,
    onCompareSelected,
    ...itemHandlers,
    transitioningImageId,
    alwaysShowCardActions,
    priorityImageIds,
    thumbnailSize,
    imageCount,
    generationPlaceholders,
    catalogError,
    onRetryCatalog,
    isCatalogLoading,
    searchQuery,
    showFavoritesOnly,
    showUnorganizedOnly,
    collectionId,
    workspaceId,
    onLibraryFiltersChange,
    onCreate,
    selectedImageCount,
    hiddenSelectedImageCount,
    totalCount,
    sourceImageCount,
    isAllSelected,
    onDeselectAll,
    onSelectAll,
    sortedImages,
    isPartialCatalog,
    onDownloadAll,
    onClearWorkspace,
    onDownloadSelected,
    openConversion,
    onDeleteSelected,
    activeViewOption,
    handleViewModeChange,
    setThumbnailSize,
    sortButtonRef,
    setIsSortMenuOpen,
    activeSortOption,
    isSortMenuOpen,
    sortMenuId,
    sortOrder,
    scrollContainerRef,
    handleScroll,
    gridMeasureRef,
    columnCount,
    virtualColumnBuckets,
    virtualGridWindow,
    gridRows,
    autoLoadSentinelRef,
    hasMore,
    onLoadMore,
    otherWorkspaceImageCount,
  };
}
type ImageGridModel = ReturnType<typeof useImageGrid>;
function ImageGridView({ model }: { model: ImageGridModel }) {
  const { t } = useT();
  const {
    imageCount,
    generationPlaceholders,
    selectedImageCount,
    hiddenSelectedImageCount,
    totalCount,
    scrollContainerRef,
    handleScroll,
    showFavoritesOnly,
    autoLoadSentinelRef,
    hasMore,
    isCatalogLoading,
    catalogError,
    sourceImageCount,
  } = model;

  const emptyContent =
    imageCount === 0 && generationPlaceholders.length === 0 ? (
      <ImageGridEmptyState model={model} />
    ) : null;

  return (
    <div className="w-full h-full relative flex min-h-0 flex-col">
      {/* The live region always announces; it only shows on screen while something is selected. */}
      <p
        className={
          selectedImageCount > 0
            ? 'absolute bottom-2 left-3 z-30 rounded bg-[color:var(--wb-panel)] px-2 py-1 text-xs'
            : 'sr-only'
        }
        role="status"
      >
        {t('library.selectionStatus', {
          selected: selectedImageCount,
          loaded: imageCount,
          count: totalCount,
        })}
        {hiddenSelectedImageCount > 0 &&
          t('library.hiddenSelected', { count: String(hiddenSelectedImageCount) })}
      </p>
      <ImageGridToolbar model={model} />
      {model.organizationImages && (
        <ImageOrganizationDialog
          images={model.organizationImages}
          workspaceId={model.workspaceId}
          onClose={() => model.setOrganizationImages(null)}
          onSaved={model.onRetryCatalog}
        />
      )}
      {emptyContent || (
        <div
          ref={scrollContainerRef}
          onScroll={handleScroll}
          style={{ overflowAnchor: 'none' }}
          className={`custom-scrollbar relative min-h-0 flex-1 overflow-y-auto px-3 pt-3 sm:px-8 ${selectedImageCount > 0 ? 'pb-12' : 'pb-8'}`}
        >
          {showFavoritesOnly && imageCount === 0 && generationPlaceholders.length === 0 && (
            <div className="flex min-h-[45vh] items-center justify-center text-center">
              <div className="rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color-mix(in_srgb,var(--wb-ink)_3%,transparent)] px-4 py-3 text-xs font-semibold text-[color:var(--wb-muted)]">
                {t('library.noFavoritesWorkspace')}
              </div>
            </div>
          )}
          <ImageGridVirtualCells model={model} />
          <div ref={autoLoadSentinelRef} className="h-px w-full" aria-hidden="true" />
          {(hasMore || isCatalogLoading || catalogError || totalCount > sourceImageCount) && (
            <ImageGridPagination model={model} />
          )}
        </div>
      )}
    </div>
  );
}

const SEARCH_COMMIT_DELAY_MS = 250;

/**
 * Keeps typing local and commits the query after a pause or on Enter, so a key is not a URL
 * change and a catalog request. A query that changes from outside (back/forward, the Tags menu,
 * reset) replaces the text.
 */
function LibrarySearchInput({
  query,
  onCommit,
}: {
  query: string;
  onCommit: (query: string) => void;
}) {
  const { t } = useT();
  const [text, setText] = useState(query);
  // The last query this box committed or adopted, so its own commit is not read as an outside change.
  const [seen, setSeen] = useState(query);
  if (query !== seen) {
    setSeen(query);
    setText(query);
  }
  const commit = (next: string) => {
    setSeen(next);
    onCommit(next);
  };
  const commitPending = useEffectEvent(() => commit(text));
  useEffect(() => {
    if (text === seen) return;
    const timer = setTimeout(commitPending, SEARCH_COMMIT_DELAY_MS);
    return () => clearTimeout(timer);
  }, [seen, text]);
  return (
    <Input
      type="search"
      aria-label={t('library.search')}
      placeholder={t('library.searchPlaceholder')}
      title={t('library.searchHint')}
      value={text}
      onChange={(event) => {
        const next = event.target.value;
        setText(next);
        // Clearing the box shows the whole Library at once.
        if (!next) commit(next);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter' && text !== seen) commit(text);
      }}
      className="studio-well"
    />
  );
}

function ImageGridToolbar({ model }: { model: ImageGridModel }) {
  const { t } = useT();
  const {
    searchQuery,
    onLibraryFiltersChange,
    activeViewOption,
    viewMode,
    handleViewModeChange,
    thumbnailSize,
    setThumbnailSize,
    sortButtonRef,
    setIsSortMenuOpen,
    activeSortOption,
    isSortMenuOpen,
    sortMenuId,
    sortOrder,
  } = model;
  return (
    <div className="library-toolbar studio-bar" aria-label={t('library.controls')}>
      <label className="library-search">
        <span className="sr-only">{t('library.search')}</span>
        <LibrarySearchInput query={searchQuery} onCommit={(q) => onLibraryFiltersChange({ q })} />
      </label>
      <div className="library-toolbar-actions" role="toolbar" aria-label={t('library.actions')}>
        <ImageTagsMenu
          workspaceId={model.workspaceId}
          query={searchQuery}
          onQueryChange={(q) => model.onLibraryFiltersChange({ q, unorganized: false })}
        />
        <ImageCollectionsMenu
          workspaceId={model.workspaceId}
          collectionId={model.collectionId}
          selectedImageIds={model.selectedImageIds}
          query={searchQuery}
          favorites={model.showFavoritesOnly}
          unorganized={model.showUnorganizedOnly}
          onOpenCollection={(collection) =>
            model.onLibraryFiltersChange({ collection, unorganized: false })
          }
          onCatalogChanged={model.onRetryCatalog}
        />
        <ImageGridActions model={model} />
        <div
          role="group"
          aria-label={t('library.viewActive', { view: t(activeViewOption.labelKey) })}
          className="flex h-10 items-center gap-1 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-panel)] p-1"
        >
          {IMAGE_GRID_VIEW_OPTIONS.map(({ value, labelKey, descriptionKey, Icon }) => {
            const label = t(labelKey);
            const description = t(descriptionKey);
            const selected = value === viewMode;

            return (
              <Tooltip key={value} content={`${label}: ${description}`} position="bottom">
                <Button
                  variant="ghost"
                  type="button"
                  onClick={() => handleViewModeChange(value)}
                  aria-label={t('library.viewLabel', { view: label })}
                  aria-pressed={selected}
                  className={`studio-segment flex min-h-8 min-w-8 touch-manipulation items-center justify-center rounded-[var(--wb-radius)] transition-[background-color,color,box-shadow] ${
                    selected
                      ? ''
                      : 'text-[color:var(--wb-muted)] hover:bg-[color-mix(in_srgb,var(--wb-ink)_8%,transparent)] hover:text-[color:var(--wb-ink)]'
                  }`}
                >
                  <Icon width={16} height={16} className="pointer-events-none" />
                </Button>
              </Tooltip>
            );
          })}
        </div>
        <Tooltip content={t('library.thumbnailSize')} position="bottom">
          <label className="studio-control flex items-center gap-2 px-2 text-[color:var(--wb-muted)]">
            <Photo width={15} height={15} />
            <Slider
              aria-label={t('library.thumbnailSize')}
              min={MIN_THUMBNAIL_SIZE}
              max={MAX_THUMBNAIL_SIZE}
              step={THUMBNAIL_SIZE_STEP}
              value={thumbnailSize}
              className="w-24 min-w-24"
              onValueChange={(nextValue) => setThumbnailSize(nextValue)}
            />
          </label>
        </Tooltip>
        <div className="relative">
          <Tooltip content={t('library.sortTooltip')} position="bottom">
            <Button
              variant="secondary"
              ref={sortButtonRef}
              type="button"
              onClick={() => setIsSortMenuOpen((open) => !open)}
              aria-label={t('library.sortActive', { label: t(activeSortOption.labelKey) })}
              aria-haspopup="menu"
              aria-expanded={isSortMenuOpen}
              aria-controls={sortMenuId}
              className={`  ${
                isSortMenuOpen
                  ? 'border-[color:var(--wb-line)] bg-[color:var(--wb-bar)]/95 text-[color:var(--wb-ink)]'
                  : 'border-[color:var(--wb-line)] bg-[color:var(--wb-panel)] hover:border-[color:var(--wb-border)] hover:bg-[color:var(--wb-bar)] hover:text-[color:var(--wb-ink)]'
              }`}
            >
              <ArrowUpDown width={16} height={16} />
              <span className="hidden max-w-32 truncate text-[length:var(--wbp-label)] font-semibold tracking-normal lg:inline">
                {t(activeSortOption.labelKey)}
              </span>
            </Button>
          </Tooltip>
          <DemandMountedGsapDropdown
            id={sortMenuId}
            open={isSortMenuOpen}
            onOpenChange={setIsSortMenuOpen}
            triggerRef={sortButtonRef}
            placement="bottom-right"
            className="absolute right-0 top-[calc(100%+0.5rem)] z-50 w-64 overflow-hidden p-1.5"
          >
            <div className="px-2 pb-1 pt-1 text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-dim)]">
              {t('library.sortHeading')}
            </div>
            <div className="grid gap-1">
              {IMAGE_GRID_SORT_OPTIONS.map((option) => {
                const selected = option.value === sortOrder;

                return (
                  <button
                    key={option.value}
                    type="button"
                    role="menuitemradio"
                    aria-checked={selected}
                    data-dropdown-item
                    onClick={() => {
                      onLibraryFiltersChange({ sort: option.value });
                      setIsSortMenuOpen(false);
                    }}
                    className={`flex min-h-11 w-full items-center justify-between gap-3 rounded-[var(--wb-radius)] px-2.5 text-left transition-[background-color,color,transform] ${
                      selected
                        ? 'bg-[color-mix(in_srgb,var(--wb-ink)_8%,transparent)] text-[color:var(--wb-ink)]'
                        : 'text-[color:var(--wb-muted)] hover:bg-[color-mix(in_srgb,var(--wb-ink)_8%,transparent)] hover:text-[color:var(--wb-ink)]'
                    }`}
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-[length:var(--wbp-label)] font-semibold tracking-normal">
                        {t(option.labelKey)}
                      </span>
                      <span className="mt-0.5 block truncate text-[length:var(--wbp-label)] font-semibold normal-case tracking-normal text-[color:var(--wb-dim)]">
                        {t(option.descriptionKey)}
                      </span>
                    </span>
                    {selected ? (
                      <Check width={14} height={14} className="shrink-0 text-accent-ink" />
                    ) : null}
                  </button>
                );
              })}
            </div>
          </DemandMountedGsapDropdown>
        </div>
      </div>
    </div>
  );
}

function ImageGridActions({ model }: { model: ImageGridModel }) {
  const { t } = useT();
  const [suggestionsWorkspace, setSuggestionsWorkspace] = useState<string | null>(null);
  if (suggestionsWorkspace && suggestionsWorkspace !== model.workspaceId)
    setSuggestionsWorkspace(null);
  const {
    imageCount,
    isAllSelected,
    onDeselectAll,
    onSelectAll,
    sortedImages,
    onLibraryFiltersChange,
    showFavoritesOnly,
    showUnorganizedOnly,
    selectedImageCount,
  } = model;
  return (
    <div className="flex items-center gap-1 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-panel)] p-1">
      {(imageCount > 1 || selectedImageCount > 0) && (
        <Tooltip
          content={
            isAllSelected || imageCount === 0
              ? t('library.deselectAll')
              : t('library.selectLoaded', { count: String(imageCount) })
          }
          position="bottom"
        >
          <Button
            type="button"
            variant={isAllSelected ? 'default' : 'secondary'}
            size="icon"
            aria-label={
              isAllSelected || imageCount === 0
                ? t('library.deselectAll')
                : t('library.selectLoaded', { count: String(imageCount) })
            }
            aria-pressed={isAllSelected}
            onClick={(event) => {
              event.stopPropagation();
              (isAllSelected || imageCount === 0
                ? onDeselectAll
                : () => onSelectAll(sortedImages))();
            }}
          >
            {isAllSelected ? (
              <CheckSquare width={16} height={16} className="text-accent-400" />
            ) : (
              <Square width={16} height={16} />
            )}
            {isAllSelected && (
              <span className="absolute -top-0.5 -right-0.5 size-1.5 rounded-full bg-signal" />
            )}
          </Button>
        </Tooltip>
      )}
      <Tooltip content={t('library.favorites')} position="bottom">
        <Toggle
          variant="default"
          className="size-(--control-height) p-0"
          aria-label={t('library.favorites')}
          pressed={showFavoritesOnly}
          onClick={(event) => event.stopPropagation()}
          onPressedChange={(pressed) => onLibraryFiltersChange({ favorites: pressed })}
        >
          {
            <Heart
              width={16}
              height={16}
              fill={showFavoritesOnly ? 'currentColor' : 'none'}
              strokeWidth={2.5}
            />
          }
          {showFavoritesOnly && (
            <span className="absolute -top-0.5 -right-0.5 size-1.5 rounded-full bg-signal" />
          )}
        </Toggle>
      </Tooltip>
      <Tooltip content={t('library.unorganized')} position="bottom">
        <Toggle
          variant="default"
          className="size-(--control-height) p-0"
          aria-label={t('library.unorganized')}
          pressed={showUnorganizedOnly}
          onClick={(event) => event.stopPropagation()}
          onPressedChange={(pressed) => onLibraryFiltersChange({ unorganized: pressed })}
        >
          {<Label width={16} height={16} strokeWidth={2.5} />}
          {showUnorganizedOnly && (
            <span className="absolute -top-0.5 -right-0.5 size-1.5 rounded-full bg-signal" />
          )}
        </Toggle>
      </Tooltip>
      {showUnorganizedOnly && imageCount > 0 && (
        <Tooltip content={t('library.suggest')} position="bottom">
          <Button
            type="button"
            variant="secondary"
            size="icon"
            aria-label={t('library.suggest')}
            aria-pressed={false}
            onClick={(event) => {
              event.stopPropagation();
              (() => setSuggestionsWorkspace(model.workspaceId))();
            }}
          >
            {<FolderPlus width={16} height={16} />}
          </Button>
        </Tooltip>
      )}
      <ImageGridBulkActions model={model} />
      {suggestionsWorkspace === model.workspaceId && (
        <OrganizeSuggestionsDialog
          key={suggestionsWorkspace}
          workspaceId={suggestionsWorkspace}
          onClose={() => setSuggestionsWorkspace(null)}
          onCatalogChanged={model.onRetryCatalog}
        />
      )}
    </div>
  );
}

function ImageGridBulkActions({ model }: { model: ImageGridModel }) {
  const { t } = useT();
  const {
    imageCount,
    sortedImages,
    selectedImages,
    isExporting,
    onCompareSelected,
    selectedImageCount,
    isPartialCatalog,
    onDownloadAll,
    onClearWorkspace,
    onDownloadSelected,
    openConversion,
    onDeleteSelected,
  } = model;
  const [moveWorkspace, setMoveWorkspace] = useState<string | null>(null);
  return (
    <>
      {selectedImageCount === 0 && imageCount > 0 && !isPartialCatalog && (
        <>
          <Tooltip
            content={
              isExporting
                ? t('library.preparingDownload')
                : t('library.downloadCount', { count: String(imageCount) })
            }
            position="bottom"
          >
            <Button
              type="button"
              variant="secondary"
              size="icon"
              aria-label={
                isExporting
                  ? t('library.preparingDownload')
                  : t('library.downloadCount', { count: String(imageCount) })
              }
              aria-pressed={false}
              onClick={(event) => {
                event.stopPropagation();
                (() => onDownloadAll(sortedImages))();
              }}
              disabled={isExporting}
            >
              {<Download width={16} height={16} />}
            </Button>
          </Tooltip>
          <Tooltip content={t('library.archiveWorkspace')} position="bottom">
            <Button
              type="button"
              variant="secondary"
              size="icon"
              className="text-destructive hover:text-destructive"
              aria-label={t('library.archiveWorkspace')}
              aria-pressed={false}
              onClick={(event) => {
                event.stopPropagation();
                onClearWorkspace();
              }}
            >
              {<Trash2 width={16} height={16} />}
            </Button>
          </Tooltip>
        </>
      )}
      {selectedImageCount > 0 && (
        <>
          <Tooltip
            content={t('library.organizeSelected', { count: String(selectedImageCount) })}
            position="bottom"
          >
            <Button
              type="button"
              variant="secondary"
              size="icon"
              aria-label={t('library.organizeSelected', { count: String(selectedImageCount) })}
              aria-pressed={false}
              onClick={(event) => {
                event.stopPropagation();
                (() => model.setOrganizationImages(selectedImages))();
              }}
            >
              {<FolderPlus width={16} height={16} />}
            </Button>
          </Tooltip>
          <Tooltip
            content={t('library.moveSelected', { count: String(selectedImageCount) })}
            position="bottom"
          >
            <Button
              type="button"
              variant="secondary"
              size="icon"
              aria-label={t('library.moveSelected', { count: String(selectedImageCount) })}
              aria-pressed={false}
              onClick={(event) => {
                event.stopPropagation();
                (() => setMoveWorkspace(model.workspaceId))();
              }}
            >
              {<ArrowRight width={16} height={16} />}
            </Button>
          </Tooltip>
          {moveWorkspace === model.workspaceId && (
            <MoveToWorkspaceDialog
              imageIds={model.selectedImageIds}
              workspaceId={model.workspaceId}
              onClose={() => setMoveWorkspace(null)}
              onMoved={() => {
                model.onDeselectAll();
                model.onRetryCatalog?.();
              }}
            />
          )}
          {selectedImages.length >= 2 && onCompareSelected && (
            <Tooltip
              content={
                selectedImages.length > COMPARE_MAX_IMAGES
                  ? t('library.compareLimit', { count: String(COMPARE_MAX_IMAGES) })
                  : t('library.compareCount', { count: String(selectedImages.length) })
              }
              position="bottom"
            >
              <Button
                type="button"
                variant="secondary"
                size="icon"
                aria-label={
                  selectedImages.length > COMPARE_MAX_IMAGES
                    ? t('library.compareLimit', { count: String(COMPARE_MAX_IMAGES) })
                    : t('library.compareCount', { count: String(selectedImages.length) })
                }
                aria-pressed={false}
                onClick={(event) => {
                  event.stopPropagation();
                  onCompareSelected();
                }}
                disabled={selectedImages.length > COMPARE_MAX_IMAGES}
              >
                {<ViewColumns2 width={16} height={16} />}
              </Button>
            </Tooltip>
          )}
          <Tooltip
            content={
              isExporting
                ? t('library.preparingDownload')
                : t('library.downloadSelected', { count: String(selectedImageCount) })
            }
            position="bottom"
          >
            <Button
              type="button"
              variant="secondary"
              size="icon"
              aria-label={
                isExporting
                  ? t('library.preparingDownload')
                  : t('library.downloadSelected', { count: String(selectedImageCount) })
              }
              aria-pressed={false}
              onClick={(event) => {
                event.stopPropagation();
                (() => onDownloadSelected(selectedImages))();
              }}
              disabled={isExporting}
            >
              {<Download width={16} height={16} />}
            </Button>
          </Tooltip>
          {openConversion && (
            <Tooltip
              content={t('library.convertSelected', { count: String(selectedImageCount) })}
              position="bottom"
            >
              <Button
                type="button"
                variant="secondary"
                size="icon"
                aria-label={t('library.convertSelected', { count: String(selectedImageCount) })}
                aria-pressed={false}
                onClick={(event) => {
                  event.stopPropagation();
                  (() => openConversion(selectedImages))();
                }}
              >
                {<Photo width={16} height={16} />}
              </Button>
            </Tooltip>
          )}
          <Tooltip
            content={t('library.archiveSelected', { count: String(selectedImageCount) })}
            position="bottom"
          >
            <Button
              type="button"
              variant="secondary"
              size="icon"
              className="text-destructive hover:text-destructive"
              aria-label={t('library.archiveSelected', { count: String(selectedImageCount) })}
              aria-pressed={false}
              onClick={(event) => {
                event.stopPropagation();
                (() => onDeleteSelected(selectedImages))();
              }}
            >
              {<Trash2 width={16} height={16} />}
            </Button>
          </Tooltip>
        </>
      )}
    </>
  );
}

function ImageGridEmptyState({ model }: { model: ImageGridModel }) {
  const { t } = useT();
  const { catalogError, onRetryCatalog, isCatalogLoading } = model;
  const offline = catalogError === STUDIO_OFFLINE_MESSAGE;
  return (
    <div className="flex h-full w-full items-center justify-center px-6 text-center">
      {catalogError ? (
        <div className="max-w-md rounded-[var(--wb-radius)] border border-rose-500/2 bg-rose-950/20 p-4 text-sm text-[color:var(--wb-danger)] ">
          <div className="font-semibold">
            {offline ? t('library.offlineTitle') : t('library.catalogError')}
          </div>
          <div className="mt-1 text-[color:var(--wb-danger)] ">
            {offline ? t('library.offlineHint') : catalogError}
          </div>
          {onRetryCatalog && (
            <Button
              variant="ghost"
              type="button"
              onClick={onRetryCatalog}
              className="mt-3 rounded-[var(--wb-radius)] border border-rose-300/2 px-3 py-1.5 text-xs font-bold tracking-normal text-[color:var(--wb-danger)]  hover:bg-rose-300/10"
            >
              {t('library.retry')}
            </Button>
          )}
        </div>
      ) : isCatalogLoading ? (
        <p role="status">{t('library.loadingImages')}</p>
      ) : (
        <ImageGridNoMatches model={model} />
      )}
    </div>
  );
}

function ImageGridVirtualCells({ model }: { model: ImageGridModel }) {
  const {
    viewMode,
    activeModalImageId,
    selectedImageIdSet,
    onImageClick,
    onSelectionChange,
    onRegenerate,
    onAddToContext,
    onLoadConfig,
    onDelete,
    onToggleFavorite,
    transitioningImageId,
    alwaysShowCardActions,
    priorityImageIds,
    thumbnailSize,
    gridMeasureRef,
    columnCount,
    virtualColumnBuckets,
    virtualGridWindow,
    gridRows,
  } = model;

  const renderGridItem = (item: GridItem) =>
    item.type === 'placeholder' ? (
      <GenerationPlaceholderItem
        key={item.placeholder.id}
        placeholder={item.placeholder}
        viewMode={viewMode}
      />
    ) : (
      <div
        key={item.image.id}
        className={activeModalImageId === item.image.id ? 'opacity-0' : 'opacity-100'}
      >
        <ImageItem
          workspaceId={model.workspaceId}
          image={item.image}
          isSelected={selectedImageIdSet.has(item.image.id)}
          onImageClick={onImageClick}
          onSelectionChange={onSelectionChange}
          onRegenerate={onRegenerate}
          onAddToContext={onAddToContext}
          onLoadConfig={onLoadConfig}
          onDelete={onDelete}
          onToggleFavorite={onToggleFavorite}
          transitionName={transitioningImageId === item.image.id ? 'master-canvas' : undefined}
          alwaysShowActions={alwaysShowCardActions}
          priorityLoad={priorityImageIds.has(item.image.id)}
          viewMode={viewMode}
          thumbnailSize={thumbnailSize}
        />
      </div>
    );
  return (
    <div
      ref={gridMeasureRef}
      className="grid gap-4"
      style={{
        gridTemplateColumns: resolveImageGridTemplateColumns(columnCount, viewMode),
        alignItems: viewMode === 'mosaic' ? 'start' : 'stretch',
      }}
    >
      {viewMode === 'mosaic' ? (
        virtualColumnBuckets.map(({ window, visibleItems }, columnIndex) => {
          return (
            <div key={columnIndex} className="flex min-w-0 flex-col gap-0">
              {window.beforeHeight > 0 && (
                <div style={{ height: window.beforeHeight }} aria-hidden="true" />
              )}
              {visibleItems.map(renderGridItem)}
              {window.afterHeight > 0 && (
                <div style={{ height: window.afterHeight }} aria-hidden="true" />
              )}
            </div>
          );
        })
      ) : (
        <>
          {virtualGridWindow.beforeHeight > 0 && (
            <div
              style={{
                gridColumn: '1 / -1',
                height: virtualGridWindow.beforeHeight,
              }}
              aria-hidden="true"
            />
          )}
          {gridRows
            .slice(virtualGridWindow.startIndex, virtualGridWindow.endIndex)
            .flatMap((row) => row.items.map(renderGridItem))}
          {virtualGridWindow.afterHeight > 0 && (
            <div
              style={{
                gridColumn: '1 / -1',
                height: virtualGridWindow.afterHeight,
              }}
              aria-hidden="true"
            />
          )}
        </>
      )}
    </div>
  );
}

function ImageGridPagination({ model }: { model: ImageGridModel }) {
  const { t } = useT();
  const {
    sourceImageCount,
    totalCount,
    catalogError,
    hasMore,
    onLoadMore,
    isCatalogLoading,
    onRetryCatalog,
  } = model;

  return (
    <div className="flex flex-col items-center gap-3 py-6 text-center">
      <div className="text-[length:var(--wbp-label)] font-semibold tabular-nums tracking-normal text-[color:var(--wb-muted)]">
        {t('library.loadedCount', { loaded: String(sourceImageCount), total: String(totalCount) })}
      </div>
      {catalogError && (
        <div className="max-w-lg text-xs text-[color:var(--wb-danger)] ">{catalogError}</div>
      )}
      {hasMore && onLoadMore && (
        <Button
          variant="ghost"
          type="button"
          onClick={onLoadMore}
          disabled={isCatalogLoading}
          className="inline-flex items-center gap-2 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color-mix(in_srgb,var(--wb-ink)_6%,transparent)] px-4 py-2 text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-ink)] transition-colors hover:bg-[color-mix(in_srgb,var(--wb-ink)_8%,transparent)] disabled:cursor-not-allowed "
        >
          {isCatalogLoading ? <Loader2 size={18} /> : <RefreshCw width={14} height={14} />}
          {isCatalogLoading ? t('library.loading') : t('library.loadMore')}
        </Button>
      )}
      {!hasMore && catalogError && onRetryCatalog && (
        <Button
          variant="ghost"
          type="button"
          onClick={onRetryCatalog}
          className="rounded-[var(--wb-radius)] border border-rose-300/2 bg-rose-500/10 px-4 py-2 text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-danger)]  hover:bg-rose-500/20"
        >
          {t('library.retry')}
        </Button>
      )}
    </div>
  );
}

function ImageGridNoMatches({ model }: { model: ImageGridModel }) {
  const { t } = useT();
  const {
    searchQuery,
    showFavoritesOnly,
    showUnorganizedOnly,
    collectionId,
    onLibraryFiltersChange,
    onCreate,
    otherWorkspaceImageCount,
  } = model;
  const filtered = Boolean(searchQuery || showFavoritesOnly || showUnorganizedOnly || collectionId);
  if (!filtered && otherWorkspaceImageCount > 0)
    return (
      <div className="max-w-md space-y-3">
        <h2 className="text-lg font-semibold">{t('library.emptyWorkspace')}</h2>
        <p className="text-sm text-[color:var(--wb-muted)]">
          {t('library.emptyWorkspaceHint', { images: formatNumber(otherWorkspaceImageCount) })}
        </p>
        <div className="flex flex-wrap justify-center gap-2">
          <Button
            variant="default"
            type="button"
            onClick={() => window.dispatchEvent(new Event(OPEN_WORKSPACE_SWITCHER))}
            className=" px-4 py-2"
          >
            {t('library.openWorkspaces')}
          </Button>
          <Button variant="secondary" type="button" onClick={onCreate} className=" px-4 py-2">
            {t('library.createImage')}
          </Button>
        </div>
      </div>
    );
  return (
    <div className="max-w-md space-y-3">
      <h2 className="text-lg font-semibold">
        {filtered ? t('library.noMatches') : t('library.startHere')}
      </h2>
      <p className="text-sm text-[color:var(--wb-muted)]">
        {showUnorganizedOnly && (collectionId || parseCatalogSearch(searchQuery).tags.length)
          ? t('library.unorganizedFilterHint')
          : searchQuery
            ? t('library.noResultsQuery', { query: searchQuery })
            : collectionId
              ? t('library.emptyCollection')
              : showFavoritesOnly
                ? t('library.noFavoritesView')
                : showUnorganizedOnly
                  ? t('library.allOrganized')
                  : t('library.createFirst')}
      </p>
      {filtered ? (
        <Button
          variant="secondary"
          type="button"
          onClick={() => {
            onLibraryFiltersChange({
              q: '',
              favorites: false,
              unorganized: false,
              collection: null,
            });
          }}
          className=" px-4 py-2"
        >
          {collectionId && !searchQuery && !showFavoritesOnly && !showUnorganizedOnly
            ? t('library.showAll')
            : t('library.clearFilters')}
        </Button>
      ) : (
        <Button variant="secondary" type="button" onClick={onCreate} className=" px-4 py-2">
          {t('library.createImage')}
        </Button>
      )}
    </div>
  );
}
