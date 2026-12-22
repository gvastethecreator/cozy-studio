import { ProviderBadge } from './ProviderBadge';
import { imageProvider } from '../lib/providerBrand';
import { useExtensionBadges } from './extensions/ViewActions';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Slider } from '@/components/ui/Slider';
import { formatBytes, formatDate, formatNumber, formatTime, t, useT } from '../lib/i18n';
import { AnimatePresence } from '../lib/gsapMotion';
import { OPEN_WORKSPACE_SWITCHER } from '../lib/workspaceLifecycle';
import { openStudioSettings } from '../lib/studioSettingsDomains';
import { EmptyState, openStudioView, type EmptyStateAction } from './EmptyState';
import type { MessageKey } from '../lib/i18n/en';
import type { LibraryFilters, LibraryOriginFilter } from '../hooks/useLibraryUrlState';
import { CozyLoader as Loader2, CozyMascot } from './CozyMascot';
import { WorkspaceMark } from './workspaces/WorkspaceMark';
import React, {
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  useMemo,
  useSyncExternalStore,
} from 'react';
import type { GeneratedImageWithConfig, ImageGenerationConfig, Workspace } from '../types';
import {
  IconDownloadFilled as Download,
  IconCirclePlusFilled as PlusCircle,
  IconRefresh as RefreshCw,
  IconTrash as TrashOutline,
  IconTrashFilled as Trash2,
  IconCheck as Check,
  IconCopyFilled as Copy,
  IconHeart as Heart,
  IconHeartFilled as HeartSolid,
  IconTagFilled as Label,
  IconPhotoOff as ImageOff,
  IconPhotoFilled as Photo,
  IconCube as Cube,
  IconArrowsSort as ArrowUpDown,
  IconLayoutGridFilled as LayoutGrid,
  IconColumns3 as LayoutCollage,
  IconList as LayoutList,
  IconPolaroid as LayoutCards,
  IconSquareCheckFilled as CheckSquare,
  IconSquare as Square,
  IconLayoutColumns as ViewColumns2,
  IconFolderPlus as FolderPlus,
  IconArrowRight as ArrowRight,
  IconDots as MoreHoriz,
  IconTextCaption as TitleCaption,
  IconFolder as FolderOutline,
  IconAlertTriangle as EmptyAlertIcon,
  IconFilter as EmptyFilterIcon,
  IconSearch as EmptySearchIcon,
  IconLayoutSidebarRight as SidebarRight,
  IconCursorText as RenameIcon,
} from '@tabler/icons-react';
import { writeCatalogImageDrag } from '../lib/catalogImageDrag';
import {
  libraryActionExtensions,
  openExtensionView,
  extensionActions,
  runExtensionAction,
  useCodeExtensions,
} from '../lib/codeExtensionState';
import { ImageActionsMenu } from './ImageActionsMenu';
import { COMPARE_MAX_IMAGES } from './ImageComparison';
import { ImageTagsMenu, ImageCollectionsMenu } from './ImageCollectionsMenu';
import { LibraryColorMenu } from './LibraryColorMenu';
import { LibraryRankedSearch } from './LibraryRankedSearch';
import type { RankedQuery } from '../packages/shared/src/catalogRanked';
import {
  clearedLibraryFilters,
  LibraryFilterBar,
  libraryFilterChips,
  useLibraryViewCounts,
} from './LibraryActiveFilters';
import { tagChipProps } from '../lib/tagColor';
import {
  MAX_CATALOG_SELECT_IDS,
  parseCatalogSearch,
  type CatalogMoveResult,
  type CatalogTrashSummaryFacet,
} from '../packages/shared/src';
import { ImageOrganizationDialog } from './ImageOrganizationDialog';
import { LibraryDetailsPanel } from './LibraryDetailsPanel';
import { LibraryLoadingGrid } from './LibraryLoadingGrid';
import { StudioOffline } from './StudioOffline';
import { MoveToWorkspaceDialog } from './MoveToWorkspaceDialog';
import { OrganizeSuggestionsDialog } from './OrganizeSuggestionsDialog';
import { Menu, MenuContent, MenuItem, MenuTrigger, MenuRadioGroup, MenuRadioItem } from './ui/menu';
import { BatchActionsBar, type BatchAction, type BatchNotice } from './ui/batch-actions-bar';
import { copyImageToClipboard, downloadImage, generateSmartFilename } from '../utils/fileUtils';
import Tooltip from './StudioTooltip';
import {
  getCatalogImageDetail,
  moveCatalogImages,
  queryCatalogIds,
  restoreCatalogByFilter,
} from '../services/studio-api/catalog';
import { studioOfflineMessage } from '../services/studio-api/http';
import { catalogImageOriginalUrl } from '../services/studio-api/imageRecipe';
import { buildGenerationConfigFromCatalogImage } from '../utils/catalogImageGenerationConfig';
import { useToastUi } from '../contexts/GlobalContext';
import { useImageConversion } from '../contexts/ImageConversionContext';
import { useImageRename } from '../contexts/ImageRenameContext';
import { extensionIcon } from '../lib/extensionIcons';
import { libraryCardTitle } from '../lib/libraryCardTitle';
import { requestReferenceMenu } from '../lib/referenceMenuRequest';
import { isSourceTag } from '../lib/sourceTags';
import { readLibraryImageFacts } from '../lib/libraryCardMeta';
import { useLatestRef } from '../hooks/useLatestRef';
import { useLocalStorage } from '../hooks/useLocalStorage';
import { useCatalogOrganization } from '../hooks/useCatalogOrganization';
import { useGridMarquee } from '../hooks/useGridMarquee';
import {
  shouldAlwaysShowCatalogCardActions,
  shouldMountCatalogCardActions,
} from '../lib/catalogCardActionSurface';
import {
  computeImageGridLayout,
  type ImageGridLayout,
  type QuantizedImageGridWindow,
  resolveImageGridAnchor,
  resolveImageGridRangeIds,
  resolveQuantizedImageGridWindow,
  selectImageGridIdsInRect,
} from '../lib/imageGridLayout';
import { resolveCatalogThumbnailSrcSet } from '../lib/studioCatalogImageAdapter';
import {
  IMAGE_GRID_GAP_BY_SPACING,
  IMAGE_GRID_VIRTUAL_OVERSCAN_PX,
  LIBRARY_VIEW_PREFERENCES_KEY,
  readLibraryViewPreferences,
  type LibraryViewPreferences,
  MAX_THUMBNAIL_SIZE,
  MIN_THUMBNAIL_SIZE,
  THUMBNAIL_SIZE_STEP,
  resolveImageGridCaptionHeight,
  isWideImageGridFrame,
  resolveImageGridAspectRatio,
  resolveImageGridIntrinsicSize,
  resolveImageGridListThumbnailSize,
  shouldPriorityLoadImageGridItem,
  type ImageGridSortOption,
  type ImageGridTitleMode,
  type ImageGridViewMode,
} from '../lib/imageGridPresentation';

type SelectionModifiers = Pick<React.MouseEvent, 'shiftKey' | 'ctrlKey' | 'metaKey'>;

interface ImageCardStaticLabels {
  untitledImage: string;
  unavailable: string;
  badgeInput: string;
  badgeImported: string;
  badgeFavorite: string;
  badgeModel: string;
  cardSelected: string;
  originOutputs: string;
  rowPlainCreate: string;
  rowUnorganized: string;
}

/** Preserves Library scroll position across view switches (e.g. Library -> Create -> Library). */
const SAVED_LIBRARY_SCROLL = new Map<
  string,
  { scrollTop: number; anchorId?: string; anchorOffset?: number }
>();
const MAX_SAVED_LIBRARY_SCROLL = 20;
/** Longest gap between the two clicks of a double click that the grid follows. */
const DOUBLE_CLICK_MS = 700;

function saveLibraryScroll(
  scope: string,
  entry: { scrollTop: number; anchorId?: string; anchorOffset?: number } | null,
) {
  if (!entry || entry.scrollTop <= 0) {
    SAVED_LIBRARY_SCROLL.delete(scope);
    return;
  }
  if (!SAVED_LIBRARY_SCROLL.has(scope) && SAVED_LIBRARY_SCROLL.size >= MAX_SAVED_LIBRARY_SCROLL) {
    const oldest = SAVED_LIBRARY_SCROLL.keys().next().value;
    if (oldest !== undefined) SAVED_LIBRARY_SCROLL.delete(oldest);
  }
  SAVED_LIBRARY_SCROLL.set(scope, entry);
}

interface ImageItemProps {
  workspaceId: string;
  imageWorkspace?: Workspace;
  isAllWorkspaces?: boolean;
  isTrash?: boolean;
  extensionBadge?: string;
  onRestoreImage?: (id: string) => void;
  onPurgeImage?: (id: string) => void;
  image: GeneratedImageWithConfig;
  isSelected: boolean;
  onImageClick: (
    image: GeneratedImageWithConfig,
    rect: DOMRect,
    modifiers: SelectionModifiers,
  ) => void;
  /** Double click or Enter: the image viewer. */
  onImageOpen: (image: GeneratedImageWithConfig, rect: DOMRect) => void;
  onSelectionChange: (id: string, selected: boolean) => void;
  onRegenerate: (config: ImageGenerationConfig) => void;
  onAddToContext: (image: GeneratedImageWithConfig) => void;
  onLoadConfig: (config: ImageGenerationConfig) => void;
  onLoadFromImage?: (id: string) => void | Promise<unknown>;
  onDelete: (id: string) => void;
  onToggleFavorite: (id: string) => void;
  alwaysShowActions?: boolean;
  priorityLoad?: boolean;
  viewMode: ImageGridViewMode;
  thumbnailSize: number;
  itemWidth?: number;
  itemHeight?: number;
  /** Grid and Mosaic: title under the image, or over it on hover and focus. */
  titleMode?: ImageGridTitleMode;
  /** Tag name → color, for the tag chips in Rows. */
  tagColors?: ReadonlyMap<string, string | null>;
  isCoarsePointer: boolean;
  isScrollingRef: React.RefObject<boolean>;
  isHoveredAfterScroll: boolean;
  onClearScrollHover: (id: string) => void;
  language: string;
  labels: ImageCardStaticLabels;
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

const IMAGE_GRID_SORT_OPTIONS = [
  {
    value: 'deleted_desc',
    labelKey: 'library.sort.deletedDesc',
  },
  {
    value: 'desc',
    labelKey: 'library.sort.newest',
  },
  {
    value: 'asc',
    labelKey: 'library.sort.oldest',
  },
  {
    value: 'prompt',
    labelKey: 'library.sort.prompt',
  },
  {
    value: 'prompt_desc',
    labelKey: 'library.sort.promptDesc',
  },
  {
    value: 'ratio',
    labelKey: 'library.sort.ratio',
  },
  {
    value: 'color',
    labelKey: 'library.sort.color',
  },
  {
    value: 'id',
    labelKey: 'library.sort.id',
  },
] satisfies Array<{
  value: ImageGridSortOption;
  labelKey: MessageKey;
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

export interface ImageGridProps {
  ranked?: RankedQuery;
  onRankedChange?: (query: RankedQuery | null) => void;
  images: GeneratedImageWithConfig[];
  selectedImageIds: string[];
  selectedImages: GeneratedImageWithConfig[];
  isExporting?: boolean;
  onCompareSelected?: () => void;
  onImageClick: (image: GeneratedImageWithConfig, rect: DOMRect) => void;
  onSelectionChange: (id: string, selected: boolean) => void;
  onSelectIds: (ids: string[], mode: 'replace' | 'add') => void;
  onRegenerate: (config: ImageGenerationConfig) => void;
  onAddToContext: (image: GeneratedImageWithConfig) => void;
  onLoadConfig: (config: ImageGenerationConfig) => void;
  onLoadFromImage?: (id: string) => void | Promise<unknown>;
  onDelete: (id: string) => void;
  onToggleFavorite: (id: string) => void;
  activeModalImageId?: string | null;
  onSelectAll: (images: GeneratedImageWithConfig[]) => void;
  onDeselectAll: () => void;
  onDownloadSelected: (images: GeneratedImageWithConfig[]) => void;
  onDownloadAll: (images: GeneratedImageWithConfig[]) => void;
  onDeleteSelected: (imageIds: string[]) => void | Promise<unknown>;
  /** Resolves to the number of images restored, or null when the request failed. */
  onRestoreSelected?: (imageIds: string[]) => Promise<number | null>;
  onPurgeSelected?: (imageIds: string[]) => Promise<boolean>;
  onEmptyTrash?: () => void;
  trashSummary?: CatalogTrashSummaryFacet | null;
  onClearWorkspace: () => void;
  workspaceId: string;
  libraryFilters: LibraryFilters;
  onLibraryFiltersChange: (filters: Partial<LibraryFilters>) => void;
  onCreate?: () => void;
  catalogTotal?: number;
  /** Images whose palette Studio is still reading for the active color filter or sort. */
  catalogColorPending?: number;
  hasMore?: boolean;
  isCatalogLoading?: boolean;
  catalogError?: string | null;
  onLoadMore?: () => void | Promise<void>;
  onRetryCatalog?: () => void;
  /** Images in the other workspaces; an empty workspace then says so instead of "first run". */
  otherWorkspaceImageCount?: number;
  workspaceAccent?: import('../packages/shared/src/workspaceContracts').WorkspaceAccent | null;
  workspaces?: Workspace[];
  /** Selecting images opens the details panel; off, the floating action bar acts on them. */
  detailsPanel?: boolean;
  onDetailsPanelChange?: (next: boolean) => void;
}

/** One description for every card: what a click does is the card's pressed state. */
const LIBRARY_CARD_HINT_ID = 'library-card-hint';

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

/** The theme writes the Spacing preference on the root (`data-spacing`), previews included. */
function subscribeSpacing(onStoreChange: () => void) {
  if (typeof document === 'undefined') return () => undefined;
  const observer = new MutationObserver(onStoreChange);
  observer.observe(document.documentElement, { attributeFilter: ['data-spacing'] });
  return () => observer.disconnect();
}

function getSpacingGapSnapshot() {
  const spacing = typeof document === 'undefined' ? '' : document.documentElement.dataset.spacing;
  return spacing === 'comfortable' || spacing === 'spacious'
    ? IMAGE_GRID_GAP_BY_SPACING[spacing]
    : IMAGE_GRID_GAP_BY_SPACING.tight;
}

function useSpacingGridGap() {
  return useSyncExternalStore(subscribeSpacing, getSpacingGapSnapshot, getSpacingGapSnapshot);
}

export const ImageGrid: React.FC<ImageGridProps> = React.memo((props) => {
  const model = useImageGrid(props);
  return <ImageGridView model={model} />;
});

export function formatRelativeDeletedLabel(deletedAt?: string | null): string | null {
  if (!deletedAt) return null;
  const ms = Date.parse(deletedAt);
  if (!Number.isFinite(ms)) return null;
  const days = Math.max(0, Math.floor((Date.now() - ms) / 86_400_000));
  if (days === 0) return t('library.trash.deletedToday');
  if (days === 1) return t('library.trash.deletedYesterday');
  return t('library.trash.deletedDaysAgo', { days: String(days) });
}

function useImageItem(props: ImageItemProps) {
  const {
    image,
    isSelected,
    onImageClick,
    onImageOpen,
    onSelectionChange,
    onRegenerate,
    onAddToContext,
    onLoadConfig,
    onDelete,
    onToggleFavorite,
    alwaysShowActions = false,
    priorityLoad = false,
    viewMode,
    thumbnailSize,
    itemWidth,
    itemHeight,
    isCoarsePointer,
    isScrollingRef,
    isHoveredAfterScroll,
    onClearScrollHover,
    labels,
  } = props;
  const itemRef = useRef<HTMLDivElement>(null);
  const [isActionSurfaceActive, setIsActionSurfaceActive] = useState(false);
  const [isActionSurfaceFocused, setIsActionSurfaceFocused] = useState(false);
  const [isActionMenuOpen, setIsActionMenuOpen] = useState(false);
  const [actionMenuPoint, setActionMenuPoint] = useState<{ x: number; y: number } | null>(null);
  const actionMenuTriggerRef = useRef<HTMLButtonElement>(null);
  const primaryImageSrc = image.thumbnail || image.src;
  const thumbnailSrcSet = resolveCatalogThumbnailSrcSet(image.sourceUrl);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const imageSrc = primaryImageSrc;
  const imageLoadFailed = failedSrc === primaryImageSrc;
  const imageAspectRatio = resolveImageGridAspectRatio(image);
  const imageIntrinsicSize = resolveImageGridIntrinsicSize(image);
  // The card toolbar is hidden unless hovered, focused, or its menu is open.
  const shouldMountActions = shouldMountCatalogCardActions({
    alwaysShowActions,
    isActionSurfaceActive:
      isActionSurfaceActive || isHoveredAfterScroll || isActionSurfaceFocused || isActionMenuOpen,
    isSelected: false,
  });
  const isGridView = viewMode === 'grid';
  const isListView = viewMode === 'list';
  const frameAspectRatio = isGridView || isListView ? '1 / 1' : imageAspectRatio;
  const listThumbnailSize = resolveImageGridListThumbnailSize(thumbnailSize);
  const thumbnailSizes = `${Math.round(isListView ? listThumbnailSize : (itemWidth ?? thumbnailSize))}px`;
  const promptText = image.config.prompt?.trim() || labels.untitledImage;
  const titleText = libraryCardTitle(image);
  const facts = readLibraryImageFacts(image);
  const relativeDeleted = props.isTrash ? formatRelativeDeletedLabel(image.deletedAt) : null;
  const metaItems = [
    relativeDeleted,
    facts.resolution || (image.providerId ? image.config.aspectRatio : null),
    facts.fileSize,
    facts.format,
  ].filter((value): value is string => Boolean(value));
  const factsLine = [relativeDeleted, facts.resolution, facts.fileSize, facts.format]
    .filter(Boolean)
    .join(' · ');

  const handleImageError = () => {
    setFailedSrc(primaryImageSrc);
  };

  const handleSelectClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    onSelectionChange(image.id, !isSelected);
  };

  const handleImageClick = (event: React.MouseEvent) => {
    if (itemRef.current) {
      onImageClick(image, itemRef.current.getBoundingClientRect(), {
        shiftKey: event.shiftKey,
        ctrlKey: event.ctrlKey,
        metaKey: event.metaKey,
      });
    }
  };

  const handleImageOpen = (event: React.SyntheticEvent) => {
    event.stopPropagation();
    if (itemRef.current) onImageOpen(image, itemRef.current.getBoundingClientRect());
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
      return;
    }
    // Enter on the card opens the viewer; Space keeps toggling the selection.
    const target = event.target as HTMLElement;
    if (
      event.key === 'Enter' &&
      !event.shiftKey &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey &&
      target.matches('[aria-pressed]') &&
      target.dataset.cardOpen !== undefined
    ) {
      event.preventDefault();
      handleImageOpen(event);
    }
  };

  const handleMouseEnter = () => {
    if (!isScrollingRef.current) setIsActionSurfaceActive(true);
  };

  const handleMouseMove = () => {
    if (!isScrollingRef.current && !isActionSurfaceActive) setIsActionSurfaceActive(true);
  };

  const handleMouseLeave = () => {
    if (isActionSurfaceActive) setIsActionSurfaceActive(false);
    if (isHoveredAfterScroll) onClearScrollHover(image.id);
  };

  const handleDragStart = (event: React.DragEvent) => {
    if (event.altKey || props.isTrash) return;
    writeCatalogImageDrag(event, image.id);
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

  return {
    frameAspectRatio,
    workspaceId: props.workspaceId,
    isAllWorkspaces: props.isAllWorkspaces,
    isTrash: props.isTrash,
    extensionBadge: props.extensionBadge,
    onRestoreImage: props.onRestoreImage,
    onPurgeImage: props.onPurgeImage,
    imageWorkspace: props.imageWorkspace,
    imageLoadFailed,
    imageSrc,
    thumbnailSrcSet,
    thumbnailSizes,
    imageIntrinsicSize,
    priorityLoad,
    handleImageError,
    metaItems,
    facts,
    factsLine,
    relativeDeleted,
    titleMode: props.titleMode ?? 'always',
    tagColors: props.tagColors,
    onAddToContext,
    image,
    onToggleFavorite,
    handleSelectClick,
    isSelected,
    actionMenuTriggerRef,
    actionMenuPoint,
    setActionMenuPoint,
    isActionMenuOpen,
    setIsActionMenuOpen,
    viewMode,
    itemHeight,
    onLoadConfig,
    onLoadFromImage: props.onLoadFromImage,
    onRegenerate,
    onDelete,
    isListView,
    itemRef,
    handleContextMenu,
    handleCardKeyDown,
    handleMouseEnter,
    handleMouseMove,
    handleMouseLeave,
    handleDragStart,
    handleFocusCapture,
    handleBlurCapture,
    handleImageClick,
    handleImageOpen,
    listThumbnailSize,
    promptText,
    titleText,
    shouldMountActions,
    isCoarsePointer,
    labels,
  };
}
type ImageItemModel = ReturnType<typeof useImageItem>;

function LibraryRowCell({ col, lines }: { col: string; lines: React.ReactNode[] }) {
  const [primary = '—', secondary] = lines;
  return (
    <div className="library-row-cell" data-col={col}>
      <span
        className="library-row-primary"
        data-tooltip={typeof primary === 'string' ? primary : undefined}
      >
        {primary}
      </span>
      {secondary ? (
        <span
          className="library-row-secondary"
          data-tooltip={typeof secondary === 'string' ? secondary : undefined}
        >
          {secondary}
        </span>
      ) : null}
    </div>
  );
}

function ImageItemView({ model }: { model: ImageItemModel }) {
  const {
    frameAspectRatio,
    imageLoadFailed,
    imageSrc,
    thumbnailSrcSet,
    thumbnailSizes,
    imageIntrinsicSize,
    priorityLoad,
    handleImageError,
    metaItems,
    isListView,
    itemRef,
    handleContextMenu,
    handleCardKeyDown,
    handleMouseEnter,
    handleMouseMove,
    handleMouseLeave,
    handleDragStart,
    handleFocusCapture,
    handleBlurCapture,
    isSelected,
    handleImageClick,
    handleImageOpen,
    image,
    listThumbnailSize,
    promptText,
    titleText,
    viewMode,
    itemHeight,
    isActionMenuOpen,
    shouldMountActions,
    isCoarsePointer,
    facts,
    factsLine,
    relativeDeleted,
    labels,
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
      ...style,
    };

    return imageLoadFailed ? (
      <div
        className={`${frameClassName} flex items-center justify-center text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-dim)]`}
        style={frameStyle}
        aria-label={labels.unavailable}
      >
        <ImageOff width={20} height={20} aria-hidden="true" />
      </div>
    ) : (
      <span className={frameClassName} style={frameStyle}>
        <img
          src={imageSrc}
          srcSet={thumbnailSrcSet}
          sizes={thumbnailSrcSet ? thumbnailSizes : undefined}
          alt=""
          width={imageIntrinsicSize.width}
          height={imageIntrinsicSize.height}
          loading="eager"
          fetchPriority={priorityLoad ? 'high' : 'auto'}
          decoding="async"
          onError={handleImageError}
          className={imageClassName}
        />
      </span>
    );
  };

  const statusLabel = !model.isTrash && model.extensionBadge;
  const metadataLine = <div className="library-card-facts">{metaItems.join(' · ')}</div>;

  const originBadge =
    image.origin === 'input'
      ? labels.badgeInput
      : image.origin === 'imported'
        ? labels.badgeImported
        : null;

  if (isListView) {
    const workspaceName = model.imageWorkspace?.name || labels.originOutputs;
    const imageTags = image.tags ?? [];
    const tags = imageTags.filter((tag) => !isSourceTag(tag, imageTags));
    const collections = image.collectionNames ?? [];
    const hiddenChipCount = Math.max(0, tags.length - 3) + Math.max(0, collections.length - 2);
    const createdDate = formatDate(image.createdAt, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
    const createdTime = formatTime(image.createdAt, { hour: '2-digit', minute: '2-digit' });
    // Each column starts with what is known, and one dash stands for a column with nothing.
    const fileLines = (
      facts.resolution
        ? [facts.resolution, [facts.fileSize, facts.format].filter(Boolean).join(' · ')]
        : [facts.format, facts.fileSize]
    ).filter(Boolean);
    const sourceName = image.providerId ? <ProviderBadge {...imageProvider(image)} /> : originBadge;
    const sourceLines = [sourceName, facts.model ?? image.importedFrom?.label].filter(Boolean);
    const recipeLines = [
      facts.recipe ?? (image.providerId ? labels.rowPlainCreate : null),
      facts.style,
    ].filter(Boolean);
    // The Provider column already says it.
    const rowBadge = originBadge === sourceName ? null : originBadge;
    const showPrompt =
      Boolean(image.config.prompt?.trim()) &&
      promptText !== titleText &&
      !titleText.endsWith(promptText);
    return (
      <div
        ref={itemRef}
        data-catalog-image-id={image.id}
        draggable={!model.isTrash}
        onDragStart={handleDragStart}
        onContextMenu={handleContextMenu}
        onKeyDown={handleCardKeyDown}
        onMouseEnter={handleMouseEnter}
        onMouseMove={handleMouseMove}
        onMouseLeave={handleMouseLeave}
        onFocusCapture={handleFocusCapture}
        onBlurCapture={handleBlurCapture}
        data-selected={isSelected}
        data-menu-open={isActionMenuOpen}
        className="library-row group"
      >
        <div
          className="library-row-grid"
          role="presentation"
          onClick={handleImageClick}
          onDoubleClick={handleImageOpen}
        >
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              handleImageClick(event);
            }}
            onDoubleClick={handleImageOpen}
            aria-label={titleText}
            aria-describedby={LIBRARY_CARD_HINT_ID}
            aria-pressed={isSelected}
            data-card-open=""
            data-tooltip-off
            className="library-row-main cursor-pointer"
          >
            {renderImageFrame({
              frameClassName: 'library-row-thumb',
              style: { width: listThumbnailSize, height: listThumbnailSize },
            })}
            <span className="library-row-name">
              <span className="library-row-title-line">
                <span className="library-row-title" data-tooltip={promptText}>
                  {titleText}
                </span>
                {image.isFavorite ? (
                  <HeartSolid
                    className="library-row-favorite"
                    width={12}
                    height={12}
                    aria-label={labels.badgeFavorite}
                  />
                ) : null}
                {rowBadge ? <Badge className="library-chip">{rowBadge}</Badge> : null}
                {statusLabel ? (
                  <Badge className="library-chip" tone="accent">
                    {statusLabel}
                  </Badge>
                ) : null}
                {image.hasModel ? (
                  <Badge className="library-chip">
                    <Cube width={12} height={12} aria-hidden="true" />
                    {labels.badgeModel}
                  </Badge>
                ) : null}
              </span>
              {showPrompt ? <span className="library-row-prompt">{promptText}</span> : null}
              <span className="library-row-folded">
                <span data-fold="3">
                  {[facts.resolution, facts.fileSize, facts.format].filter(Boolean).join(' · ')}
                </span>
                <span data-fold="2">
                  {sourceName}
                  {facts.model && (sourceName ? ` · ${facts.model}` : facts.model)}
                </span>
                <span data-fold="1">
                  {[...recipeLines, relativeDeleted ?? createdDate].join(' · ')}
                </span>
              </span>
            </span>
          </button>
          <LibraryRowCell col="file" lines={fileLines} />
          <LibraryRowCell col="source" lines={sourceLines} />
          <LibraryRowCell col="recipe" lines={recipeLines} />
          <div className="library-row-cell" data-col="organize">
            <span className="library-row-primary library-row-workspace">
              <WorkspaceMark
                accent={model.imageWorkspace?.accent}
                emoji={model.imageWorkspace?.emoji}
                size="xs"
              />
              <span className="truncate">{workspaceName}</span>
            </span>
            <span className="library-row-chips">
              {tags.length === 0 && collections.length === 0 ? (
                <span className="library-row-secondary">{labels.rowUnorganized}</span>
              ) : null}
              {tags.slice(0, 3).map((tag) => (
                <Badge
                  key={`tag-${tag}`}
                  className="library-chip"
                  data-kind="tag"
                  {...tagChipProps(model.tagColors?.get(tag))}
                >
                  {model.tagColors?.get(tag) ? null : (
                    <span className="library-chip-dot" aria-hidden="true" />
                  )}
                  {tag}
                </Badge>
              ))}
              {collections.slice(0, 2).map((name) => (
                <Badge key={`collection-${name}`} className="library-chip" data-kind="collection">
                  <FolderOutline width={11} height={11} aria-hidden="true" />
                  {name}
                </Badge>
              ))}
              {hiddenChipCount > 0 ? (
                <span className="library-row-secondary">+{hiddenChipCount}</span>
              ) : null}
            </span>
          </div>
          <div className="library-row-cell" data-col="created">
            <span className="library-row-primary">{relativeDeleted ?? createdDate}</span>
            <span className="library-row-secondary">{createdTime}</span>
          </div>
        </div>
        <div className="library-row-actions">
          {shouldMountActions || isCoarsePointer ? (
            <ImageItemActions model={model} compact={false} />
          ) : null}
        </div>
        {isSelected ? (
          <span className="library-row-selected-mark" aria-hidden="true">
            <Check width={12} height={12} />
          </span>
        ) : null}
      </div>
    );
  }

  const titleMode = model.titleMode;
  const captionHeight = resolveImageGridCaptionHeight(viewMode, titleMode);
  const isCards = viewMode === 'cards';
  const captionKind = isCards ? 'full' : titleMode === 'hover' ? 'overlay' : 'compact';
  // A hover title floats over the image, so a wide frame keeps its toolbar on the image too.
  const toolbarPlacement =
    captionKind !== 'overlay' && isWideImageGridFrame(image, viewMode) ? 'caption' : 'image';
  const frameHeight = itemHeight !== undefined ? itemHeight - captionHeight - 2 : undefined;
  const isShortFrame = frameHeight !== undefined && frameHeight <= 80;

  return (
    <div
      ref={itemRef}
      data-catalog-image-id={image.id}
      draggable={!model.isTrash}
      onDragStart={handleDragStart}
      onContextMenu={handleContextMenu}
      onKeyDown={handleCardKeyDown}
      onMouseEnter={handleMouseEnter}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      onFocusCapture={handleFocusCapture}
      onBlurCapture={handleBlurCapture}
      data-toolbar={toolbarPlacement}
      data-short-toolbar={toolbarPlacement === 'image' && isShortFrame ? 'true' : undefined}
      data-short-frame={captionKind === 'overlay' && isShortFrame ? 'true' : undefined}
      data-menu-open={isActionMenuOpen}
      data-caption={captionKind}
      data-selected={isSelected}
      className={`library-card group relative flex h-full min-w-0 flex-col rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] text-left ${
        isSelected
          ? 'bg-accent-tint z-10'
          : 'bg-[color:var(--wb-panel)] hover:border-[color:var(--wb-border)]'
      }`}
      style={
        captionHeight > 0
          ? { ['--library-caption-height' as string]: `${captionHeight}px` }
          : undefined
      }
    >
      <div className="library-card-frame relative min-h-0 flex-1 overflow-hidden rounded-t-[var(--wb-radius)]">
        <button
          type="button"
          onClick={handleImageClick}
          onDoubleClick={handleImageOpen}
          aria-label={titleText}
          aria-describedby={LIBRARY_CARD_HINT_ID}
          aria-pressed={isSelected}
          data-card-open=""
          data-tooltip-off
          className="block h-full min-h-0 w-full cursor-pointer appearance-none border-none bg-transparent p-0 text-left"
        >
          {renderImageFrame({
            // The layout model sizes the card; the frame fills what the caption leaves.
            frameClassName:
              'library-card-image block h-full w-full overflow-hidden ring-1 ring-inset ring-white/10',
            imageClassName: 'block h-full w-full cursor-pointer object-contain',
            style: { aspectRatio: 'auto' },
          })}
        </button>
        {isSelected ? (
          <span className="catalog-selected-mark" aria-label={labels.cardSelected}>
            <Check width={14} height={14} />
          </span>
        ) : null}
        {image.origin === 'input' && !isCards ? (
          <span className="library-card-origin-badge">{labels.badgeInput}</span>
        ) : null}
        {captionKind === 'overlay' && image.providerId ? (
          <span
            className="library-card-provider"
            onClick={handleImageClick}
            onDoubleClick={handleImageOpen}
          >
            <ProviderBadge {...imageProvider(image)} iconOnly />
          </span>
        ) : null}
        {statusLabel ? (
          <span className="library-card-origin-badge is-status" data-tooltip={statusLabel}>
            <span className="truncate">{statusLabel}</span>
          </span>
        ) : null}
        {image.hasModel ? (
          <span
            className="library-card-model-badge"
            role="img"
            aria-label={labels.badgeModel}
            data-tooltip={labels.badgeModel}
            onClick={handleImageClick}
            onDoubleClick={handleImageOpen}
          >
            <Cube width={14} height={14} aria-hidden="true" />
          </span>
        ) : null}
        {captionKind === 'overlay' ? (
          <div className="library-card-overlay-caption" data-tooltip={promptText}>
            <span className="library-card-caption-title">{titleText}</span>
            {metadataLine}
          </div>
        ) : null}
        {(model.isAllWorkspaces || model.isTrash) && model.imageWorkspace ? (
          <span
            className="library-card-workspace-badge"
            data-tooltip={model.imageWorkspace.name || labels.originOutputs}
          >
            <WorkspaceMark
              accent={model.imageWorkspace.accent}
              emoji={model.imageWorkspace.emoji}
              size="xs"
            />
            <span className="truncate">{model.imageWorkspace.name || labels.originOutputs}</span>
          </span>
        ) : null}
      </div>
      <div className="library-card-toolbar">
        {shouldMountActions || isCoarsePointer ? <ImageItemActions model={model} compact /> : null}
      </div>
      {captionKind === 'overlay' ? null : (
        <div
          className="library-card-caption"
          style={{ height: captionHeight }}
          data-tooltip={promptText}
        >
          <div className="library-card-heading">
            {!isCards && <ProviderBadge {...imageProvider(image)} iconOnly />}
            <span className="library-card-caption-title">{titleText}</span>
          </div>
          {isCards ? (
            <>
              <span className="library-card-facts">{factsLine || '—'}</span>
              <span className="library-card-badges">
                {image.isFavorite ? (
                  <HeartSolid
                    className="library-card-favorite"
                    width={12}
                    height={12}
                    aria-label={labels.badgeFavorite}
                  />
                ) : null}
                <ProviderBadge {...imageProvider(image)} iconOnly />
                {facts.recipe ? <Badge className="library-chip">{facts.recipe}</Badge> : null}
                {originBadge ? <Badge className="library-chip">{originBadge}</Badge> : null}
              </span>
            </>
          ) : (
            <div className="library-card-meta">{metadataLine}</div>
          )}
        </div>
      )}
    </div>
  );
}

function ImageItemActions({ model, compact }: { model: ImageItemModel; compact: boolean }) {
  const { addToast } = useToastUi();
  const openConversion = useImageConversion();
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const timeoutRef = useRef<number | null>(null);
  useEffect(() => {
    return () => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
    };
  }, []);
  const {
    isTrash,
    onRestoreImage,
    onPurgeImage,
    onAddToContext,
    image,
    onToggleFavorite,
    handleSelectClick,
    isSelected,
    actionMenuTriggerRef,
    actionMenuPoint,
    setActionMenuPoint,
    isActionMenuOpen,
    setIsActionMenuOpen,
    onLoadConfig,
    onLoadFromImage,
    onRegenerate,
    onDelete,
  } = model;

  const runDownload = (stripMetadata: boolean) => {
    const smartName = generateSmartFilename(
      image.config.prompt,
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
    void downloadImage(source, smartName).catch(() =>
      addToast(t('library.card.downloadFailed'), 'error'),
    );
  };
  const handleDownload = () => runDownload(false);
  const handleDownloadWithoutMetadata = () => runDownload(true);
  const withFullConfig = async (
    action: (config: ImageGenerationConfig) => void | Promise<void>,
  ) => {
    try {
      const detail = await getCatalogImageDetail(image.id);
      await action(buildGenerationConfigFromCatalogImage(detail));
    } catch {
      addToast(t('library.card.actionFailed'), 'error');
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
  if (isTrash) {
    return (
      <div className="library-card-actions catalog-hover-actions">
        {onRestoreImage ? (
          <CompactActionButton
            onClick={() => onRestoreImage(image.id)}
            icon={<RefreshCw width={14} height={14} />}
            label={t('library.trash.restore')}
            variant="primary"
          />
        ) : null}
        <CompactActionButton
          onClick={handleSelectClick}
          icon={<Check width={14} height={14} />}
          label={isSelected ? t('library.trash.deselect') : t('library.trash.select')}
          isActive={isSelected}
        />
        {onPurgeImage ? (
          <CompactActionButton
            onClick={() => onPurgeImage(image.id)}
            icon={<Trash2 width={14} height={14} />}
            label={t('library.trash.deletePermanently')}
            variant="danger"
          />
        ) : null}
      </div>
    );
  }
  return (
    <div className="library-card-actions catalog-hover-actions">
      <CompactActionButton
        onClick={() => onAddToContext(image)}
        icon={<PlusCircle width={14} height={14} />}
        label={t('imageMenu.useAsReference')}
        variant="primary"
      />
      {compact ? null : (
        <>
          <CompactActionButton
            onClick={handleCopyPrompt}
            icon={copiedPrompt ? <Check width={14} height={14} /> : <Copy width={14} height={14} />}
            label={copiedPrompt ? t('viewer.promptCopied') : t('imageMenu.copyPrompt')}
          />
          <CompactActionButton
            onClick={handleDownload}
            icon={<Download width={14} height={14} />}
            label={t('imageMenu.download')}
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
          label={image.isFavorite ? t('imageMenu.removeFavorite') : t('imageMenu.addFavorite')}
          isActive={image.isFavorite}
        />
      }
      {
        <CompactActionButton
          onClick={handleSelectClick}
          icon={<Check width={14} height={14} />}
          label={isSelected ? t('library.trash.deselect') : t('library.trash.select')}
          isActive={isSelected}
        />
      }
      <div className="library-card-menu">
        <Button
          variant="ghost"
          ref={actionMenuTriggerRef}
          type="button"
          aria-label={t('viewer.moreActions')}
          aria-haspopup="menu"
          aria-expanded={isActionMenuOpen}
          data-tooltip={t('viewer.moreActions')}
          onClick={(event) => {
            event.stopPropagation();
            setActionMenuPoint(null);
            setIsActionMenuOpen((open) => !open);
          }}
        >
          <MoreHoriz width={16} height={16} aria-hidden="true" />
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
          onDownloadWithoutMetadata={handleDownloadWithoutMetadata}
          onCopyPrompt={handleCopyPrompt}
          onCopyImage={() => {
            void copyImageToClipboard(image.sourceUrl ?? image.src).then(
              () => addToast(t('image.copiedToClipboard'), 'success'),
              (error: unknown) =>
                addToast(
                  error instanceof Error ? error.message : t('library.card.copyFailed'),
                  'error',
                ),
            );
          }}
          onConvert={openConversion ? () => openConversion([image]) : undefined}
          onLoadConfig={() => void withFullConfig(onLoadConfig)}
          onLoadFromImage={onLoadFromImage ? () => void onLoadFromImage(image.id) : undefined}
          onRegenerate={() => void withFullConfig(onRegenerate)}
          onDelete={() => onDelete(image.id)}
        />
      </div>
    </div>
  );
}

function useImageGrid(props: ImageGridProps) {
  const {
    ranked,
    onRankedChange,
    images,
    selectedImageIds,
    selectedImages,
    isExporting = false,
    onCompareSelected,
    onImageClick,
    onSelectionChange,
    onSelectIds,
    onRegenerate,
    onAddToContext,
    onLoadConfig,
    onLoadFromImage,
    onDelete,
    onToggleFavorite,
    activeModalImageId,
    onDeselectAll,
    onDownloadSelected,
    onDownloadAll,
    onDeleteSelected,
    onRestoreSelected,
    onPurgeSelected,
    onEmptyTrash,
    trashSummary = null,
    onClearWorkspace,
    workspaceId,
    libraryFilters: {
      scope: libraryScope = null,
      trashWorkspace = null,
      q: searchQuery,
      sort: sortOrder,
      favorites: showFavoritesOnly,
      unorganized: showUnorganizedOnly = false,
      models: showModelsOnly = false,
      collection: collectionId = null,
      origin: originFilter = 'outputs',
      color: colorFilter = null,
    },
    onLibraryFiltersChange,
    onCreate,
    catalogTotal,
    catalogColorPending = 0,
    hasMore = false,
    isCatalogLoading = false,
    catalogError = null,
    onLoadMore,
    onRetryCatalog,
    otherWorkspaceImageCount = 0,
    workspaceAccent = null,
    workspaces = [],
    detailsPanel = false,
    onDetailsPanelChange,
  } = props;
  const codeExtensions = useCodeExtensions();
  const searchExtension = codeExtensions.find(
    (item) => item.state === 'enabled' && item.librarySearch,
  )?.id;
  const extensionBadges = useExtensionBadges(codeExtensions);
  const actionExtensions = useMemo(() => libraryActionExtensions(codeExtensions), [codeExtensions]);
  const isTrash = libraryScope === 'trash';
  const isAllWorkspaces = workspaceId === '@all';
  const workspacesById = useMemo(
    () => new Map(workspaces.map((workspace) => [workspace.id, workspace] as const)),
    [workspaces],
  );
  const { t, language } = useT();
  const { addToast } = useToastUi();
  const [isSortMenuOpen, setIsSortMenuOpen] = useState(false);
  const [organizationSelection, setOrganizationSelection] = useState<{
    workspaceId: string;
    images: GeneratedImageWithConfig[];
  } | null>(null);
  if (organizationSelection && organizationSelection.workspaceId !== workspaceId)
    setOrganizationSelection(null);
  const organizationImages = organizationSelection?.images ?? null;
  const setOrganizationImages = useCallback(
    (entries: GeneratedImageWithConfig[] | null) => {
      if (entries) {
        setOrganizationSelection({ workspaceId, images: entries });
      } else {
        setOrganizationSelection(null);
      }
    },
    [workspaceId],
  );
  const [moveWorkspace, setMoveWorkspace] = useState<string | null>(null);
  if (moveWorkspace && moveWorkspace !== workspaceId) setMoveWorkspace(null);
  const [batchNotice, setBatchNotice] = useState<BatchNotice | null>(null);
  const undoInFlightRef = useRef(false);
  const [purgeConfirmIds, setPurgeConfirmIds] = useState<string[] | null>(null);
  const [isPurgingConfirm, setIsPurgingConfirm] = useState(false);
  const [pendingAction, setPendingAction] = useState<
    'organize' | 'export' | 'copy' | 'compare' | 'convert' | null
  >(null);
  const openConversion = useImageConversion();
  const [isCoarsePointer] = useState(
    () => typeof window !== 'undefined' && Boolean(window.matchMedia?.('(hover: none)').matches),
  );
  const cardLabels = useMemo<ImageCardStaticLabels>(
    () => ({
      untitledImage: t('library.untitledImage'),
      unavailable: t('library.card.unavailable'),
      badgeInput: t('library.badge.input'),
      badgeImported: t('library.badge.imported'),
      badgeFavorite: t('library.favorites'),
      badgeModel: t('library.badge.model'),
      cardSelected: t('library.card.selected'),
      originOutputs: t('library.origin.outputs'),
      rowPlainCreate: t('library.row.plainCreate'),
      rowUnorganized: t('library.row.unorganized'),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- language invalidates t()
    [language, t],
  );
  // View mode, thumbnail size and Grid/Mosaic titles are one stored Library view preference.
  const [storedViewPreferences, setStoredViewPreferences] = useLocalStorage<
    Partial<LibraryViewPreferences>
  >(LIBRARY_VIEW_PREFERENCES_KEY, {});
  const { viewMode, thumbnailSize, titleMode } = readLibraryViewPreferences(storedViewPreferences);
  const setViewPreference = useCallback(
    (patch: Partial<LibraryViewPreferences>) =>
      setStoredViewPreferences((current) => ({ ...current, ...patch })),
    [setStoredViewPreferences],
  );
  const setViewMode = useCallback(
    (next: ImageGridViewMode) => setViewPreference({ viewMode: next }),
    [setViewPreference],
  );
  const setThumbnailSize = useCallback(
    (next: number) => setViewPreference({ thumbnailSize: next }),
    [setViewPreference],
  );
  const setTitleMode = useCallback(
    (next: ImageGridTitleMode) => setViewPreference({ titleMode: next }),
    [setViewPreference],
  );
  const { tags: tagDefinitions, collections } = useCatalogOrganization(
    workspaceId,
    // Tag colors paint the Rows chips, the active tag filters and the details panel.
    (viewMode === 'list' ||
      Boolean(collectionId) ||
      searchQuery.includes('#') ||
      (detailsPanel && selectedImageIds.length > 0)) &&
      libraryScope !== 'trash',
  );
  const tagColors = useMemo(
    () => new Map(tagDefinitions.map((tag) => [tag.name, tag.color] as const)),
    [tagDefinitions],
  );
  const sortButtonRef = useRef<HTMLButtonElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const cellsRef = useRef<HTMLDivElement | null>(null);
  const autoLoadPendingRef = useRef(false);
  const selectionAnchorIdRef = useRef<string | null>(null);
  const marqueeActiveRef = useRef<React.RefObject<boolean> | null>(null);
  const focusCardAtIndexRef = useRef<((index: number) => void) | null>(null);
  const scrollToTopRef = useRef<(() => void) | null>(null);
  const sortMenuId = React.useId();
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
  const [gridMeasuredWidth, setGridMeasuredWidth] = useState(0);
  const catalogScope = JSON.stringify([
    workspaceId,
    ranked,
    originFilter,
    searchQuery,
    sortOrder,
    showFavoritesOnly,
    showUnorganizedOnly,
    showModelsOnly,
    collectionId,
    colorFilter,
    viewMode,
    thumbnailSize,
  ]);
  const currentScope = useLatestRef(catalogScope);
  const pendingScopeRef = useRef(catalogScope);
  if (pendingScopeRef.current !== catalogScope) {
    pendingScopeRef.current = catalogScope;
    if (pendingAction !== null) setPendingAction(null);
  }

  const sourceImageCount = images.length;
  const imageCount = images.length;
  const hasImages = imageCount > 0;
  const alwaysShowCardActions = shouldAlwaysShowCatalogCardActions(viewportWidth);
  const totalCount = catalogTotal ?? sourceImageCount;
  const isPartialCatalog = hasMore || totalCount > sourceImageCount;
  const selectedImageIdSet = useMemo(() => new Set(selectedImageIds), [selectedImageIds]);
  const selectedImageCount = selectedImageIds.length;
  const isAllSelected =
    totalCount > 0 && selectedImageCount >= Math.min(totalCount, MAX_CATALOG_SELECT_IDS);
  const activeSortOption =
    IMAGE_GRID_SORT_OPTIONS.find((option) => option.value === sortOrder) ??
    IMAGE_GRID_SORT_OPTIONS[0];
  const activeViewOption =
    IMAGE_GRID_VIEW_OPTIONS.find((option) => option.value === viewMode) ??
    IMAGE_GRID_VIEW_OPTIONS[0];

  const sortedImages = images;

  useEffect(() => {
    const element = cellsRef.current;
    if (!element) {
      setGridMeasuredWidth(0);
      return;
    }

    const updateGridWidth = () => {
      setGridMeasuredWidth((previous) =>
        previous === element.clientWidth ? previous : element.clientWidth,
      );
    };

    updateGridWidth();

    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', updateGridWidth);
      return () => window.removeEventListener('resize', updateGridWidth);
    }

    const resizeObserver = new ResizeObserver(updateGridWidth);
    resizeObserver.observe(element);
    return () => resizeObserver.disconnect();
  }, [hasImages, viewportWidth]);

  const gridGap = useSpacingGridGap();
  const layoutRef = useRef<ImageGridLayout | null>(null);
  const layout = useMemo(() => {
    const nextLayout = computeImageGridLayout({
      entries: sortedImages,
      containerWidth: gridMeasuredWidth || viewportWidth,
      viewMode,
      thumbnailSize,
      viewportWidth,
      titleMode,
      gap: gridGap,
      previousLayout: layoutRef.current,
    });
    layoutRef.current = nextLayout;
    return nextLayout;
  }, [sortedImages, gridMeasuredWidth, viewportWidth, viewMode, thumbnailSize, titleMode, gridGap]);

  const openRename = useImageRename();
  // The selection in Library order, so a template's {counter} follows what the user sees. Ids
  // from Select all that are not loaded keep their query order after the loaded ones.
  const renameOrder = useCallback(() => {
    const position = (id: string) => layout.indexById.get(id) ?? Number.MAX_SAFE_INTEGER;
    return [...selectedImageIds].sort((left, right) => position(left) - position(right));
  }, [layout, selectedImageIds]);

  const requestAutoLoadMore = useCallback(() => {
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

  const handleViewModeChange = useCallback(
    (nextViewMode: ImageGridViewMode) => {
      setViewMode(nextViewMode);
      scrollToTopRef.current?.();
    },
    [setViewMode],
  );

  // Batch notice auto-dismisses after ~12s.
  useEffect(() => {
    if (!batchNotice) return;
    const timer = window.setTimeout(() => setBatchNotice(null), 12_000);
    return () => window.clearTimeout(timer);
  }, [batchNotice]);

  // Organize operations already emit their single Undo toast from useCatalogOrganization.
  const handleOrganizationClose = useCallback(() => {
    setOrganizationImages(null);
  }, [setOrganizationImages]);

  const handleClearBatchNotice = useCallback(() => {
    setBatchNotice(null);
  }, []);

  // What the Trash lists: trashed rows, optionally of one workspace. Select all and Restore all use it.
  const trashIdsQuery = useMemo(
    () => ({
      scope: 'trash' as const,
      deleted: true,
      workspaceId: trashWorkspace || undefined,
      origin: 'all' as const,
      q: searchQuery || undefined,
      sort: sortOrder,
      favorite: showFavoritesOnly || undefined,
    }),
    [searchQuery, showFavoritesOnly, sortOrder, trashWorkspace],
  );
  const handleSelectAllByQuery = useCallback(async () => {
    try {
      // Similarity results fit in one page. The literal /ids endpoint would select unrelated images.
      if (ranked) {
        if (isCatalogLoading || catalogError) return;
        setBatchNotice(null);
        onSelectIds(
          images.map((image) => image.id),
          'replace',
        );
        selectionAnchorIdRef.current = images[0]?.id ?? null;
        return;
      }
      const page = await queryCatalogIds(
        isTrash
          ? trashIdsQuery
          : {
              ...(isAllWorkspaces ? { scope: 'all' as const } : { workspaceId }),
              origin: originFilter,
              q: searchQuery || undefined,
              sort: sortOrder,
              favorite: showFavoritesOnly || undefined,
              unorganized: showUnorganizedOnly || undefined,
              hasModel: showModelsOnly || undefined,
              color: colorFilter || undefined,
              collectionId: isAllWorkspaces ? undefined : collectionId || undefined,
            },
      );
      if (currentScope.current !== catalogScope) return;
      setBatchNotice(null);
      onSelectIds(page.ids, 'replace');
      selectionAnchorIdRef.current = page.ids[0] ?? null;
      if (page.truncated) {
        addToast(
          t('library.selectTruncated', {
            count: formatNumber(page.ids.length),
            total: formatNumber(page.total),
          }),
          'info',
        );
      }
    } catch {
      if (currentScope.current === catalogScope) addToast(t('library.selectAllFailed'), 'error');
    }
  }, [
    addToast,
    catalogError,
    catalogScope,
    currentScope,
    images,
    isCatalogLoading,
    ranked,
    collectionId,
    colorFilter,
    isAllWorkspaces,
    isTrash,
    onSelectIds,
    originFilter,
    searchQuery,
    showFavoritesOnly,
    showUnorganizedOnly,
    showModelsOnly,
    sortOrder,
    t,
    trashIdsQuery,
    workspaceId,
  ]);

  // Cards are memoized, but parents rebuild these handlers when modal or route state changes.
  // Stable wrappers keep opening the image viewer from re-rendering every visible card.
  const firstClickRef = useRef<{ image: GeneratedImageWithConfig; at: number } | null>(null);
  const latestItemHandlers = useLatestRef({
    onImageClick,
    onSelectionChange,
    onSelectIds,
    onRegenerate,
    onAddToContext,
    onLoadConfig,
    onLoadFromImage,
    onDelete,
    onToggleFavorite,
    selectedImageIdSet,
    layout,
  });
  const hasOnLoadFromImage = Boolean(onLoadFromImage);
  const itemHandlers = useMemo(
    () => ({
      onImageClick: (
        image: GeneratedImageWithConfig,
        _rect: DOMRect,
        modifiers: SelectionModifiers,
      ) => {
        const current = latestItemHandlers.current;
        setBatchNotice(null);
        if (modifiers.shiftKey) {
          const range = resolveImageGridRangeIds(
            current.layout,
            selectionAnchorIdRef.current,
            image.id,
          );
          current.onSelectIds(range, modifiers.ctrlKey || modifiers.metaKey ? 'add' : 'replace');
          if (!selectionAnchorIdRef.current) selectionAnchorIdRef.current = image.id;
          return;
        }
        if (modifiers.ctrlKey || modifiers.metaKey) {
          const nextSelected = !current.selectedImageIdSet.has(image.id);
          current.onSelectionChange(image.id, nextSelected);
          selectionAnchorIdRef.current = image.id;
          return;
        }
        // A plain click selects only this image; the viewer opens on double click or Enter.
        selectionAnchorIdRef.current = image.id;
        firstClickRef.current = { image, at: performance.now() };
        if (current.selectedImageIdSet.size === 1 && current.selectedImageIdSet.has(image.id))
          return;
        current.onSelectIds([image.id], 'replace');
      },
      onImageOpen: (image: GeneratedImageWithConfig, rect: DOMRect) => {
        setBatchNotice(null);
        latestItemHandlers.current.onImageClick(image, rect);
      },
      onSelectionChange: (id: string, selected: boolean) => {
        setBatchNotice(null);
        latestItemHandlers.current.onSelectionChange(id, selected);
        if (selected) selectionAnchorIdRef.current = id;
      },
      onRegenerate: (config: ImageGenerationConfig) =>
        latestItemHandlers.current.onRegenerate(config),
      onAddToContext: (image: GeneratedImageWithConfig) =>
        latestItemHandlers.current.onAddToContext(image),
      onLoadConfig: (config: ImageGenerationConfig) =>
        latestItemHandlers.current.onLoadConfig(config),
      onLoadFromImage: hasOnLoadFromImage
        ? (id: string) => latestItemHandlers.current.onLoadFromImage?.(id)
        : undefined,
      onDelete: (id: string) => latestItemHandlers.current.onDelete(id),
      onToggleFavorite: (id: string) => latestItemHandlers.current.onToggleFavorite(id),
    }),
    [hasOnLoadFromImage, latestItemHandlers],
  );

  // The first click can open the details panel: the grid moves, or the panel slides in under the
  // pointer. The second click of a double click opens the card of the first click, wherever it lands.
  useEffect(() => {
    const onSecondClick = (event: MouseEvent) => {
      const first = firstClickRef.current;
      const scroller = scrollContainerRef.current;
      firstClickRef.current = null;
      if (
        !first ||
        event.detail < 2 ||
        event.button !== 0 ||
        event.shiftKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        performance.now() - first.at > DOUBLE_CLICK_MS ||
        !scroller ||
        !(event.target as Element | null)?.closest?.('.library-scroller, .library-details-panel')
      ) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      if (event.type === 'dblclick') return;
      // The dblclick event that follows must stop here too.
      firstClickRef.current = first;
      const card = scroller.querySelector(
        `[data-catalog-image-id="${CSS.escape(first.image.id)}"]`,
      );
      itemHandlers.onImageOpen(first.image, (card ?? scroller).getBoundingClientRect());
    };
    document.addEventListener('click', onSecondClick, true);
    document.addEventListener('dblclick', onSecondClick, true);
    return () => {
      document.removeEventListener('click', onSecondClick, true);
      document.removeEventListener('dblclick', onSecondClick, true);
    };
  }, [itemHandlers]);

  // Keyboard selection & card navigation (Ctrl+A, Escape, Arrow keys, Space).
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const scroller = scrollContainerRef.current;
      if (!scroller || scroller.offsetParent === null) return;
      if (
        event.defaultPrevented ||
        (event.target instanceof Element && event.target.closest('[role="menu"]')) ||
        activeModalImageId ||
        organizationImages ||
        moveWorkspace ||
        document.querySelector('[role="dialog"]')
      ) {
        return;
      }
      const active = document.activeElement as HTMLElement | null;
      if (
        active &&
        (active.tagName === 'INPUT' ||
          active.tagName === 'TEXTAREA' ||
          active.tagName === 'SELECT' ||
          active.isContentEditable)
      ) {
        return;
      }
      if ((event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey) {
        if (event.key.toLowerCase() === 'a') {
          event.preventDefault();
          void handleSelectAllByQuery();
          return;
        }
      }
      if (event.key === 'Escape') {
        // An open tag or collection editor in the details panel closes first.
        const openEditor = active?.closest?.<HTMLDetailsElement>('details[open]');
        if (openEditor) {
          event.preventDefault();
          openEditor.open = false;
          openEditor.querySelector<HTMLElement>('summary')?.focus();
          return;
        }
        if (!marqueeActiveRef.current?.current && (selectedImageCount > 0 || batchNotice)) {
          event.preventDefault();
          onDeselectAll();
          setBatchNotice(null);
          selectionAnchorIdRef.current = null;
        }
        return;
      }
      const card = active?.closest?.<HTMLElement>('[data-catalog-image-id]');
      // F2 renames the selection, or the focused card.
      if (event.key === 'F2' && openRename && !isTrash) {
        const focusedId = card && scroller.contains(card) ? card.dataset.catalogImageId : undefined;
        const ids = selectedImageCount > 0 ? renameOrder() : focusedId ? [focusedId] : [];
        if (ids.length) {
          event.preventDefault();
          openRename(ids);
        }
        return;
      }
      if (!card || !scroller.contains(card)) return;
      const cardId = card.dataset.catalogImageId;
      if (!cardId) return;
      const currentIndex = layout.indexById.get(cardId);
      if (currentIndex === undefined) return;
      if (event.key === ' ' && active?.matches?.('[aria-pressed]')) {
        event.preventDefault();
        setBatchNotice(null);
        const nextSelected = !selectedImageIdSet.has(cardId);
        onSelectionChange(cardId, nextSelected);
        selectionAnchorIdRef.current = cardId;
        return;
      }
      let nextIndex = currentIndex;
      if (event.key === 'Home') {
        nextIndex = 0;
      } else if (event.key === 'End') {
        nextIndex = layout.ids.length - 1;
      } else if (event.key === 'PageUp' || event.key === 'PageDown') {
        const pageRows = Math.max(
          1,
          Math.floor(
            (scroller.clientHeight || viewportHeight) / Math.max(120, layout.maxItemHeight),
          ),
        );
        const pageDelta = pageRows * layout.columnCount;
        nextIndex = Math.max(
          0,
          Math.min(
            layout.ids.length - 1,
            currentIndex + (event.key === 'PageUp' ? -pageDelta : pageDelta),
          ),
        );
      } else {
        const delta =
          event.key === 'ArrowLeft'
            ? -1
            : event.key === 'ArrowRight'
              ? 1
              : event.key === 'ArrowUp'
                ? -layout.columnCount
                : event.key === 'ArrowDown'
                  ? layout.columnCount
                  : 0;
        if (delta === 0) return;
        nextIndex = Math.max(0, Math.min(layout.ids.length - 1, currentIndex + delta));
      }
      if (nextIndex === currentIndex) return;
      event.preventDefault();
      focusCardAtIndexRef.current?.(nextIndex);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeModalImageId,
    batchNotice,
    handleSelectAllByQuery,
    isTrash,
    layout,
    moveWorkspace,
    onDeselectAll,
    onSelectionChange,
    openRename,
    organizationImages,
    renameOrder,
    selectedImageCount,
    selectedImageIdSet,
    viewportHeight,
  ]);

  const runEntryAction = useCallback(
    (
      action: 'organize' | 'export' | 'copy' | 'compare' | 'convert',
      entries: GeneratedImageWithConfig[],
    ) => {
      if (entries.length === 0) return;
      if (action === 'organize') {
        setOrganizationImages(entries);
      } else if (action === 'export') {
        onDownloadSelected(entries);
      } else if (action === 'copy') {
        const target = entries[0];
        void copyImageToClipboard(target.sourceUrl ?? target.src).then(
          () => addToast(t('image.copiedToClipboard'), 'success'),
          (error: unknown) =>
            addToast(
              error instanceof Error ? error.message : t('library.card.copyFailed'),
              'error',
            ),
        );
      } else if (action === 'compare') {
        onCompareSelected?.();
      } else if (action === 'convert') {
        openConversion?.(entries);
      }
    },
    [addToast, onCompareSelected, onDownloadSelected, openConversion, setOrganizationImages, t],
  );

  useEffect(() => {
    if (!pendingAction) return;
    if (catalogError) {
      setPendingAction(null);
      return;
    }
    if (selectedImages.length >= selectedImageIds.length || !hasMore || !onLoadMore) {
      const action = pendingAction;
      setPendingAction(null);
      runEntryAction(action, selectedImages);
      return;
    }
    if (!isCatalogLoading) {
      requestAutoLoadMore();
    }
  }, [
    catalogError,
    hasMore,
    isCatalogLoading,
    onLoadMore,
    pendingAction,
    requestAutoLoadMore,
    runEntryAction,
    selectedImageIds.length,
    selectedImages,
  ]);

  const triggerEntryAction = useCallback(
    (action: 'organize' | 'export' | 'copy' | 'compare' | 'convert') => {
      if (selectedImages.length < selectedImageIds.length && hasMore && onLoadMore) {
        setPendingAction(action);
        requestAutoLoadMore();
        return;
      }
      runEntryAction(action, selectedImages);
    },
    [
      hasMore,
      onLoadMore,
      requestAutoLoadMore,
      runEntryAction,
      selectedImageIds.length,
      selectedImages,
    ],
  );

  const restoreIds = useCallback(
    async (ids: string[]) => {
      if (ids.length === 0 || !onRestoreSelected) return;
      const restoredCount = await onRestoreSelected(ids);
      if (!restoredCount) return;
      onDeselectAll();
      setBatchNotice({
        message: t('library.batch.restored', { count: String(restoredCount) }),
        onUndo: () => {
          if (undoInFlightRef.current) return;
          undoInFlightRef.current = true;
          void Promise.resolve(onDeleteSelected(ids))
            .then((reArchived) => {
              if (reArchived === false) {
                addToast(t('library.batch.undoFailed'), 'error');
                return;
              }
              onRetryCatalog?.();
              onSelectIds(ids, 'replace');
              setBatchNotice(null);
              addToast(t('library.batch.undone'), 'info');
            })
            .finally(() => {
              undoInFlightRef.current = false;
            });
        },
      });
    },
    [addToast, onDeleteSelected, onDeselectAll, onRestoreSelected, onRetryCatalog, onSelectIds, t],
  );
  const [isRestoringAll, setIsRestoringAll] = useState(false);
  const handleRestoreAll = useCallback(async () => {
    setIsRestoringAll(true);
    try {
      await restoreIds((await queryCatalogIds(trashIdsQuery)).ids);
    } catch {
      addToast(t('library.trash.error.restore'), 'error');
    } finally {
      setIsRestoringAll(false);
    }
  }, [addToast, restoreIds, t, trashIdsQuery]);

  const handleBatchAction = useCallback(
    (actionId: string) => {
      if (
        actionId === 'organize' ||
        actionId === 'export' ||
        actionId === 'copy' ||
        actionId === 'compare' ||
        actionId === 'convert'
      ) {
        triggerEntryAction(actionId);
        return;
      }
      if (actionId === 'move') {
        setMoveWorkspace(workspaceId);
        return;
      }
      if (actionId === 'rename') {
        openRename?.(renameOrder());
        return;
      }
      if (actionId === 'restore') {
        void restoreIds([...selectedImageIds]);
        return;
      }
      if (actionId === 'purge') {
        const ids = [...selectedImageIds];
        if (ids.length > 0) setPurgeConfirmIds(ids);
        return;
      }
      // A code extension's Library action (`ext|<extension id>|<action id>`) opens its view.
      if (actionId.startsWith('view|') && selectedImageIds.length) {
        const [, id, action] = actionId.split('|');
        runExtensionAction(id, action, { imageIds: [...selectedImageIds] });
        return;
      }
      if (actionId.startsWith('ext|') && selectedImageIds.length > 0) {
        const [, extensionId, action] = actionId.split('|');
        if (extensionId && action)
          openExtensionView(extensionId, { action, imageIds: [...selectedImageIds] });
        return;
      }
      if (actionId === 'archive') {
        const ids = [...selectedImageIds];
        void Promise.resolve(onDeleteSelected(ids)).then((archived) => {
          if (archived === false || ids.length === 0) return;
          setBatchNotice({
            message: t('library.batch.archived', { count: String(ids.length) }),
            onUndo: () => {
              if (undoInFlightRef.current) return;
              undoInFlightRef.current = true;
              void restoreCatalogByFilter({ ids, isDeleted: true, keepDuplicates: true })
                .then(
                  () => {
                    onRetryCatalog?.();
                    onSelectIds(ids, 'replace');
                    setBatchNotice(null);
                    addToast(t('library.batch.undone'), 'info');
                  },
                  () => addToast(t('library.batch.undoFailed'), 'error'),
                )
                .finally(() => {
                  undoInFlightRef.current = false;
                });
            },
          });
        });
      }
    },
    [
      addToast,
      onDeleteSelected,
      onRetryCatalog,
      onSelectIds,
      openRename,
      renameOrder,
      restoreIds,
      selectedImageIds,
      t,
      triggerEntryAction,
      workspaceId,
    ],
  );

  const handleMoved = useCallback(
    (result: CatalogMoveResult, targetName: string) => {
      const movedIds = result.moved.map((entry) => entry.id);
      setMoveWorkspace(null);
      onDeselectAll();
      onRetryCatalog?.();
      if (movedIds.length === 0) return;
      setBatchNotice({
        message: t('library.move.done', { count: movedIds.length, workspace: targetName }),
        onUndo: () => {
          if (undoInFlightRef.current) return;
          undoInFlightRef.current = true;
          // The server reports where each image came from, so Undo also works for images this
          // window never loaded (Select all in All workspaces).
          const idsBySource = new Map<string, string[]>();
          for (const entry of result.moved) {
            const ids = idsBySource.get(entry.fromWorkspaceId);
            if (ids) ids.push(entry.id);
            else idsBySource.set(entry.fromWorkspaceId, [entry.id]);
          }
          void Promise.all(
            [...idsBySource].map(([sourceId, ids]) => moveCatalogImages(sourceId, ids)),
          )
            .then(
              (results) => {
                onRetryCatalog?.();
                if (results.some((undo) => undo.failed.length > 0)) {
                  addToast(t('library.batch.undoFailed'), 'error');
                  return;
                }
                onSelectIds(movedIds, 'replace');
                setBatchNotice(null);
                addToast(t('library.batch.undone'), 'info');
              },
              () => addToast(t('library.batch.undoFailed'), 'error'),
            )
            .finally(() => {
              undoInFlightRef.current = false;
            });
        },
      });
    },
    [addToast, onDeselectAll, onRetryCatalog, onSelectIds, t],
  );

  const batchActions = useMemo<BatchAction[]>(() => {
    if (isTrash) {
      return [
        {
          id: 'restore',
          label: t('library.trash.restore'),
          icon: <RefreshCw width={16} height={16} />,
        },
        {
          id: 'purge',
          label: t('library.trash.deletePermanently'),
          icon: <TrashOutline width={16} height={16} />,
          destructive: true,
        },
      ];
    }
    const actions: BatchAction[] = [
      {
        id: 'organize',
        label: t('library.organizeSelected'),
        icon: <FolderPlus width={16} height={16} />,
      },
      {
        id: 'move',
        label: t('library.moveSelected'),
        icon: <ArrowRight width={16} height={16} />,
      },
      ...(openRename
        ? [
            {
              id: 'rename',
              label: t('library.rename.action'),
              icon: <RenameIcon width={16} height={16} />,
            },
          ]
        : []),
      {
        id: 'export',
        label: isExporting ? t('library.preparingDownload') : t('imageMenu.download'),
        icon: <Download width={16} height={16} />,
        disabled: isExporting,
      },
    ];
    if (selectedImageCount === 1) {
      actions.push({
        id: 'copy',
        label: t('library.batch.copy'),
        icon: <Copy width={16} height={16} />,
      });
    }
    for (const { extension, action, label } of extensionActions(codeExtensions, 'selection')) {
      const Icon = extensionIcon(extension);
      actions.push({
        id: 'view|' + extension.id + '|' + action.id,
        label,
        icon: <Icon size={16} />,
      });
    }
    for (const extension of actionExtensions) {
      const Icon = extensionIcon(extension);
      actions.push({
        id: `ext|${extension.id}|${extension.libraryActions[0]}`,
        label: t('library.extensionAction.selection', { name: extension.title }),
        icon: <Icon width={16} height={16} />,
      });
    }
    actions.push({
      id: 'archive',
      label: t('viewer.moveToTrash'),
      icon: <TrashOutline width={16} height={16} />,
      destructive: true,
    });
    return actions;
  }, [
    actionExtensions,
    codeExtensions,
    language,
    isExporting,
    isTrash,
    openRename,
    selectedImageCount,
    t,
  ]);

  const missingEntryCount = Math.max(0, selectedImageIds.length - selectedImages.length);
  const batchBusyMessage = pendingAction
    ? t('library.batch.loading', { count: String(Math.max(1, missingEntryCount)) })
    : null;

  const handleBatchClear = useCallback(() => {
    if (batchNotice) {
      setBatchNotice(null);
      return;
    }
    setPendingAction(null);
    onDeselectAll();
    selectionAnchorIdRef.current = null;
  }, [batchNotice, onDeselectAll]);

  const handleSelectionClear = useCallback(() => {
    setPendingAction(null);
    setBatchNotice(null);
    onDeselectAll();
    selectionAnchorIdRef.current = null;
  }, [onDeselectAll]);

  const handleReturnFocus = useCallback(() => {
    scrollContainerRef.current?.focus({ preventScroll: true });
  }, []);

  const filterChips = libraryFilterChips(props.libraryFilters, {
    t,
    collectionName: collections.find((collection) => collection.id === collectionId)?.name,
    trashWorkspaceName: trashWorkspace
      ? (workspacesById.get(trashWorkspace)?.name ??
        trashSummary?.workspaces.find((entry) => entry.workspaceId === trashWorkspace)?.name ??
        undefined)
      : undefined,
  });
  const viewCountScopeKey = isTrash ? '@trash' : workspaceId;
  const lastUnfilteredCountsRef = useRef<{
    scopeKey: string;
    all: number;
    outputs: number;
  } | null>(null);
  if (filterChips.length === 0 && !isCatalogLoading && !catalogError && totalCount > 0) {
    const previous = lastUnfilteredCountsRef.current;
    lastUnfilteredCountsRef.current = {
      scopeKey: viewCountScopeKey,
      all: Math.max(totalCount, previous?.scopeKey === viewCountScopeKey ? previous.all : 0),
      outputs:
        originFilter === 'outputs'
          ? totalCount
          : previous?.scopeKey === viewCountScopeKey
            ? previous.outputs
            : totalCount,
    };
  }
  const fallbackViewCounts =
    lastUnfilteredCountsRef.current?.scopeKey === viewCountScopeKey
      ? lastUnfilteredCountsRef.current
      : isTrash && trashSummary
        ? { all: trashSummary.totalCount, outputs: trashSummary.totalCount }
        : null;
  const viewCounts = useLibraryViewCounts(
    viewCountScopeKey,
    filterChips.length > 0 || imageCount === 0,
    String(totalCount),
    fallbackViewCounts,
  );

  return {
    ranked,
    searchExtension,
    onRankedChange,
    filterChips,
    viewCounts,
    selectedImageIdSet,
    organizationImages,
    setOrganizationImages,
    handleOrganizationClose,
    moveWorkspace,
    setMoveWorkspace,
    handleMoved,
    viewMode,
    activeModalImageId,
    selectedImageIds,
    selectedImages,
    isExporting,
    onCompareSelected,
    ...itemHandlers,
    onSelectIds,
    alwaysShowCardActions,
    viewportHeight,
    thumbnailSize,
    imageCount,
    catalogError:
      ranked && catalogError && catalogError !== studioOfflineMessage()
        ? t('library.similar.searchError')
        : catalogError,
    onRetryCatalog,
    isCatalogLoading,
    searchQuery,
    showFavoritesOnly,
    showUnorganizedOnly,
    showModelsOnly,
    collectionId,
    colorFilter,
    catalogColorPending,
    originFilter,
    workspaceId,
    isAllWorkspaces,
    isTrash,
    extensionBadges,
    trashWorkspace,
    trashSummary,
    onEmptyTrash,
    onRestoreSelected,
    onRestoreAll: onRestoreSelected ? handleRestoreAll : undefined,
    isRestoringAll,
    onPurgeSelected,
    purgeConfirmIds,
    setPurgeConfirmIds,
    isPurgingConfirm,
    setIsPurgingConfirm,
    workspacesById,
    onLibraryFiltersChange,
    onCreate,
    selectedImageCount,
    totalCount,
    sourceImageCount,
    isAllSelected,
    onDeselectAll,
    onSelectAllByQuery: handleSelectAllByQuery,
    sortedImages,
    isPartialCatalog,
    onDownloadAll,
    onClearWorkspace,
    openConversion,
    activeViewOption,
    handleViewModeChange,
    setThumbnailSize,
    titleMode,
    setTitleMode,
    tagColors,
    sortButtonRef,
    setIsSortMenuOpen,
    activeSortOption,
    isSortMenuOpen,
    sortMenuId,
    sortOrder,
    scrollContainerRef,
    cellsRef,
    catalogScope,
    layout,
    selectionAnchorIdRef,
    marqueeActiveRef,
    focusCardAtIndexRef,
    scrollToTopRef,
    requestAutoLoadMore,
    handleClearBatchNotice,
    isCoarsePointer,
    language,
    cardLabels,
    batchActions,
    batchNotice,
    batchBusyMessage,
    handleBatchAction,
    handleBatchClear,
    handleSelectionClear,
    handleReturnFocus,
    hasMore,
    onLoadMore,
    otherWorkspaceImageCount,
    workspaceAccent,
    detailsPanel,
    onDetailsPanelChange,
  };
}
type ImageGridModel = ReturnType<typeof useImageGrid>;
/** Column labels for Rows. It sits outside the scroller, so the row layout model is unchanged. */
function LibraryRowHeader() {
  const { t } = useT();
  return (
    <div className="library-row-header custom-scrollbar" aria-hidden="true">
      <div className="library-row" data-header="true">
        <div className="library-row-grid">
          <span className="library-row-main">{t('library.row.name')}</span>
          <span className="library-row-cell" data-col="file">
            {t('library.row.file')}
          </span>
          <span className="library-row-cell" data-col="source">
            {t('library.row.source')}
          </span>
          <span className="library-row-cell" data-col="recipe">
            {t('library.row.recipe')}
          </span>
          <span className="library-row-cell" data-col="organize">
            {t('library.row.organize')}
          </span>
          <span className="library-row-cell" data-col="created">
            {t('library.row.created')}
          </span>
        </div>
      </div>
    </div>
  );
}

function ImageGridView({ model }: { model: ImageGridModel }) {
  const { t } = useT();
  const {
    imageCount,
    selectedImageCount,
    catalogError,
    batchNotice,
    batchBusyMessage,
    batchActions,
    handleBatchAction,
    handleBatchClear,
    handleReturnFocus,
    onCompareSelected,
    openConversion,
  } = model;

  const emptyContent = imageCount === 0 ? <ImageGridEmptyState model={model} /> : null;
  // With the details panel on, the panel holds the selection's actions; the bar keeps Undo.
  const panelOpen = model.detailsPanel && selectedImageCount > 0;
  const barCount = panelOpen ? 0 : selectedImageCount;
  const barOpen = barCount > 0 || Boolean(batchNotice);
  const hasExtraMenu =
    !model.isTrash &&
    (Boolean(openConversion) || (selectedImageCount >= 2 && Boolean(onCompareSelected)));
  // The view switch already says Inputs, so that choice alone does not open the filter bar.
  const filterBar = model.filterChips.some((chip) => chip.id !== 'origin') ? (
    <LibraryFilterBar
      chips={model.filterChips}
      tagColors={model.tagColors}
      shown={model.isCatalogLoading || model.catalogError ? null : model.totalCount}
      total={model.viewCounts?.all ?? null}
      onChange={model.onLibraryFiltersChange}
      onClear={() =>
        model.onLibraryFiltersChange(clearedLibraryFilters(model.isTrash, model.viewCounts))
      }
    />
  ) : null;

  return (
    <div
      className="library-surface w-full h-full relative flex min-h-0 flex-col"
      data-ws-accent={model.workspaceAccent ?? undefined}
    >
      <div className="library-toolbar-container">
        <ImageGridToolbar model={model} />
      </div>
      <span id={LIBRARY_CARD_HINT_ID} hidden>
        {t('library.panel.cardHint')}
      </span>
      <div className="library-body">
        <div className="library-main">
          {emptyContent ? filterBar : null}
          <AnimatePresence>
            {catalogError && imageCount > 0 && (
              <div key="error" className="library-job-summary library-catalog-error" role="alert">
                <span>{catalogError}</span>
                {model.onRetryCatalog && (
                  <Button variant="secondary" onClick={model.onRetryCatalog}>
                    {t('library.retry')}
                  </Button>
                )}
              </div>
            )}
          </AnimatePresence>
          {model.organizationImages && (
            <ImageOrganizationDialog
              images={model.organizationImages}
              workspaceId={(() => {
                if (!model.isAllWorkspaces) return model.workspaceId;
                const distinct = new Set(
                  model.organizationImages.map((entry) => entry.workspaceId || 'default'),
                );
                return distinct.size === 1 ? [...distinct][0]! : '@all';
              })()}
              onClose={model.handleOrganizationClose}
              onSaved={model.onRetryCatalog}
            />
          )}
          {model.moveWorkspace === model.workspaceId && (
            <MoveToWorkspaceDialog
              imageIds={model.selectedImageIds}
              workspaceId={model.workspaceId}
              onClose={() => model.setMoveWorkspace(null)}
              onMoved={model.handleMoved}
            />
          )}
          {!emptyContent && model.viewMode === 'list' ? <LibraryRowHeader /> : null}
          {emptyContent || (
            <ImageGridViewport
              scrollContainerRef={model.scrollContainerRef}
              cellsRef={model.cellsRef}
              catalogScope={model.catalogScope}
              layout={model.layout}
              sortedImages={model.sortedImages}
              totalCount={model.totalCount}
              viewMode={model.viewMode}
              titleMode={model.titleMode}
              thumbnailSize={model.thumbnailSize}
              viewportHeight={model.viewportHeight}
              barOpen={barOpen}
              filterBar={filterBar}
              filterChipCount={model.filterChips.length}
              hasMore={model.hasMore}
              isCatalogLoading={model.isCatalogLoading}
              onLoadMore={model.onLoadMore}
              requestAutoLoadMore={model.requestAutoLoadMore}
              workspaceId={model.workspaceId}
              workspacesById={model.workspacesById}
              isAllWorkspaces={model.isAllWorkspaces}
              isTrash={model.isTrash}
              extensionBadges={model.extensionBadges}
              tagColors={model.tagColors}
              selectedImageIds={model.selectedImageIds}
              selectedImageIdSet={model.selectedImageIdSet}
              onSelectIds={model.onSelectIds}
              onDeselectAll={model.onDeselectAll}
              onClearBatchNotice={model.handleClearBatchNotice}
              selectionAnchorIdRef={model.selectionAnchorIdRef}
              marqueeActiveRef={model.marqueeActiveRef}
              focusCardAtIndexRef={model.focusCardAtIndexRef}
              scrollToTopRef={model.scrollToTopRef}
              activeModalImageId={model.activeModalImageId}
              alwaysShowCardActions={model.alwaysShowCardActions}
              isCoarsePointer={model.isCoarsePointer}
              language={model.language}
              cardLabels={model.cardLabels}
              onImageClick={model.onImageClick}
              onImageOpen={model.onImageOpen}
              onSelectionChange={model.onSelectionChange}
              onRegenerate={model.onRegenerate}
              onAddToContext={model.onAddToContext}
              onLoadConfig={model.onLoadConfig}
              onLoadFromImage={model.onLoadFromImage}
              onDelete={model.onDelete}
              onToggleFavorite={model.onToggleFavorite}
              onRestoreSelected={model.onRestoreSelected}
              setPurgeConfirmIds={model.setPurgeConfirmIds}
            />
          )}
          <BatchActionsBar
            count={barCount}
            countLabel={t('library.batch.count', { count: String(selectedImageCount) })}
            actions={batchActions}
            onAction={handleBatchAction}
            onClear={handleBatchClear}
            clearLabel={t('library.batch.clear')}
            undoLabel={t('library.batch.undo')}
            notice={batchNotice}
            busyMessage={batchBusyMessage}
            onReturnFocus={handleReturnFocus}
            ariaLabel={t('library.batch.region')}
            extra={
              hasExtraMenu ? (
                <Menu modal={false}>
                  <Tooltip content={t('library.batch.more')} position="top">
                    <MenuTrigger
                      render={<Button variant="ghost" size="icon" />}
                      type="button"
                      aria-label={t('library.batch.more')}
                      disabled={Boolean(batchBusyMessage)}
                    >
                      <MoreHoriz width={16} height={16} />
                    </MenuTrigger>
                  </Tooltip>
                  <MenuContent side="top" align="end" className="w-56 p-1.5">
                    {selectedImageCount >= 2 && onCompareSelected && (
                      <MenuItem
                        disabled={selectedImageCount > COMPARE_MAX_IMAGES}
                        onClick={() => handleBatchAction('compare')}
                      >
                        <ViewColumns2 width={15} height={15} />
                        <span>
                          {selectedImageCount > COMPARE_MAX_IMAGES
                            ? t('library.compareLimit', { count: String(COMPARE_MAX_IMAGES) })
                            : t('library.compare')}
                        </span>
                      </MenuItem>
                    )}
                    {openConversion && (
                      <MenuItem onClick={() => handleBatchAction('convert')}>
                        <Photo width={15} height={15} />
                        <span>{t('imageMenu.convert')}</span>
                      </MenuItem>
                    )}
                  </MenuContent>
                </Menu>
              ) : null
            }
          />
        </div>
        {model.detailsPanel ? (
          <LibraryDetailsPanel
            open={panelOpen}
            images={model.selectedImages}
            selectedCount={selectedImageCount}
            isTrash={model.isTrash}
            workspaceId={model.workspaceId}
            workspacesById={model.workspacesById}
            tagColors={model.tagColors}
            actions={batchActions}
            busyMessage={batchBusyMessage}
            canCompare={selectedImageCount >= 2 && Boolean(onCompareSelected)}
            canConvert={Boolean(openConversion)}
            onAction={handleBatchAction}
            onClose={model.handleSelectionClear}
            onOpenImage={model.onImageOpen}
            onToggleFavorite={model.onToggleFavorite}
            onLoadConfig={model.onLoadConfig}
            onReturnFocus={handleReturnFocus}
          />
        ) : null}
      </div>
      <Dialog
        open={Boolean(model.purgeConfirmIds?.length)}
        onOpenChange={(open) => {
          if (!open && !model.isPurgingConfirm) model.setPurgeConfirmIds(null);
        }}
      >
        <DialogContent
          aria-label={t('library.trash.deletePermanently')}
          showCloseButton={false}
          className="max-w-md space-y-4 p-5"
        >
          <div className="space-y-1.5">
            <h2 className="text-base font-semibold text-[color:var(--wb-ink)]">
              {t('library.trash.purgeTitle', {
                count: String(model.purgeConfirmIds?.length ?? 0),
              })}
            </h2>
            <p className="text-xs leading-relaxed text-[color:var(--wb-muted)]">
              {t('library.trash.purgeBody')}
            </p>
          </div>
          <div className="flex items-center justify-end gap-2">
            <Button
              variant="ghost"
              size="sm"
              type="button"
              disabled={model.isPurgingConfirm}
              onClick={() => model.setPurgeConfirmIds(null)}
            >
              {t('library.trash.cancel')}
            </Button>
            <Button
              variant="destructive"
              size="sm"
              type="button"
              disabled={model.isPurgingConfirm}
              onClick={() => {
                const ids = model.purgeConfirmIds;
                if (!ids?.length || !model.onPurgeSelected) return;
                model.setIsPurgingConfirm(true);
                void model
                  .onPurgeSelected(ids)
                  .then((purged) => {
                    if (!purged) return;
                    const purgedSet = new Set(ids);
                    const remaining = model.selectedImageIds.filter((id) => !purgedSet.has(id));
                    if (remaining.length === 0) model.onDeselectAll();
                    else model.onSelectIds(remaining, 'replace');
                  })
                  .finally(() => {
                    model.setIsPurgingConfirm(false);
                    model.setPurgeConfirmIds(null);
                  });
              }}
            >
              {model.isPurgingConfirm
                ? t('library.trash.deleting')
                : t('library.trash.deletePermanently')}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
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
      data-tooltip={t('library.searchHint')}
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
  // Empty trash acts on the workspace the Trash is filtered to, so its count follows the filter.
  const trashScopeFacet = model.trashWorkspace
    ? model.trashSummary?.workspaces.find((entry) => entry.workspaceId === model.trashWorkspace)
    : null;
  const trashScopeCount = model.trashWorkspace
    ? (trashScopeFacet?.count ?? model.totalCount)
    : (model.trashSummary?.totalCount ?? model.totalCount);
  const similar =
    !model.isTrash &&
    !model.isAllWorkspaces &&
    model.originFilter !== 'input' &&
    model.searchExtension &&
    model.onRankedChange;
  return (
    <div
      className="library-toolbar studio-bar"
      data-trash={model.isTrash || undefined}
      aria-label={t('library.controls')}
    >
      <div className="library-find" data-similar={similar ? '' : undefined}>
        {!model.ranked && (
          <label className="library-search">
            <span className="sr-only">{t('library.search')}</span>
            <EmptySearchIcon width={16} height={16} aria-hidden="true" />
            <LibrarySearchInput
              query={searchQuery}
              onCommit={(q) => onLibraryFiltersChange({ q })}
            />
          </label>
        )}
        {similar && model.searchExtension && (
          <LibraryRankedSearch
            extensionId={model.searchExtension}
            key={model.workspaceId + model.searchExtension}
            workspaceId={model.workspaceId}
            query={model.ranked}
            onChange={similar}
            example={
              model.selectedImageIds.length === 1
                ? model.sortedImages.find(
                    (image) => image.id === model.selectedImageIds[0] && image.origin !== 'input',
                  )
                : undefined
            }
          />
        )}
      </div>
      <div
        role="group"
        aria-label={t('library.tools.filter')}
        data-tools="filter"
        className="library-tools"
      >
        {model.isTrash ? (
          <div className="library-tool-set">
            <Menu modal={false}>
              <MenuTrigger
                render={<Button variant="ghost" size="sm" />}
                type="button"
                aria-label={t('library.trash.filterWorkspace')}
                className="library-tool"
              >
                {(() => {
                  const selectedId = model.trashWorkspace;
                  if (!selectedId) {
                    return (
                      <span>
                        {t('library.trash.allWorkspacesCount', {
                          count: String(model.trashSummary?.totalCount ?? model.totalCount),
                        })}
                      </span>
                    );
                  }
                  const liveWs = model.workspacesById.get(selectedId);
                  const summaryWs = model.trashSummary?.workspaces.find(
                    (entry) => entry.workspaceId === selectedId,
                  );
                  return (
                    <span className="max-w-36 truncate">
                      {liveWs?.name || summaryWs?.name || selectedId}
                    </span>
                  );
                })()}
              </MenuTrigger>
              <MenuContent side="bottom" align="start" className="w-64 p-1.5">
                <MenuRadioGroup
                  value={model.trashWorkspace ?? '__all__'}
                  onValueChange={(value) =>
                    onLibraryFiltersChange({ trashWorkspace: value === '__all__' ? null : value })
                  }
                >
                  <MenuRadioItem value="__all__" label={t('library.trash.allWorkspaces')}>
                    <span className="flex w-full items-center justify-between text-xs">
                      <span>{t('library.trash.allWorkspaces')}</span>
                      <span className="text-[color:var(--wb-dim)]">
                        {model.trashSummary?.totalCount ?? model.totalCount}
                      </span>
                    </span>
                  </MenuRadioItem>
                  {(model.trashSummary?.workspaces ?? []).map((entry) => {
                    const liveWs = model.workspacesById.get(entry.workspaceId);
                    const displayName = liveWs?.name || entry.name || entry.workspaceId;
                    return (
                      <MenuRadioItem
                        key={entry.workspaceId}
                        value={entry.workspaceId}
                        label={displayName}
                      >
                        <span className="flex w-full items-center justify-between gap-2 text-xs">
                          <span className="flex min-w-0 items-center gap-1.5">
                            <WorkspaceMark
                              accent={liveWs?.accent}
                              emoji={liveWs?.emoji}
                              size="xs"
                            />
                            <span className="truncate">{displayName}</span>
                            {!liveWs && (
                              <span className="shrink-0 text-[10px] text-[color:var(--wb-dim)]">
                                {t('library.trash.deletedWorkspace')}
                              </span>
                            )}
                          </span>
                          <span className="shrink-0 text-[color:var(--wb-dim)]">{entry.count}</span>
                        </span>
                      </MenuRadioItem>
                    );
                  })}
                </MenuRadioGroup>
              </MenuContent>
            </Menu>
          </div>
        ) : (
          <>
            <div role="group" aria-label={t('library.origin.label')} className="library-tool-set">
              {(
                [
                  {
                    value: 'outputs',
                    label: 'library.origin.outputs',
                    tip: 'library.origin.outputsTip',
                  },
                  { value: 'input', label: 'library.origin.input', tip: 'library.origin.inputTip' },
                  { value: 'all', label: 'library.origin.all', tip: 'library.origin.allTip' },
                ] as const satisfies ReadonlyArray<{
                  value: LibraryOriginFilter;
                  label: MessageKey;
                  tip: MessageKey;
                }>
              ).map((option) => (
                <ToolbarToggle
                  key={option.value}
                  label={t(option.label)}
                  tip={t(option.tip)}
                  pressed={model.originFilter === option.value}
                  onPress={() => onLibraryFiltersChange({ origin: option.value })}
                />
              ))}
            </div>
            <div className="library-tool-set">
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
                color={model.colorFilter}
                onOpenCollection={(collection) =>
                  model.onLibraryFiltersChange({ collection, unorganized: false, origin: 'all' })
                }
                onCatalogChanged={model.onRetryCatalog}
              />
              <LibraryColorMenu
                color={model.colorFilter}
                pending={model.colorFilter || sortOrder === 'color' ? model.catalogColorPending : 0}
                onColorChange={(color) => onLibraryFiltersChange({ color })}
              />
            </div>
          </>
        )}
        <div className="library-tool-set">
          <ToolbarToggle
            label={t('library.favorites')}
            icon={
              model.showFavoritesOnly ? (
                <HeartSolid width={16} height={16} />
              ) : (
                <Heart width={16} height={16} />
              )
            }
            collapses
            pressed={model.showFavoritesOnly}
            onPress={() => onLibraryFiltersChange({ favorites: !model.showFavoritesOnly })}
          />
          {!model.isTrash && (
            <ToolbarToggle
              label={t('library.unorganized')}
              icon={<Label width={16} height={16} />}
              collapses
              pressed={model.showUnorganizedOnly}
              onPress={() => onLibraryFiltersChange({ unorganized: !model.showUnorganizedOnly })}
            />
          )}
          {!model.isTrash && (
            <ToolbarToggle
              label={t('library.models')}
              tip={t('library.modelsHint')}
              icon={<Cube width={16} height={16} />}
              collapses
              pressed={model.showModelsOnly}
              onPress={() => onLibraryFiltersChange({ models: !model.showModelsOnly })}
            />
          )}
        </div>
      </div>
      <div
        role="group"
        aria-label={t('library.tools.view')}
        data-tools="view"
        className="library-tools"
      >
        <div
          role="group"
          aria-label={t('library.viewActive', { view: t(activeViewOption.labelKey) })}
          className="library-tool-set"
        >
          {IMAGE_GRID_VIEW_OPTIONS.map(({ value, labelKey, descriptionKey, Icon }) => (
            <ToolbarToggle
              key={value}
              label={t('library.viewLabel', { view: t(labelKey) })}
              tip={`${t(labelKey)}: ${t(descriptionKey)}`}
              icon={<Icon width={16} height={16} />}
              iconOnly
              pressed={value === viewMode}
              onPress={() => handleViewModeChange(value)}
            />
          ))}
        </div>
        <div
          className="library-tool-set"
          data-only={viewMode === 'list' || viewMode === 'cards' ? 'size' : undefined}
        >
          <Tooltip content={t('library.thumbnailSize')} position="bottom">
            <label className="library-tool-size">
              <Slider
                aria-label={t('library.thumbnailSize')}
                min={MIN_THUMBNAIL_SIZE}
                max={MAX_THUMBNAIL_SIZE}
                step={THUMBNAIL_SIZE_STEP}
                value={thumbnailSize}
                onValueChange={(nextValue) => setThumbnailSize(nextValue)}
              />
            </label>
          </Tooltip>
          {viewMode === 'grid' || viewMode === 'mosaic' ? (
            <ToolbarToggle
              label={t('library.titleMode.label')}
              tip={
                model.titleMode === 'always'
                  ? t('library.titleMode.alwaysTip')
                  : t('library.titleMode.hoverTip')
              }
              icon={<TitleCaption width={16} height={16} />}
              iconOnly
              pressed={model.titleMode === 'always'}
              onPress={() => model.setTitleMode(model.titleMode === 'always' ? 'hover' : 'always')}
            />
          ) : null}
        </div>
        <div className="library-tool-set">
          {model.ranked ? (
            <span className="library-tool-note">{t('library.similar.relevance')}</span>
          ) : (
            <Menu open={isSortMenuOpen} onOpenChange={setIsSortMenuOpen} modal={false}>
              <Tooltip content={t('library.sortTooltip')} position="bottom">
                <MenuTrigger
                  render={<Button variant="ghost" size="sm" />}
                  ref={sortButtonRef}
                  type="button"
                  aria-label={t('library.sortActive', { label: t(activeSortOption.labelKey) })}
                  aria-haspopup="menu"
                  aria-expanded={isSortMenuOpen}
                  aria-controls={sortMenuId}
                  className="library-tool"
                >
                  <ArrowUpDown width={16} height={16} />
                  <span className="library-sort-label">{t(activeSortOption.labelKey)}</span>
                </MenuTrigger>
              </Tooltip>
              <MenuContent
                id={sortMenuId}
                side="bottom"
                align="end"
                className="w-56 overflow-hidden p-1.5"
              >
                <div className="px-2 pb-1 pt-1 text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-dim)]">
                  {t('library.sortHeading')}
                </div>
                <MenuRadioGroup
                  value={sortOrder}
                  onValueChange={(value) =>
                    onLibraryFiltersChange({ sort: value as typeof sortOrder })
                  }
                  className="grid gap-0.5"
                >
                  {IMAGE_GRID_SORT_OPTIONS.filter(
                    (option) => model.isTrash || option.value !== 'deleted_desc',
                  ).map((option) => {
                    return (
                      <MenuRadioItem
                        key={option.value}
                        value={option.value}
                        label={t(option.labelKey)}
                        className="w-full text-left"
                      >
                        {t(option.labelKey)}
                      </MenuRadioItem>
                    );
                  })}
                </MenuRadioGroup>
              </MenuContent>
            </Menu>
          )}
          {model.onDetailsPanelChange ? (
            <ToolbarToggle
              label={t('library.panel.toggle')}
              tip={
                model.detailsPanel
                  ? t('library.panel.toggleOnTip')
                  : t('library.panel.toggleOffTip')
              }
              icon={<SidebarRight width={16} height={16} />}
              iconOnly
              pressed={model.detailsPanel}
              onPress={() => model.onDetailsPanelChange?.(!model.detailsPanel)}
            />
          ) : null}
        </div>
      </div>
      <div className="library-toolbar-actions" role="toolbar" aria-label={t('library.actions')}>
        <ImageGridActions model={model} />
        {model.isTrash ? (
          <>
            {model.trashSummary ? (
              <span className="hidden whitespace-nowrap text-xs text-[color:var(--wb-muted)] xl:inline">
                {t('library.trash.summary', {
                  count: formatNumber(trashScopeCount),
                  size: formatBytes(
                    model.trashWorkspace
                      ? (trashScopeFacet?.totalFileSizeBytes ?? 0)
                      : model.trashSummary.totalFileSizeBytes,
                  ),
                })}
              </span>
            ) : null}
            {trashScopeCount > 0 && model.onEmptyTrash ? (
              <Button
                variant="ghost"
                size="sm"
                type="button"
                onClick={model.onEmptyTrash}
                className="h-(--control-height) gap-1.5 whitespace-nowrap px-3 text-xs font-medium text-[color:var(--wb-muted)]"
              >
                <Trash2 width={14} height={14} />
                <span>
                  {model.trashWorkspace
                    ? t('library.trash.emptyWorkspace')
                    : t('library.trash.empty')}
                </span>
              </Button>
            ) : null}
            {model.totalCount > 0 && model.onRestoreAll ? (
              <Tooltip
                content={t('library.trash.restoreAllTip', { count: model.totalCount })}
                position="bottom"
              >
                <Button
                  size="sm"
                  type="button"
                  disabled={model.isRestoringAll}
                  onClick={() => void model.onRestoreAll?.()}
                  className="h-(--control-height) gap-1.5 whitespace-nowrap px-3 text-xs font-medium"
                >
                  <RefreshCw width={14} height={14} />
                  <span>{t('library.trash.restoreAll')}</span>
                </Button>
              </Tooltip>
            ) : null}
          </>
        ) : null}
      </div>
    </div>
  );
}

/** A latching key of the Library toolbar. With `collapses`, its text leaves at narrow widths. */
function ToolbarToggle({
  label,
  tip = label,
  icon,
  iconOnly = false,
  collapses = false,
  disabled = false,
  pressed,
  onPress,
}: {
  label: string;
  tip?: string;
  icon?: React.ReactNode;
  iconOnly?: boolean;
  collapses?: boolean;
  disabled?: boolean;
  pressed: boolean;
  onPress: () => void;
}) {
  return (
    <Tooltip content={tip} position="bottom">
      <Button
        variant="ghost"
        size="sm"
        type="button"
        disabled={disabled}
        aria-label={icon ? label : undefined}
        aria-pressed={pressed}
        onClick={onPress}
        className="library-tool"
      >
        {icon}
        {iconOnly ? null : (
          <span className={collapses ? 'library-tool-label' : undefined}>{label}</span>
        )}
      </Button>
    </Tooltip>
  );
}

/** What acts on the whole view: select, suggest a filing, and the Library's own menu. */
function ImageGridActions({ model }: { model: ImageGridModel }) {
  const { t } = useT();
  const [suggestionsWorkspace, setSuggestionsWorkspace] = useState<string | null>(null);
  if (suggestionsWorkspace && suggestionsWorkspace !== model.workspaceId)
    setSuggestionsWorkspace(null);
  const { imageCount, totalCount, isAllSelected, onDeselectAll, onSelectAllByQuery } = model;
  const canSelect = totalCount > 1 || imageCount > 1 || model.selectedImageCount > 0;
  const showSuggest =
    !model.isAllWorkspaces && !model.isTrash && model.originFilter !== 'input' && !model.ranked;
  const canSuggest =
    showSuggest &&
    // A workspace of references alone has no images in this view: Suggest starts on References.
    (imageCount > 0 || (model.originFilter === 'outputs' && (model.viewCounts?.all ?? 0) > 0));
  const showMenu = !model.isTrash;
  const canMenu = showMenu && imageCount > 0 && !model.isPartialCatalog;
  return (
    <div className="library-tools" data-tools="actions">
      <ToolbarToggle
        label={
          isAllSelected || totalCount === 0
            ? t('library.deselectAll')
            : t('library.selectAll', { count: formatNumber(totalCount) })
        }
        icon={
          isAllSelected ? <CheckSquare width={16} height={16} /> : <Square width={16} height={16} />
        }
        iconOnly
        disabled={!canSelect}
        pressed={isAllSelected}
        onPress={() => {
          if (isAllSelected || totalCount === 0) onDeselectAll();
          else void onSelectAllByQuery();
        }}
      />
      {showSuggest && (
        <Tooltip content={t('library.suggest')} position="bottom">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={!canSuggest}
            className="library-tool"
            aria-label={t('library.suggest')}
            onClick={() => setSuggestionsWorkspace(model.workspaceId)}
          >
            <FolderPlus width={16} height={16} />
          </Button>
        </Tooltip>
      )}
      {showMenu && (
        <Menu modal={false}>
          <Tooltip content={t('library.actions')} position="bottom">
            <MenuTrigger
              render={<Button variant="ghost" size="sm" />}
              type="button"
              disabled={!canMenu}
              aria-label={t('library.actions')}
              className="library-tool"
            >
              <MoreHoriz width={16} height={16} />
            </MenuTrigger>
          </Tooltip>
          <MenuContent side="bottom" align="end" className="w-max p-1.5">
            <MenuItem
              disabled={model.isExporting || !canMenu}
              onClick={() => model.onDownloadAll(model.sortedImages)}
            >
              <Download width={15} height={15} />
              <span>
                {model.isExporting
                  ? t('library.preparingDownload')
                  : t('library.downloadCount', { count: String(model.imageCount) })}
              </span>
            </MenuItem>
            {!model.isAllWorkspaces && !model.ranked && (
              <MenuItem
                variant="destructive"
                disabled={!canMenu}
                onClick={() => model.onClearWorkspace()}
              >
                <Trash2 width={15} height={15} />
                <span>{t('library.archiveWorkspace')}</span>
              </MenuItem>
            )}
          </MenuContent>
        </Menu>
      )}
      {!model.isAllWorkspaces && suggestionsWorkspace === model.workspaceId && (
        <OrganizeSuggestionsDialog
          key={suggestionsWorkspace}
          workspaceId={suggestionsWorkspace}
          onClose={() => setSuggestionsWorkspace(null)}
          onCatalogChanged={model.onRetryCatalog}
          onShowUnorganized={(source) =>
            model.onLibraryFiltersChange({
              ...clearedLibraryFilters(false, null),
              unorganized: true,
              origin: source === 'references' ? 'input' : 'outputs',
            })
          }
        />
      )}
    </div>
  );
}

function ImageGridEmptyState({ model }: { model: ImageGridModel }) {
  const { t } = useT();
  const { catalogError, onRetryCatalog, isCatalogLoading } = model;
  // A retry clears the error while it loads; the offline screen stays until the server answers.
  const [offline, setOffline] = useState(false);
  const offlineNow = catalogError
    ? catalogError === studioOfflineMessage()
    : offline && isCatalogLoading;
  if (offlineNow !== offline) setOffline(offlineNow);
  const gap = useSpacingGridGap();
  if (offlineNow && onRetryCatalog)
    return <StudioOffline className="min-h-0 flex-1" onRetry={onRetryCatalog} />;
  if (catalogError)
    return (
      <EmptyState
        className="min-h-0 flex-1"
        tone="error"
        icon={<EmptyAlertIcon />}
        title={t('library.catalogError')}
        detail={catalogError}
        actions={
          onRetryCatalog
            ? [{ label: t('library.retry'), variant: 'secondary', onClick: onRetryCatalog }]
            : undefined
        }
      />
    );
  if (isCatalogLoading)
    return (
      <LibraryLoadingGrid
        viewMode={model.viewMode}
        titleMode={model.titleMode}
        thumbnailSize={model.thumbnailSize}
        gap={gap}
      />
    );
  if (model.ranked)
    return (
      <EmptyState
        className="min-h-0 flex-1"
        title={t('library.similar.noResults')}
        detail={t('library.similar.noResultsHint')}
        actions={[
          {
            label: t('library.similar.literal'),
            variant: 'secondary',
            onClick: () => model.onRankedChange?.(null),
          },
        ]}
      />
    );
  return <ImageGridNoMatches model={model} />;
}

interface ImageGridViewportProps {
  scrollContainerRef: React.RefObject<HTMLDivElement | null>;
  cellsRef: React.RefObject<HTMLDivElement | null>;
  catalogScope: string;
  layout: ImageGridLayout;
  sortedImages: GeneratedImageWithConfig[];
  totalCount: number;
  viewMode: ImageGridViewMode;
  titleMode: ImageGridTitleMode;
  thumbnailSize: number;
  viewportHeight: number;
  barOpen: boolean;
  filterBar: React.ReactNode;
  filterChipCount: number;
  hasMore: boolean;
  isCatalogLoading: boolean;
  onLoadMore?: () => void | Promise<void>;
  requestAutoLoadMore: () => void;
  workspaceId: string;
  workspacesById: ReadonlyMap<string, Workspace>;
  isAllWorkspaces: boolean;
  isTrash: boolean;
  extensionBadges: ReadonlyMap<string, string>;
  tagColors: ReadonlyMap<string, string | null>;
  selectedImageIds: string[];
  selectedImageIdSet: ReadonlySet<string>;
  onSelectIds: (ids: string[], mode: 'replace' | 'add') => void;
  onDeselectAll: () => void;
  onClearBatchNotice: () => void;
  selectionAnchorIdRef: React.RefObject<string | null>;
  marqueeActiveRef: React.RefObject<React.RefObject<boolean> | null>;
  focusCardAtIndexRef: React.RefObject<((index: number) => void) | null>;
  scrollToTopRef: React.RefObject<(() => void) | null>;
  activeModalImageId?: string | null;
  alwaysShowCardActions: boolean;
  isCoarsePointer: boolean;
  language: string;
  cardLabels: ImageCardStaticLabels;
  onImageClick: ImageItemProps['onImageClick'];
  onImageOpen: ImageItemProps['onImageOpen'];
  onSelectionChange: ImageItemProps['onSelectionChange'];
  onRegenerate: ImageItemProps['onRegenerate'];
  onAddToContext: ImageItemProps['onAddToContext'];
  onLoadConfig: ImageItemProps['onLoadConfig'];
  onLoadFromImage?: ImageItemProps['onLoadFromImage'];
  onDelete: ImageItemProps['onDelete'];
  onToggleFavorite: ImageItemProps['onToggleFavorite'];
  onRestoreSelected?: (imageIds: string[]) => Promise<number | null>;
  setPurgeConfirmIds: React.Dispatch<React.SetStateAction<string[] | null>>;
}

const ImageGridViewport: React.FC<ImageGridViewportProps> = React.memo((props) => {
  const {
    scrollContainerRef,
    cellsRef,
    catalogScope,
    layout,
    sortedImages,
    totalCount,
    viewMode,
    titleMode,
    thumbnailSize,
    viewportHeight,
    barOpen,
    filterBar,
    filterChipCount,
    hasMore,
    isCatalogLoading,
    onLoadMore,
    requestAutoLoadMore,
    workspaceId,
    workspacesById,
    isAllWorkspaces,
    isTrash,
    extensionBadges,
    tagColors,
    selectedImageIds,
    selectedImageIdSet,
    onSelectIds,
    onDeselectAll,
    onClearBatchNotice,
    selectionAnchorIdRef,
    marqueeActiveRef,
    focusCardAtIndexRef,
    scrollToTopRef,
    activeModalImageId,
    alwaysShowCardActions,
    isCoarsePointer,
    language,
    cardLabels,
    onImageClick,
    onImageOpen,
    onSelectionChange,
    onRegenerate,
    onAddToContext,
    onLoadConfig,
    onLoadFromImage,
    onDelete,
    onToggleFavorite,
    onRestoreSelected,
    setPurgeConfirmIds,
  } = props;
  const { t } = useT();
  const surfaceRef = useRef<HTMLDivElement | null>(null);
  const autoLoadSentinelRef = useRef<HTMLDivElement | null>(null);
  const scrollRafRef = useRef<number | null>(null);
  const scrollIdleTimerRef = useRef<number | null>(null);
  const isScrollingRef = useRef(false);
  const scrollTopRef = useRef(0);
  const scrollViewportHeightRef = useRef(viewportHeight);
  const surfaceOffsetTopRef = useRef(0);
  const browsingAnchorRef = useRef<{
    scope: string;
    id: string;
    offset: number;
    lastY: number;
  } | null>(null);
  const anchorScopeRef = useRef<string | null>(null);
  const layoutGeometryKey = `${viewMode}:${thumbnailSize}:${titleMode}:${layout.columnCount}:${layout.itemWidth}`;
  const prevLayoutGeometryRef = useRef<string>(layoutGeometryKey);
  const [focusedImageId, setFocusedImageId] = useState<string | null>(null);
  const [scrollSettledHoverId, setScrollSettledHoverId] = useState<string | null>(null);
  const handleClearScrollHover = useCallback((id: string) => {
    setScrollSettledHoverId((previous) => (previous === id ? null : previous));
  }, []);
  const focusedIndex =
    focusedImageId !== null ? (layout.indexById.get(focusedImageId) ?? null) : null;

  const latestRef = useLatestRef({
    layout,
    catalogScope,
    focusedIndex,
    hasMore,
    requestAutoLoadMore,
  });

  const [windowState, setWindowState] = useState<QuantizedImageGridWindow>(() =>
    resolveQuantizedImageGridWindow(null, {
      layout,
      scrollTop: 0,
      viewportHeight: scrollViewportHeightRef.current,
      overscanPx: IMAGE_GRID_VIRTUAL_OVERSCAN_PX,
      focusedIndex: null,
    }),
  );

  const syncVisibleWindow = useCallback(
    (overrideFocusedIndex?: number | null) => {
      const current = latestRef.current;
      const gridScrollTop = Math.max(0, scrollTopRef.current - surfaceOffsetTopRef.current);
      setWindowState((previous) =>
        resolveQuantizedImageGridWindow(previous, {
          layout: current.layout,
          scrollTop: gridScrollTop,
          viewportHeight: scrollViewportHeightRef.current,
          overscanPx: IMAGE_GRID_VIRTUAL_OVERSCAN_PX,
          focusedIndex:
            overrideFocusedIndex !== undefined ? overrideFocusedIndex : current.focusedIndex,
        }),
      );
    },
    [latestRef],
  );

  useEffect(() => {
    const element = scrollContainerRef.current;
    if (!element) {
      scrollTopRef.current = 0;
      scrollViewportHeightRef.current = viewportHeight;
      surfaceOffsetTopRef.current = 0;
      syncVisibleWindow();
      return;
    }

    const updateScrollViewport = () => {
      scrollTopRef.current = element.scrollTop;
      scrollViewportHeightRef.current = element.clientHeight || viewportHeight;
      surfaceOffsetTopRef.current = surfaceRef.current?.offsetTop ?? 0;
      syncVisibleWindow();
    };

    updateScrollViewport();

    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', updateScrollViewport);
      return () => window.removeEventListener('resize', updateScrollViewport);
    }

    const resizeObserver = new ResizeObserver(updateScrollViewport);
    resizeObserver.observe(element);
    return () => resizeObserver.disconnect();
  }, [scrollContainerRef, viewportHeight, syncVisibleWindow]);

  useLayoutEffect(() => {
    surfaceOffsetTopRef.current = surfaceRef.current?.offsetTop ?? 0;
  }, [filterChipCount, viewMode]);

  // Passive native scroll listener: isolates scroll updates to this viewport, avoids main-thread
  // scroll blocking, and triggers proactive paging well before reaching the bottom.
  useEffect(() => {
    const element = scrollContainerRef.current;
    if (!element) return;

    const handleScroll = () => {
      if (!isScrollingRef.current) {
        setScrollSettledHoverId((previous) => (previous === null ? previous : null));
      }
      isScrollingRef.current = true;
      if (scrollIdleTimerRef.current !== null) {
        window.clearTimeout(scrollIdleTimerRef.current);
      }
      scrollIdleTimerRef.current = window.setTimeout(() => {
        scrollIdleTimerRef.current = null;
        isScrollingRef.current = false;
        const hoveredId =
          element.querySelector<HTMLElement>('[data-catalog-image-id]:hover')?.dataset
            .catalogImageId ?? null;
        if (hoveredId) setScrollSettledHoverId(hoveredId);
      }, 120);

      scrollTopRef.current = element.scrollTop;
      if (scrollRafRef.current !== null) return;
      scrollRafRef.current = requestAnimationFrame(() => {
        scrollRafRef.current = null;
        const current = latestRef.current;
        const currentScrollTop = element.scrollTop;
        scrollTopRef.current = currentScrollTop;
        const gridScrollTop = Math.max(0, currentScrollTop - surfaceOffsetTopRef.current);
        if (gridScrollTop <= 0) {
          browsingAnchorRef.current = null;
          saveLibraryScroll(current.catalogScope, null);
        } else {
          const anchor = resolveImageGridAnchor(current.layout, gridScrollTop);
          const anchorIndex = anchor ? current.layout.indexById.get(anchor.id) : undefined;
          browsingAnchorRef.current =
            anchor && anchorIndex !== undefined
              ? { scope: current.catalogScope, ...anchor, lastY: current.layout.y[anchorIndex] }
              : null;
          saveLibraryScroll(current.catalogScope, {
            scrollTop: currentScrollTop,
            anchorId: anchor?.id,
            anchorOffset: anchor?.offset,
          });
        }
        syncVisibleWindow();
        if (
          current.hasMore &&
          gridScrollTop +
            scrollViewportHeightRef.current +
            Math.max(2400, scrollViewportHeightRef.current * 2.5) >=
            current.layout.totalHeight
        ) {
          current.requestAutoLoadMore();
        }
      });
    };

    element.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      element.removeEventListener('scroll', handleScroll);
      if (scrollRafRef.current !== null) {
        cancelAnimationFrame(scrollRafRef.current);
        scrollRafRef.current = null;
      }
      if (scrollIdleTimerRef.current !== null) {
        window.clearTimeout(scrollIdleTimerRef.current);
        scrollIdleTimerRef.current = null;
      }
      isScrollingRef.current = false;
    };
  }, [latestRef, scrollContainerRef, syncVisibleWindow]);

  useLayoutEffect(() => {
    const element = scrollContainerRef.current;
    const geometryChanged = prevLayoutGeometryRef.current !== layoutGeometryKey;
    prevLayoutGeometryRef.current = layoutGeometryKey;
    if (anchorScopeRef.current !== catalogScope) {
      surfaceOffsetTopRef.current = surfaceRef.current?.offsetTop ?? 0;
      anchorScopeRef.current = catalogScope;
      browsingAnchorRef.current = null;
      const saved = SAVED_LIBRARY_SCROLL.get(catalogScope);
      if (element && saved && saved.scrollTop > 0 && layout.totalHeight > 0) {
        let targetTop = saved.scrollTop;
        if (saved.anchorId) {
          const anchorIndex = layout.indexById.get(saved.anchorId);
          if (anchorIndex !== undefined) {
            targetTop = Math.max(
              0,
              surfaceOffsetTopRef.current + layout.y[anchorIndex] - (saved.anchorOffset ?? 0),
            );
            browsingAnchorRef.current = {
              scope: catalogScope,
              id: saved.anchorId,
              offset: saved.anchorOffset ?? 0,
              lastY: layout.y[anchorIndex],
            };
          }
        }
        const maxTop = Math.max(
          0,
          surfaceOffsetTopRef.current +
            layout.totalHeight -
            (element.clientHeight || viewportHeight),
        );
        const clampedTop = Math.min(targetTop, maxTop);
        element.scrollTop = clampedTop;
        scrollTopRef.current = clampedTop;
      } else if (element) {
        scrollTopRef.current = element.scrollTop;
      }
      syncVisibleWindow();
      return;
    }
    const anchor = browsingAnchorRef.current;
    if (element && anchor?.scope === catalogScope) {
      const index = layout.indexById.get(anchor.id);
      if (index !== undefined) {
        const nextY = layout.y[index];
        // Restore scroll when geometry changed or prepended cards shifted the anchor card.
        if (geometryChanged || nextY !== anchor.lastY) {
          if (geometryChanged) {
            surfaceOffsetTopRef.current = surfaceRef.current?.offsetTop ?? 0;
          }
          const targetTop = Math.max(0, surfaceOffsetTopRef.current + nextY - anchor.offset);
          anchor.lastY = nextY;
          if (Math.abs(element.scrollTop - targetTop) > 0.5) {
            element.scrollTop = targetTop;
            scrollTopRef.current = targetTop;
            saveLibraryScroll(catalogScope, {
              scrollTop: targetTop,
              anchorId: anchor.id,
              anchorOffset: anchor.offset,
            });
          }
        }
      }
    }
    syncVisibleWindow();
  }, [
    catalogScope,
    layout,
    layoutGeometryKey,
    focusedIndex,
    scrollContainerRef,
    syncVisibleWindow,
    viewportHeight,
  ]);

  // If the focused card was removed while focused, keep keyboard navigation parked on the scroller.
  useEffect(() => {
    if (focusedImageId !== null && focusedIndex === null) {
      setFocusedImageId(null);
      const scroller = scrollContainerRef.current;
      if (scroller && (document.activeElement === document.body || !document.activeElement)) {
        scroller.focus({ preventScroll: true });
      }
    }
  }, [focusedImageId, focusedIndex, scrollContainerRef]);

  useEffect(() => {
    scrollToTopRef.current = () => {
      scrollTopRef.current = 0;
      browsingAnchorRef.current = null;
      saveLibraryScroll(latestRef.current.catalogScope, null);
      scrollContainerRef.current?.scrollTo({ top: 0 });
      syncVisibleWindow();
    };
    focusCardAtIndexRef.current = (nextIndex: number) => {
      const scroller = scrollContainerRef.current;
      const currentLayout = latestRef.current.layout;
      if (!scroller || nextIndex < 0 || nextIndex >= currentLayout.ids.length) return;
      const offsetTop = surfaceRef.current?.offsetTop ?? 0;
      surfaceOffsetTopRef.current = offsetTop;
      const targetTop = offsetTop + currentLayout.y[nextIndex];
      const targetBottom = targetTop + currentLayout.h[nextIndex];
      const viewTop = scroller.scrollTop;
      const viewBottom = viewTop + scroller.clientHeight;
      if (targetTop < viewTop) scroller.scrollTop = targetTop;
      else if (targetBottom > viewBottom) scroller.scrollTop = targetBottom - scroller.clientHeight;
      scrollTopRef.current = scroller.scrollTop;
      const targetId = currentLayout.ids[nextIndex];
      setFocusedImageId(targetId);
      syncVisibleWindow(nextIndex);
      requestAnimationFrame(() => {
        scroller
          .querySelector<HTMLElement>(`[data-catalog-image-id="${targetId}"] button`)
          ?.focus({ preventScroll: true });
      });
    };
    return () => {
      scrollToTopRef.current = null;
      focusCardAtIndexRef.current = null;
    };
  }, [focusCardAtIndexRef, latestRef, scrollContainerRef, scrollToTopRef, syncVisibleWindow]);

  useEffect(() => {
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
  }, [hasMore, requestAutoLoadMore, scrollContainerRef, viewMode]);

  const [marqueePreviewIds, setMarqueePreviewIds] = useState<ReadonlySet<string> | null>(null);
  const [marqueeAdditive, setMarqueeAdditive] = useState(false);

  const marquee = useGridMarquee({
    surfaceRef,
    cellsRef,
    scrollRef: scrollContainerRef,
    disabled: sortedImages.length === 0,
    onPreview: (rect, additive) => {
      if (!rect) {
        setMarqueePreviewIds(null);
        setMarqueeAdditive(false);
        return;
      }
      const next = new Set(selectImageGridIdsInRect(layout, rect));
      setMarqueeAdditive(additive);
      setMarqueePreviewIds((previous) => {
        if (previous && previous.size === next.size && [...next].every((id) => previous.has(id))) {
          return previous;
        }
        return next;
      });
    },
    onCommit: (rect, additive) => {
      setMarqueePreviewIds(null);
      setMarqueeAdditive(false);
      const ids = selectImageGridIdsInRect(layout, rect);
      onClearBatchNotice();
      if (ids.length > 0 || !additive) {
        onSelectIds(ids, additive ? 'add' : 'replace');
        selectionAnchorIdRef.current = ids[0] ?? null;
      }
    },
    onEmptyClick: () => {
      if (selectedImageIds.length > 0) {
        onDeselectAll();
        selectionAnchorIdRef.current = null;
      }
    },
  });

  useEffect(() => {
    marqueeActiveRef.current = marquee.isActiveRef;
    return () => {
      marqueeActiveRef.current = null;
    };
  }, [marquee.isActiveRef, marqueeActiveRef]);

  const effectiveSelectedIdSet = useMemo(() => {
    if (!marqueePreviewIds) return selectedImageIdSet;
    if (!marqueeAdditive) return marqueePreviewIds;
    const merged = new Set(selectedImageIdSet);
    for (const id of marqueePreviewIds) merged.add(id);
    return merged;
  }, [marqueeAdditive, marqueePreviewIds, selectedImageIdSet]);

  const handleRestoreImage = useCallback(
    (id: string) => {
      void onRestoreSelected?.([id]);
    },
    [onRestoreSelected],
  );
  const handlePurgeImage = useCallback(
    (id: string) => {
      setPurgeConfirmIds([id]);
    },
    [setPurgeConfirmIds],
  );
  const trashWorkspaceFallbacks = useMemo(() => {
    if (!isTrash) return null;
    const map = new Map<
      string,
      { id: string; name: string; createdAt: number; accent: null; emoji: null }
    >();
    for (const image of sortedImages) {
      const wsId = image.workspaceId || 'default';
      if (!workspacesById.has(wsId) && !map.has(wsId)) {
        map.set(wsId, {
          id: wsId,
          name: image.deletedWorkspaceName || wsId,
          createdAt: 0,
          accent: null,
          emoji: null,
        });
      }
    }
    return map;
  }, [isTrash, workspacesById, sortedImages]);

  const handleFocusCapture = useCallback((event: React.FocusEvent<HTMLDivElement>) => {
    const card = (event.target as HTMLElement | null)?.closest?.<HTMLElement>(
      '[data-catalog-image-id]',
    );
    const id = card?.dataset.catalogImageId ?? null;
    if (id) setFocusedImageId(id);
  }, []);

  const handleBlurCapture = useCallback((event: React.FocusEvent<HTMLDivElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
      setFocusedImageId(null);
    }
  }, []);

  const visibleIndices = windowState.indices;
  const listAriaLabel = `${t(isTrash ? 'nav.trash' : 'nav.library')} (${formatNumber(totalCount)})`;

  return (
    <div
      ref={scrollContainerRef}
      tabIndex={-1}
      onFocusCapture={handleFocusCapture}
      onBlurCapture={handleBlurCapture}
      style={{ overflowAnchor: 'none' }}
      data-view={viewMode}
      className={`library-scroller custom-scrollbar relative min-h-0 flex-1 overflow-y-auto px-(--gutter) pt-(--gutter) ${barOpen ? 'pb-24' : 'pb-(--gutter)'}`}
    >
      {filterBar}
      <div ref={surfaceRef} className="library-grid-surface relative min-h-full">
        <div
          ref={cellsRef}
          role="list"
          aria-label={listAriaLabel}
          className="library-grid-cells"
          style={{ height: layout.totalHeight }}
        >
          {visibleIndices.map((index) => {
            const image = sortedImages[index];
            if (!image) return null;
            const wsId = image.workspaceId || 'default';
            const imageWorkspace = workspacesById.get(wsId) ?? trashWorkspaceFallbacks?.get(wsId);
            return (
              <div
                key={image.id}
                role="listitem"
                aria-posinset={index + 1}
                aria-setsize={totalCount}
                style={{
                  width: layout.w[index],
                  height: layout.h[index],
                  transform: `translate3d(${layout.x[index]}px, ${layout.y[index]}px, 0)`,
                }}
                className={`library-grid-cell ${
                  activeModalImageId === image.id ? 'opacity-0' : 'opacity-100'
                }`}
              >
                <ImageItem
                  workspaceId={image.workspaceId || workspaceId}
                  imageWorkspace={imageWorkspace}
                  isAllWorkspaces={isAllWorkspaces}
                  isTrash={isTrash}
                  extensionBadge={extensionBadges.get(image.id)}
                  onRestoreImage={onRestoreSelected ? handleRestoreImage : undefined}
                  onPurgeImage={handlePurgeImage}
                  image={image}
                  isSelected={effectiveSelectedIdSet.has(image.id)}
                  onImageClick={onImageClick}
                  onImageOpen={onImageOpen}
                  onSelectionChange={onSelectionChange}
                  onRegenerate={onRegenerate}
                  onAddToContext={onAddToContext}
                  onLoadConfig={onLoadConfig}
                  onLoadFromImage={onLoadFromImage}
                  onDelete={onDelete}
                  onToggleFavorite={onToggleFavorite}
                  alwaysShowActions={alwaysShowCardActions}
                  priorityLoad={shouldPriorityLoadImageGridItem({
                    estimatedTop: layout.y[index],
                    viewportHeight,
                  })}
                  viewMode={viewMode}
                  thumbnailSize={thumbnailSize}
                  itemWidth={layout.w[index]}
                  itemHeight={layout.h[index]}
                  titleMode={titleMode}
                  tagColors={tagColors}
                  isCoarsePointer={isCoarsePointer}
                  isScrollingRef={isScrollingRef}
                  isHoveredAfterScroll={scrollSettledHoverId === image.id}
                  onClearScrollHover={handleClearScrollHover}
                  language={language}
                  labels={cardLabels}
                />
              </div>
            );
          })}
        </div>
        {marquee.box && (
          <div
            className="library-marquee-box"
            aria-hidden="true"
            style={{
              transform: `translate3d(${marquee.box.x}px, ${marquee.box.y}px, 0)`,
              width: marquee.box.width,
              height: marquee.box.height,
            }}
          />
        )}
        <div ref={autoLoadSentinelRef} className="h-px w-full" aria-hidden="true" />
        {hasMore && onLoadMore && (
          <ImageGridPagination
            hasMore={hasMore}
            onLoadMore={onLoadMore}
            isCatalogLoading={isCatalogLoading}
          />
        )}
      </div>
    </div>
  );
});

function ImageGridPagination({
  hasMore,
  onLoadMore,
  isCatalogLoading,
}: {
  hasMore: boolean;
  onLoadMore: () => void | Promise<void>;
  isCatalogLoading: boolean;
}) {
  const { t } = useT();
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const busy = isCatalogLoading || isLoadingMore;

  const handleLoadMore = () => {
    if (busy) return;
    setIsLoadingMore(true);
    void Promise.resolve(onLoadMore()).finally(() => setIsLoadingMore(false));
  };

  return (
    <div className="flex flex-col items-center gap-3 py-6 text-center">
      {hasMore && (
        <Button
          variant="secondary"
          size="sm"
          type="button"
          onClick={handleLoadMore}
          disabled={busy}
        >
          {busy ? <Loader2 size={16} /> : null}
          {busy ? t('library.loading') : t('library.loadMore')}
        </Button>
      )}
    </div>
  );
}

function ImageGridNoMatches({ model }: { model: ImageGridModel }) {
  const { t } = useT();
  const {
    isTrash,
    isAllWorkspaces,
    filterChips,
    viewCounts,
    originFilter,
    searchQuery,
    showFavoritesOnly,
    showUnorganizedOnly,
    showModelsOnly,
    collectionId,
    onLibraryFiltersChange,
    onCreate,
    otherWorkspaceImageCount,
  } = model;
  const filtered = filterChips.length > 0;
  const hidden = viewCounts?.all ?? 0;
  const pageClass = 'min-h-0 flex-1';
  const create = (variant: EmptyStateAction['variant']): EmptyStateAction[] =>
    onCreate
      ? [
          {
            label: t('library.createImage'),
            tooltip: t('emptyState.library.createTip'),
            variant,
            onClick: onCreate,
          },
        ]
      : [];
  // Inputs is a view, not a search: without references there is nothing to clear.
  if (originFilter === 'input' && filterChips.length === 1)
    return (
      <EmptyState
        className={pageClass}
        icon={<Photo />}
        title={t('library.filters.noInputs')}
        detail={t('library.filters.noInputsHint')}
        actions={[
          ...(onCreate
            ? [
                {
                  label: t('library.filters.addInput'),
                  tooltip: t('library.filters.addInputTip'),
                  variant: 'default' as const,
                  onClick: () => {
                    requestReferenceMenu();
                    onCreate();
                  },
                },
              ]
            : []),
          {
            label: t('library.filters.showOutputs'),
            variant: onCreate ? 'secondary' : 'default',
            onClick: () => onLibraryFiltersChange({ origin: 'outputs' }),
          },
        ]}
      />
    );
  // Filters hide everything: say how many images are behind them and clear them in one click.
  if (filtered && hidden > 0)
    return (
      <EmptyState
        className={pageClass}
        icon={<EmptyFilterIcon />}
        title={t(
          isTrash
            ? 'library.filters.hidingTrash'
            : isAllWorkspaces
              ? 'library.filters.hidingAll'
              : 'library.filters.hidingWorkspace',
          { count: String(hidden) },
        )}
        detail={t('library.filters.hidingHint', {
          filters: filterChips.map((chip) => chip.label).join(' · '),
        })}
        actions={[
          {
            label: t('library.clearFilters'),
            variant: 'default',
            onClick: () => onLibraryFiltersChange(clearedLibraryFilters(isTrash, viewCounts)),
          },
        ]}
      />
    );
  if (isTrash)
    return filtered ? (
      <EmptyState
        className={pageClass}
        icon={<EmptySearchIcon />}
        title={t('library.noMatches')}
        info={t('library.trash.noMatchesHint')}
        actions={[
          {
            label: t('library.clearFilters'),
            variant: 'default',
            onClick: () => onLibraryFiltersChange(clearedLibraryFilters(true, viewCounts)),
          },
        ]}
      />
    ) : (
      <EmptyState
        className={pageClass}
        icon={<Trash2 />}
        title={t('library.trash.isEmpty')}
        info={t('library.trash.isEmptyHint')}
        actions={[
          {
            label: t('emptyState.trash.back'),
            variant: 'secondary',
            onClick: () =>
              onLibraryFiltersChange({
                scope: null,
                trashWorkspace: null,
                ...(model.sortOrder === 'deleted_desc' && { sort: 'desc' as const }),
              }),
          },
        ]}
      />
    );
  // The default view leaves inputs out, so a workspace of references alone is not empty.
  if (!filtered && originFilter === 'outputs' && hidden > 0)
    return (
      <EmptyState
        className={pageClass}
        icon={<Photo />}
        title={t('library.filters.noOutputs')}
        detail={t('library.filters.noOutputsHint', { count: String(hidden) })}
        actions={[
          {
            label: t('library.filters.showInputs'),
            variant: 'default',
            onClick: () => onLibraryFiltersChange({ origin: 'all' }),
          },
          ...create('secondary'),
        ]}
      />
    );
  if (!filtered && otherWorkspaceImageCount > 0)
    return (
      <EmptyState
        className={pageClass}
        icon={<Photo />}
        title={t('library.emptyWorkspace')}
        detail={t('library.emptyWorkspaceHint', {
          images: formatNumber(otherWorkspaceImageCount),
        })}
        actions={[
          ...create('default'),
          {
            label: t('library.openWorkspaces'),
            variant: onCreate ? 'secondary' : 'default',
            onClick: () => window.dispatchEvent(new Event(OPEN_WORKSPACE_SWITCHER)),
          },
        ]}
      />
    );
  if (!filtered)
    return (
      <EmptyState
        className={pageClass}
        icon={<CozyMascot compact size={30} state="waiting" />}
        title={t('library.startHere')}
        actions={[
          ...create('default'),
          {
            label: t('emptyState.library.import'),
            variant: 'secondary',
            tooltip: t('emptyState.library.importTip'),
            onClick: () => openStudioSettings('library', 'importSources'),
          },
          {
            label: t('emptyState.library.browseStyles'),
            variant: 'ghost',
            tooltip: t('emptyState.library.browseStylesTip'),
            onClick: () => openStudioView('styles'),
          },
        ]}
      />
    );
  return (
    <EmptyState
      className={pageClass}
      icon={<EmptySearchIcon />}
      title={t('library.noMatches')}
      detail={
        showUnorganizedOnly && (collectionId || parseCatalogSearch(searchQuery).tags.length)
          ? t('library.unorganizedFilterHint')
          : searchQuery
            ? t('library.noResultsQuery', { query: searchQuery })
            : collectionId
              ? t('library.emptyCollection')
              : showFavoritesOnly
                ? t('library.noFavoritesView')
                : showUnorganizedOnly
                  ? t('library.allOrganized')
                  : showModelsOnly
                    ? t('library.noModels')
                    : undefined
      }
      actions={[
        {
          label:
            collectionId &&
            !searchQuery &&
            !showFavoritesOnly &&
            !showUnorganizedOnly &&
            !showModelsOnly
              ? t('library.showAll')
              : t('library.clearFilters'),
          variant: 'default',
          onClick: () => onLibraryFiltersChange(clearedLibraryFilters(false, viewCounts)),
        },
      ]}
    />
  );
}
