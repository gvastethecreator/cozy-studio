import { Badge } from '@/components/ui/badge';
import { Toggle } from '@/components/ui/toggle';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Slider } from '@/components/ui/Slider';
import { formatDate, formatNumber, formatTime, t, useT } from '../lib/i18n';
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
import type {
  GeneratedImageWithConfig,
  ImageGenerationConfig,
  StudioGenerationPlaceholder,
  Workspace,
} from '../types';
import {
  IconDownloadFilled as Download,
  IconCirclePlusFilled as PlusCircle,
  IconRefresh as RefreshCw,
  IconTrashFilled as Trash2,
  IconCheck as Check,
  IconCopyFilled as Copy,
  IconHeart as Heart,
  IconHeartFilled as HeartSolid,
  IconTagFilled as Label,
  IconPhotoOff as ImageOff,
  IconPhotoFilled as Photo,
  IconArrowsSort as ArrowUpDown,
  IconLayoutGridFilled as LayoutGrid,
  IconColumns3 as LayoutCollage,
  IconList as LayoutList,
  IconHierarchy2 as LayoutCards,
  IconSquareCheckFilled as CheckSquare,
  IconSquare as Square,
  IconLayoutColumns as ViewColumns2,
  IconFolderPlus as FolderPlus,
  IconArrowRight as ArrowRight,
  IconDots as MoreHoriz,
  IconWand as Wand,
  IconSparklesFilled as Sparkles,
  IconTextCaption as TitleCaption,
  IconFolder as FolderOutline,
  IconAlertTriangle as EmptyAlertIcon,
  IconFilter as EmptyFilterIcon,
  IconSearch as EmptySearchIcon,
  IconLayoutSidebarRight as SidebarRight,
  IconCursorText as RenameIcon,
} from '@tabler/icons-react';
import { requestWizardBatchAnalysis } from '../lib/catalogImageDrag';
import * as promptWizardModule from './prompt-wizard/module';
import { selectionChatRequest } from './prompt-wizard/chatContext';
import {
  libraryActionExtensions,
  openExtensionView,
  useCodeExtensions,
} from '../lib/codeExtensionState';
import { isWorkflowModuleEnabled } from '../lib/workflowModuleState';
import { requestPromptWizard } from '../services/studio-api/promptWizard';
import { createStudioEventStream } from '../services/studioEventSource';
import { ImageActionsMenu } from './ImageActionsMenu';
import { COMPARE_MAX_IMAGES } from './ImageComparison';
import { ImageTagsMenu, ImageCollectionsMenu } from './ImageCollectionsMenu';
import { LibraryColorMenu } from './LibraryColorMenu';
import { LibrarySemanticSearch } from './LibrarySemanticSearch';
import type { SemanticQuery } from '../packages/shared/src/catalogSemantic';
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
  type CatalogOrganizeResult,
  type CatalogOrganizeUndoResult,
  type CatalogTrashSummaryFacet,
} from '../packages/shared/src';
import { ImageOrganizationDialog } from './ImageOrganizationDialog';
import { LibraryDetailsPanel } from './LibraryDetailsPanel';
import { MoveToWorkspaceDialog } from './MoveToWorkspaceDialog';
import { OrganizeSuggestionsDialog } from './OrganizeSuggestionsDialog';
import { Menu, MenuContent, MenuItem, MenuTrigger, MenuRadioGroup, MenuRadioItem } from './ui/menu';
import { BatchActionsBar, type BatchAction, type BatchNotice } from './ui/batch-actions-bar';
import { copyImageToClipboard, downloadImage, generateSmartFilename } from '../utils/fileUtils';
import Tooltip from './StudioTooltip';
import {
  CATALOG_ORGANIZATION_CHANGED,
  getCatalogImageDetail,
  moveCatalogImages,
  notifyCatalogOrganizationChanged,
  queryCatalogIds,
  restoreCatalogByFilter,
  undoCatalogOrganize,
} from '../services/studio-api/catalog';
import { STUDIO_OFFLINE_MESSAGE } from '../services/studio-api/http';
import { catalogImageOriginalUrl } from '../services/studio-api/imageRecipe';
import { buildGenerationConfigFromCatalogImage } from '../utils/catalogImageGenerationConfig';
import { useToastUi } from '../contexts/GlobalContext';
import { useImageConversion } from '../contexts/ImageConversionContext';
import { useImageRename } from '../contexts/ImageRenameContext';
import { libraryCardTitle } from '../lib/libraryCardTitle';
import { readLibraryImageFacts } from '../lib/libraryCardMeta';
import { useLatestRef } from '../hooks/useLatestRef';
import { useLocalStorage } from '../hooks/useLocalStorage';
import { useCatalogOrganization } from '../hooks/useCatalogOrganization';
import { useGridMarquee } from '../hooks/useGridMarquee';
import { resolveCatalogThumbnailSrcSet } from '../lib/studioCatalogImageAdapter';
import {
  shouldAlwaysShowCatalogCardActions,
  shouldMountCatalogCardActions,
} from '../lib/catalogCardActionSurface';
import {
  computeImageGridLayout,
  resolveImageGridAnchor,
  resolveImageGridLayoutWindow,
  resolveImageGridRangeIds,
  selectImageGridIdsInRect,
} from '../lib/imageGridLayout';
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

interface ImageItemProps {
  workspaceId: string;
  imageWorkspace?: Workspace;
  isAllWorkspaces?: boolean;
  isTrash?: boolean;
  isAnalyzed?: boolean;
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
  transitionName?: string;
  alwaysShowActions?: boolean;
  priorityLoad?: boolean;
  viewMode: ImageGridViewMode;
  thumbnailSize: number;
  itemWidth?: number;
  /** Grid and Mosaic: title under the image, or over it on hover and focus. */
  titleMode?: ImageGridTitleMode;
  /** Tag name → color, for the tag chips in Rows. */
  tagColors?: ReadonlyMap<string, string | null>;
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
    value: 'deleted_desc',
    labelKey: 'library.sort.deletedDesc',
    descriptionKey: 'library.sort.deletedDescDescription',
  },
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
    value: 'color',
    labelKey: 'library.sort.color',
    descriptionKey: 'library.sort.colorDescription',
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

type GridItem = { image: GeneratedImageWithConfig };

export interface ImageGridProps {
  semantic?: SemanticQuery;
  onSemanticChange?: (query: SemanticQuery | null) => void;
  images: GeneratedImageWithConfig[];
  generationPlaceholders?: StudioGenerationPlaceholder[];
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
  isGenerating: boolean;
  transitioningImageId: string | null;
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
  onOpenJobs?: () => void;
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

function formatTrashByteSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  const mb = bytes / (1024 * 1024);
  if (mb < 1) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  if (mb >= 1024) return `${(mb / 1024).toFixed(1)} GB`;
  return `${mb.toFixed(1)} MB`;
}

function useImageItem(props: ImageItemProps) {
  useT();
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
    transitionName,
    alwaysShowActions = false,
    priorityLoad = false,
    viewMode,
    thumbnailSize,
    itemWidth,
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
  const thumbnailSrcSet = resolveCatalogThumbnailSrcSet(image.sourceUrl);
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
  const listThumbnailSize = resolveImageGridListThumbnailSize(thumbnailSize);
  const thumbnailSizes = `${Math.round(isListView ? listThumbnailSize : (itemWidth ?? thumbnailSize))}px`;
  const promptText = image.config.prompt?.trim() || t('library.untitledImage');
  const titleText = libraryCardTitle(image);
  const facts = readLibraryImageFacts(image);
  const relativeDeleted = props.isTrash ? formatRelativeDeletedLabel(image.deletedAt) : null;
  const metaItems = [
    relativeDeleted,
    facts.provider,
    // An imported image has no generation config: its default ratio is not a real size.
    facts.resolution || (image.providerId ? image.config.aspectRatio : null),
    facts.fileSize,
    facts.format,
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

  const handleFocusCapture = () => {
    setIsActionSurfaceFocused(true);
  };

  const handleBlurCapture = (event: React.FocusEvent<HTMLDivElement>) => {
    if (event.currentTarget.contains(event.relatedTarget)) {
      return;
    }

    setIsActionSurfaceFocused(false);
  };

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

  return {
    frameAspectRatio,
    workspaceId: props.workspaceId,
    isAllWorkspaces: props.isAllWorkspaces,
    isTrash: props.isTrash,
    isAnalyzed: props.isAnalyzed,
    onRestoreImage: props.onRestoreImage,
    onPurgeImage: props.onPurgeImage,
    imageWorkspace: props.imageWorkspace,
    transitionName,
    imageLoadFailed,
    imageSrc,
    thumbnailSrcSet,
    thumbnailSizes,
    imageIntrinsicSize,
    priorityLoad,
    handleImageError,
    metaItems,
    facts,
    relativeDeleted,
    titleMode: props.titleMode ?? 'always',
    tagColors: props.tagColors,
    onAddToContext,
    image,
    handleCopyPrompt,
    copiedPrompt,
    handleDownload,
    handleDownloadWithoutMetadata,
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
    onLoadFromImage: props.onLoadFromImage,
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
    handleImageOpen,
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
    setIsActionSurfaceActive,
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
    isActionMenuOpen,
    shouldMountActions,
    isCoarsePointer,
    facts,
    relativeDeleted,
  } = model;
  const { t } = useT();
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
        aria-label={t('library.card.unavailable')}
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

  const originBadge =
    image.origin === 'input'
      ? t('library.badge.input')
      : image.origin === 'imported'
        ? t('library.badge.imported')
        : null;

  if (isListView) {
    const workspaceName = model.imageWorkspace?.name || 'Outputs';
    const tags = image.tags ?? [];
    const collections = image.collectionNames ?? [];
    const hiddenChipCount = Math.max(0, tags.length - 3) + Math.max(0, collections.length - 2);
    const createdDate = formatDate(image.createdAt, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
    const createdTime = formatTime(image.createdAt, { hour: '2-digit', minute: '2-digit' });
    const fileLine = [facts.fileSize, facts.format].filter(Boolean).join(' · ');
    const sourceLine = facts.provider ?? originBadge ?? '—';
    const recipeLine = facts.recipe ?? t('library.row.plainCreate');
    const showPrompt = promptText !== titleText && !titleText.endsWith(promptText);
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
          <Button
            variant="ghost"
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
            className="library-row-main"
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
                    aria-label={t('library.badge.favorite')}
                  />
                ) : null}
                {originBadge ? <Badge className="library-chip">{originBadge}</Badge> : null}
                {model.isAnalyzed && !model.isTrash ? (
                  <Badge className="library-chip" tone="accent">
                    {t('library.badge.analyzed')}
                  </Badge>
                ) : null}
              </span>
              {showPrompt ? <span className="library-row-prompt">{promptText}</span> : null}
              <span className="library-row-folded">
                <span data-fold="3">
                  {[facts.resolution, facts.fileSize, facts.format].filter(Boolean).join(' · ')}
                </span>
                <span data-fold="2">{[sourceLine, facts.model].filter(Boolean).join(' · ')}</span>
                <span data-fold="1">
                  {[recipeLine, facts.style, relativeDeleted ?? createdDate]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </span>
            </span>
          </Button>
          <div className="library-row-cell" data-col="file">
            <span className="library-row-primary">{facts.resolution ?? '—'}</span>
            <span className="library-row-secondary">{fileLine || '—'}</span>
          </div>
          <div className="library-row-cell" data-col="source">
            <span className="library-row-primary">{sourceLine}</span>
            <span className="library-row-secondary" title={facts.model ?? undefined}>
              {facts.model ?? '—'}
            </span>
          </div>
          <div className="library-row-cell" data-col="recipe">
            <span className="library-row-primary">{recipeLine}</span>
            <span className="library-row-secondary" title={facts.style ?? undefined}>
              {facts.style ?? '—'}
            </span>
          </div>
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
                <span className="library-row-secondary">{t('library.row.unorganized')}</span>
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
  const factsLine = [relativeDeleted, facts.resolution, facts.fileSize, facts.format]
    .filter(Boolean)
    .join(' · ');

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
      data-caption={captionKind}
      data-selected={isSelected}
      className={`catalog-art-card library-card group relative flex h-full min-w-0 flex-col rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] text-left transition-[border-color,box-shadow]
        ${isSelected ? 'bg-accent-tint z-10' : 'bg-[color:var(--wb-panel)] hover:border-[color:var(--wb-border)]'}
      `}
      style={{
        ['--library-caption-height' as string]: `${captionHeight}px`,
      }}
    >
      <div className="library-card-frame relative min-h-0 flex-1 overflow-hidden rounded-t-[var(--wb-radius)]">
        <Button
          variant="ghost"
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
              'library-card-image block h-full w-full overflow-hidden bg-[color:var(--wb-well)] ring-1 ring-inset ring-white/10',
            imageClassName: 'block h-full w-full cursor-pointer object-contain',
            style: { aspectRatio: 'auto' },
          })}
        </Button>
        {isSelected ? (
          <span className="catalog-selected-mark" aria-label={t('library.card.selected')}>
            <Check width={14} height={14} />
          </span>
        ) : null}
        {image.origin === 'input' && !isCards ? (
          <span className="library-card-origin-badge">{t('library.badge.input')}</span>
        ) : null}
        {model.isAnalyzed && !model.isTrash ? (
          <span
            className="library-card-origin-badge right-2 left-auto bg-accent-tint text-[color:var(--wb-ink)]"
            title={t('library.badge.analyzedTip')}
          >
            {t('library.badge.analyzed')}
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
            data-tooltip={model.imageWorkspace.name || t('library.origin.outputs')}
          >
            <WorkspaceMark
              accent={model.imageWorkspace.accent}
              emoji={model.imageWorkspace.emoji}
              size="xs"
            />
            <span className="truncate">
              {model.imageWorkspace.name || t('library.origin.outputs')}
            </span>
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
          <span className="library-card-caption-title">{titleText}</span>
          {isCards ? (
            <>
              <span className="library-card-facts">{factsLine || '—'}</span>
              <span className="library-card-badges">
                {image.isFavorite ? (
                  <HeartSolid
                    className="library-card-favorite"
                    width={12}
                    height={12}
                    aria-label={t('library.badge.favorite')}
                  />
                ) : null}
                {facts.provider ? (
                  <Badge
                    className="library-chip"
                    title={[facts.provider, facts.model].filter(Boolean).join(' · ')}
                  >
                    {facts.model ? `${facts.provider} · ${facts.model}` : facts.provider}
                  </Badge>
                ) : null}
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
  const {
    isTrash,
    onRestoreImage,
    onPurgeImage,
    onAddToContext,
    image,
    handleCopyPrompt,
    copiedPrompt,
    handleDownload,
    handleDownloadWithoutMetadata,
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
    onLoadFromImage,
    onRegenerate,
    onDelete,
  } = model;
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
          onDownloadWithoutMetadata={handleDownloadWithoutMetadata}
          onCopyPrompt={handleCopyPrompt}
          onCopyImage={() => {
            void copyImageToClipboard(image.sourceUrl ?? image.src).then(
              () => model.addToast(t('image.copiedToClipboard'), 'success'),
              (error: unknown) =>
                model.addToast(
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
    semantic,
    onSemanticChange,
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
    transitioningImageId,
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
      collection: collectionId = null,
      origin: originFilter = 'outputs',
      color: colorFilter = null,
    },
    onLibraryFiltersChange,
    onCreate,
    onOpenJobs,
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
    generationPlaceholders = EMPTY_GENERATION_PLACEHOLDERS,
    detailsPanel = false,
    onDetailsPanelChange,
  } = props;
  const [analyzedCatalogIds, setAnalyzedCatalogIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const promptWizardEnabled = isWorkflowModuleEnabled('prompt-wizard');
  const codeExtensions = useCodeExtensions();
  const actionExtensions = useMemo(() => libraryActionExtensions(codeExtensions), [codeExtensions]);
  const analyzedIdsRef = useLatestRef(analyzedCatalogIds);
  useEffect(() => {
    if (!promptWizardEnabled) return;
    let active = true;
    const load = () =>
      void requestPromptWizard<{ catalogImageIds?: string[] }>('/v1/library/analyzed-catalog-ids')
        .then((res) => {
          if (active && Array.isArray(res.catalogImageIds)) {
            setAnalyzedCatalogIds(new Set(res.catalogImageIds));
          }
        })
        .catch(() => undefined);
    load();
    // A finished analysis or a Library batch change can change the "Analyzed" badges.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const reloadSoon = () => {
      clearTimeout(timer);
      timer = setTimeout(load, 500);
    };
    const stream = createStudioEventStream();
    const offWizard = stream.onPromptWizardLibraryChanged?.(reloadSoon);
    // One analyzed image arrives as a single `catalog.updated` (its tags or details change).
    // Favorite toggles send the same event, so only an image without the badge reloads the list.
    const offCatalog = stream.onCatalogChanged((event) => {
      if (event.type === 'catalog.batch_changed') reloadSoon();
      else if (event.type === 'catalog.updated' && !analyzedIdsRef.current.has(event.image.id))
        reloadSoon();
    });
    return () => {
      active = false;
      clearTimeout(timer);
      offWizard?.();
      offCatalog();
      stream.close();
    };
  }, [promptWizardEnabled]);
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
  const organizeOpsRef = useRef<string[]>([]);
  const organizedCountRef = useRef(0);
  const setOrganizationImages = useCallback(
    (entries: GeneratedImageWithConfig[] | null) => {
      if (entries) {
        organizeOpsRef.current = [];
        organizedCountRef.current = entries.length;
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
  const [purgeConfirmIds, setPurgeConfirmIds] = useState<string[] | null>(null);
  const [isPurgingConfirm, setIsPurgingConfirm] = useState(false);
  const [pendingAction, setPendingAction] = useState<
    'organize' | 'export' | 'copy' | 'compare' | 'convert' | null
  >(null);
  const openConversion = useImageConversion();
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
  const surfaceRef = useRef<HTMLDivElement | null>(null);
  const cellsRef = useRef<HTMLDivElement | null>(null);
  const autoLoadSentinelRef = useRef<HTMLDivElement | null>(null);
  const scrollRafRef = useRef<number | null>(null);
  const autoLoadPendingRef = useRef(false);
  const scrollTopRef = useRef(0);
  const scrollViewportHeightRef = useRef(900);
  const selectionAnchorIdRef = useRef<string | null>(null);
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
    semantic,
    originFilter,
    searchQuery,
    sortOrder,
    showFavoritesOnly,
    showUnorganizedOnly,
    collectionId,
    colorFilter,
    viewMode,
    thumbnailSize,
  ]);
  const browsingAnchorRef = useRef<{ scope: string; id: string; offset: number } | null>(null);
  const anchorScopeRef = useRef(catalogScope);
  const currentScope = useLatestRef(catalogScope);

  const sourceImageCount = images.length;
  const imageCount = images.length;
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
  }, [images.length, viewportWidth]);

  const gridGap = useSpacingGridGap();
  const layout = useMemo(
    () =>
      computeImageGridLayout({
        entries: sortedImages,
        containerWidth: gridMeasuredWidth || viewportWidth,
        viewMode,
        thumbnailSize,
        viewportWidth,
        titleMode,
        gap: gridGap,
      }),
    [sortedImages, gridMeasuredWidth, viewportWidth, viewMode, thumbnailSize, titleMode, gridGap],
  );

  const openRename = useImageRename();
  // The selection in Library order, so a template's {counter} follows what the user sees. Ids
  // from Select all that are not loaded keep their query order after the loaded ones.
  const renameOrder = useCallback(() => {
    const position = (id: string) => layout.indexById.get(id) ?? Number.MAX_SAFE_INTEGER;
    return [...selectedImageIds].sort((left, right) => position(left) - position(right));
  }, [layout, selectedImageIds]);

  const [visibleIndices, setVisibleIndices] = useState<number[]>(() =>
    resolveImageGridLayoutWindow(
      layout,
      0,
      scrollViewportHeightRef.current,
      IMAGE_GRID_VIRTUAL_OVERSCAN_PX,
    ),
  );

  const syncVisibleWindow = useCallback(() => {
    const next = resolveImageGridLayoutWindow(
      layout,
      scrollTopRef.current,
      scrollViewportHeightRef.current,
      IMAGE_GRID_VIRTUAL_OVERSCAN_PX,
    );
    setVisibleIndices((previous) =>
      previous.length === next.length && previous.every((value, index) => value === next[index])
        ? previous
        : next,
    );
  }, [layout]);

  useEffect(() => {
    const element = scrollContainerRef.current;
    if (!element) {
      scrollTopRef.current = 0;
      scrollViewportHeightRef.current = viewportHeight;
      syncVisibleWindow();
      return;
    }

    const updateScrollViewport = () => {
      scrollTopRef.current = element.scrollTop;
      scrollViewportHeightRef.current = element.clientHeight || viewportHeight;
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
  }, [viewportHeight, syncVisibleWindow, images.length]);

  useEffect(() => {
    return () => {
      if (scrollRafRef.current !== null) {
        cancelAnimationFrame(scrollRafRef.current);
      }
    };
  }, []);

  useLayoutEffect(() => {
    const element = scrollContainerRef.current;
    if (anchorScopeRef.current !== catalogScope) {
      anchorScopeRef.current = catalogScope;
      browsingAnchorRef.current = null;
      if (element) scrollTopRef.current = element.scrollTop;
      syncVisibleWindow();
      return;
    }
    const anchor = browsingAnchorRef.current;
    if (element && anchor?.scope === catalogScope) {
      const index = layout.indexById.get(anchor.id);
      if (index !== undefined) {
        const targetTop = Math.max(0, layout.y[index] + anchor.offset);
        if (Math.abs(element.scrollTop - targetTop) > 0.5) {
          element.scrollTop = targetTop;
          scrollTopRef.current = targetTop;
        }
      }
    }
    syncVisibleWindow();
  }, [catalogScope, layout, syncVisibleWindow]);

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

  const handleViewModeChange = useCallback((nextViewMode: ImageGridViewMode) => {
    setViewMode(nextViewMode);
    scrollTopRef.current = 0;
    browsingAnchorRef.current = null;
    scrollContainerRef.current?.scrollTo({ top: 0 });
  }, []);

  const handleScroll = useCallback(
    (event: React.UIEvent<HTMLDivElement>) => {
      const element = event.currentTarget;
      scrollTopRef.current = element.scrollTop;
      if (element.scrollTop <= 0) {
        browsingAnchorRef.current = null;
      } else {
        const anchor = resolveImageGridAnchor(layout, element.scrollTop);
        browsingAnchorRef.current = anchor ? { scope: catalogScope, ...anchor } : null;
      }
      if (scrollRafRef.current !== null) return;
      scrollRafRef.current = requestAnimationFrame(() => {
        scrollRafRef.current = null;
        syncVisibleWindow();
      });
    },
    [catalogScope, layout, syncVisibleWindow],
  );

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
  }, [hasMore, requestAutoLoadMore, images.length, viewMode]);

  // Batch notice auto-dismisses after ~12s.
  useEffect(() => {
    if (!batchNotice) return;
    const timer = window.setTimeout(() => setBatchNotice(null), 12_000);
    return () => window.clearTimeout(timer);
  }, [batchNotice]);

  // Track organize operationIds emitted while ImageOrganizationDialog is open for batch Undo.
  useEffect(() => {
    if (!organizationImages) return;
    const onOrganized = (event: Event) => {
      const detail = (
        event as CustomEvent<(CatalogOrganizeResult | CatalogOrganizeUndoResult) | undefined>
      ).detail;
      if (!detail || !('operationId' in detail) || !detail.operationId) return;
      if ('alreadyUndone' in detail) return;
      if (!organizeOpsRef.current.includes(detail.operationId)) {
        organizeOpsRef.current.push(detail.operationId);
      }
    };
    window.addEventListener(CATALOG_ORGANIZATION_CHANGED, onOrganized);
    return () => window.removeEventListener(CATALOG_ORGANIZATION_CHANGED, onOrganized);
  }, [organizationImages]);

  const handleOrganizationClose = useCallback(() => {
    const ops = [...organizeOpsRef.current];
    const count = organizedCountRef.current;
    organizeOpsRef.current = [];
    setOrganizationImages(null);
    if (ops.length === 0) return;
    setBatchNotice({
      message: t('library.batch.organized', { count: String(count) }),
      onUndo: () => {
        void (async () => {
          try {
            for (const opId of [...ops].reverse()) {
              const result = await undoCatalogOrganize(opId);
              notifyCatalogOrganizationChanged(result);
            }
            onRetryCatalog?.();
            setBatchNotice(null);
            addToast(t('library.batch.undone'), 'info');
          } catch {
            addToast(t('library.batch.undoFailed'), 'error');
          }
        })();
      },
    });
  }, [addToast, onRetryCatalog, setOrganizationImages, t]);

  const [marqueePreviewIds, setMarqueePreviewIds] = useState<ReadonlySet<string> | null>(null);
  const [marqueeAdditive, setMarqueeAdditive] = useState(false);

  const marquee = useGridMarquee({
    surfaceRef,
    cellsRef,
    scrollRef: scrollContainerRef,
    disabled: imageCount === 0,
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
      setBatchNotice(null);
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

  const effectiveSelectedIdSet = useMemo(() => {
    if (!marqueePreviewIds) return selectedImageIdSet;
    if (!marqueeAdditive) return marqueePreviewIds;
    const merged = new Set(selectedImageIdSet);
    for (const id of marqueePreviewIds) merged.add(id);
    return merged;
  }, [marqueeAdditive, marqueePreviewIds, selectedImageIdSet]);

  const handleSelectAllByQuery = useCallback(async () => {
    try {
      // Similarity results fit in one page. The literal /ids endpoint would select unrelated images.
      if (semantic) {
        if (isCatalogLoading || catalogError) return;
        setBatchNotice(null);
        onSelectIds(
          images.map((image) => image.id),
          'replace',
        );
        selectionAnchorIdRef.current = images[0]?.id ?? null;
        return;
      }
      // Trash selects what the trash page lists: trashed rows, optionally of one workspace.
      const page = await queryCatalogIds(
        isTrash
          ? {
              scope: 'trash',
              deleted: true,
              workspaceId: trashWorkspace || undefined,
              origin: 'all',
              q: searchQuery || undefined,
              sort: sortOrder,
              favorite: showFavoritesOnly || undefined,
            }
          : {
              ...(isAllWorkspaces ? { scope: 'all' as const } : { workspaceId }),
              origin: originFilter,
              q: searchQuery || undefined,
              sort: sortOrder,
              favorite: showFavoritesOnly || undefined,
              unorganized: showUnorganizedOnly || undefined,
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
    semantic,
    collectionId,
    colorFilter,
    isAllWorkspaces,
    isTrash,
    onSelectIds,
    originFilter,
    searchQuery,
    showFavoritesOnly,
    showUnorganizedOnly,
    sortOrder,
    t,
    trashWorkspace,
    workspaceId,
  ]);

  // Cards are memoized, but parents rebuild these handlers when modal or route state changes.
  // Stable wrappers keep opening the image viewer from re-rendering every visible card.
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

  // Keyboard selection & card navigation (Ctrl+A, Escape, Arrow keys, Space).
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const scroller = scrollContainerRef.current;
      if (!scroller || scroller.offsetParent === null) return;
      if (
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
        if (!marquee.isActiveRef.current && (selectedImageCount > 0 || batchNotice)) {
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
      const nextIndex = Math.max(0, Math.min(layout.ids.length - 1, currentIndex + delta));
      if (nextIndex === currentIndex) return;
      event.preventDefault();
      const targetTop = layout.y[nextIndex];
      const targetBottom = targetTop + layout.h[nextIndex];
      const viewTop = scroller.scrollTop;
      const viewBottom = viewTop + scroller.clientHeight;
      if (targetTop < viewTop) scroller.scrollTop = targetTop;
      else if (targetBottom > viewBottom) scroller.scrollTop = targetBottom - scroller.clientHeight;
      scrollTopRef.current = scroller.scrollTop;
      syncVisibleWindow();
      const targetId = layout.ids[nextIndex];
      requestAnimationFrame(() => {
        scroller
          .querySelector<HTMLElement>(`[data-catalog-image-id="${targetId}"] button`)
          ?.focus({ preventScroll: true });
      });
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeModalImageId,
    batchNotice,
    handleSelectAllByQuery,
    isTrash,
    layout,
    marquee.isActiveRef,
    moveWorkspace,
    onDeselectAll,
    onSelectionChange,
    openRename,
    organizationImages,
    renameOrder,
    selectedImageCount,
    selectedImageIdSet,
    syncVisibleWindow,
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
      if (actionId === 'restore' && onRestoreSelected) {
        const ids = [...selectedImageIds];
        if (ids.length === 0) return;
        void onRestoreSelected(ids).then((restoredCount) => {
          if (!restoredCount) return;
          onDeselectAll();
          setBatchNotice({
            message: t('library.batch.restored', { count: String(restoredCount) }),
            onUndo: () => {
              void Promise.resolve(onDeleteSelected(ids)).then((reArchived) => {
                if (reArchived === false) {
                  addToast(t('library.batch.undoFailed'), 'error');
                  return;
                }
                onRetryCatalog?.();
                onSelectIds(ids, 'replace');
                setBatchNotice(null);
                addToast(t('library.batch.undone'), 'info');
              });
            },
          });
        });
        return;
      }
      if (actionId === 'purge') {
        const ids = [...selectedImageIds];
        if (ids.length > 0) setPurgeConfirmIds(ids);
        return;
      }
      if (actionId === 'analyze' && selectedImageIds.length > 0) {
        requestWizardBatchAnalysis(selectedImageIds);
        return;
      }
      if (actionId === 'wizard-chat' && selectedImageIds.length > 0) {
        promptWizardModule.openChat(selectionChatRequest(selectedImageIds));
        return;
      }
      // A code extension's Library action (`ext|<extension id>|<action id>`) opens its view.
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
              void restoreCatalogByFilter({ ids, isDeleted: true, keepDuplicates: true }).then(
                () => {
                  onRetryCatalog?.();
                  onSelectIds(ids, 'replace');
                  setBatchNotice(null);
                  addToast(t('library.batch.undone'), 'info');
                },
                () => addToast(t('library.batch.undoFailed'), 'error'),
              );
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
          ).then(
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
          );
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
          label: t('library.trash.restoreSelected', { count: String(selectedImageCount) }),
          icon: <RefreshCw width={16} height={16} />,
        },
        {
          id: 'purge',
          label: t('library.trash.deleteSelected', { count: String(selectedImageCount) }),
          icon: <Trash2 width={16} height={16} />,
          destructive: true,
        },
      ];
    }
    const actions: BatchAction[] = [
      {
        id: 'organize',
        label: t('library.organizeSelected', { count: String(selectedImageCount) }),
        icon: <FolderPlus width={16} height={16} />,
      },
      {
        id: 'move',
        label: t('library.moveSelected', { count: String(selectedImageCount) }),
        icon: <ArrowRight width={16} height={16} />,
      },
      ...(openRename
        ? [
            {
              id: 'rename',
              label: t('library.renameSelected', { count: String(selectedImageCount) }),
              icon: <RenameIcon width={16} height={16} />,
            },
          ]
        : []),
      {
        id: 'export',
        label: isExporting
          ? t('library.preparingDownload')
          : t('library.downloadSelected', { count: String(selectedImageCount) }),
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
    if (promptWizardEnabled) {
      actions.push({
        id: 'analyze',
        label: t('library.batch.analyzeWizard', { count: selectedImageCount }),
        icon: <Wand width={16} height={16} />,
      });
      actions.push({
        id: 'wizard-chat',
        label: t('library.batch.askWizard', { count: String(selectedImageCount) }),
        icon: <promptWizardModule.WizardHatIcon width={16} height={16} />,
      });
    }
    for (const extension of actionExtensions) {
      actions.push({
        id: `ext|${extension.id}|${extension.libraryActions[0]}`,
        label: t('library.extensionAction.selection', {
          name: extension.title,
          count: String(selectedImageCount),
        }),
        icon: <Sparkles width={16} height={16} />,
      });
    }
    actions.push({
      id: 'archive',
      label: t('library.archiveSelected', { count: String(selectedImageCount) }),
      icon: <Trash2 width={16} height={16} />,
      destructive: true,
    });
    return actions;
  }, [
    actionExtensions,
    language,
    isExporting,
    isTrash,
    openRename,
    promptWizardEnabled,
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
  const viewCounts = useLibraryViewCounts(
    workspaceId,
    filterChips.length > 0 || imageCount === 0,
    `${totalCount}:${isCatalogLoading}`,
  );

  return {
    semantic,
    onSemanticChange,
    filterChips,
    viewCounts,
    selectedImageIdSet: effectiveSelectedIdSet,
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
    transitioningImageId,
    alwaysShowCardActions,
    viewportHeight,
    thumbnailSize,
    imageCount,
    generationPlaceholders,
    catalogError:
      semantic && catalogError && catalogError !== STUDIO_OFFLINE_MESSAGE
        ? t('library.similar.searchError')
        : catalogError,
    onRetryCatalog,
    isCatalogLoading,
    searchQuery,
    showFavoritesOnly,
    showUnorganizedOnly,
    collectionId,
    colorFilter,
    catalogColorPending,
    originFilter,
    workspaceId,
    isAllWorkspaces,
    isTrash,
    analyzedCatalogIds,
    trashWorkspace,
    trashSummary,
    onEmptyTrash,
    onRestoreSelected,
    onPurgeSelected,
    purgeConfirmIds,
    setPurgeConfirmIds,
    isPurgingConfirm,
    setIsPurgingConfirm,
    workspacesById,
    onLibraryFiltersChange,
    onCreate,
    onOpenJobs,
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
    surfaceRef,
    cellsRef,
    handleScroll,
    layout,
    visibleIndices,
    marqueeBox: marquee.box,
    batchActions,
    batchNotice,
    batchBusyMessage,
    handleBatchAction,
    handleBatchClear,
    handleSelectionClear,
    handleReturnFocus,
    autoLoadSentinelRef,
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
    generationPlaceholders,
    selectedImageCount,
    scrollContainerRef,
    surfaceRef,
    handleScroll,
    autoLoadSentinelRef,
    hasMore,
    catalogError,
    marqueeBox,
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

  return (
    <div
      className="library-surface w-full h-full relative flex min-h-0 flex-col"
      data-ws-accent={model.workspaceAccent ?? undefined}
    >
      <ImageGridToolbar model={model} />
      <span id={LIBRARY_CARD_HINT_ID} hidden>
        {t('library.panel.cardHint')}
      </span>
      <div className="library-body">
        <div className="library-main">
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
          <AnimatePresence>
            {generationPlaceholders.length > 0 && (
              <div key="generating" className="library-job-summary" role="status">
                <Loader2 size={18} />
                <span>{t('library.activeJobs', { count: generationPlaceholders.length })}</span>
                {model.onOpenJobs && (
                  <Button variant="ghost" type="button" onClick={model.onOpenJobs}>
                    {t('activityPanel.openJobs')}
                  </Button>
                )}
              </div>
            )}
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
            <div
              ref={scrollContainerRef}
              tabIndex={-1}
              onScroll={handleScroll}
              style={{ overflowAnchor: 'none' }}
              className={`custom-scrollbar relative min-h-0 flex-1 overflow-y-auto px-(--gutter) pt-(--gutter) ${barOpen ? 'pb-24' : 'pb-(--gutter)'}`}
            >
              <div ref={surfaceRef} className="library-grid-surface relative min-h-full">
                <ImageGridVirtualCells model={model} />
                {marqueeBox && (
                  <div
                    className="library-marquee-box"
                    aria-hidden="true"
                    style={{
                      transform: `translate3d(${marqueeBox.x}px, ${marqueeBox.y}px, 0)`,
                      width: marqueeBox.width,
                      height: marqueeBox.height,
                    }}
                  />
                )}
                <div ref={autoLoadSentinelRef} className="h-px w-full" aria-hidden="true" />
                {hasMore && model.onLoadMore && <ImageGridPagination model={model} />}
              </div>
            </div>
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
                            : t('library.compareCount', { count: String(selectedImageCount) })}
                        </span>
                      </MenuItem>
                    )}
                    {openConversion && (
                      <MenuItem onClick={() => handleBatchAction('convert')}>
                        <Photo width={15} height={15} />
                        <span>
                          {t('library.convertSelected', { count: String(selectedImageCount) })}
                        </span>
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
                    if (purged) model.onDeselectAll();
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
  // Empty trash acts on the workspace the Trash is filtered to, so its count follows the filter.
  const trashScopeFacet = model.trashWorkspace
    ? model.trashSummary?.workspaces.find((entry) => entry.workspaceId === model.trashWorkspace)
    : null;
  const trashScopeCount = model.trashWorkspace
    ? (trashScopeFacet?.count ?? model.totalCount)
    : (model.trashSummary?.totalCount ?? model.totalCount);
  return (
    <div
      className="library-toolbar library-toolbar-stable studio-bar"
      aria-label={t('library.controls')}
    >
      <div className="library-filter-row">
        {!model.semantic && (
          <label className="library-search">
            <span className="sr-only">{t('library.search')}</span>
            <LibrarySearchInput
              query={searchQuery}
              onCommit={(q) => onLibraryFiltersChange({ q })}
            />
          </label>
        )}
        {!model.isTrash &&
          !model.isAllWorkspaces &&
          model.originFilter !== 'input' &&
          model.onSemanticChange && (
            <LibrarySemanticSearch
              key={model.workspaceId}
              workspaceId={model.workspaceId}
              query={model.semantic}
              onChange={model.onSemanticChange}
              example={
                model.selectedImageIds.length === 1
                  ? model.sortedImages.find(
                      (image) => image.id === model.selectedImageIds[0] && image.origin !== 'input',
                    )
                  : undefined
              }
            />
          )}
        {!model.isTrash ? (
          <>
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
          </>
        ) : (
          <Menu modal={false}>
            <MenuTrigger
              render={<Button variant="secondary" size="sm" />}
              type="button"
              aria-label={t('library.trash.filterWorkspace')}
              className="h-(--control-height) gap-1.5 px-2.5 text-xs font-normal"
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
                          <WorkspaceMark accent={liveWs?.accent} emoji={liveWs?.emoji} size="xs" />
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
        )}
        {/* Trash lists every origin; each card shows its Input badge. */}
        {!model.isTrash ? (
          <div
            role="group"
            aria-label={t('library.origin.label')}
            className="flex h-(--control-height) shrink-0 items-stretch gap-0.5 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-panel)] p-0.5"
          >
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
            ).map((option) => {
              const selected = model.originFilter === option.value;
              return (
                <Tooltip key={option.value} content={t(option.tip)} position="bottom">
                  <Button
                    variant="ghost"
                    size="sm"
                    type="button"
                    aria-pressed={selected}
                    onClick={() => onLibraryFiltersChange({ origin: option.value })}
                    className={`studio-segment h-full min-h-0 rounded-[var(--wb-radius)] px-2.5 text-xs ${
                      selected
                        ? ''
                        : 'text-[color:var(--wb-muted)] hover:bg-[color-mix(in_srgb,var(--wb-ink)_8%,transparent)] hover:text-[color:var(--wb-ink)]'
                    }`}
                  >
                    {t(option.label)}
                  </Button>
                </Tooltip>
              );
            })}
          </div>
        ) : null}
      </div>
      <div className="library-toolbar-actions" role="toolbar" aria-label={t('library.actions')}>
        <ImageGridActions model={model} />
        <div
          role="group"
          aria-label={t('library.viewActive', { view: t(activeViewOption.labelKey) })}
          className="flex h-(--control-height) items-stretch gap-0.5 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-panel)] p-0.5"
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
                  className={`studio-segment flex h-full min-h-0 w-7 min-w-7 touch-manipulation items-center justify-center rounded-[var(--wb-radius)] transition-[background-color,color,box-shadow] ${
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
        {viewMode === 'grid' || viewMode === 'mosaic' ? (
          <Tooltip
            content={
              model.titleMode === 'always'
                ? t('library.titleMode.alwaysTip')
                : t('library.titleMode.hoverTip')
            }
            position="bottom"
          >
            <Button
              variant="ghost"
              type="button"
              aria-label={t('library.titleMode.label')}
              aria-pressed={model.titleMode === 'always'}
              onClick={() => model.setTitleMode(model.titleMode === 'always' ? 'hover' : 'always')}
              className={`studio-segment flex size-(--control-height) min-h-0 touch-manipulation items-center justify-center rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] ${
                model.titleMode === 'always'
                  ? ''
                  : 'text-[color:var(--wb-muted)] hover:bg-[color-mix(in_srgb,var(--wb-ink)_8%,transparent)] hover:text-[color:var(--wb-ink)]'
              }`}
            >
              <TitleCaption width={16} height={16} className="pointer-events-none" />
            </Button>
          </Tooltip>
        ) : null}
        <Tooltip content={t('library.thumbnailSize')} position="bottom">
          <label className="studio-control flex items-center gap-2 px-2 text-[color:var(--wb-muted)]">
            <Photo width={15} height={15} />
            <Slider
              aria-label={t('library.thumbnailSize')}
              min={MIN_THUMBNAIL_SIZE}
              max={MAX_THUMBNAIL_SIZE}
              step={THUMBNAIL_SIZE_STEP}
              value={thumbnailSize}
              className="w-20 min-w-16"
              onValueChange={(nextValue) => setThumbnailSize(nextValue)}
            />
          </label>
        </Tooltip>
        {model.semantic ? (
          <span className="library-sort-label text-xs text-muted-foreground">
            {t('library.similar.relevance')}
          </span>
        ) : (
          <div className="relative">
            <Menu open={isSortMenuOpen} onOpenChange={setIsSortMenuOpen} modal={false}>
              <Tooltip content={t('library.sortTooltip')} position="bottom">
                <MenuTrigger
                  render={<Button variant="secondary" />}
                  ref={sortButtonRef}
                  type="button"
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
                  <span className="library-sort-label max-w-32 truncate font-normal">
                    {t(activeSortOption.labelKey)}
                  </span>
                </MenuTrigger>
              </Tooltip>
              <MenuContent
                id={sortMenuId}
                side="bottom"
                align="end"
                className="w-64 overflow-hidden p-1.5"
              >
                <div className="px-2 pb-1 pt-1 text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-dim)]">
                  {t('library.sortHeading')}
                </div>
                <MenuRadioGroup
                  value={sortOrder}
                  onValueChange={(value) =>
                    onLibraryFiltersChange({ sort: value as typeof sortOrder })
                  }
                  className="grid gap-1"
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
                        <span className="min-w-0">
                          <span className="block truncate text-[length:var(--wbp-label)] font-normal tracking-normal">
                            {t(option.labelKey)}
                          </span>
                          <span className="mt-0.5 block truncate text-[length:var(--wbp-label)] font-normal normal-case tracking-normal text-[color:var(--wb-dim)]">
                            {t(option.descriptionKey)}
                          </span>
                        </span>
                      </MenuRadioItem>
                    );
                  })}
                </MenuRadioGroup>
              </MenuContent>
            </Menu>
          </div>
        )}
        {model.onDetailsPanelChange ? (
          <Tooltip
            content={
              model.detailsPanel ? t('library.panel.toggleOnTip') : t('library.panel.toggleOffTip')
            }
            position="bottom"
          >
            <Button
              variant="ghost"
              type="button"
              aria-label={t('library.panel.toggle')}
              aria-pressed={model.detailsPanel}
              onClick={() => model.onDetailsPanelChange?.(!model.detailsPanel)}
              className={`studio-segment flex size-(--control-height) min-h-0 touch-manipulation items-center justify-center rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] ${
                model.detailsPanel
                  ? ''
                  : 'text-[color:var(--wb-muted)] hover:bg-[color-mix(in_srgb,var(--wb-ink)_8%,transparent)] hover:text-[color:var(--wb-ink)]'
              }`}
            >
              <SidebarRight width={16} height={16} className="pointer-events-none" />
            </Button>
          </Tooltip>
        ) : null}
        {model.isTrash ? (
          <div className="flex shrink-0 items-center gap-2">
            {model.trashSummary ? (
              <span className="hidden whitespace-nowrap text-xs text-[color:var(--wb-muted)] xl:inline">
                {t('library.trash.summary', {
                  count: formatNumber(trashScopeCount),
                  size: formatTrashByteSize(
                    model.trashWorkspace
                      ? (trashScopeFacet?.totalFileSizeBytes ?? 0)
                      : model.trashSummary.totalFileSizeBytes,
                  ),
                })}
              </span>
            ) : null}
            {trashScopeCount > 0 && model.onEmptyTrash ? (
              <Button
                variant="destructive"
                size="sm"
                type="button"
                onClick={model.onEmptyTrash}
                className="h-(--control-height) gap-1.5 whitespace-nowrap px-3 text-xs font-medium"
              >
                <Trash2 width={14} height={14} />
                <span>
                  {model.trashWorkspace
                    ? t('library.trash.emptyWorkspace')
                    : t('library.trash.empty')}
                </span>
              </Button>
            ) : null}
          </div>
        ) : (
          model.imageCount > 0 &&
          !model.isPartialCatalog && (
            <Menu modal={false}>
              <Tooltip content={t('library.actions')} position="bottom">
                <MenuTrigger
                  render={<Button variant="secondary" size="icon" />}
                  type="button"
                  aria-label={t('library.actions')}
                >
                  <MoreHoriz width={16} height={16} />
                </MenuTrigger>
              </Tooltip>
              <MenuContent side="bottom" align="end" className="w-56 p-1.5">
                <MenuItem
                  disabled={model.isExporting}
                  onClick={() => model.onDownloadAll(model.sortedImages)}
                >
                  <Download width={15} height={15} />
                  <span>
                    {model.isExporting
                      ? t('library.preparingDownload')
                      : t('library.downloadCount', { count: String(model.imageCount) })}
                  </span>
                </MenuItem>
                {!model.isAllWorkspaces && !model.semantic && (
                  <MenuItem variant="destructive" onClick={() => model.onClearWorkspace()}>
                    <Trash2 width={15} height={15} />
                    <span>{t('library.archiveWorkspace')}</span>
                  </MenuItem>
                )}
              </MenuContent>
            </Menu>
          )
        )}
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
    totalCount,
    isAllSelected,
    onDeselectAll,
    onSelectAllByQuery,
    onLibraryFiltersChange,
    showFavoritesOnly,
    showUnorganizedOnly,
    selectedImageCount,
  } = model;
  const selectAllLabel = t('library.selectAll', { count: formatNumber(totalCount) });
  return (
    <div className="flex items-center gap-1 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-panel)] p-1">
      {(totalCount > 1 || imageCount > 1 || selectedImageCount > 0) && (
        <Tooltip
          content={isAllSelected || totalCount === 0 ? t('library.deselectAll') : selectAllLabel}
          position="bottom"
        >
          <Button
            type="button"
            variant={isAllSelected ? 'ghost' : 'secondary'}
            className={isAllSelected ? 'bg-accent-tint text-[color:var(--wb-ink)]' : undefined}
            size="icon"
            aria-label={
              isAllSelected || totalCount === 0 ? t('library.deselectAll') : selectAllLabel
            }
            aria-pressed={isAllSelected}
            onClick={(event) => {
              event.stopPropagation();
              if (isAllSelected || totalCount === 0) onDeselectAll();
              else void onSelectAllByQuery();
            }}
          >
            {isAllSelected ? (
              <CheckSquare width={16} height={16} />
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
          className="h-(--control-height) min-w-(--control-height) gap-1.5 px-2.5"
          aria-label={t('library.favorites')}
          pressed={showFavoritesOnly}
          onClick={(event) => event.stopPropagation()}
          onPressedChange={(pressed) => onLibraryFiltersChange({ favorites: pressed })}
        >
          {showFavoritesOnly ? (
            <HeartSolid width={15} height={15} />
          ) : (
            <Heart width={15} height={15} stroke={2.2} />
          )}
          <span className="library-filter-label text-xs">{t('library.favorites')}</span>
        </Toggle>
      </Tooltip>
      {!model.isTrash && (
        <Tooltip content={t('library.unorganized')} position="bottom">
          <Toggle
            variant="default"
            className="h-(--control-height) min-w-(--control-height) gap-1.5 px-2.5"
            aria-label={t('library.unorganized')}
            pressed={showUnorganizedOnly}
            onClick={(event) => event.stopPropagation()}
            onPressedChange={(pressed) => onLibraryFiltersChange({ unorganized: pressed })}
          >
            {<Label width={15} height={15} strokeWidth={2.2} />}
            <span className="library-filter-label text-xs">{t('library.unorganized')}</span>
          </Toggle>
        </Tooltip>
      )}
      {!model.isAllWorkspaces &&
        !model.isTrash &&
        model.originFilter !== 'input' &&
        !model.semantic &&
        // A workspace of references alone has no images in this view: Suggest starts on References.
        (imageCount > 0 ||
          (model.originFilter === 'outputs' && (model.viewCounts?.all ?? 0) > 0)) && (
          <Tooltip content={t('library.suggest')} position="bottom">
            <Button
              type="button"
              variant="secondary"
              size="icon"
              aria-label={t('library.suggest')}
              onClick={(event) => {
                event.stopPropagation();
                (() => setSuggestionsWorkspace(model.workspaceId))();
              }}
            >
              {<FolderPlus width={16} height={16} />}
            </Button>
          </Tooltip>
        )}
      {!model.isAllWorkspaces && suggestionsWorkspace === model.workspaceId && (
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

function ImageGridEmptyState({ model }: { model: ImageGridModel }) {
  const { t } = useT();
  const { catalogError, onRetryCatalog, isCatalogLoading } = model;
  const offline = catalogError === STUDIO_OFFLINE_MESSAGE;
  if (catalogError)
    return (
      <EmptyState
        className="min-h-0 flex-1"
        tone="error"
        icon={offline ? <CozyMascot compact size={30} state="offline" /> : <EmptyAlertIcon />}
        title={offline ? t('library.offlineTitle') : t('library.catalogError')}
        detail={offline ? t('library.offlineHint') : catalogError}
        actions={
          onRetryCatalog
            ? [{ label: t('library.retry'), variant: 'secondary', onClick: onRetryCatalog }]
            : undefined
        }
      />
    );
  if (isCatalogLoading)
    return (
      <div className="flex min-h-0 w-full flex-1 items-center justify-center p-(--gutter) text-center">
        <p role="status">{t('library.loadingImages')}</p>
      </div>
    );
  if (model.semantic)
    return (
      <EmptyState
        className="min-h-0 flex-1"
        title={t('library.similar.noResults')}
        detail={t('library.similar.noResultsHint')}
        actions={[
          {
            label: t('library.similar.literal'),
            variant: 'secondary',
            onClick: () => model.onSemanticChange?.(null),
          },
        ]}
      />
    );
  return <ImageGridNoMatches model={model} />;
}

function ImageGridVirtualCells({ model }: { model: ImageGridModel }) {
  const {
    viewMode,
    activeModalImageId,
    selectedImageIdSet,
    onImageClick,
    onImageOpen,
    onSelectionChange,
    onRegenerate,
    onAddToContext,
    onLoadConfig,
    onLoadFromImage,
    onDelete,
    onToggleFavorite,
    transitioningImageId,
    alwaysShowCardActions,
    viewportHeight,
    thumbnailSize,
    cellsRef,
    sortedImages,
    layout,
    visibleIndices,
  } = model;

  const onRestoreSelected = model.onRestoreSelected;
  const setPurgeConfirmIds = model.setPurgeConfirmIds;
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
    if (!model.isTrash) return null;
    const map = new Map<
      string,
      { id: string; name: string; createdAt: number; accent: null; emoji: null }
    >();
    for (const image of sortedImages) {
      const wsId = image.workspaceId || 'default';
      if (!model.workspacesById.has(wsId) && !map.has(wsId)) {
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
  }, [model.isTrash, model.workspacesById, sortedImages]);

  return (
    <div ref={cellsRef} className="relative w-full" style={{ height: layout.totalHeight }}>
      {visibleIndices.map((index) => {
        const image = sortedImages[index];
        if (!image) return null;
        const wsId = image.workspaceId || 'default';
        const imageWorkspace = model.workspacesById.get(wsId) ?? trashWorkspaceFallbacks?.get(wsId);
        return (
          <div
            key={image.id}
            style={{
              position: 'absolute',
              left: 0,
              top: 0,
              width: layout.w[index],
              height: layout.h[index],
              transform: `translate3d(${layout.x[index]}px, ${layout.y[index]}px, 0)`,
            }}
            className={activeModalImageId === image.id ? 'opacity-0' : 'opacity-100'}
          >
            <ImageItem
              workspaceId={image.workspaceId || model.workspaceId}
              imageWorkspace={imageWorkspace}
              isAllWorkspaces={model.isAllWorkspaces}
              isTrash={model.isTrash}
              isAnalyzed={model.analyzedCatalogIds.has(image.id)}
              onRestoreImage={onRestoreSelected ? handleRestoreImage : undefined}
              onPurgeImage={handlePurgeImage}
              image={image}
              isSelected={selectedImageIdSet.has(image.id)}
              onImageClick={onImageClick}
              onImageOpen={onImageOpen}
              onSelectionChange={onSelectionChange}
              onRegenerate={onRegenerate}
              onAddToContext={onAddToContext}
              onLoadConfig={onLoadConfig}
              onLoadFromImage={onLoadFromImage}
              onDelete={onDelete}
              onToggleFavorite={onToggleFavorite}
              transitionName={transitioningImageId === image.id ? 'master-canvas' : undefined}
              alwaysShowActions={alwaysShowCardActions}
              priorityLoad={shouldPriorityLoadImageGridItem({
                estimatedTop: layout.y[index],
                viewportHeight,
              })}
              viewMode={viewMode}
              thumbnailSize={thumbnailSize}
              itemWidth={layout.w[index]}
              titleMode={model.titleMode}
              tagColors={model.tagColors}
            />
          </div>
        );
      })}
    </div>
  );
}

function ImageGridPagination({ model }: { model: ImageGridModel }) {
  const { t } = useT();
  const { hasMore, onLoadMore, isCatalogLoading } = model;

  return (
    <div className="flex flex-col items-center gap-3 py-6 text-center">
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
          {
            label: t('library.openWorkspaces'),
            variant: 'default',
            onClick: () => window.dispatchEvent(new Event(OPEN_WORKSPACE_SWITCHER)),
          },
          ...create('secondary'),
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
                  : undefined
      }
      actions={[
        {
          label:
            collectionId && !searchQuery && !showFavoritesOnly && !showUnorganizedOnly
              ? t('library.showAll')
              : t('library.clearFilters'),
          variant: 'default',
          onClick: () => onLibraryFiltersChange(clearedLibraryFilters(false, viewCounts)),
        },
      ]}
    />
  );
}
