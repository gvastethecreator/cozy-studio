import { Popover, PopoverContent } from '@/components/ui/popover';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Slider } from '@/components/ui/Slider';
import {
  Check,
  NavArrowDown as ChevronDown,
  NavArrowLeft as ChevronLeft,
  NavArrowRight as ChevronRight,
  NavArrowUp as ChevronUp,
  Eye,
  Folder,
  Heart,
  ViewGrid as LayoutGrid,
  Pause,
  Play,
  Plus,
  Search,
  Xmark as X,
} from 'iconoir-react';
import React, {
  useCallback,
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';

import { styleCategoryImageKey } from '../../lib/recipeAssetKeys';
import { workbenchAmbientPortalProps } from '../../lib/workbenchAmbient';
import {
  getStyleCategoryImage,
  getStyleThumbnail,
  loadStyleThumbnailPack,
  subscribeStyleThumbnailCatalog,
} from '../../lib/styleThumbnailCatalog';
import { getStyleRuntimePresetDisplayName } from './stylesData';
import { StyleCategoryGlyph } from './StyleCategoryGlyph';
import { resolveStyleCategoryIdentity } from './styleCategoryIdentity';
import {
  compactStyleMenuTitle,
  compactStyleParentRoute,
  filterCompactStyleCatalog,
  formatCompactStyleStrength,
  groupCompactStylePresetsByCategory,
  listCompactStylePacks,
  mergeCompactStyleSearchIndexes,
  planCompactStyleCatalogPackIds,
  type CompactStyleRoute,
} from './compactStyleCatalog';
import {
  loadStylePresetCatalogSearchIndex,
  STYLE_PRESET_CATALOG_SEARCH_PACK_SUMMARIES,
} from './stylePresetCatalogSearchData';
import type {
  StylePresetCatalogSearchIndex,
  StylePresetCatalogSearchPackSummary,
  StylePresetCatalogSearchResult,
} from './stylePresetManifests';
import { DEFAULT_SELECTED_STYLE_STRENGTH, type SelectedStyleSlot } from './styleLayerComposer';
import { StyleBrowseSwitch } from './StyleBrowseSwitch';
import { NoStylePacksNotice } from './NoStylePacksNotice';
import { getPackIcon } from './stylePackIcons';
import { useT } from '../../lib/i18n';
import {
  workspaceStyleRefKey,
  type WorkspaceStyleRef,
} from '../../packages/shared/src/workspaceContracts';

const EMPTY_PROJECT_SCOPE: readonly WorkspaceStyleRef[] = [];

export interface CompactStyleSelectorProps {
  selectedStyles: SelectedStyleSlot[];
  maxSlots: number;
  favorites: string[];
  extraIndex?: StylePresetCatalogSearchIndex | null;
  packSummaries?: readonly StylePresetCatalogSearchPackSummary[];
  loadIndex?: (packIds: readonly string[]) => Promise<StylePresetCatalogSearchIndex>;
  loadPreview?: (presetId: string, packId: string) => Promise<string | null>;
  onToggleFavorite: (presetId: string) => void;
  onCopyPrompt?: (result: StylePresetCatalogSearchResult) => void;
  onUsePrompt?: (result: StylePresetCatalogSearchResult) => void;
  onChooseStyle: (result: StylePresetCatalogSearchResult) => void | Promise<void>;
  onRemove: (presetId: string) => void;
  onSetStrength: (presetId: string, strength: number) => void;
  onToggleEnabled: (presetId: string) => void;
  onMove: (presetId: string, direction: -1 | 1) => void;
  onBrowseCatalog: () => void;
  onExploreStyles: () => void;
  catalogOpen?: boolean;
  catalogExpanded?: boolean;
  /** Styles linked to the active workspace; the menu opens on them when there are some. */
  projectScope?: readonly WorkspaceStyleRef[];
  /** A project pack that looks like this workspace's project, offered when nothing is linked. */
  projectSuggestion?: { packName: string } | null;
  onEditProjectStyles?: () => void;
}

type CatalogLoadState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ready'; index: StylePresetCatalogSearchIndex }
  | { status: 'error' };

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

async function defaultLoadPreview(presetId: string, packId: string) {
  if (/^pack_\d+$/.test(packId)) await loadStyleThumbnailPack(packId);
  return getStyleThumbnail(presetId) ?? null;
}

function useCompactStyleSelectorController({
  selectedStyles,
  maxSlots,
  favorites,
  extraIndex = null,
  packSummaries = STYLE_PRESET_CATALOG_SEARCH_PACK_SUMMARIES,
  loadIndex = loadStylePresetCatalogSearchIndex,
  loadPreview = defaultLoadPreview,
  onToggleFavorite,
  onChooseStyle,
  onCopyPrompt,
  onUsePrompt,
  onRemove,
  onSetStrength,
  onToggleEnabled,
  onMove,
  onBrowseCatalog,
  onExploreStyles,
  catalogOpen = false,
  catalogExpanded = false,
  projectScope = EMPTY_PROJECT_SCOPE,
  projectSuggestion = null,
  onEditProjectStyles,
}: CompactStyleSelectorProps) {
  const { t } = useT();
  const hasProjectScope = projectScope.length > 0;
  const projectScopeKey = projectScope.map(workspaceStyleRefKey).join('|');
  const instanceId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const weightRef = useRef<HTMLDivElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const previewAnchorRef = useRef<HTMLElement | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuHasOpened, setMenuHasOpened] = useState(false);
  const [weightId, setWeightId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [route, setRoute] = useState<CompactStyleRoute>(() =>
    hasProjectScope ? { view: 'project' } : { view: 'packs' },
  );
  // A workspace switch, or a new link, starts the menu on the project's styles again.
  useEffect(() => {
    setRoute(projectScopeKey ? { view: 'project' } : { view: 'packs' });
  }, [projectScopeKey]);
  const [catalog, setCatalog] = useState<CatalogLoadState>({ status: 'idle' });
  const [preview, setPreview] = useState<{
    result: StylePresetCatalogSearchResult | null;
    pinned: boolean;
    src: string | null;
    status: 'idle' | 'loading' | 'ready' | 'empty';
  }>({ result: null, pinned: false, src: null, status: 'idle' });
  const [thumbRevision, setThumbRevision] = useState(0);
  const hideTimerRef = useRef(0);
  const showTimerRef = useRef(0);
  const keyboardRef = useRef(false);
  const popoverId = `${instanceId}-popup`;
  const weightIdAttr = `${instanceId}-weight`;
  const previewId = `${instanceId}-preview`;
  const selectedCount = selectedStyles.length;
  const packs = useMemo(
    () => listCompactStylePacks(packSummaries, extraIndex),
    [extraIndex, packSummaries],
  );
  const mergedIndex = useMemo(() => {
    const loaded = catalog.status === 'ready' ? catalog.index : null;
    return mergeCompactStyleSearchIndexes(loaded, extraIndex);
  }, [catalog, extraIndex]);
  const results = useMemo(
    () =>
      filterCompactStyleCatalog({
        index: mergedIndex,
        route,
        query,
        favorites,
        projectScope,
      }),
    [favorites, mergedIndex, projectScope, query, route],
  );
  const categoryGroups = useMemo(
    () =>
      !query.trim() && (route.view === 'categories' || route.view === 'project')
        ? groupCompactStylePresetsByCategory(results)
        : [],
    [query, results, route.view],
  );
  const selectedIds = useMemo(
    () => new Set(selectedStyles.map((slot) => slot.preset.id)),
    [selectedStyles],
  );
  const packIdsKey = planCompactStyleCatalogPackIds({
    route,
    query,
    packSummaries: packs,
    projectScope,
  }).join('|');
  const title = compactStyleMenuTitle({
    route,
    query,
    resultCount: results.length,
    packs,
    projectTitle: t('projectStyles.title'),
  });
  const showBack = Boolean(query.trim()) || route.view !== 'packs';
  const browseLabel = query.trim() ? '' : route.view === 'all' ? 'Browse packs' : 'All styles';
  const portalProps = workbenchAmbientPortalProps();

  useEffect(() => {
    if (!menuOpen) return;
    const packIds = packIdsKey ? packIdsKey.split('|') : [];
    if (packIds.length === 0) {
      setCatalog({ status: 'ready', index: { packs: [], presets: [], totalPresetCount: 0 } });
      return;
    }
    let cancelled = false;
    setCatalog({ status: 'loading' });
    for (const packId of packIds) {
      if (/^pack_\d+$/.test(packId)) void loadStyleThumbnailPack(packId);
    }
    void loadIndex(packIds).then(
      (index) => {
        if (!cancelled) setCatalog({ status: 'ready', index });
      },
      () => {
        if (!cancelled) setCatalog({ status: 'error' });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [loadIndex, menuOpen, packIdsKey]);

  useEffect(() => subscribeStyleThumbnailCatalog(() => setThumbRevision((value) => value + 1)), []);

  const closePreview = useCallback((restore = false) => {
    window.clearTimeout(showTimerRef.current);
    window.clearTimeout(hideTimerRef.current);
    const anchor = previewAnchorRef.current;
    anchor?.removeAttribute('aria-describedby');
    setPreview((current) => ({
      result: null,
      pinned: false,
      src: current.src,
      status: current.src ? 'ready' : 'idle',
    }));
    if (restore) anchor?.focus({ preventScroll: true });
  }, []);

  const closeMenu = useCallback(
    (restoreFocus = true) => {
      setMenuOpen(false);
      closePreview();
      if (restoreFocus) {
        rootRef.current?.querySelector<HTMLElement>('[data-add]:not([hidden])')?.focus({
          preventScroll: true,
        });
      }
    },
    [closePreview],
  );

  const closeWeight = useCallback(
    (restoreFocus = true) => {
      const id = weightId;
      setWeightId(null);
      if (restoreFocus && id) {
        rootRef.current
          ?.querySelector<HTMLElement>(`[data-strength="${CSS.escape(id)}"]`)
          ?.focus({ preventScroll: true });
      }
    },
    [weightId],
  );

  const openMenu = useCallback(() => {
    closeWeight(false);
    closePreview();
    setMenuHasOpened(true);
    setMenuOpen(true);
  }, [closePreview, closeWeight]);

  const positionPopover = useCallback(() => {
    const pop = popRef.current;
    const root = rootRef.current;
    if (!pop || !root || !menuOpen) return;
    const tray = root.closest<HTMLElement>('.create-tools') ?? root;
    const rootRect = root.getBoundingClientRect();
    pop.style.width = `${Math.min(Math.max(rootRect.width, 400), document.documentElement.clientWidth - 16)}px`;
    pop.style.height = `${Math.min(Math.max(tray.getBoundingClientRect().height, 560), window.innerHeight - 16)}px`;
  }, [menuOpen]);
  useLayoutEffect(() => {
    positionPopover();
  }, [positionPopover, results.length, route, query, catalog]);

  const positionOverlays = useEffectEvent(() => {
    positionPopover();
  });

  useEffect(() => {
    const update = () => positionOverlays();
    window.addEventListener('resize', update);
    document.addEventListener('scroll', update, true);
    return () => {
      window.removeEventListener('resize', update);
      document.removeEventListener('scroll', update, true);
    };
  }, []);

  const showPreview = useCallback(
    async (result: StylePresetCatalogSearchResult, anchor: HTMLElement, pinned: boolean) => {
      window.clearTimeout(hideTimerRef.current);
      window.clearTimeout(showTimerRef.current);
      previewAnchorRef.current?.removeAttribute('aria-describedby');
      previewAnchorRef.current = anchor;
      anchor.setAttribute('aria-describedby', previewId);
      setPreview((current) => ({
        result,
        pinned,
        src: result.defaultImage || current.src,
        status: current.result?.id === result.id && current.src ? current.status : 'loading',
      }));
      const src = result.defaultImage || (await loadPreview(result.id, result.packId));
      setPreview((current) =>
        current.result?.id === result.id
          ? {
              ...current,
              src: src || null,
              status: src ? 'ready' : 'empty',
            }
          : current,
      );
    },
    [loadPreview, previewId],
  );

  const queuePreview = useCallback(
    (result: StylePresetCatalogSearchResult, anchor: HTMLElement, delay = 220) => {
      window.clearTimeout(hideTimerRef.current);
      window.clearTimeout(showTimerRef.current);
      if (preview.result?.id === result.id) {
        previewAnchorRef.current?.removeAttribute('aria-describedby');
        previewAnchorRef.current = anchor;
        anchor.setAttribute('aria-describedby', previewId);
        setPreview((current) => ({ ...current }));
        return;
      }
      if (preview.result) {
        void showPreview(result, anchor, false);
        return;
      }
      showTimerRef.current = window.setTimeout(() => {
        if (anchor.isConnected) void showPreview(result, anchor, false);
      }, delay);
    },
    [preview.result, previewId, showPreview],
  );

  const deferHidePreview = useCallback(() => {
    if (preview.pinned) return;
    window.clearTimeout(hideTimerRef.current);
    hideTimerRef.current = window.setTimeout(() => {
      if (previewRef.current?.matches(':hover')) return;
      closePreview();
    }, 260);
  }, [closePreview, preview.pinned]);

  const handleDocumentPointer = useEffectEvent((event: PointerEvent) => {
    keyboardRef.current = false;
    const target = event.target as Node | null;
    if (!target) return;
    if (
      [rootRef.current, popRef.current, weightRef.current, previewRef.current].some((node) =>
        node?.contains(target),
      )
    ) {
      return;
    }
    closeMenu(false);
    closeWeight(false);
    closePreview();
  });
  const handleDocumentKey = useEffectEvent((event: KeyboardEvent) => {
    keyboardRef.current = true;
    if (
      event.altKey &&
      event.key.toLowerCase() === 's' &&
      rootRef.current?.getClientRects().length
    ) {
      if (document.querySelector('[data-style-browser-root]')) return;
      event.preventDefault();
      openMenu();
      return;
    }
    if (event.key !== 'Escape') return;
    if (preview.pinned && preview.result) {
      event.preventDefault();
      event.stopPropagation();
      closePreview(true);
      return;
    }
    if (weightId) {
      event.preventDefault();
      event.stopPropagation();
      closeWeight();
      return;
    }
    if (menuOpen) {
      event.preventDefault();
      event.stopPropagation();
      closeMenu();
      return;
    }
    if (preview.result) {
      event.preventDefault();
      event.stopPropagation();
      closePreview();
    }
  });

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => handleDocumentPointer(event);
    const onKeyDown = (event: KeyboardEvent) => handleDocumentKey(event);
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, []);

  useEffect(() => {
    if (menuOpen) searchRef.current?.focus({ preventScroll: true });
  }, [menuOpen]);

  const navigate = (next: CompactStyleRoute) => {
    closePreview();
    setRoute(next);
    setQuery('');
    if (listRef.current) listRef.current.scrollTop = 0;
  };

  const goBack = () => {
    if (query.trim()) {
      setQuery('');
      searchRef.current?.focus();
      return;
    }
    navigate(compactStyleParentRoute(route));
  };

  const selectedSlot = (id: string) => selectedStyles.find((slot) => slot.preset.id === id);

  const renderStyleChoice = (result: StylePresetCatalogSearchResult) => {
    const chosen = selectedIds.has(result.id);
    const full = selectedCount >= maxSlots && !chosen;
    const fav = favorites.includes(result.id);
    return (
      <div key={result.id} className="cs-option-wrap group">
        <Button
          variant="ghost"
          type="button"
          data-preview={result.id}
          aria-pressed={chosen}
          aria-disabled={full ? 'true' : undefined}
          aria-label={`${chosen ? 'Remove' : 'Add'} ${result.name}${full ? '; all slots are used' : ''}`}
          onClick={() => {
            if (full) return;
            void onChooseStyle(result);
          }}
          onPointerEnter={(event) => {
            if (event.pointerType === 'touch' || weightId) return;
            queuePreview(result, event.currentTarget);
          }}
          onPointerLeave={() => deferHidePreview()}
          onFocus={(event) => {
            if (keyboardRef.current) queuePreview(result, event.currentTarget, 0);
          }}
          onBlur={deferHidePreview}
          className="cs-choice cs-style-choice"
        >
          <span className="cs-check">{chosen ? <Check width={14} height={14} /> : null}</span>
          <span className="cs-option-text">
            {result.name}
            {query.trim() ? <span className="cs-option-sub">{result.categoryName}</span> : null}
          </span>
        </Button>
        <Button
          variant="ghost"
          type="button"
          aria-label={`Preview ${result.name}`}
          onClick={() => {
            const choice = listRef.current?.querySelector<HTMLElement>(
              `[data-preview="${CSS.escape(result.id)}"]`,
            );
            if (choice) void showPreview(result, choice, true);
          }}
          className="cs-peek"
        >
          <Eye width={13} height={13} />
        </Button>
        <Button
          variant="ghost"
          type="button"
          aria-label={`${fav ? 'Unfavorite' : 'Favorite'} ${result.name}`}
          aria-pressed={fav}
          onClick={() => onToggleFavorite(result.id)}
          className="cs-favorite-option"
        >
          <Heart width={13} height={13} fill={fav ? 'currentColor' : 'none'} />
        </Button>
        {onCopyPrompt && (
          <Button
            variant="ghost"
            type="button"
            aria-label={`Copy prompt for ${result.name}`}
            onClick={() => onCopyPrompt(result)}
            className="cs-prompt-action"
          >
            Copy
          </Button>
        )}
        {onUsePrompt && (
          <Button
            variant="ghost"
            type="button"
            aria-label={`Use ${result.name} as prompt`}
            onClick={() => onUsePrompt(result)}
            className="cs-prompt-action"
          >
            Prompt
          </Button>
        )}
      </div>
    );
  };

  const menu = menuHasOpened
    ? createPortal(
        <CompactCatalogMenu
          model={{
            portalProps: portalProps,
            rootRef: rootRef,
            popRef: popRef,
            popoverId: popoverId,
            menuOpen: menuOpen,
            keyboardRef: keyboardRef,
            listRef: listRef,
            query: query,
            route: route,
            goBack: goBack,
            searchRef: searchRef,
            setQuery: setQuery,
            closePreview: closePreview,
            showBack: showBack,
            title: title,
            browseLabel: browseLabel,
            navigate: navigate,
            catalog: catalog,
            packs: packs,
            categoryGroups: categoryGroups,
            thumbRevision: thumbRevision,
            renderStyleChoice: renderStyleChoice,
            results: results,
            hasProjectScope: hasProjectScope,
            projectSuggestion: projectSuggestion,
            onEditProjectStyles: onEditProjectStyles,
            selectedCount: selectedCount,
            maxSlots: maxSlots,
            closeMenu: closeMenu,
          }}
        />,
        document.body,
      )
    : null;

  const [lastWeightId, setLastWeightId] = useState(weightId);
  if (weightId && weightId !== lastWeightId) setLastWeightId(weightId);
  const displayedWeightId = weightId ?? lastWeightId;
  const weightSlot = displayedWeightId ? selectedSlot(displayedWeightId) : null;
  const weightName = weightSlot ? getStyleRuntimePresetDisplayName(weightSlot.preset) : '';
  const weightIndex = weightSlot
    ? selectedStyles.findIndex((slot) => slot.preset.id === weightSlot.preset.id)
    : -1;
  const weight = createPortal(
    <>
      {weightSlot ? (
        <CompactStyleIntensity
          model={{
            portalProps: portalProps,
            rootRef: rootRef,
            weightId: displayedWeightId,
            weightOpen: Boolean(weightId),
            closeWeight: closeWeight,
            weightRef: weightRef,
            weightIdAttr: weightIdAttr,
            keyboardRef: keyboardRef,
            weightSlot: weightSlot,
            onSetStrength: onSetStrength,
            weightName: weightName,
            onToggleEnabled: onToggleEnabled,
            selectedStyles: selectedStyles,
            weightIndex: weightIndex,
            onMove: onMove,
          }}
        />
      ) : null}
    </>,
    document.body,
  );

  const previewVisible = Boolean(preview.result);
  const previewPanel = createPortal(
    <CompactStylePreview
      portalProps={portalProps}
      rootRef={rootRef}
      popRef={popRef}
      previewAnchorRef={previewAnchorRef}
      previewRef={previewRef}
      previewId={previewId}
      keyboardRef={keyboardRef}
      preview={preview}
      previewVisible={previewVisible}
      hideTimerRef={hideTimerRef}
      deferHidePreview={deferHidePreview}
      closePreview={closePreview}
    />,
    document.body,
  );

  return {
    rootRef,
    hasProjectScope,
    projectSuggestion,
    onEditProjectStyles,
    selectedCount,
    maxSlots,
    catalogOpen,
    catalogExpanded,
    closeMenu,
    closeWeight,
    closePreview,
    onBrowseCatalog,
    onExploreStyles,
    menuOpen,
    popoverId,
    openMenu,
    selectedStyles,
    onToggleEnabled,
    showPreview,
    weightId,
    queuePreview,
    deferHidePreview,
    weightIdAttr,
    setWeightId,
    onRemove,
    menu,
    weight,
    previewPanel,
    portalProps,
    popRef,
    keyboardRef,
    listRef,
    query,
    route,
    goBack,
    searchRef,
    setQuery,
    showBack,
    title,
    browseLabel,
    navigate,
    catalog,
    packs,
    categoryGroups,
    thumbRevision,
    renderStyleChoice,
    results,
    weightRef,
    weightOpen: Boolean(weightId),
    weightSlot,
    onSetStrength,
    weightName,
    weightIndex,
    onMove,
    previewAnchorRef,
    previewRef,
    previewId,
    preview,
    previewVisible,
    hideTimerRef,
  };
}

type CompactStyleSelectorViewModel = ReturnType<typeof useCompactStyleSelectorController>;

function CompactStyleSelectorView({ model }: { model: CompactStyleSelectorViewModel }) {
  const {
    rootRef,
    selectedCount,
    maxSlots,
    catalogOpen,
    catalogExpanded,
    closeMenu,
    closeWeight,
    closePreview,
    onBrowseCatalog,
    onExploreStyles,
    menuOpen,
    popoverId,
    openMenu,
    selectedStyles,
    onToggleEnabled,
    showPreview,
    weightId,
    queuePreview,
    deferHidePreview,
    weightIdAttr,
    setWeightId,
    onRemove,
    menu,
    weight,
    previewPanel,
  } = model;

  return (
    <div ref={rootRef} className="cs-root" data-compact-style-selector>
      <div className="cs-heading flex-wrap">
        <div className="flex shrink-0 items-center gap-2">
          <h2 className="whitespace-nowrap">Style mix</h2>
          <span
            className="cs-count whitespace-nowrap shrink-0"
            aria-label={`${selectedCount} of ${maxSlots} style slots`}
          >
            {selectedCount} / {maxSlots}
          </span>
        </div>
        <StyleBrowseSwitch
          catalogOpen={catalogOpen}
          expanded={catalogExpanded}
          focusReturn
          showExplore={false}
          onCatalog={() => {
            closeMenu(false);
            closeWeight(false);
            closePreview();
            onBrowseCatalog();
          }}
          onExplore={() => {
            closeMenu(false);
            closeWeight(false);
            closePreview();
            onExploreStyles();
          }}
        />
      </div>
      <div className="cs-rows">
        {selectedCount === 0 ? (
          <Button
            variant="ghost"
            type="button"
            data-add
            aria-haspopup="dialog"
            aria-expanded={menuOpen}
            aria-controls={popoverId}
            onClick={() => (menuOpen ? closeMenu(false) : openMenu())}
            className="cs-empty"
          >
            <Plus width={14} height={14} />
            Add a style
            <ChevronDown width={14} height={14} />
          </Button>
        ) : (
          selectedStyles.map((slot) => {
            const name = getStyleRuntimePresetDisplayName(slot.preset);
            const enabled = slot.enabled !== false;
            const result: StylePresetCatalogSearchResult = {
              id: slot.preset.id,
              name,
              ref: slot.preset.id,
              packId: slot.packId,
              packName: slot.packName,
              categoryId: slot.preset.category ?? '',
              categoryName: slot.preset.category ?? slot.packName,
              tags: [],
              supportedTasks: [],
            };
            return (
              <div
                key={slot.preset.id}
                className="cs-row"
                data-style-id={slot.preset.id}
                data-enabled={String(enabled)}
              >
                <Button
                  variant="ghost"
                  type="button"
                  aria-pressed={enabled}
                  aria-label={`${enabled ? 'Pause' : 'Enable'} ${name}`}
                  data-tooltip={`${enabled ? 'Pause' : 'Enable'} style`}
                  onClick={() => onToggleEnabled(slot.preset.id)}
                  className="cs-enable"
                />
                <Button
                  variant="ghost"
                  type="button"
                  data-preview={slot.preset.id}
                  aria-label={`Preview ${name}`}
                  onClick={(event) => void showPreview(result, event.currentTarget, true)}
                  onPointerEnter={(event) => {
                    if (event.pointerType === 'touch' || weightId) return;
                    queuePreview(result, event.currentTarget);
                  }}
                  onPointerLeave={() => deferHidePreview()}
                  className="cs-name"
                >
                  {getStyleThumbnail(slot.preset.id) ? (
                    <img src={getStyleThumbnail(slot.preset.id)} alt="" loading="lazy" />
                  ) : (
                    <span className="cs-thumbnail-empty" aria-hidden="true">
                      <LayoutGrid width={16} height={16} />
                    </span>
                  )}
                  <span className="cs-name-text" data-tooltip={name}>
                    {name}
                  </span>
                </Button>
                <Button
                  variant="ghost"
                  type="button"
                  data-strength={slot.preset.id}
                  aria-haspopup="dialog"
                  aria-expanded={weightId === slot.preset.id}
                  aria-controls={weightIdAttr}
                  aria-label={`Intensity for ${name}: ${Math.round(slot.strength * 100)} percent`}
                  onClick={() => {
                    closeMenu(false);
                    closePreview();
                    setWeightId((current) => (current === slot.preset.id ? null : slot.preset.id));
                  }}
                  className="cs-strength"
                >
                  {formatCompactStyleStrength(slot.strength)}
                </Button>
                <Button
                  variant="ghost"
                  type="button"
                  aria-label={`Remove ${name}`}
                  onClick={() => onRemove(slot.preset.id)}
                  className="cs-remove"
                >
                  <X width={13} height={13} />
                </Button>
              </div>
            );
          })
        )}
      </div>
      <Button
        variant="ghost"
        type="button"
        data-add
        hidden={selectedCount === 0}
        aria-haspopup="dialog"
        aria-expanded={menuOpen}
        aria-controls={popoverId}
        onClick={() => (menuOpen ? closeMenu(false) : openMenu())}
        className="cs-add"
      >
        <Plus width={13} height={13} />
        Add
        <ChevronDown width={11} height={11} />
      </Button>
      <div className="cs-live sr-only" role="status" aria-live="polite" aria-atomic="true">
        {selectedCount} of {maxSlots} styles selected
      </div>
      {menu}
      {weight}
      {previewPanel}
    </div>
  );
}

export const CompactStyleSelector: React.FC<CompactStyleSelectorProps> = (props) => {
  const view = useCompactStyleSelectorController(props);
  return <CompactStyleSelectorView model={view} />;
};

function CompactCatalogMenu({
  model,
}: {
  model: Pick<
    CompactStyleSelectorViewModel,
    | 'portalProps'
    | 'rootRef'
    | 'popRef'
    | 'popoverId'
    | 'menuOpen'
    | 'keyboardRef'
    | 'listRef'
    | 'query'
    | 'route'
    | 'goBack'
    | 'searchRef'
    | 'setQuery'
    | 'closePreview'
    | 'showBack'
    | 'title'
    | 'browseLabel'
    | 'navigate'
    | 'catalog'
    | 'packs'
    | 'categoryGroups'
    | 'thumbRevision'
    | 'renderStyleChoice'
    | 'results'
    | 'hasProjectScope'
    | 'projectSuggestion'
    | 'onEditProjectStyles'
    | 'selectedCount'
    | 'maxSlots'
    | 'closeMenu'
  >;
}): React.ReactElement {
  const {
    portalProps,
    rootRef,
    popRef,
    popoverId,
    menuOpen,
    keyboardRef,
    listRef,
    query,
    route,
    goBack,
    searchRef,
    setQuery,
    closePreview,
    showBack,
    title,
    browseLabel,
    navigate,
    selectedCount,
    maxSlots,
    closeMenu,
  } = model;

  return (
    <Popover open={menuOpen} dismissible={false} modal={false}>
      <PopoverContent
        anchor={
          rootRef.current?.closest<HTMLElement>('.create-tools') ?? rootRef.current ?? undefined
        }
        side="right"
        align="start"
        initialFocus="input"
        finalFocus="none"
        keepMounted

        {...portalProps}
        ref={popRef}
        id={popoverId}
        className={`${portalProps.className.replace(' studio-popover', '')} cs-popover gap-0 p-0`}
        data-keyboard={keyboardRef.current || undefined}
        aria-label="Add styles"
        onKeyDown={(event) => {
          const choices = [
            ...(listRef.current?.querySelectorAll<HTMLButtonElement>('.cs-choice') ?? []),
          ];
          const index = choices.indexOf(document.activeElement as HTMLButtonElement);
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            if (!choices.length) return;
            event.preventDefault();
            const next =
              index < 0
                ? event.key === 'ArrowDown'
                  ? 0
                  : choices.length - 1
                : clamp(index + (event.key === 'ArrowDown' ? 1 : -1), 0, choices.length - 1);
            choices[next]?.focus({ preventScroll: true });
            choices[next]?.scrollIntoView({ block: 'nearest' });
            return;
          }
          if ((event.key === 'Home' || event.key === 'End') && index >= 0) {
            event.preventDefault();
            choices[event.key === 'Home' ? 0 : choices.length - 1]?.focus({
              preventScroll: true,
            });
            return;
          }
          if (event.key === 'ArrowLeft' && index >= 0 && (query.trim() || route.view !== 'packs')) {
            event.preventDefault();
            goBack();
            return;
          }
          if (event.key === 'ArrowRight' && index >= 0 && route.view === 'packs') {
            event.preventDefault();
            choices[index]?.click();
          }
        }}
      >
        <div className="cs-search">
          <Search width={15} height={15} aria-hidden="true" />
          <Input
            ref={searchRef}
            type="search"
            autoComplete="off"
            spellCheck={false}
            placeholder="Search styles…"
            aria-label="Search all styles"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              closePreview();
              if (listRef.current) listRef.current.scrollTop = 0;
            }}
            onKeyDown={(event) => {
              if (event.key !== 'Enter') return;
              event.preventDefault();
              listRef.current?.querySelector<HTMLButtonElement>('.cs-choice')?.click();
            }}
          />
          {query ? (
            <Button
              variant="ghost"
              type="button"
              aria-label="Clear search"
              onClick={() => {
                setQuery('');
                searchRef.current?.focus();
              }}
              className="cs-search-clear"
            >
              <X width={12} height={12} />
            </Button>
          ) : null}
        </div>
        <div className="cs-breadcrumb">
          {showBack ? (
            <Button
              variant="ghost"
              type="button"
              aria-label="Go back"
              onClick={goBack}
              className="cs-back"
            >
              <ChevronLeft width={13} height={13} />
            </Button>
          ) : null}
          {!query.trim() && 'packId' in route && getPackIcon(route.packId, 13)}
          <strong data-tooltip={title}>{title}</strong>
          {browseLabel ? (
            <Button
              variant="ghost"
              type="button"
              onClick={() => navigate({ view: route.view === 'all' ? 'packs' : 'all' })}
              className="cs-browse-link"
            >
              {browseLabel}
              <ChevronRight width={12} height={12} />
            </Button>
          ) : null}
        </div>
        <CompactCatalogChoices model={model} />
        {selectedCount >= maxSlots ? (
          <div className="cs-limit-note">
            {maxSlots} styles selected. Remove one to add another.
          </div>
        ) : null}
        <div className="cs-footer">
          <Button
            variant="ghost"
            type="button"
            aria-pressed={route.view === 'favorites'}
            onClick={() => navigate({ view: route.view === 'favorites' ? 'all' : 'favorites' })}
            className="cs-favorites-view"
          >
            <Heart width={12} height={12} />
            Favorites
          </Button>
          <span className="cs-footer-status" aria-live="polite">
            {selectedCount} / {maxSlots} selected
          </span>
          <Button variant="ghost" type="button" onClick={() => closeMenu()} className="cs-done">
            Done
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

function CompactStyleIntensity({
  model,
}: {
  model: Pick<
    CompactStyleSelectorViewModel,
    | 'portalProps'
    | 'rootRef'
    | 'weightId'
    | 'weightOpen'
    | 'closeWeight'
    | 'weightRef'
    | 'weightIdAttr'
    | 'keyboardRef'
    | 'weightSlot'
    | 'onSetStrength'
    | 'weightName'
    | 'onToggleEnabled'
    | 'selectedStyles'
    | 'weightIndex'
    | 'onMove'
  >;
}): React.ReactElement | null {
  const {
    portalProps,
    rootRef,
    weightId,
    weightOpen,
    closeWeight,
    weightRef,
    weightIdAttr,
    keyboardRef,
    weightSlot,
    onSetStrength,
    weightName,
    onToggleEnabled,
    selectedStyles,
    weightIndex,
    onMove,
  } = model;

  if (!weightSlot) return null;
  return (
    <Popover
      open={weightOpen}
      dismissible={false}
      modal={false}
      onOpenChange={(open) => {
        if (!open) closeWeight();
      }}
    >
      <PopoverContent
        anchor={
          rootRef.current?.querySelector<HTMLElement>(
            `[data-strength="${CSS.escape(weightId ?? '')}"]`,
          ) ?? undefined
        }
        side="bottom"
        align="end"
        initialFocus="none"
        finalFocus="none"

        {...portalProps}
        ref={weightRef}
        id={weightIdAttr}
        className={`${portalProps.className.replace(' studio-popover', '')} cs-weight gap-0`}
        data-keyboard={keyboardRef.current || undefined}
        aria-label="Style intensity"
      >
        <div className="cs-weight-head">
          <strong>Intensity</strong>
          <Button
            variant="ghost"
            type="button"
            disabled={weightSlot.strength === DEFAULT_SELECTED_STYLE_STRENGTH}
            onClick={() => onSetStrength(weightSlot.preset.id, DEFAULT_SELECTED_STYLE_STRENGTH)}
          >
            Reset
          </Button>
        </div>
        <p className="cs-weight-name">{weightName}</p>
        <div className="cs-range-line">
          <Slider
            min={10}
            max={100}
            step={1}
            value={Math.round(weightSlot.strength * 100)}
            aria-label={`Intensity for ${weightName}`}
            onValueChange={(nextValue) => onSetStrength(weightSlot.preset.id, nextValue / 100)}
          />
          <output>{formatCompactStyleStrength(weightSlot.strength)}</output>
        </div>
        <div className="cs-range-labels">
          <span>10%</span>
          <span>100%</span>
        </div>
        <div className="cs-weight-bottom">
          <Button
            variant="ghost"
            type="button"
            onClick={() => onToggleEnabled(weightSlot.preset.id)}
            className="cs-pause-button"
          >
            {weightSlot.enabled === false ? (
              <Play width={12} height={12} />
            ) : (
              <Pause width={12} height={12} />
            )}
            {weightSlot.enabled === false ? 'Enable style' : 'Pause style'}
          </Button>
          <div
            className="cs-order"
            role="group"
            aria-label="Style order"
            hidden={selectedStyles.length < 2}
          >
            <Button
              variant="ghost"
              size="icon"
              type="button"
              aria-label="Move style up"
              disabled={weightIndex <= 0}
              onClick={() => onMove(weightSlot.preset.id, -1)}
            >
              <ChevronUp width={12} height={12} />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              type="button"
              aria-label="Move style down"
              disabled={weightIndex >= selectedStyles.length - 1}
              onClick={() => onMove(weightSlot.preset.id, 1)}
            >
              <ChevronDown width={12} height={12} />
            </Button>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}

type CompactChoicesModel = Pick<
  CompactStyleSelectorViewModel,
  | 'listRef'
  | 'route'
  | 'query'
  | 'catalog'
  | 'packs'
  | 'navigate'
  | 'categoryGroups'
  | 'thumbRevision'
  | 'renderStyleChoice'
  | 'results'
  | 'hasProjectScope'
  | 'projectSuggestion'
  | 'onEditProjectStyles'
>;

function CompactCatalogChoices({ model }: { model: CompactChoicesModel }) {
  const { listRef, route, query } = model;
  return (
    <div
      ref={listRef}
      className={`cs-menu-list${route.view === 'categories' && !query.trim() ? ' is-pack' : ''}`}
      aria-label="Style catalog"
    >
      <CompactCatalogContents model={model} />
    </div>
  );
}

function CompactCatalogContents({ model }: { model: CompactChoicesModel }) {
  const { catalog, query, route } = model;
  if (catalog.status === 'loading')
    return (
      <div className="cs-empty-result">
        <strong>Loading styles</strong>
        <p>The catalog stays in this menu so the prompt keeps its space.</p>
      </div>
    );
  if (catalog.status === 'error')
    return (
      <div className="cs-empty-result">
        <strong>Could not load styles</strong>
        <p>Open the menu again to retry, or browse the full catalog.</p>
      </div>
    );
  if (!query.trim() && route.view === 'packs') return <CompactPackChoices model={model} />;
  if (!query.trim() && route.view === 'categories') return <CompactCategoryChoices model={model} />;
  if (!query.trim() && route.view === 'project') return <CompactProjectChoices model={model} />;
  return <CompactSearchChoices model={model} />;
}
function CompactProjectChoices({ model }: { model: CompactChoicesModel }) {
  const { t } = useT();
  if (model.categoryGroups.length === 0)
    return (
      <div className="cs-empty-result">
        <strong>{t('projectStyles.notInstalledTitle')}</strong>
        <p>{t('projectStyles.notInstalledHint')}</p>
      </div>
    );
  return (
    <>
      <CompactCategoryChoices model={model} />
      {model.onEditProjectStyles ? (
        <div className="cs-option-wrap">
          <Button
            variant="ghost"
            type="button"
            data-project-styles-edit
            onClick={model.onEditProjectStyles}
            className="cs-choice"
          >
            <span className="cs-option-text">{t('projectStyles.edit')}</span>
          </Button>
        </div>
      ) : null}
    </>
  );
}
function CompactProjectEntry({ model }: { model: CompactChoicesModel }) {
  const { t } = useT();
  const { hasProjectScope, projectSuggestion, onEditProjectStyles, navigate } = model;
  if (hasProjectScope)
    return (
      <div className="cs-option-wrap">
        <Button
          variant="ghost"
          type="button"
          data-project-styles-entry
          onClick={() => navigate({ view: 'project' })}
          className="cs-choice"
        >
          <Folder width={13} height={13} />
          <span className="cs-option-text">{t('projectStyles.title')}</span>
          <ChevronRight width={13} height={13} />
        </Button>
      </div>
    );
  if (!projectSuggestion || !onEditProjectStyles) return null;
  return (
    <div className="cs-option-wrap">
      <Button
        variant="ghost"
        type="button"
        data-project-styles-suggestion
        data-tooltip={t('projectStyles.suggestionHint', { pack: projectSuggestion.packName })}
        onClick={onEditProjectStyles}
        className="cs-choice"
      >
        <Plus width={13} height={13} />
        <span className="cs-option-text">
          {t('projectStyles.suggest', { pack: projectSuggestion.packName })}
        </span>
      </Button>
    </div>
  );
}
function CompactPackChoices({ model }: { model: CompactChoicesModel }) {
  const { packs, navigate } = model;
  if (packs.length === 0) return <NoStylePacksNotice compact />;
  return (
    <>
      <CompactProjectEntry model={model} />
      {packs.map((pack) => (
        <div key={pack.id} className="cs-option-wrap">
          <Button
            variant="ghost"
            type="button"
            aria-label={`${pack.name}, ${pack.presetCount} ${pack.presetCount === 1 ? 'style' : 'styles'}`}
            onClick={() => navigate({ view: 'categories', packId: pack.id })}
            className="cs-choice"
          >
            {getPackIcon(pack.id, 13)}
            <span className="cs-option-text">{pack.name}</span>
            <span className="cs-dir-count">{pack.presetCount}</span>
            <ChevronRight width={13} height={13} />
          </Button>
        </div>
      ))}
    </>
  );
}
function CompactCategoryChoices({ model }: { model: CompactChoicesModel }) {
  const { categoryGroups, thumbRevision, renderStyleChoice } = model;
  if (categoryGroups.length === 0)
    return (
      <div className="cs-empty-result">
        <strong>No styles found</strong>
        <p>Try another pack or search by name.</p>
      </div>
    );
  return (
    <>
      {categoryGroups

        .filter((group) => group.presets.length)
        .map((group) => {
          const identity = resolveStyleCategoryIdentity(group.packId, group.name);
          const thumb =
            getStyleCategoryImage(styleCategoryImageKey(group.packId, group.name)) ??
            getStyleThumbnail(styleCategoryImageKey(group.packId, group.name));
          void thumbRevision;
          return (
            <div key={`${group.packId}:${group.id}`} className="cs-category-block">
              <div className="cs-category-head" data-category-header={group.id}>
                <span className={`cs-category-accent ${identity.accentClassName}`} />
                <span className="cs-category-thumb">
                  {thumb ? (
                    <img src={thumb} alt="" />
                  ) : (
                    <StyleCategoryGlyph iconId={identity.iconId} size={14} />
                  )}
                </span>
                <span className={`cs-category-icon ${identity.titleClassName}`}>
                  <StyleCategoryGlyph iconId={identity.iconId} size={12} />
                </span>
                <strong className={identity.titleClassName}>{group.name}</strong>
                <span className="cs-dir-count">{group.presets.length}</span>
              </div>
              {group.presets.map((result) => renderStyleChoice(result))}
            </div>
          );
        })}
    </>
  );
}
function CompactSearchChoices({ model }: { model: CompactChoicesModel }) {
  const { results, route, query, renderStyleChoice } = model;
  if (results.length === 0) {
    const emptyFavorites = route.view === 'favorites' && !query.trim();
    return (
      <div className="cs-empty-result">
        <strong>{emptyFavorites ? 'No favorites yet' : 'No styles found'}</strong>
        <p>
          {emptyFavorites
            ? 'Use the heart beside a style to save it.'
            : 'Try another name, pack or category.'}
        </p>
      </div>
    );
  }
  return (
    <>
      {results.map((result, index) => {
        const showGroup =
          Boolean(query.trim()) || route.view === 'all' || route.view === 'favorites';
        const previous = results[index - 1];
        const heading = showGroup && result.packId !== previous?.packId ? result.packName : null;
        return (
          <React.Fragment key={result.id}>
            {heading ? (
              <div className="cs-group-heading flex min-w-0 items-center gap-1.5">
                {getPackIcon(result.packId, 12)}
                <span className="min-w-0 truncate">{heading}</span>
              </div>
            ) : null}
            {renderStyleChoice(result)}
          </React.Fragment>
        );
      })}
    </>
  );
}

function CompactStylePreview({
  portalProps,
  rootRef,
  popRef,
  previewAnchorRef,
  previewRef,
  previewId,
  keyboardRef,
  preview: currentPreview,
  previewVisible,
  hideTimerRef,
  deferHidePreview,
  closePreview,
}: Pick<
  CompactStyleSelectorViewModel,
  | 'portalProps'
  | 'rootRef'
  | 'popRef'
  | 'previewAnchorRef'
  | 'previewRef'
  | 'previewId'
  | 'keyboardRef'
  | 'preview'
  | 'previewVisible'
  | 'hideTimerRef'
  | 'deferHidePreview'
  | 'closePreview'
>): React.ReactElement {
  const [lastPreview, setLastPreview] = useState(currentPreview);
  if (currentPreview.result && currentPreview !== lastPreview) setLastPreview(currentPreview);
  const preview = currentPreview.result ? currentPreview : lastPreview;
  const anchor = previewAnchorRef.current;
  const boundary = anchor && popRef.current?.contains(anchor) ? popRef.current : rootRef.current;
  const positionAnchor =
    anchor && boundary
      ? {
          getBoundingClientRect: () => {
            const rect = boundary.getBoundingClientRect();
            const row = anchor.getBoundingClientRect();
            return new DOMRect(rect.left, row.top, rect.width, row.height);
          },
        }
      : undefined;
  return (
    <Popover open={previewVisible} dismissible={false} modal={false}>
      <PopoverContent
        anchor={positionAnchor}
        keepMounted
        side="right"
        align="center"
        initialFocus="none"
        finalFocus="none"
        {...portalProps}
        ref={previewRef}
        id={previewId}
        className={`${portalProps.className.replace(' studio-popover', '')} cs-preview gap-0`}
        data-keyboard={keyboardRef.current || undefined}
        data-pinned={String(preview.pinned)}
        role={preview.pinned ? 'dialog' : 'tooltip'}
        aria-label={preview.pinned && preview.result ? `Preview ${preview.result.name}` : undefined}
        onPointerEnter={() => window.clearTimeout(hideTimerRef.current)}
        onPointerLeave={() => deferHidePreview()}
      >
        <Button
          variant="ghost"
          type="button"
          aria-label="Close preview"
          onClick={() => closePreview(true)}
          className="cs-preview-close"
        >
          <X width={14} height={14} />
        </Button>
        <div className="cs-preview-image">
          {preview.src ? (
            <img src={preview.src} alt="" />
          ) : (
            <span className="cs-no-preview">
              {preview.status === 'loading' ? 'Loading preview…' : 'No preview available'}
            </span>
          )}
        </div>
        <div className="cs-preview-body">
          <h3>{preview.result?.name ?? ''}</h3>
          <p>
            {preview.result?.packName}
            {preview.result ? <br /> : null}
            {preview.result?.categoryName}
          </p>
        </div>
      </PopoverContent>
    </Popover>
  );
}
