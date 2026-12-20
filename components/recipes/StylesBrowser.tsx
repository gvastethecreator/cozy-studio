import { FileUploadInput } from '@/components/ui/file-upload';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { EmptyState } from '../EmptyState';
import { RecipeWorkbenchContext } from './recipeWorkbenchContextState';
import { getStyleCategoryDisplayName } from './styles/collections/categoryDisplayNames';
import { runtimeLogger } from '../../utils/runtimeLogger';
import { AnimatePresence } from '../../lib/gsapMotion';
import { useToastUi, useWorkspaceState } from '../../contexts/GlobalContext';
import {
  IconHeart as Heart,
  IconHeartFilled as HeartSolid,
  IconLayoutGridFilled as LayoutGrid,
  IconStack2Filled as Layers,
  IconPlayerPlayFilled as Play,
  IconAdjustmentsHorizontalFilled as SlidersHorizontal,
  IconSparklesFilled as Sparkles,
  IconX as X,
} from '@tabler/icons-react';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useLatestRef } from '../../hooks/useLatestRef';
import {
  getStyleCategoryImage,
  getStyleThumbnail,
  resolveStyleDefaultImageVariantThumbnails,
} from '../../lib/styleThumbnailCatalog';
import { styleCategoryImageKey } from '../../lib/recipeAssetKeys';
import { PROVIDER_NOT_READY, type ProviderReadiness } from '../../lib/providerReadiness';
import { hasStylePresetIdentity } from '../../lib/recipeIdentity';
import {
  getStyleLandingFolder,
  stylePackIdsCopyingFrom,
  stylePackIdsWithArchivedPresets,
  stylePresetCopySources,
  subscribeInstalledStylePacks,
} from '../../lib/installedStylePacks';
import type { Attachment, GeneratedImageWithConfig, ImageGenerationConfig } from '../../types';
import type { EditableStudioSettings, GenerationProviderId } from '../../packages/shared/src';
import { resolveGrokImagineGenerateBlock } from '../../lib/grokImagineUiPolicy';
import { resolveRecipeProviderBlock } from '../../lib/composerProviderProjection';
import { useStyleRuntimePacks } from '../../hooks/useStyleRuntimePacks';
import { LazySurfaceFallback } from '../ui/LazySurfaceFallback';
import {
  RecipeControls,
  RecipeOverlay,
  RecipeSidePanel,
  RecipeResults,
} from './RecipeWorkbenchContext';
import { RecipeLayout } from './RecipeLayout';
import {
  STYLE_BROWSER_EAGER_SECTION_LIMIT,
  collectStylePresetPreviewSources,
  createStyleBrowserProcessedData,
  createStyleBrowserRenderPlan,
} from './styleBrowserRenderPlan';
import {
  fitStyleGridColumns,
  resolveAutoStyleGridColumns,
  resolveStyleGridColumns,
} from './styleGridVirtualization';
import {
  createStylePresetCatalogSearchIndexFromRuntimePacks,
  type StylePresetCatalogSearchResult,
} from './stylePresetManifests';
import {
  getStyleRuntimePresetDisplayName,
  STYLE_RUNTIME_PACK_SUMMARIES,
  type StyleRuntimePreset,
} from './stylesData';
import type { ArchivedStylePresetEntry } from './archivedStylePresets';
import { resolveStyleRuntimePackLoadRequest } from './styleRuntimePackRequirements';
import {
  getStyleCollectionIdFromTabId,
  getStyleCollectionTabId,
  getStyleTabHash as getStyleTabHashForRoute,
  normalizeStyleTabId as normalizeStyleTabRouteId,
  readStyleTabIdFromHash as readStyleTabIdFromRouteHash,
  STYLE_PACKS_TAB_ID,
  STYLE_RECIPE_HASH_PREFIX,
  type StyleTabId,
  type StyleTabRouteOptions,
} from './styleTabRouting';
import {
  USER_STYLE_PACK_DESCRIPTION,
  USER_STYLE_PACK_ID,
  USER_STYLE_PACK_NAME,
  userStylePresetToRuntimePreset,
  userStylePreviewImage,
} from './userStyleRuntimeAdapter';
import {
  armStyleDraftReturn,
  clearStyleDraft,
  clearStyleDraftReturn,
  getStyleDraftReturn,
  markStyleDraftReturnSaved,
  peekStyleDraft,
  subscribeStyleDraft,
  subscribeStyleDraftReturn,
} from '../../lib/styleDraftHandoff';
import { useUserStyleLibrary } from './useUserStyleLibrary';
import { useStyleComposition } from './useStyleComposition';
import { appendWorkflowStyleToPrompt, serializeWorkflowStyle } from './stylePromptText';
import { useStyleBrowserNavigation } from './useStyleBrowserNavigation';
import { projectActiveStylePack } from './styleActivePackProjection';
import { groupStyleResultImagesByPreset } from './styleResultImagesByPreset';
import {
  PERSONAL_PACK_THEMES,
  STYLE_ACCENT_THEMES,
  getStyleCollectionIcon,
  getStyleCollectionTheme,
  getStylePackTheme,
} from './styleNavigationPresentation';
import { getPackIcon } from './stylePackIcons';
import type {
  StyleRecipeNavigationItem,
  StyleRecipeNavigationSection,
} from './StyleRecipeNavigationPanel';
import type { StylePresetSourceProvenance, StylePresetVisualState } from './StylePresetCardSurface';
import { useLocalStorage } from '../../hooks/useLocalStorage';
import { FAVORITES_PACK_ID, ALL_STYLE_CARDS_TAB_ID } from './styleTabRouting';
import { useT } from '../../lib/i18n';
import type { WorkspaceStyleRef } from '../../packages/shared/src/workspaceContracts';
import { WorkspaceStyleScopeDialog } from './WorkspaceStyleScopeDialog';
import { changeRecentStyles } from '../../services/studio-api/workspaces';
import { useRecentStyles } from './useRecentStyles';
import { useWorkspaceStyleCount } from './useWorkspaceStyleCount';
import {
  WORKSPACE_STYLE_COLLECTION_ID,
  createWorkspaceStyleCollection,
  findProjectStylePacks,
  suggestWorkspaceProjectPacks,
  type WorkspaceProjectStyles,
} from './workspaceStyleScope';

const EMPTY_WORKSPACE_STYLE_SCOPE: WorkspaceStyleRef[] = [];
const StyleCatalogPanel = React.lazy(() =>
  import('./StyleCatalogPanel').then((module) => ({ default: module.StyleCatalogPanel })),
);

const StyleDetailPreview = React.lazy(() => import('./StyleDetailPreview'));

export interface StylesBrowserProps {
  catalogOnly?: boolean;
  standaloneCatalog?: boolean;
  onReturnToCreate?: () => void;
  onApplyWorkflowStyle?: (style: string) => boolean;
  consumePendingWorkflowStyle?: () => string | null;
  config: ImageGenerationConfig;
  updateConfig: <K extends keyof ImageGenerationConfig>(
    key: K,
    value: ImageGenerationConfig[K],
  ) => void;
  updateAttachment: (id: string, newProps: Partial<Attachment>) => void;
  onFileSelect: (files: File[]) => void;
  onGenerate: (
    prompt?: string,
    configOverrides?: Partial<ImageGenerationConfig>,
    options?: { preventModal?: boolean },
  ) => void;
  isGenerating: boolean;
  images?: GeneratedImageWithConfig[];
  onSelectImage?: (image: GeneratedImageWithConfig) => void;
  activeProviderId?: GenerationProviderId;
  activeProviderReadiness?: ProviderReadiness;
  intentionalStylesV1?: boolean;
  defaultStyleIntensity?: number;
  defaultStyleReferenceMode?: EditableStudioSettings['defaultStyleReferenceMode'];
}

const ALL_STYLE_CATEGORIES_TAB_ID = 'all_categories';
const EMPTY_IMAGES: GeneratedImageWithConfig[] = [];
// Installed packs are listed before React mounts and change only when the list reloads, which
// remounts this browser, so these are computed on first use and stay stable for hook dependencies.
let styleRuntimePackIdsCache: string[] | null = null;
function styleRuntimePackIds() {
  styleRuntimePackIdsCache ??= STYLE_RUNTIME_PACK_SUMMARIES.map((pack) => pack.id);
  return styleRuntimePackIdsCache;
}
function defaultStylePackId() {
  return styleRuntimePackIds()[0] ?? '';
}
let styleTabRouteOptionsCache: StyleTabRouteOptions | null = null;
subscribeInstalledStylePacks(() => {
  styleRuntimePackIdsCache = null;
  styleTabRouteOptionsCache = null;
});
function styleTabRouteOptions() {
  styleTabRouteOptionsCache ??= {
    favoritesPackId: FAVORITES_PACK_ID,
    runtimePackIds: styleRuntimePackIds(),
    specialTabIds: [ALL_STYLE_CATEGORIES_TAB_ID, ALL_STYLE_CARDS_TAB_ID],
    userStylePackId: USER_STYLE_PACK_ID,
  };
  return styleTabRouteOptionsCache;
}
const USER_STYLE_PACK_SUMMARY = {
  id: USER_STYLE_PACK_ID,
  name: USER_STYLE_PACK_NAME,
  description: USER_STYLE_PACK_DESCRIPTION,
  presetCount: 0,
};
const MAX_STYLE_REFERENCE_IMAGES = 5;
const MAX_SELECTED_STYLE_SLOTS = 5;
type StyleCollectionsModule = typeof import('./styles/collections');

interface StylePanelVisibility {
  references: boolean;
  navigation: boolean;
  slots: boolean;
}

const DEFAULT_STYLE_PANEL_VISIBILITY: StylePanelVisibility = {
  references: true,
  navigation: true,
  slots: true,
};

const CompactStyleSelector = React.lazy(() =>
  import('./CompactStyleSelector').then((module) => ({
    default: module.CompactStyleSelector,
  })),
);

const StyleAdvancedControlsPanel = React.lazy(() =>
  import('./StyleAdvancedControlsPanel').then((module) => ({
    default: module.StyleAdvancedControlsPanel,
  })),
);

const UserStyleEditorSurface = React.lazy(() =>
  import('./UserStyleEditorSurface').then((module) => ({
    default: module.UserStyleEditorSurface,
  })),
);

const StylePresetCard = React.lazy(() =>
  import('./StylePresetCardSurface').then((module) => ({
    default: module.StylePresetCard,
  })),
);

// Color mapping for each pack to give them distinct identities

function getStyleTabHash(tabId: StyleTabId) {
  return getStyleTabHashForRoute(tabId, styleTabRouteOptions());
}

function compactStyleRecipeHash() {
  return `#${STYLE_RECIPE_HASH_PREFIX}`;
}

function createStylePresetVisualState({
  preset,
  presetPackId,
  presetPackName,
  images,
}: {
  preset: StyleRuntimePreset;
  presetPackId: string;
  presetPackName: string;
  images: GeneratedImageWithConfig[];
}): StylePresetVisualState {
  const resultImages = images
    .filter((img) => hasStylePresetIdentity(img.config, preset.id))
    .sort((a, b) => b.createdAt - a.createdAt);
  const defaultImage = getStyleThumbnail(preset.id) ?? userStylePreviewImage(preset);
  const defaultImageVariants = resolveStyleDefaultImageVariantThumbnails(preset.id);
  const categoryImage = preset.category
    ? (getStyleThumbnail(styleCategoryImageKey(presetPackId, preset.category)) ??
      getStyleCategoryImage(styleCategoryImageKey(presetPackId, preset.category)))
    : undefined;
  const previewImage = categoryImage;

  return {
    presetPackName,
    resultImages,
    defaultImage,
    defaultImageVariants,
    previewImage,
    exampleImageSrc:
      resultImages[0]?.thumbnail ||
      resultImages[0]?.preview ||
      resultImages[0]?.src ||
      defaultImage ||
      defaultImageVariants[0]?.src ||
      previewImage ||
      null,
  };
}

type StyleFadeImageProps = React.ImgHTMLAttributes<HTMLImageElement> & {
  fadeDuration?: number;
  fadeScale?: number;
};

function shouldReduceStyleImageMotion() {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

const StyleFadeImage = React.memo(function StyleFadeImage({
  src,
  style,
  ...imageProps
}: StyleFadeImageProps) {
  const imageRef = useRef<HTMLImageElement | null>(null);
  const [isVisible, setIsVisible] = useState(() => shouldReduceStyleImageMotion());

  useLayoutEffect(() => {
    const node = imageRef.current;
    if (!node) return;
    if (shouldReduceStyleImageMotion() || node.complete) {
      setIsVisible(true);
      return;
    }
    setIsVisible(false);
  }, [src]);

  return (
    <img
      ref={imageRef}
      src={src}
      alt=""
      data-style-fade-image
      {...imageProps}
      style={{
        ...style,
        opacity: isVisible ? (style?.opacity ?? 1) : 0,
        transition: shouldReduceStyleImageMotion() ? undefined : 'opacity 180ms ease',
      }}
      onLoad={() => setIsVisible(true)}
      onError={() => setIsVisible(true)}
    />
  );
});

function getStylePackSummary(packId: string) {
  if (packId === USER_STYLE_PACK_ID) return USER_STYLE_PACK_SUMMARY;
  return STYLE_RUNTIME_PACK_SUMMARIES.find((pack) => pack.id === packId) ?? null;
}

// react-doctor-disable-next-line react-doctor/no-giant-component
/** Style prompt text loads on demand when the user copies or uses a style as a prompt. */
const buildStylePromptText = (preset: StyleRuntimePreset) =>
  import('./stylePromptText').then((module) => module.buildStylePromptText(preset));

function useStyleCatalogLayout(
  workbench: React.ContextType<typeof RecipeWorkbenchContext>,
  navigation: ReturnType<typeof useStyleBrowserNavigation>,
  standaloneCatalog: boolean,
) {
  const { currentPackId, isPackLandingOpen, writeStyleTabHash } = navigation;
  const [styleScrollWidth, setStyleScrollWidth] = useState(0);
  const [gridColumnPref, setGridColumnPref] = useLocalStorage<number | 'auto'>(
    'styles-grid-columns-v2',
    'auto',
  );
  const [localCatalogExpanded, setCatalogExpanded] = useState(false);
  const catalogExpanded = standaloneCatalog || (workbench.catalogExpanded ?? localCatalogExpanded);
  const [explorerColumnPref, setExplorerColumnPref] = useLocalStorage<number | 'auto'>(
    'styles-explorer-columns-v1',
    'auto',
  );
  const fitColumns = Math.max(4, fitStyleGridColumns(styleScrollWidth));
  const columnPreference = catalogExpanded ? explorerColumnPref : gridColumnPref;
  const autoFitColumns = resolveAutoStyleGridColumns(styleScrollWidth);
  const gridColumns = resolveStyleGridColumns(
    columnPreference,
    columnPreference === 'auto' ? autoFitColumns : fitColumns,
  );
  const [isDisplayOptionsOpen, setIsDisplayOptionsOpen] = useState(false);
  const [isManageStylesOpen, setIsManageStylesOpen] = useState(false);
  const manageStylesButtonRef = useRef<HTMLButtonElement>(null);
  const manageStylesMenuId = React.useId();
  const [stylePanelVisibility, setStylePanelVisibility] = useLocalStorage<
    Partial<StylePanelVisibility>
  >('styles-panel-visibility', DEFAULT_STYLE_PANEL_VISIBILITY);
  const [inspectedStyle, setInspectedStyle] = useState<{
    preset: StyleRuntimePreset;
    packId: string;
  } | null>(null);
  const inspectTriggerRef = useRef<HTMLElement | null>(null);
  const [localExplorerOpen, setExplorerOpen] = useState(
    () => readStyleTabIdFromRouteHash(window.location.hash, styleTabRouteOptions()) !== null,
  );
  const explorerOpen = standaloneCatalog || (workbench.stylesOpen ?? localExplorerOpen);
  const [catalogMounted, setCatalogMounted] = useState(explorerOpen);
  // Retain the catalog after its first opening, before children commit, so later
  // openings preserve its scroll state without an extra effect-driven frame.
  if (explorerOpen && !catalogMounted) setCatalogMounted(true);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const advancedPanelRef = useRef<HTMLDivElement>(null);
  const catalogRootRef = useRef<HTMLElement>(null);
  const closeStyleCatalog = useCallback(() => {
    if (workbench.closeStyles) {
      workbench.closeStyles();
      return;
    }
    setCatalogExpanded(false);
    setExplorerOpen(false);
    const compactHash = compactStyleRecipeHash();
    if (window.location.hash !== compactHash) {
      window.history.replaceState(
        null,
        '',
        `${window.location.pathname}${window.location.search}${compactHash}`,
      );
    }
    window.setTimeout(() => {
      const focusTarget =
        document.querySelector<HTMLElement>('#style-advanced-panel button') ??
        document.querySelector<HTMLElement>('[data-open-style-catalog]');
      focusTarget?.focus();
    }, 0);
  }, [workbench.closeStyles]);
  const openStyleCatalog = useCallback(
    (expanded = false) => {
      if (workbench.openStyles) {
        workbench.openStyles(expanded);
        return;
      }
      setCatalogExpanded(expanded);
      setExplorerOpen(true);
      writeStyleTabHash(isPackLandingOpen ? STYLE_PACKS_TAB_ID : currentPackId);
    },
    [currentPackId, isPackLandingOpen, writeStyleTabHash, workbench.openStyles],
  );
  const isStyleNavigationPanelOpen = Boolean(
    stylePanelVisibility.navigation ?? DEFAULT_STYLE_PANEL_VISIBILITY.navigation,
  );
  const toggleStylePanel = useCallback(
    (panel: keyof StylePanelVisibility) => {
      setStylePanelVisibility((current) => {
        const normalized = { ...DEFAULT_STYLE_PANEL_VISIBILITY, ...current };
        return {
          ...normalized,
          [panel]: !normalized[panel],
        };
      });
    },
    [setStylePanelVisibility],
  );
  const styleScrollRootRef = useRef<HTMLDivElement>(null);
  const displayOptionsRef = useRef<HTMLButtonElement>(null);
  const displayOptionsId = React.useId();

  return {
    styleScrollWidth,
    setStyleScrollWidth,
    gridColumnPref,
    setGridColumnPref,
    catalogExpanded,
    setCatalogExpanded,
    explorerColumnPref,
    setExplorerColumnPref,
    fitColumns,
    gridColumns,
    isDisplayOptionsOpen,
    setIsDisplayOptionsOpen,
    isManageStylesOpen,
    setIsManageStylesOpen,
    manageStylesButtonRef,
    manageStylesMenuId,
    inspectedStyle,
    setInspectedStyle,
    inspectTriggerRef,
    explorerOpen,
    setExplorerOpen,
    catalogMounted,
    advancedOpen,
    setAdvancedOpen,
    advancedPanelRef,
    catalogRootRef,
    closeStyleCatalog,
    openStyleCatalog,
    isStyleNavigationPanelOpen,
    toggleStylePanel,
    styleScrollRootRef,
    displayOptionsRef,
    displayOptionsId,
  };
}

function resolveCatalogTheme(
  collection: Parameters<typeof getStyleCollectionTheme>[0] | null,
  packId: string,
  allCards: boolean,
  allCategories: boolean,
) {
  if (collection) return getStyleCollectionTheme(collection);
  if (allCards) return STYLE_ACCENT_THEMES.amber;
  if (allCategories) return STYLE_ACCENT_THEMES.blue;
  return getStylePackTheme(packId);
}

function useArchivedStyleFavorites(
  currentPackId: string,
  normalizedStyleSearchQuery: string,
  favorites: string[],
  presetPackIdById: Map<string, string>,
) {
  const retiredFavoriteIds = useMemo(() => {
    if (currentPackId !== FAVORITES_PACK_ID || normalizedStyleSearchQuery) return [];
    if (stylePackIdsWithArchivedPresets().length === 0) return [];
    return favorites.filter((presetId) => !presetPackIdById.has(presetId));
  }, [currentPackId, favorites, normalizedStyleSearchQuery, presetPackIdById]);
  const [archivedFavoriteEntries, setArchivedFavoriteEntries] = useState<
    ArchivedStylePresetEntry[]
  >([]);

  useEffect(() => {
    let cancelled = false;
    if (retiredFavoriteIds.length === 0) {
      setArchivedFavoriteEntries([]);
      return;
    }

    void import('./archivedStylePresets')
      .then(({ loadArchivedStylePresetsByIds }) =>
        loadArchivedStylePresetsByIds(retiredFavoriteIds),
      )
      .then((entries) => {
        if (!cancelled) setArchivedFavoriteEntries(entries);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        runtimeLogger.error('Could not load archived style favorites.', error);
        setArchivedFavoriteEntries([]);
      });

    return () => {
      cancelled = true;
    };
  }, [retiredFavoriteIds]);

  const archivedFavoriteById = useMemo(
    () => new Map(archivedFavoriteEntries.map((entry) => [entry.preset.id, entry])),
    [archivedFavoriteEntries],
  );
  const unsearchedFavoritesRoute =
    currentPackId === FAVORITES_PACK_ID && normalizedStyleSearchQuery.length === 0;
  const archivedFavoritePresets = useMemo(() => {
    if (!unsearchedFavoritesRoute) return [];
    const favoriteIds = new Set(favorites);
    return archivedFavoriteEntries
      .filter((entry) => favoriteIds.has(entry.preset.id))
      .map((entry) => entry.preset);
  }, [archivedFavoriteEntries, favorites, unsearchedFavoritesRoute]);
  const onlyArchivedFavoritesSelected =
    unsearchedFavoritesRoute &&
    favorites.length > 0 &&
    favorites.every((presetId) => archivedFavoriteById.has(presetId));

  return {
    archivedFavoriteById,
    unsearchedFavoritesRoute,
    archivedFavoritePresets,
    onlyArchivedFavoritesSelected,
  };
}

function useStyleCatalogInteraction(config: ImageGenerationConfig) {
  const recipePresetId =
    config.recipeId === 'styles' && typeof config.recipeParams?.presetId === 'string'
      ? config.recipeParams.presetId
      : null;
  const [interactionState, setInteractionState] = useState({
    activePresetId: null as string | null,
    sourcePresetId: null as string | null,
    copiedStyleId: null as string | null,
  });
  const activePresetId =
    interactionState.sourcePresetId === recipePresetId
      ? interactionState.activePresetId
      : recipePresetId;
  const { copiedStyleId } = interactionState;
  const timeoutRef = useRef<number | null>(null);
  const clearCopyFeedback = useCallback(() => {
    if (timeoutRef.current === null) return;
    window.clearTimeout(timeoutRef.current);
    timeoutRef.current = null;
  }, []);
  useEffect(
    () => () => {
      clearCopyFeedback();
    },
    [clearCopyFeedback],
  );

  return {
    recipePresetId,
    setInteractionState,
    activePresetId,
    copiedStyleId,
    timeoutRef,
  };
}

function useStylesBrowserController({
  catalogOnly = false,
  standaloneCatalog = false,
  onReturnToCreate,
  onApplyWorkflowStyle,
  consumePendingWorkflowStyle,
  config,
  updateConfig,
  onFileSelect,
  onGenerate,
  isGenerating,
  images = EMPTY_IMAGES,
  activeProviderId = 'codex',
  activeProviderReadiness = PROVIDER_NOT_READY,
  intentionalStylesV1 = false,
  defaultStyleIntensity,
  defaultStyleReferenceMode,
}: StylesBrowserProps) {
  const { t, language } = useT();
  const { addToast } = useToastUi();
  const workbench = React.useContext(RecipeWorkbenchContext);
  const workflowPromptOnly = catalogOnly || Boolean(onApplyWorkflowStyle);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [tcgCatalogView, setTcgCatalogView] = useState<'visual' | 'components'>('visual');
  const generateTcgRecipeArt = (artPrompt: string) => {
    onGenerate(
      artPrompt,
      {
        recipeId: null,
        recipeParams: null,
        attachments: [],
        aspectRatio: '3:4',
        batchCount: 1,
      },
      { preventModal: true },
    );
  };
  const referenceImages = useMemo(
    () => config.attachments.slice(0, MAX_STYLE_REFERENCE_IMAGES),
    [config.attachments],
  );
  const referenceSlotsRemaining = Math.max(0, MAX_STYLE_REFERENCE_IMAGES - referenceImages.length);
  const grokGenerateBlock =
    resolveGrokImagineGenerateBlock({
      providerId: activeProviderId,
      recipeId: 'styles',
      aspectRatio: config.aspectRatio,
      attachments: referenceImages,
      ...activeProviderReadiness,
    }) ?? resolveRecipeProviderBlock(activeProviderId, 'styles');

  const composition = useStyleComposition({
    config,
    updateConfig,
    onGenerate,
    referenceImages,
    generationBlocked: Boolean(grokGenerateBlock),
    maxSlots: MAX_SELECTED_STYLE_SLOTS,
    intentionalStylesV1: !workflowPromptOnly && intentionalStylesV1,
    defaultStyleIntensity,
    defaultStyleReferenceMode,
  });
  const {
    selectedStyles,
    selectedStyleIds,
    selectedStyleLayers,
    activeSelectedStyleCount,
    toggleStyle,
    updateSelectedStyleStrength,
    toggleSelectedStyleEnabled,
    toggleSelectedStyleField,
    updateSelectedStyleFieldWeight,
    setSelectedStyleAvoidRulesMode,
    removeSelectedStyle,
    moveSelectedStyle,
    replaceSelectedStyles,
    handleGenerateSelectedStyles,
    compileIssues,
    styleTargets,
    setStyleTarget,
    intentionalMode,
    setIntentionalMode,
  } = composition;
  const [styleCollectionsModule, setStyleCollectionsModule] =
    useState<StyleCollectionsModule | null>(null);
  const [styleCollectionsLoadError, setStyleCollectionsLoadError] = useState<string | null>(null);
  const [styleCollectionsRetry, setStyleCollectionsRetry] = useState(0);
  const { recipePresetId, setInteractionState, activePresetId, copiedStyleId, timeoutRef } =
    useStyleCatalogInteraction(config);

  // -- FILTERS & STATE --
  const { activeWorkspaceId, workspaces, setWorkspaceStyleScope } = useWorkspaceState();
  const activeWorkspace = workspaces.find((workspace) => workspace.id === activeWorkspaceId);
  const workspaceName = activeWorkspace?.name?.trim() || 'Default';
  const projectScope = activeWorkspace?.styleScope ?? EMPTY_WORKSPACE_STYLE_SCOPE;
  const [isProjectStylesDialogOpen, setIsProjectStylesDialogOpen] = useState(false);
  const projectStyles = useMemo((): WorkspaceProjectStyles => {
    const suggestions =
      projectScope.length > 0
        ? []
        : suggestWorkspaceProjectPacks(workspaceName, STYLE_RUNTIME_PACK_SUMMARIES);
    return {
      workspaceName,
      scope: projectScope,
      collection: createWorkspaceStyleCollection(projectScope, {
        title: t('projectStyles.title'),
        description: t('projectStyles.description', { workspace: workspaceName }),
      }),
      projectPacks: findProjectStylePacks(STYLE_RUNTIME_PACK_SUMMARIES),
      suggestedPackIds: suggestions.map((pack) => pack.id),
      suggestion: suggestions[0]
        ? { packName: suggestions[0].cardTitle ?? suggestions[0].name }
        : null,
      openEditor: () => setIsProjectStylesDialogOpen(true),
    };
  }, [projectScope, t, workspaceName]);
  const navigation = useStyleBrowserNavigation({
    syncRoute: !standaloneCatalog && !workbench.openStyles,
    scopeKey: activeWorkspaceId,
    routeOptions: styleTabRouteOptions(),
    defaultPackId: defaultStylePackId(),
    allCategoriesTabId: ALL_STYLE_CATEGORIES_TAB_ID,
    allCardsTabId: ALL_STYLE_CARDS_TAB_ID,
  });
  const {
    currentPackId,
    isPackLandingOpen,
    searchQuery,
    sortOrder,
    showFavoritesOnly,
    isCatalogSearchOpen,
    isAllStyleCategoriesTab,
    isAllStyleCardsTab,
    isGlobalStyleBrowseTab,
    activeStyleViewMode,
    favorites,
    applyStyleTab,
    navigateToStyleTab: navigateToTab,
    writeStyleTabHash,
    toggleFavorite,
    updateFilters,
    setCatalogOpen,
    toggleFavoritesOnly,
  } = navigation;
  const [categoryFilter, setCategoryFilter] = useState<{ packId: string; name: string } | null>(
    null,
  );
  const activeCategory = categoryFilter?.packId === currentPackId ? categoryFilter.name : null;
  const chooseStyleCategory = useCallback(
    (name: string) => setCategoryFilter({ packId: currentPackId, name }),
    [currentPackId],
  );
  const navigateToStyleTab = useCallback(
    (tabId: StyleTabId) => {
      setCategoryFilter(null);
      navigateToTab(tabId);
    },
    [navigateToTab],
  );
  useEffect(() => {
    const onSearchRequest = (event: Event) => {
      const q = (event as CustomEvent<string>).detail;
      if (typeof q === 'string') {
        updateFilters({ searchQuery: q });
        navigateToStyleTab(ALL_STYLE_CARDS_TAB_ID);
      }
    };
    window.addEventListener('cozy:styles-search-request', onSearchRequest);
    return () => window.removeEventListener('cozy:styles-search-request', onSearchRequest);
  }, [navigateToStyleTab, updateFilters]);
  const normalizedStyleSearchQuery = searchQuery.trim();
  const isGlobalStyleSearchActive = normalizedStyleSearchQuery.length > 0 && !activeCategory;
  const {
    styleScrollWidth,
    setStyleScrollWidth,
    gridColumnPref,
    setGridColumnPref,
    catalogExpanded,
    setCatalogExpanded,
    explorerColumnPref,
    setExplorerColumnPref,
    fitColumns,
    gridColumns,
    isDisplayOptionsOpen,
    setIsDisplayOptionsOpen,
    isManageStylesOpen,
    setIsManageStylesOpen,
    manageStylesButtonRef,
    manageStylesMenuId,
    inspectedStyle,
    setInspectedStyle,
    inspectTriggerRef,
    explorerOpen,
    setExplorerOpen,
    catalogMounted,
    advancedOpen,
    setAdvancedOpen,
    advancedPanelRef,
    catalogRootRef,
    closeStyleCatalog,
    openStyleCatalog,
    isStyleNavigationPanelOpen,
    toggleStylePanel,
    styleScrollRootRef,
    displayOptionsRef,
    displayOptionsId,
  } = useStyleCatalogLayout(workbench, navigation, standaloneCatalog);

  const externalDraftActiveRef = useRef(false);
  const userStyles = useUserStyleLibrary({
    onReconciled: (style, archived) => {
      setInspectedStyle((current) =>
        current?.preset.id === style.id
          ? archived
            ? null
            : { ...current, preset: userStylePresetToRuntimePreset(style) }
          : current,
      );
      if (archived) {
        if (!workflowPromptOnly) removeSelectedStyle(style.id);
        setInteractionState((prev) => ({
          ...prev,
          activePresetId: prev.activePresetId === style.id ? null : prev.activePresetId,
        }));
      } else if (!workflowPromptOnly)
        composition.replacePreset(userStylePresetToRuntimePreset(style));
    },
    onSaved: (style) => {
      const fromExternalDraft = externalDraftActiveRef.current;
      externalDraftActiveRef.current = false;
      markStyleDraftReturnSaved();
      if (
        !workflowPromptOnly &&
        (fromExternalDraft ||
          (style.source?.kind === 'extension' && style.createdAt === style.updatedAt)) &&
        !selectedStyleIds.has(style.id)
      ) {
        toggleStyle(
          userStylePresetToRuntimePreset(style),
          USER_STYLE_PACK_ID,
          USER_STYLE_PACK_NAME,
        );
      }
      setInteractionState((prev) => ({
        ...prev,
        activePresetId: style.id,
        sourcePresetId: recipePresetId,
      }));
      navigateToStyleTab(USER_STYLE_PACK_ID);
    },
    onArchived: () => {
      externalDraftActiveRef.current = false;
      navigateToStyleTab(USER_STYLE_PACK_ID);
    },
  });
  const {
    presets: userStylePresets,
    loading: isLoadingUserStyles,
    error: userStyleError,
    session: userStyleEditorSession,
    runtimePack: userStylePack,
    byId: userStylePresetById,
    refresh: refreshUserStyles,
  } = userStyles;
  const recentStyles = useRecentStyles(activeWorkspaceId, explorerOpen, userStylePresetById);
  const userSearchIndex = useMemo(
    () =>
      userStylePack.presets.length > 0
        ? createStylePresetCatalogSearchIndexFromRuntimePacks([userStylePack], {
            resolveDefaultImage: getStyleThumbnail,
          })
        : null,
    [userStylePack],
  );

  useEffect(() => {
    if (standaloneCatalog || workbench.openStyles) return;
    const syncExplorerFromHash = () => {
      const tab = readStyleTabIdFromRouteHash(window.location.hash, styleTabRouteOptions());
      setExplorerOpen(tab !== null);
      if (tab === null) setCatalogExpanded(false);
    };
    syncExplorerFromHash();
    window.addEventListener('hashchange', syncExplorerFromHash);
    return () => window.removeEventListener('hashchange', syncExplorerFromHash);
  }, [standaloneCatalog, workbench.openStyles, setExplorerOpen, setCatalogExpanded]);

  useEffect(() => {
    if (!advancedOpen) return;
    const root = advancedPanelRef.current;
    root
      ?.querySelector<HTMLElement>('button, [href], input, [tabindex]:not([tabindex="-1"])')
      ?.focus({
        preventScroll: true,
      });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      event.preventDefault();
      setAdvancedOpen(false);
      document.querySelector<HTMLElement>('[data-style-advanced-toggle]')?.focus();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [advancedOpen, advancedPanelRef, setAdvancedOpen]);

  useEffect(() => {
    if (!standaloneCatalog && explorerOpen && (!workbench.openStyles || catalogExpanded)) {
      catalogRootRef.current?.focus({ preventScroll: true });
    }
  }, [standaloneCatalog, explorerOpen, workbench.openStyles, catalogExpanded, catalogRootRef]);

  useEffect(() => {
    if (standaloneCatalog || !explorerOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      if (userStyleEditorSession) return;
      event.preventDefault();
      closeStyleCatalog();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [closeStyleCatalog, explorerOpen, standaloneCatalog, userStyleEditorSession]);

  useEffect(() => {
    if (styleCollectionsModule) return;

    let cancelled = false;
    setStyleCollectionsLoadError(null);
    void import('./styles/collections')
      .then((module) => {
        if (!cancelled) setStyleCollectionsModule(module);
      })
      .catch(() => {
        if (!cancelled) setStyleCollectionsLoadError(t('styleBrowser.collectionsLoadFailed'));
      });
    return () => {
      cancelled = true;
    };
  }, [styleCollectionsModule, styleCollectionsRetry]);

  const retryStyleCollections = useCallback(() => {
    setStyleCollectionsLoadError(null);
    setStyleCollectionsRetry((current) => current + 1);
  }, []);

  const activeStyleCollectionId = getStyleCollectionIdFromTabId(currentPackId);
  const activeStyleCollection = useMemo(() => {
    if (!activeStyleCollectionId || !styleCollectionsModule) return null;
    if (activeStyleCollectionId === 'recent') return recentStyles.collection;
    const collection =
      activeStyleCollectionId === WORKSPACE_STYLE_COLLECTION_ID
        ? projectStyles.collection
        : styleCollectionsModule.STYLE_COLLECTIONS.find(
            (item) => item.id === activeStyleCollectionId && item.entries.length > 0,
          );
    // Packs with copies from the collection's sources, such as Essentials, feed it too.
    return collection
      ? {
          ...collection,
          sourcePackIds: [
            ...collection.sourcePackIds,
            ...stylePackIdsCopyingFrom(collection.sourcePackIds),
          ],
        }
      : null;
  }, [
    activeStyleCollectionId,
    projectStyles.collection,
    recentStyles.collection,
    styleCollectionsModule,
  ]);

  const styleRuntimePackLoadRequest = useMemo(
    () =>
      resolveStyleRuntimePackLoadRequest({
        isPackLandingOpen,
        currentPackId,
        activeStyleCollectionId,
        activeCollectionSourcePackIds: activeStyleCollection?.sourcePackIds ?? [],
        isGlobalStyleBrowseTab,
        favoritesCount: favorites.length,
        isGlobalStyleSearchActive,
        runtimePackIds: styleRuntimePackIds(),
        favoritesPackId: FAVORITES_PACK_ID,
      }),
    [
      activeStyleCollection,
      activeStyleCollectionId,
      currentPackId,
      favorites.length,
      isGlobalStyleBrowseTab,
      isGlobalStyleSearchActive,
      isPackLandingOpen,
    ],
  );
  const {
    loadedStylePacksById,
    loadStyleRuntimePacks,
    isLoadingStylePacks,
    styleRuntimeError,
    retryStylePacks,
  } = useStyleRuntimePacks({
    requiredPackIds:
      explorerOpen && !styleRuntimePackLoadRequest.loadAll
        ? styleRuntimePackLoadRequest.requiredPackIds
        : [],
    loadAll: false,
  });

  const prefetchStyleTab = useCallback(
    (tabId: StyleTabId) => {
      const normalizedTabId = normalizeStyleTabRouteId(tabId, styleTabRouteOptions());
      if (normalizedTabId === STYLE_PACKS_TAB_ID) return;
      if (
        normalizedTabId === ALL_STYLE_CATEGORIES_TAB_ID ||
        normalizedTabId === ALL_STYLE_CARDS_TAB_ID
      ) {
        void loadStyleRuntimePacks(styleRuntimePackIds().slice(0, 3));
        return;
      }
      const collectionId = getStyleCollectionIdFromTabId(normalizedTabId);
      if (collectionId) {
        const collection = styleCollectionsModule?.STYLE_COLLECTIONS.find(
          (item) => item.id === collectionId,
        );
        const installedPackIds = new Set(styleRuntimePackIds());
        const sourcePackIds = collection?.sourcePackIds ?? [];
        const packIds = [...sourcePackIds, ...stylePackIdsCopyingFrom(sourcePackIds)].filter(
          (packId) => installedPackIds.has(packId),
        );
        if (packIds.length > 0) void loadStyleRuntimePacks(packIds);
        return;
      }
      if (styleRuntimePackIds().includes(normalizedTabId)) {
        void loadStyleRuntimePacks([normalizedTabId]);
      }
    },
    [loadStyleRuntimePacks, styleCollectionsModule],
  );

  const loadedRuntimeStylePacks = useMemo(
    () =>
      styleRuntimePackIds().flatMap((packId) => {
        const pack = loadedStylePacksById[packId];
        return pack ? [pack] : [];
      }),
    [loadedStylePacksById],
  );
  const globalStylePacks = useMemo(
    () => [userStylePack, ...loadedRuntimeStylePacks],
    [loadedRuntimeStylePacks, userStylePack],
  );
  const allRuntimeStylePacksLoaded = styleRuntimePackIds().every((packId) =>
    Boolean(loadedStylePacksById[packId]),
  );
  const globalStylePresetCount = STYLE_RUNTIME_PACK_SUMMARIES.reduce(
    (total, pack) => total + pack.presetCount,
    userStylePack.presets.length,
  );
  const globalStyleCategoryCount = useMemo(() => {
    const keys = new Set<string>();
    for (const pack of globalStylePacks) {
      for (const preset of pack.presets) {
        keys.add(`${pack.id}:${preset.category || 'General'}`);
      }
    }
    return keys.size;
  }, [globalStylePacks]);
  const activePack = useMemo(
    () =>
      projectActiveStylePack({
        currentPackId,
        isGlobalStyleBrowseTab,
        isAllStyleCardsTab,
        activeStyleCollectionId,
        activeStyleCollection,
        collectionProjection: styleCollectionsModule,
        copiedFrom: stylePresetCopySources(),
        collectionLoadError: styleCollectionsLoadError,
        allRuntimeStylePacksLoaded,
        globalStylePresetCount,
        globalStyleCategoryCount,
        globalStylePacks,
        userStylePack,
        loadedStylePacksById,
        runtimePackIds: styleRuntimePackIds(),
        summaries: STYLE_RUNTIME_PACK_SUMMARIES,
        favoritesPackId: FAVORITES_PACK_ID,
      }),
    [
      activeStyleCollection,
      activeStyleCollectionId,
      allRuntimeStylePacksLoaded,
      currentPackId,
      globalStyleCategoryCount,
      globalStylePacks,
      globalStylePresetCount,
      isAllStyleCardsTab,
      isGlobalStyleBrowseTab,
      loadedStylePacksById,
      styleCollectionsLoadError,
      styleCollectionsModule,
      userStylePack,
    ],
  );

  const activeStyleCollectionSourceByPresetId = useMemo(() => {
    const sourceByPresetId = new Map<string, StylePresetSourceProvenance>();
    if (!activeStyleCollection || !styleCollectionsModule) return sourceByPresetId;

    const sourcePacks = activeStyleCollection.sourcePackIds.flatMap((packId) => {
      if (packId === USER_STYLE_PACK_ID) return [userStylePack];
      const pack = loadedStylePacksById[packId];
      return pack ? [pack] : [];
    });
    const installedPackIds = new Set(styleRuntimePackIds());
    const missingSourcePack = activeStyleCollection.sourcePackIds.some(
      (packId) => installedPackIds.has(packId) && !loadedStylePacksById[packId],
    );
    if (missingSourcePack) return sourceByPresetId;

    const packNameById = new Map(sourcePacks.map((pack) => [pack.id, pack.name]));
    const resolved = styleCollectionsModule.resolveStyleCollection(
      activeStyleCollection,
      styleCollectionsModule.createStyleCollectionSourceIndex(
        sourcePacks,
        stylePresetCopySources(),
      ),
    );
    for (const item of resolved.presets) {
      sourceByPresetId.set(item.presetId, {
        sourcePackId: item.sourcePackId,
        sourcePackName: packNameById.get(item.sourcePackId) ?? item.sourcePackId,
        sourceCategory: item.sourceCategory,
        collectionRole: item.collectionRole,
      });
    }

    return sourceByPresetId;
  }, [activeStyleCollection, loadedStylePacksById, styleCollectionsModule, userStylePack]);

  const globalStyleSourceByPresetId = useMemo(() => {
    const sourceByPresetId = new Map<string, StylePresetSourceProvenance>();
    if (!isGlobalStyleBrowseTab) return sourceByPresetId;

    for (const pack of globalStylePacks) {
      for (const preset of pack.presets) {
        sourceByPresetId.set(preset.id, {
          sourcePackId: pack.id,
          sourcePackName: pack.name,
          sourceCategory: preset.category ?? 'General',
          collectionRole: 'primary',
        });
      }
    }

    return sourceByPresetId;
  }, [globalStylePacks, isGlobalStyleBrowseTab]);

  const styleSourceByPresetId = isGlobalStyleBrowseTab
    ? globalStyleSourceByPresetId
    : activeStyleCollectionSourceByPresetId;

  const activeTheme = resolveCatalogTheme(
    activeStyleCollection,
    currentPackId,
    isAllStyleCardsTab,
    isAllStyleCategoriesTab,
  );
  const orderedLoadedStylePacks = useMemo(() => globalStylePacks, [globalStylePacks]);
  const searchableStylePresets = useMemo(
    () => orderedLoadedStylePacks.flatMap((pack) => pack.presets),
    [orderedLoadedStylePacks],
  );
  const presetPackIdById = useMemo(() => {
    const packIdByPresetId = new Map<string, string>();
    for (const pack of orderedLoadedStylePacks) {
      for (const preset of pack.presets) packIdByPresetId.set(preset.id, pack.id);
    }
    return packIdByPresetId;
  }, [orderedLoadedStylePacks]);

  const {
    archivedFavoriteById,
    unsearchedFavoritesRoute,
    archivedFavoritePresets,
    onlyArchivedFavoritesSelected,
  } = useArchivedStyleFavorites(
    currentPackId,
    normalizedStyleSearchQuery,
    favorites,
    presetPackIdById,
  );

  const favoritePresets = useMemo(() => {
    const presetById = new Map<string, StyleRuntimePreset>();
    for (const pack of orderedLoadedStylePacks) {
      for (const preset of pack.presets) presetById.set(preset.id, preset);
    }
    return favorites.flatMap((presetId) => {
      const preset =
        presetById.get(presetId) ??
        (currentPackId === FAVORITES_PACK_ID
          ? archivedFavoriteById.get(presetId)?.preset
          : undefined);
      return preset ? [preset] : [];
    });
  }, [archivedFavoriteById, currentPackId, favorites, orderedLoadedStylePacks]);

  const getPackIdForPreset = React.useCallback(
    (preset: StyleRuntimePreset) => {
      return (
        presetPackIdById.get(preset.id) ??
        archivedFavoriteById.get(preset.id)?.packId ??
        (currentPackId !== FAVORITES_PACK_ID ? currentPackId : activePack.id)
      );
    },
    [activePack.id, archivedFavoriteById, currentPackId, presetPackIdById],
  );

  const getPackNameForId = useCallback(
    (packId: string) =>
      packId === USER_STYLE_PACK_ID
        ? USER_STYLE_PACK_NAME
        : (loadedStylePacksById[packId]?.name ?? getStylePackSummary(packId)?.name ?? 'Styles'),
    [loadedStylePacksById],
  );
  const getSearchTagsForPreset = useCallback(
    (preset: StyleRuntimePreset) => {
      const presetPackId = getPackIdForPreset(preset);
      return [
        getStyleCategoryDisplayName(presetPackId, preset.category || 'General'),
        ...(loadedStylePacksById[presetPackId]?.tags ?? []),
      ];
    },
    [getPackIdForPreset, loadedStylePacksById],
  );
  const getGlobalStyleCategoryKeyForPreset = useCallback(
    (preset: StyleRuntimePreset) => {
      const presetPackId = getPackIdForPreset(preset);
      return `${getPackNameForId(presetPackId)} / ${preset.category || 'General'}`;
    },
    [getPackIdForPreset, getPackNameForId],
  );

  const styleCategories = useMemo(() => {
    if (isGlobalStyleBrowseTab || currentPackId === FAVORITES_PACK_ID) return [];
    const counts = new Map<string, number>();
    for (const preset of activePack.presets) {
      const name = preset.category || 'General';
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
    return Array.from(counts, ([id, count]) => ({
      id,
      label: getStyleCategoryDisplayName(currentPackId, id),
      count: String(count),
    }));
  }, [activePack.presets, currentPackId, isGlobalStyleBrowseTab]);
  const effectiveCategory = styleCategories.some((category) => category.id === activeCategory)
    ? activeCategory
    : null;
  const fullProcessedData = useMemo(
    () =>
      createStyleBrowserProcessedData({
        activePack: effectiveCategory
          ? {
              ...activePack,
              presets: activePack.presets.filter(
                (preset) => (preset.category || 'General') === effectiveCategory,
              ),
            }
          : activePack,
        currentPackId,
        favoritesPackId: FAVORITES_PACK_ID,
        favoritePresets,
        searchPresets:
          isGlobalStyleSearchActive && !activeStyleCollectionId && !effectiveCategory
            ? searchableStylePresets
            : undefined,
        favoriteIds: favorites,
        searchTagsForPreset: getSearchTagsForPreset,
        categoryKeyForPreset: isAllStyleCategoriesTab
          ? getGlobalStyleCategoryKeyForPreset
          : undefined,
        pinFavorites: !isGlobalStyleBrowseTab,
        searchQuery,
        sortOrder,
        showFavoritesOnly,
        viewMode: activeStyleViewMode,
      }),
    [
      activePack,
      effectiveCategory,
      activeStyleViewMode,
      activeStyleCollectionId,
      currentPackId,
      favoritePresets,
      getSearchTagsForPreset,
      getGlobalStyleCategoryKeyForPreset,
      isGlobalStyleSearchActive,
      isGlobalStyleBrowseTab,
      isAllStyleCategoriesTab,
      searchQuery,
      searchableStylePresets,
      sortOrder,
      favorites,
      showFavoritesOnly,
    ],
  );

  const processedData = fullProcessedData;

  const styleRenderPlan = useMemo(
    () =>
      createStyleBrowserRenderPlan({
        groupOrder: isAllStyleCategoriesTab && sortOrder === 'source' ? 'source' : 'natural',
        processedData,
        viewMode: activeStyleViewMode,
      }),
    [activeStyleViewMode, isAllStyleCategoriesTab, processedData, sortOrder],
  );
  const { visibleStyleGroupEntries } = styleRenderPlan;
  const styleCategoryEagerBudget = Math.max(
    0,
    STYLE_BROWSER_EAGER_SECTION_LIMIT - (processedData.favorites.length > 0 ? 1 : 0),
  );

  const filteredStylePresets = useMemo(() => {
    const presetById = new Map<string, StyleRuntimePreset>();
    for (const preset of processedData.flatPresets) presetById.set(preset.id, preset);
    return [...presetById.values()];
  }, [processedData]);

  const resultImagesByPresetId = useMemo(() => groupStyleResultImagesByPreset(images), [images]);

  const presetVisualStateCacheRef = useRef<{
    depsKey: unknown[];
    cache: Map<string, StylePresetVisualState>;
  }>({ depsKey: [], cache: new Map() });
  const getPresetVisualState = useCallback(
    (preset: StyleRuntimePreset) => {
      const cache = presetVisualStateCacheRef.current;
      const deps = [
        activePack,
        archivedFavoriteById,
        getPackIdForPreset,
        loadedStylePacksById,
        resultImagesByPresetId,
        userStylePack,
      ];
      if (
        cache.depsKey.length !== deps.length ||
        deps.some((dep, idx) => cache.depsKey[idx] !== dep)
      ) {
        cache.depsKey = deps;
        cache.cache = new Map();
      }
      const existing = cache.cache.get(preset.id);
      if (existing) return existing;
      const presetPackId = getPackIdForPreset(preset);
      const archivedEntry = archivedFavoriteById.get(preset.id);
      const presetPack =
        presetPackId === USER_STYLE_PACK_ID
          ? userStylePack
          : (loadedStylePacksById[presetPackId] ?? activePack);
      const created = createStylePresetVisualState({
        preset,
        presetPackId,
        presetPackName: archivedEntry ? `Archived · ${archivedEntry.packName}` : presetPack.name,
        images: resultImagesByPresetId.get(preset.id) ?? EMPTY_IMAGES,
      });
      cache.cache.set(preset.id, created);
      return created;
    },
    [
      activePack,
      archivedFavoriteById,
      getPackIdForPreset,
      loadedStylePacksById,
      resultImagesByPresetId,
      userStylePack,
    ],
  );

  const eagerPresetVisualStateById = useMemo(() => {
    const stateMap = new Map<string, StylePresetVisualState>();
    const addPresets = (presets: StyleRuntimePreset[]) => {
      for (const preset of presets) {
        if (!stateMap.has(preset.id)) stateMap.set(preset.id, getPresetVisualState(preset));
      }
    };
    if (processedData.favorites.length > 0) addPresets(processedData.favorites);
    for (const [, presets] of styleRenderPlan.visibleStyleGroupEntries.slice(
      0,
      styleCategoryEagerBudget,
    )) {
      addPresets(presets);
    }
    return stateMap;
  }, [
    getPresetVisualState,
    processedData.favorites,
    styleCategoryEagerBudget,
    styleRenderPlan.visibleStyleGroupEntries,
  ]);

  const stylePreviewPreloadSources = useMemo(
    () =>
      collectStylePresetPreviewSources({
        processedData,
        renderPlan: styleRenderPlan,
        visualStateByPresetId: eagerPresetVisualStateById,
        gridColumns,
        containerWidth: styleScrollWidth,
      }),
    [eagerPresetVisualStateById, gridColumns, processedData, styleRenderPlan, styleScrollWidth],
  );

  useEffect(() => {
    stylePreviewPreloadSources.forEach((src) => {
      const img = new Image();
      img.decoding = 'async';
      img.src = src;
    });
  }, [stylePreviewPreloadSources]);

  const handleSelectStyle = useCallback(
    (
      preset: StyleRuntimePreset,
      presetPackIdOverride?: string,
      presetPackNameOverride?: string,
    ) => {
      const packId = presetPackIdOverride ?? getPackIdForPreset(preset);
      setInteractionState((prev) => ({
        ...prev,
        activePresetId: preset.id,
        sourcePresetId: recipePresetId,
      }));
      toggleStyle(preset, packId, presetPackNameOverride ?? getPackNameForId(packId));
    },
    [getPackIdForPreset, getPackNameForId, toggleStyle, recipePresetId, setInteractionState],
  );

  const appendToActiveWorkflow = useCallback(
    (style: string) => {
      const workflowPrompt = workbench.promptStore.get();
      const current = workflowPrompt?.value ?? config.prompt ?? '';
      const next = appendWorkflowStyleToPrompt(current, style);
      if (next === current) return false;
      if (workflowPrompt) workbench.promptStore.change(next);
      else updateConfig('prompt', next);
      addToast(t('styleBrowser.addedToPrompt'), 'success');
      return true;
    },
    [addToast, config.prompt, updateConfig, workbench.promptStore],
  );
  const applyWorkflowStyle = useCallback(
    (preset: StyleRuntimePreset, packId = getPackIdForPreset(preset)) => {
      const style = serializeWorkflowStyle(preset);
      if (!style) return catalogOnly;
      if (!onApplyWorkflowStyle?.(style)) {
        if (!catalogOnly) return false;
        if (!appendToActiveWorkflow(style)) return true;
      }
      void changeRecentStyles(activeWorkspaceId, [{ packId, presetId: preset.id }]).catch(() =>
        addToast(t('recentStyles.saveError'), 'error'),
      );
      return true;
    },
    [
      activeWorkspaceId,
      addToast,
      appendToActiveWorkflow,
      catalogOnly,
      getPackIdForPreset,
      onApplyWorkflowStyle,
      t,
    ],
  );
  useEffect(() => {
    if (!catalogOnly || standaloneCatalog) return;
    const pendingStyle = consumePendingWorkflowStyle?.();
    if (pendingStyle) appendToActiveWorkflow(pendingStyle);
  }, [appendToActiveWorkflow, catalogOnly, consumePendingWorkflowStyle, standaloneCatalog]);
  const handleApplyStyleRef = useLatestRef<typeof handleSelectStyle>((preset, packId, packName) => {
    if (workflowPromptOnly && applyWorkflowStyle(preset, packId)) return;
    handleSelectStyle(preset, packId, packName);
  });

  const activePreset = useMemo(
    () => searchableStylePresets.find((preset) => preset.id === activePresetId) ?? null,
    [activePresetId, searchableStylePresets],
  );
  const activePresetPackId = activePreset ? getPackIdForPreset(activePreset) : null;
  const activeUserStyle = activePresetId ? (userStylePresetById.get(activePresetId) ?? null) : null;
  const canSaveStyleBlend = !workflowPromptOnly && activeSelectedStyleCount > 0;
  const canCloneActiveStyle = Boolean(activePreset && activePresetPackId !== USER_STYLE_PACK_ID);
  const canEditActiveUserStyle = Boolean(activeUserStyle);

  const handleCreateUserStyle = () => {
    void userStyles.open({ kind: 'create' });
  };
  // An extension draft opens the editor once; the user reviews and saves it there.
  const openUserStyleEditor = userStyles.open;
  useEffect(() => {
    if (!userStyleEditorSession) externalDraftActiveRef.current = false;
  }, [userStyleEditorSession]);
  useEffect(() => {
    if (catalogOnly || workflowPromptOnly) return undefined;
    let active = true;
    const openWaitingDraft = () => {
      const handoff = peekStyleDraft();
      if (!handoff) return;
      const { returnTo, ...draftIntent } = handoff;
      void openUserStyleEditor({ kind: 'draft', ...draftIntent }).then((opened) => {
        if (!opened) return;
        externalDraftActiveRef.current = true;
        // The editor is open even if this effect was replaced meanwhile: the way back must exist.
        if (returnTo) armStyleDraftReturn(returnTo);
        if (active) clearStyleDraft(handoff);
      });
    };
    openWaitingDraft();
    const unsubscribe = subscribeStyleDraft(openWaitingDraft);
    return () => {
      active = false;
      unsubscribe();
    };
  }, [catalogOnly, openUserStyleEditor, workflowPromptOnly]);
  const handleSaveSelectedStyleBlend = () => {
    if (canSaveStyleBlend)
      void userStyles.open({ kind: 'blend', slots: selectedStyles, layers: selectedStyleLayers });
  };
  const handleCloneActiveStyle = () => {
    if (activePreset && activePresetPackId && canCloneActiveStyle)
      void userStyles.open({
        kind: 'clone',
        preset: activePreset,
        packId: activePresetPackId,
        packName: getPackNameForId(activePresetPackId),
      });
  };
  const handleEditActiveUserStyle = () => {
    if (activeUserStyle) void userStyles.open({ kind: 'edit', styleId: activeUserStyle.id });
  };
  const handleCloseCatalogSearch = useCallback(() => setCatalogOpen(false), [setCatalogOpen]);

  const handleSelectCatalogPreset = useCallback(
    (result: StylePresetCatalogSearchResult) => {
      applyStyleTab(result.packId, {
        browserStatePatch: {
          searchQuery: result.name,
        },
      });
      writeStyleTabHash(result.packId);
      setInteractionState((prev) => ({
        ...prev,
        activePresetId: result.id,
        sourcePresetId: recipePresetId,
      }));
      setCatalogOpen(false);
    },
    [applyStyleTab, setCatalogOpen, writeStyleTabHash, recipePresetId, setInteractionState],
  );

  const handleChooseCompactStyle = useCallback(
    async (result: StylePresetCatalogSearchResult) => {
      if (!workflowPromptOnly && selectedStyleIds.has(result.id)) {
        removeSelectedStyle(result.id);
        return;
      }
      if (!workflowPromptOnly && selectedStyles.length >= MAX_SELECTED_STYLE_SLOTS) return;
      if (result.packId === USER_STYLE_PACK_ID) {
        const preset = userStylePack.presets.find((candidate) => candidate.id === result.id);
        if (preset) handleApplyStyleRef.current(preset, result.packId);
        return;
      }
      let loadedPack = loadedStylePacksById[result.packId];
      if (!loadedPack) {
        try {
          [loadedPack] = await loadStyleRuntimePacks([result.packId]);
        } catch {
          return;
        }
      }
      const preset = loadedPack?.presets.find((candidate) => candidate.id === result.id);
      if (preset) handleApplyStyleRef.current(preset, result.packId);
    },
    [
      handleApplyStyleRef,
      loadStyleRuntimePacks,
      loadedStylePacksById,
      removeSelectedStyle,
      selectedStyleIds,
      selectedStyles.length,
      userStylePack.presets,
      workflowPromptOnly,
    ],
  );

  const [previousPrompt, setPreviousPrompt] = useState<string | null>(null);
  const [promptNotice, setPromptNotice] = useState('');
  const handleUseStylePrompt = useCallback(
    async (preset: StyleRuntimePreset) => {
      if (workflowPromptOnly && applyWorkflowStyle(preset)) {
        if (!standaloneCatalog) closeStyleCatalog();
        return;
      }
      const previous = config.prompt ?? '';
      const promptText = await buildStylePromptText(preset);
      setPreviousPrompt(previous);
      updateConfig('prompt', promptText);
      setPromptNotice(t('styleBrowser.notice.addedAsPrompt'));
      if (standaloneCatalog) onReturnToCreate?.();
      else if (catalogExpanded) closeStyleCatalog();
    },
    [
      applyWorkflowStyle,
      catalogExpanded,
      closeStyleCatalog,
      config.prompt,
      onReturnToCreate,
      standaloneCatalog,
      updateConfig,
      workflowPromptOnly,
    ],
  );
  const handleCatalogPrompt = async (
    result: StylePresetCatalogSearchResult,
    action: 'copy' | 'use',
  ) => {
    try {
      const pack =
        result.packId === USER_STYLE_PACK_ID
          ? userStylePack
          : (loadedStylePacksById[result.packId] ??
            (await loadStyleRuntimePacks([result.packId]))[0]);
      const preset = pack?.presets.find((candidate) => candidate.id === result.id);
      if (!preset) throw new Error(t('styleBrowser.notice.unavailable'));
      if (action === 'use') await handleUseStylePrompt(preset);
      else {
        await navigator.clipboard.writeText(await buildStylePromptText(preset));
        setPromptNotice(t('styleBrowser.notice.promptCopied'));
      }
    } catch {
      setPromptNotice(t('styleBrowser.notice.loadOrCopyFailed'));
    }
  };

  const handleCopyStylePrompt = useCallback(
    async (e: React.MouseEvent, preset: StyleRuntimePreset) => {
      e.stopPropagation();
      try {
        await navigator.clipboard.writeText(await buildStylePromptText(preset));
      } catch {
        setPromptNotice(t('styleBrowser.notice.copyFailed'));
        return;
      }
      setInteractionState((prev) => ({ ...prev, copiedStyleId: preset.id }));
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
      timeoutRef.current = window.setTimeout(
        () => setInteractionState((prev) => ({ ...prev, copiedStyleId: null })),
        2000,
      );
    },
    [setInteractionState, timeoutRef],
  );

  const handleUseStylePromptForMenu = useCallback(
    (preset: StyleRuntimePreset) => {
      void handleUseStylePrompt(preset).catch(() =>
        setPromptNotice(t('styleBrowser.notice.promptLoadFailed')),
      );
    },
    [handleUseStylePrompt],
  );
  const handleInspectStyleCard = useCallback(
    (preset: StyleRuntimePreset) => {
      const presetPackId = getPackIdForPreset(preset);
      inspectTriggerRef.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setInspectedStyle({ preset, packId: presetPackId });
      setInteractionState((prev) => ({
        ...prev,
        activePresetId: preset.id,
        sourcePresetId: recipePresetId,
      }));
    },
    [getPackIdForPreset, inspectTriggerRef, recipePresetId, setInspectedStyle, setInteractionState],
  );
  const handleApplyStyleCard = useCallback(
    (preset: StyleRuntimePreset) => {
      const presetPackId = getPackIdForPreset(preset);
      const archivedEntry = archivedFavoriteById.get(preset.id);
      handleApplyStyleRef.current(preset, presetPackId, archivedEntry?.packName);
    },
    [archivedFavoriteById, getPackIdForPreset, handleApplyStyleRef],
  );
  const favoriteIdSet = useMemo(() => new Set(favorites), [favorites]);

  const renderPresetCard = React.useCallback(
    (preset: StyleRuntimePreset) => {
      const presetPackId = getPackIdForPreset(preset);
      const archivedEntry = archivedFavoriteById.get(preset.id);
      const displayedPreset = archivedEntry
        ? {
            ...preset,
            displayName: `Archived · ${getStyleRuntimePresetDisplayName(preset)}`,
          }
        : preset;
      const presetTheme = presetPackId ? getStylePackTheme(presetPackId) : activeTheme;
      return (
        <StylePresetCard
          key={preset.id}
          preset={displayedPreset}
          packId={presetPackId}
          sourceProvenance={styleSourceByPresetId.get(preset.id)}
          visualState={eagerPresetVisualStateById.get(preset.id) ?? getPresetVisualState(preset)}
          active={!workflowPromptOnly && selectedStyleIds.has(preset.id)}
          workflowPromptOnly={workflowPromptOnly}
          previewOnClick={catalogExpanded}
          onInspect={handleInspectStyleCard}
          selectionDisabled={
            !workflowPromptOnly &&
            selectedStyles.length >= MAX_SELECTED_STYLE_SLOTS &&
            !selectedStyleIds.has(preset.id)
          }
          copied={copiedStyleId === preset.id}
          favorite={favoriteIdSet.has(preset.id)}
          theme={presetTheme}
          FadeImageComponent={StyleFadeImage}
          onApply={handleApplyStyleCard}
          onCopy={handleCopyStylePrompt}
          onUsePrompt={workflowPromptOnly ? undefined : handleUseStylePromptForMenu}
          onToggleFavorite={toggleFavorite}
        />
      );
    },
    [
      catalogExpanded,
      workflowPromptOnly,
      selectedStyleIds,
      selectedStyles.length,
      copiedStyleId,
      favoriteIdSet,
      activeTheme,
      styleSourceByPresetId,
      archivedFavoriteById,
      getPackIdForPreset,
      toggleFavorite,
      eagerPresetVisualStateById,
      getPresetVisualState,
      handleApplyStyleCard,
      handleCopyStylePrompt,
      handleInspectStyleCard,
      handleUseStylePromptForMenu,
    ],
  );

  const currentStyleTabId = isPackLandingOpen ? STYLE_PACKS_TAB_ID : currentPackId;
  const workspaceStyleCount = useWorkspaceStyleCount(projectStyles.scope);
  const styleRecipeNavigationSections = useMemo<StyleRecipeNavigationSection[]>(() => {
    const browseItems: StyleRecipeNavigationItem[] = [
      {
        id: 'browse:all_categories',
        label: t('styleBrowser.landing.allCategories'),
        caption: t('styleBrowser.landing.global'),
        countLabel: `${globalStyleCategoryCount}`,
        tabId: ALL_STYLE_CATEGORIES_TAB_ID,
        theme: STYLE_ACCENT_THEMES.blue,
        icon: <Layers width={14} height={14} />,
      },
      {
        id: 'browse:all_cards',
        label: t('styleBrowser.tabs.all'),
        caption: t('styleBrowser.landing.global'),
        countLabel: `${globalStylePresetCount}`,
        tabId: ALL_STYLE_CARDS_TAB_ID,
        theme: STYLE_ACCENT_THEMES.amber,
        icon: <LayoutGrid width={14} height={14} />,
      },
    ];
    const workspaceCollection = projectStyles.collection;
    const personalItems: StyleRecipeNavigationItem[] = [
      // The workspace's project styles open as a collection tab, so the tab menu names them.
      ...(workspaceCollection
        ? [
            {
              id: `collection:${workspaceCollection.id}`,
              label: workspaceCollection.title,
              caption: projectStyles.workspaceName,
              countLabel: workspaceStyleCount === null ? '…' : `${workspaceStyleCount}`,
              tabId: getStyleCollectionTabId(workspaceCollection.id),
              theme: getStyleCollectionTheme(workspaceCollection),
              icon: getStyleCollectionIcon(workspaceCollection.icon, 14),
            } satisfies StyleRecipeNavigationItem,
          ]
        : []),
      {
        id: 'personal:my_styles',
        label: t('settings.group.userStyles'),
        caption: t('styleBrowser.landing.personal'),
        countLabel: `${userStylePresets.length}`,
        tabId: USER_STYLE_PACK_ID,
        theme: PERSONAL_PACK_THEMES[USER_STYLE_PACK_ID],
        icon: <Sparkles width={14} height={14} />,
      },
      {
        id: 'personal:favorites',
        label: t('library.favorites'),
        caption: t('styleBrowser.landing.personal'),
        countLabel: `${favorites.length}`,
        tabId: FAVORITES_PACK_ID,
        theme: PERSONAL_PACK_THEMES[FAVORITES_PACK_ID],
        icon: <HeartSolid width={14} height={14} />,
      },
      {
        id: 'personal:recent',
        label: recentStyles.collection.title,
        caption: t('styleBrowser.landing.personal'),
        countLabel: recentStyles.count,
        tabId: getStyleCollectionTabId('recent'),
        theme: getStyleCollectionTheme(recentStyles.collection),
        icon: getStyleCollectionIcon('clock', 14),
      },
    ];

    const collectionSections =
      styleCollectionsModule?.STYLE_COLLECTION_FAMILIES.map((family) => {
        // Only collections that installed packs contribute styles to.
        const collections = styleCollectionsModule.STYLE_COLLECTIONS.filter(
          (collection) =>
            collection.familyId === family.id &&
            collection.id !== 'my_styles' &&
            collection.id !== 'favorites' &&
            (getStyleLandingFolder(collection.id)?.presetCount ?? 0) > 0,
        );
        return {
          id: family.id,
          title: family.title,
          items: collections.map((collection) => ({
            id: `collection:${collection.id}`,
            label: collection.title,
            caption: family.title,
            countLabel: `${getStyleLandingFolder(collection.id)?.presetCount ?? 0}`,
            tabId: getStyleCollectionTabId(collection.id),
            theme: getStyleCollectionTheme(collection),
            icon: getStyleCollectionIcon(collection.icon, 14),
          })),
        } satisfies StyleRecipeNavigationSection;
      }).filter((section) => section.items.length > 0) ?? [];

    return [
      { id: 'browse', title: t('styleBrowser.landing.browse.title'), items: browseItems },
      { id: 'personal', title: t('styleBrowser.landing.personal'), items: personalItems },
      ...collectionSections,
      {
        id: 'source',
        title: t('styleBrowser.landing.source'),
        items: STYLE_RUNTIME_PACK_SUMMARIES.map((pack) => {
          const theme = getStylePackTheme(pack.id);
          return {
            id: `source:${pack.id}`,
            label: pack.name,
            caption: t('styleBrowser.landing.sourcePack'),
            countLabel: `${pack.presetCount}`,
            tabId: pack.id,
            theme,
            icon: getPackIcon(pack.id),
          } satisfies StyleRecipeNavigationItem;
        }),
      },
    ];
  }, [
    favorites.length,
    recentStyles.collection,
    recentStyles.count,
    globalStyleCategoryCount,
    globalStylePresetCount,
    projectStyles.collection,
    projectStyles.workspaceName,
    styleCollectionsModule,
    userStylePresets.length,
    workspaceStyleCount,
    language,
  ]);
  const styleTabNavigationItems = useMemo(
    () => [
      {
        id: STYLE_PACKS_TAB_ID,
        label: t('workspaces.info.collections'),
        description: t('styleBrowser.landing.catalogHome'),
        icon: getStyleCollectionIcon('layers', 14),
      },
      ...styleRecipeNavigationSections.flatMap((section) =>
        section.items.map((item) => ({
          id: item.tabId,
          label: item.label,
          icon: item.icon,
          description:
            section.id === 'source'
              ? t('styleBrowser.landing.sourcePack')
              : section.id === 'personal' || section.id === 'browse'
                ? item.caption
                : t('styleBrowser.landing.collectionIn', { title: section.title }),
        })),
      ),
    ],
    [styleRecipeNavigationSections, language],
  );
  const currentStyleTabIndex = Math.max(
    0,
    styleTabNavigationItems.findIndex((item) => item.id === currentStyleTabId),
  );
  const previousStyleTab = styleTabNavigationItems[currentStyleTabIndex - 1] ?? null;
  const nextStyleTab = styleTabNavigationItems[currentStyleTabIndex + 1] ?? null;

  const styleDetail = inspectedStyle ? (
    <StylePreviewDetail
      model={{
        inspectedStyle: inspectedStyle,
        getPresetVisualState: getPresetVisualState,
        selectedStyleIds: selectedStyleIds,
        selectedStyles: selectedStyles,
        copiedStyleId: copiedStyleId,
        handleApplyStyleRef: handleApplyStyleRef,
        handleCopyStylePrompt: handleCopyStylePrompt,
        handleUseStylePrompt: handleUseStylePrompt,
        workflowPromptOnly,
        setPromptNotice: setPromptNotice,
        userStyles: userStyles,
        getPackNameForId: getPackNameForId,
        setInspectedStyle: setInspectedStyle,
        inspectTriggerRef: inspectTriggerRef,
      }}
    />
  ) : (
    <EmptyState
      size="compact"
      className="h-full"
      title={t('styleExplorer.emptyTitle')}
      info={t('styleExplorer.emptyHint')}
    />
  );

  return {
    standaloneCatalog,
    workflowPromptOnly,
    onReturnToCreate,
    recentStyles,
    projectStyles,
    isProjectStylesDialogOpen,
    closeProjectStylesDialog: () => setIsProjectStylesDialogOpen(false),
    saveProjectStyles: (scope: WorkspaceStyleRef[]) =>
      setWorkspaceStyleScope(activeWorkspaceId, scope),
    catalogMounted,
    isGenerating,
    explorerOpen,
    catalogExpanded,
    inspectedStyle,
    styleDetail,
    fileInputRef,
    onFileSelect,
    referenceSlotsRemaining,
    catalogRootRef,
    closeStyleCatalog,
    searchQuery,
    isPackLandingOpen,
    applyStyleTab,
    writeStyleTabHash,
    updateFilters,
    openStyleCatalog,
    selectedStyles,
    displayOptionsRef,
    isDisplayOptionsOpen,
    displayOptionsId,
    setIsDisplayOptionsOpen,
    sortOrder,
    isGlobalStyleBrowseTab,
    activeStyleViewMode,
    gridColumns,
    fitColumns,
    setExplorerColumnPref,
    setGridColumnPref,
    currentPackId,
    showFavoritesOnly,
    toggleFavoritesOnly,
    manageStylesButtonRef,
    manageStylesMenuId,
    isManageStylesOpen,
    setIsManageStylesOpen,
    handleCreateUserStyle,
    handleSaveSelectedStyleBlend,
    canSaveStyleBlend,
    canEditActiveUserStyle,
    handleEditActiveUserStyle,
    handleCloneActiveStyle,
    canCloneActiveStyle,
    navigateToStyleTab,
    getStyleTabHash,
    favorites,
    userStylePresets,
    isStyleNavigationPanelOpen,
    prefetchStyleTab,
    toggleStylePanel,
    userStyleError,
    refreshUserStyles,
    previousStyleTab,
    currentStyleTabId,
    styleTabNavigationItems,
    nextStyleTab,
    styleRuntimePackLoadRequest,
    onlyArchivedFavoritesSelected,
    unsearchedFavoritesRoute,
    archivedFavoritePresets,
    styleScrollRootRef,
    styleScrollWidth,
    renderPresetCard,
    userSearchIndex,
    loadedStylePacksById,
    userStylePack,
    loadStyleRuntimePacks,
    setStyleScrollWidth,
    styleRecipeNavigationSections,
    styleCategories,
    activeCategory: effectiveCategory,
    chooseStyleCategory,
    setTcgCatalogView,
    tcgCatalogView,
    images,
    generateTcgRecipeArt,
    processedData,
    visibleStyleGroupEntries,
    getPackNameForId,
    getPackIdForPreset,
    styleCategoryEagerBudget,
    activeTheme,
    filteredStylePresets,
    styleRuntimeError,
    retryStylePacks,
    styleCollectionsLoadError,
    retryStyleCollections,
    isLoadingUserStyles,
    normalizedStyleSearchQuery,
    isLoadingStylePacks,
    isCatalogSearchOpen,
    handleCloseCatalogSearch,
    handleSelectCatalogPreset,
    handleChooseCompactStyle,
    selectedStyleIds,
    toggleFavorite,
    handleCatalogPrompt,
    promptNotice,
    previousPrompt,
    updateConfig,
    setPreviousPrompt,
    setPromptNotice,
    removeSelectedStyle,
    updateSelectedStyleStrength,
    toggleSelectedStyleEnabled,
    moveSelectedStyle,
    replaceSelectedStyles,
    advancedOpen,
    setAdvancedOpen,
    advancedPanelRef,
    selectedStyleLayers,
    toggleSelectedStyleField,
    updateSelectedStyleFieldWeight,
    setSelectedStyleAvoidRulesMode,
    intentionalStylesV1,
    referenceImages,
    intentionalMode,
    setIntentionalMode,
    compileIssues,
    styleTargets,
    setStyleTarget,
    handleGenerateSelectedStyles,
    activeSelectedStyleCount,
    grokGenerateBlock,
    userStyleEditorSession,
    userStyles,
    getPresetVisualState,
    copiedStyleId,
    handleApplyStyleRef,
    handleCopyStylePrompt,
    handleUseStylePrompt,
    setInspectedStyle,
    inspectTriggerRef,
  };
}

export type StylesBrowserViewModel = ReturnType<typeof useStylesBrowserController>;

function StylesBrowserView({
  model,
}: {
  model: StylesBrowserViewModel & { catalogOnly: boolean };
}) {
  const { t } = useT();
  const {
    catalogOnly,
    standaloneCatalog,
    catalogMounted,
    isGenerating,
    explorerOpen,
    catalogExpanded,
    inspectedStyle,
    styleDetail,
    fileInputRef,
    onFileSelect,
    referenceSlotsRemaining,
    selectedStyleLayers,
    userStyleEditorSession,
    userStyles,
    projectStyles,
    isProjectStylesDialogOpen,
    closeProjectStylesDialog,
    saveProjectStyles,
  } = model;

  const catalogPanel =
    catalogMounted || explorerOpen ? (
      <div className="styles-catalog-mount" hidden={!explorerOpen} inert={!explorerOpen}>
        <React.Suspense fallback={<LazySurfaceFallback label={t('styleBrowser.loading.styles')} />}>
          <StyleCatalogPanel model={model} />
        </React.Suspense>
      </div>
    ) : null;

  return (
    <>
      {isProjectStylesDialogOpen ? (
        <WorkspaceStyleScopeDialog
          workspaceName={projectStyles.workspaceName}
          scope={projectStyles.scope}
          packs={STYLE_RUNTIME_PACK_SUMMARIES}
          suggestedPackIds={projectStyles.suggestedPackIds}
          onSave={saveProjectStyles}
          onClose={closeProjectStylesDialog}
        />
      ) : null}
      {!catalogOnly && (
        <RecipeLayout isGenerating={isGenerating} className="styles-workbench flex size-full">
          {explorerOpen && !catalogExpanded && inspectedStyle ? styleDetail : <RecipeResults />}
        </RecipeLayout>
      )}
      <FileUploadInput
        ref={fileInputRef}
        aria-label={t('styleBrowser.uploadReferences')}
        onChange={(e) => {
          if (e.target.files) {
            onFileSelect(Array.from(e.target.files).slice(0, referenceSlotsRemaining));
            e.target.value = '';
          }
        }}
        className="hidden"
        accept="image/*"
        multiple
      />
      {standaloneCatalog ? (
        catalogPanel
      ) : (
        <RecipeSidePanel>
          <AnimatePresence>{catalogPanel}</AnimatePresence>
        </RecipeSidePanel>
      )}

      {!catalogOnly && <StyleCompositionControls model={model} />}
      <StyleDraftReturnBar editorOpen={Boolean(userStyleEditorSession)} />
      <RecipeOverlay>
        <AnimatePresence>
          {userStyleEditorSession && (
            <React.Suspense
              fallback={
                <LazySurfaceFallback
                  label={t('styleBrowser.loading.editor')}
                  className="absolute inset-0 z-50 grid place-items-center bg-[color:var(--wb-panel)]/86 text-[color:var(--wb-muted)] backdrop-blur-xl"
                />
              }
            >
              <UserStyleEditorSurface
                sessionId={userStyleEditorSession.id}
                mode={userStyleEditorSession.mode}
                initialDraft={userStyleEditorSession.draft}
                initialSource={userStyleEditorSession.source}
                initialAssets={userStyleEditorSession.assets}
                pendingFields={userStyleEditorSession.pendingFields}
                suggestedFields={userStyleEditorSession.suggestedFields}
                requestFields={userStyleEditorSession.requestFields}
                editingStyleId={userStyleEditorSession.editingStyleId}
                selectedStyleLayers={selectedStyleLayers}
                onClose={userStyles.close}
                onSaved={(style) => userStyles.reconcile(userStyleEditorSession.id, style, false)}
                onArchived={(style) => userStyles.reconcile(userStyleEditorSession.id, style, true)}
              />
            </React.Suspense>
          )}
        </AnimatePresence>
      </RecipeOverlay>
    </>
  );
}

/** Return to the source after reviewing a draft. */
function StyleDraftReturnBar({ editorOpen }: { editorOpen: boolean }) {
  const { t } = useT();
  const target = React.useSyncExternalStore(
    subscribeStyleDraftReturn,
    getStyleDraftReturn,
    getStyleDraftReturn,
  );
  if (!target || editorOpen) return null;
  return (
    <div
      role="status"
      className="studio-dialog fixed bottom-6 left-1/2 z-40 flex w-max max-w-[calc(100%-2rem)] -translate-x-1/2 flex-wrap items-center justify-center gap-3 px-4 py-3 text-sm"
    >
      <span>{t(target.saved ? 'styleDraft.savedBar' : 'styleDraft.closedBar')}</span>
      <Button
        variant="default"
        type="button"
        onClick={() => {
          clearStyleDraftReturn();
          target.run();
        }}
        className="h-auto max-w-full whitespace-normal break-words py-2"
      >
        {target.label}
      </Button>
      <Button
        variant="secondary"
        type="button"
        aria-label={t('styleDraft.dismissBar')}
        onClick={clearStyleDraftReturn}
        className=""
      >
        ✕
      </Button>
    </div>
  );
}

export const StylesBrowser: React.FC<StylesBrowserProps> = (props) => {
  const view = useStylesBrowserController(props);
  return (
    <StylesBrowserView
      model={{ ...view, catalogOnly: Boolean(props.catalogOnly || props.standaloneCatalog) }}
    />
  );
};

function StyleCompositionControls({
  model,
}: {
  model: Pick<
    StylesBrowserViewModel,
    | 'promptNotice'
    | 'previousPrompt'
    | 'updateConfig'
    | 'setPreviousPrompt'
    | 'setPromptNotice'
    | 'explorerOpen'
    | 'openStyleCatalog'
    | 'closeStyleCatalog'
    | 'selectedStyles'
    | 'removeSelectedStyle'
    | 'updateSelectedStyleStrength'
    | 'toggleSelectedStyleEnabled'
    | 'moveSelectedStyle'
    | 'replaceSelectedStyles'
    | 'advancedOpen'
    | 'setAdvancedOpen'
    | 'advancedPanelRef'
    | 'selectedStyleLayers'
    | 'toggleSelectedStyleField'
    | 'updateSelectedStyleFieldWeight'
    | 'setSelectedStyleAvoidRulesMode'
    | 'intentionalStylesV1'
    | 'referenceImages'
    | 'intentionalMode'
    | 'setIntentionalMode'
    | 'compileIssues'
    | 'styleTargets'
    | 'setStyleTarget'
    | 'handleGenerateSelectedStyles'
    | 'activeSelectedStyleCount'
    | 'grokGenerateBlock'
    | 'isGenerating'
  >;
}) {
  const { t } = useT();
  const {
    promptNotice,
    previousPrompt,
    updateConfig,
    setPreviousPrompt,
    setPromptNotice,
    explorerOpen,
    openStyleCatalog,
    closeStyleCatalog,
    selectedStyles,
    removeSelectedStyle,
    updateSelectedStyleStrength,
    toggleSelectedStyleEnabled,
    moveSelectedStyle,
    replaceSelectedStyles,
    advancedOpen,
    setAdvancedOpen,
    advancedPanelRef,
    selectedStyleLayers,
    toggleSelectedStyleField,
    updateSelectedStyleFieldWeight,
    setSelectedStyleAvoidRulesMode,
    intentionalStylesV1,
    referenceImages,
    compileIssues,
    handleGenerateSelectedStyles,
    activeSelectedStyleCount,
    grokGenerateBlock,
    isGenerating,
  } = model;

  return (
    <RecipeControls compact>
      {promptNotice && (
        <div className="style-prompt-notice" role="status">
          {promptNotice}
          {previousPrompt !== null && (
            <Button
              variant="ghost"
              type="button"
              onClick={() => {
                updateConfig('prompt', previousPrompt);
                setPreviousPrompt(null);
                setPromptNotice(t('styleBrowser.notice.previousRestored'));
              }}
            >
              {t('library.batch.undo')}
            </Button>
          )}
        </div>
      )}
      <React.Suspense fallback={<LazySurfaceFallback label={t('styleBrowser.loading.styles')} />}>
        <CompactStyleSelector
          catalogOpen={explorerOpen}
          selectedStyles={selectedStyles}
          maxSlots={MAX_SELECTED_STYLE_SLOTS}
          onRemove={removeSelectedStyle}
          onSetStrength={updateSelectedStyleStrength}
          onToggleEnabled={toggleSelectedStyleEnabled}
          onMove={moveSelectedStyle}
          onBrowseCatalog={() => openStyleCatalog(false)}
          onCloseCatalog={closeStyleCatalog}
          onApplyMix={replaceSelectedStyles}
        />
      </React.Suspense>
      {selectedStyles.length > 0 ? (
        <Button
          variant="ghost"
          type="button"
          data-style-advanced-toggle
          aria-expanded={advancedOpen}
          aria-controls="style-advanced-panel"
          onClick={() => {
            // Opening Advanced needs the catalog; closing it must not reopen a closed one.
            if (!advancedOpen) openStyleCatalog();
            setAdvancedOpen((open) => !open);
          }}
          className="cs-advanced-toggle"
        >
          <span>{t('styleBrowser.advanced.title')}</span>
          <SlidersHorizontal width={13} height={13} />
        </Button>
      ) : null}
      {advancedOpen && selectedStyles.length > 0 ? (
        <RecipeSidePanel>
          <div
            ref={advancedPanelRef}
            id="style-advanced-panel"
            className="studio-surface style-advanced-rail"
            role="region"
            aria-label={t('styleBrowser.advanced.title')}
          >
            <div className="create-side-panel-head">
              <strong>{t('styleBrowser.advanced.title')}</strong>
              <span className="create-side-panel-count">
                {selectedStyles.length} {t('styleBrowser.advanced.active')}
              </span>
              <Button
                variant="ghost"
                size="icon"
                type="button"
                aria-label={t('styleBrowser.advanced.close')}
                data-icon-action=""
                onClick={() => {
                  setAdvancedOpen(false);
                  document.querySelector<HTMLElement>('[data-style-advanced-toggle]')?.focus();
                }}
              >
                <X width={14} height={14} />
              </Button>
            </div>
            <div className="create-side-panel-body custom-scrollbar">
              <React.Suspense
                fallback={<LazySurfaceFallback label={t('styleBrowser.loading.advanced')} />}
              >
                <StyleAdvancedControlsPanel
                  selectedStyles={selectedStyles}
                  selectedStyleLayers={selectedStyleLayers}
                  onToggleStyleEnabled={toggleSelectedStyleEnabled}
                  onToggleField={toggleSelectedStyleField}
                  onUpdateFieldWeight={updateSelectedStyleFieldWeight}
                  onSetAvoidRulesMode={setSelectedStyleAvoidRulesMode}
                />
              </React.Suspense>
            </div>
          </div>
        </RecipeSidePanel>
      ) : null}
      {selectedStyles.length > 0 && (intentionalStylesV1 || referenceImages.length > 0) ? (
        <div className="mt-3 space-y-2">
          <StyleApplicationMode model={model} />
          {intentionalStylesV1 ? <StyleTargetFields model={model} /> : null}
          {intentionalStylesV1 && compileIssues.length > 0 ? (
            <ul className="space-y-1 text-xs text-[color:var(--wb-warning)]">
              {compileIssues.map((issue) => (
                <li key={`${issue.code}:${issue.message}`}>{issue.message}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
      <Button
        variant="ghost"
        type="button"
        onClick={handleGenerateSelectedStyles}
        disabled={activeSelectedStyleCount === 0 || Boolean(grokGenerateBlock)}
        data-tooltip={grokGenerateBlock?.message}
        hidden
        data-style-generate-button
        data-generate-active={isGenerating ? 'true' : 'false'}
        className="mt-3 flex h-(--control-height) items-center justify-center gap-2 px-4"
      >
        <Play width={16} height={16} />
        {isGenerating ? t('styleBrowser.queue') : t('create.live.generate')}
      </Button>
    </RecipeControls>
  );
}

function StylePreviewDetail({
  model,
}: {
  model: Pick<
    StylesBrowserViewModel,
    | 'inspectedStyle'
    | 'getPresetVisualState'
    | 'selectedStyleIds'
    | 'selectedStyles'
    | 'copiedStyleId'
    | 'handleApplyStyleRef'
    | 'handleCopyStylePrompt'
    | 'handleUseStylePrompt'
    | 'workflowPromptOnly'
    | 'setPromptNotice'
    | 'userStyles'
    | 'getPackNameForId'
    | 'setInspectedStyle'
    | 'inspectTriggerRef'
  >;
}): React.ReactElement | null {
  const { t } = useT();
  const {
    inspectedStyle,
    getPresetVisualState,
    selectedStyleIds,
    selectedStyles,
    copiedStyleId,
    handleApplyStyleRef,
    handleCopyStylePrompt,
    handleUseStylePrompt,
    workflowPromptOnly,
    setPromptNotice,
    userStyles,
    getPackNameForId,
    setInspectedStyle,
    inspectTriggerRef,
  } = model;

  if (!inspectedStyle) return null;
  return (
    <React.Suspense fallback={<LazySurfaceFallback label={t('styleBrowser.loading.details')} />}>
      <StyleDetailPreview
        packId={inspectedStyle.packId}
        preset={inspectedStyle.preset}
        visualState={getPresetVisualState(inspectedStyle.preset)}
        selected={!workflowPromptOnly && selectedStyleIds.has(inspectedStyle.preset.id)}
        workflowPromptOnly={workflowPromptOnly}
        selectionDisabled={
          !workflowPromptOnly &&
          selectedStyles.length >= MAX_SELECTED_STYLE_SLOTS &&
          !selectedStyleIds.has(inspectedStyle.preset.id)
        }
        copied={copiedStyleId === inspectedStyle.preset.id}
        onApply={() => handleApplyStyleRef.current(inspectedStyle.preset, inspectedStyle.packId)}
        onCopy={(event) => handleCopyStylePrompt(event, inspectedStyle.preset)}
        onUsePrompt={() =>
          void handleUseStylePrompt(inspectedStyle.preset).catch(() =>
            setPromptNotice(t('styleBrowser.notice.promptLoadFailed')),
          )
        }
        onEdit={
          inspectedStyle.packId === USER_STYLE_PACK_ID
            ? () => void userStyles.open({ kind: 'edit', styleId: inspectedStyle.preset.id })
            : undefined
        }
        onClone={() =>
          void userStyles.open({
            kind: 'clone',
            preset: inspectedStyle.preset,
            packId: inspectedStyle.packId,
            packName: getPackNameForId(inspectedStyle.packId),
          })
        }
        onClose={() => {
          setInspectedStyle(null);
          requestAnimationFrame(
            () => inspectTriggerRef.current?.isConnected && inspectTriggerRef.current.focus(),
          );
        }}
      />
    </React.Suspense>
  );
}

const STYLE_TARGET_FIELDS = [
  {
    key: 'materialTarget',
    labelKey: 'styleBrowser.target.material',
    placeholderKey: 'styleBrowser.target.materialPlaceholder',
  },
  {
    key: 'accent',
    labelKey: 'styleBrowser.target.accent',
    placeholderKey: 'styleBrowser.target.accentPlaceholder',
  },
] as const;

/** Material and accent styles apply to what the user names here. */
function StyleTargetFields({
  model,
}: {
  model: React.ComponentProps<typeof StyleCompositionControls>['model'];
}) {
  const { t } = useT();
  const { selectedStyles, styleTargets, setStyleTarget } = model;
  const fields = STYLE_TARGET_FIELDS.filter(({ key }) =>
    selectedStyles.some(
      (slot) => (slot.enabled ?? true) && slot.preset.intentional?.policy.requires === key,
    ),
  );
  return fields.map(({ key, labelKey, placeholderKey }) => (
    <label key={key} className="block space-y-1 text-xs font-semibold">
      <span>{t(labelKey)}</span>
      <Input
        type="text"
        value={styleTargets[key] ?? ''}
        placeholder={t(placeholderKey)}
        maxLength={1000}
        onChange={(event) => setStyleTarget(key, event.target.value)}
        className=" w-full text-xs font-normal"
      />
    </label>
  ));
}

const STYLE_MODE_LABELS = {
  generate: 'styleBrowser.modeNewImage',
  preserve: 'settings.general.referencePreserve',
  reinterpret: 'settings.general.referenceReinterpret',
} as const;

function StyleApplicationMode({
  model,
}: {
  model: React.ComponentProps<typeof StyleCompositionControls>['model'];
}) {
  const { t } = useT();
  const { intentionalStylesV1, intentionalMode, setIntentionalMode } = model;
  return (
    <div className="style-reference-mode">
      <span data-tooltip={t('settings.general.referenceModeHint')}>
        {t('styleBrowser.applicationMode')}
      </span>
      <div
        role="radiogroup"
        aria-label={t('styleBrowser.applicationMode')}
        className="settings-segmented"
      >
        {(intentionalStylesV1
          ? (['generate', 'preserve', 'reinterpret'] as const)
          : (['preserve', 'reinterpret'] as const)
        ).map((mode) => (
          <Button
            variant="ghost"
            key={mode}
            type="button"
            role="radio"
            aria-checked={intentionalMode === mode}
            onClick={() => setIntentionalMode(mode)}
            className="studio-segment"
          >
            {t(STYLE_MODE_LABELS[mode])}
          </Button>
        ))}
      </div>
    </div>
  );
}
