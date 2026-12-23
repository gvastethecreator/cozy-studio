import { Field, FieldLabel } from '@/components/ui/field';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from '@/components/ui/select';
import { Slider } from '@/components/ui/Slider';
import { Input } from '@/components/ui/input';
import {
  getInstalledStylePackSummary,
  stylePackHasComponents,
} from '../../lib/installedStylePacks';
import { getStyleCategoryDisplayName } from './styles/collections/categoryDisplayNames';
import {
  IconHeart as Heart,
  IconHeartFilled as HeartSolid,
  IconLayoutGridFilled as LayoutGrid,
  IconStack2Filled as Layers,
  IconSearchFilled as Search,
  IconAdjustmentsHorizontalFilled as SlidersHorizontal,
  IconSparklesFilled as Sparkles,
  IconAlertTriangle,
  IconX as X,
} from '@tabler/icons-react';
import React, {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { StyleCategoryGlyph } from './StyleCategoryGlyph';
import { resolveStyleCategoryIdentity } from './styleCategoryIdentity';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover';
import { LazySurfaceFallback } from '../ui/LazySurfaceFallback';
import { WorkbenchSplitHandle, useWorkbenchPanelSize } from '../ui/WorkbenchSplitHandle';
import { StyleCatalogChips } from './StyleCatalogChips';
import { StyleActionsMenu, StylePacksMenu } from './StyleCatalogMenus';
import { STYLE_BROWSER_FLAT_GROUP_KEY, type StyleBrowserSortOrder } from './styleBrowserRenderPlan';
import {
  STYLE_GRID_DEFAULT_VIEWPORT_HEIGHT_PX,
  createStyleGridVirtualWindow,
  estimateStyleGroupPlaceholderHeight,
  type StyleGridVirtualWindow,
} from './styleGridVirtualization';
import { STYLE_RUNTIME_PACK_SUMMARIES, type StyleRuntimePreset } from './stylesData';
import {
  ALL_STYLE_CARDS_TAB_ID,
  ALL_STYLE_CATEGORIES_TAB_ID,
  FAVORITES_PACK_ID,
  getStyleCollectionIdFromTabId,
} from './styleTabRouting';
import { USER_STYLE_PACK_ID } from './userStyleRuntimeAdapter';
import { getStyleCollectionIcon } from './styleNavigationPresentation';
import type { StylesBrowserViewModel } from './StylesBrowser';
import { useT, type TranslationKey } from '../../lib/i18n';
import { EmptyState } from '../EmptyState';
interface StylePresetGroupSectionProps {
  groupKey: string;
  title: string;
  icon?: React.ReactNode;
  presets: StyleRuntimePreset[];
  gridColumns: number;
  scrollRootRef: React.RefObject<HTMLDivElement | null>;
  scrollContainerWidth: number;
  initiallyVisible: boolean;
  headerClassName: string;
  accentClassName: string;
  titleClassName: string;
  dividerClassName: string;
  renderPresetCard: (preset: StyleRuntimePreset) => React.ReactNode;
}

function areStyleGridVirtualWindowsEqual(
  first: StyleGridVirtualWindow,
  second: StyleGridVirtualWindow,
) {
  return (
    first.startIndex === second.startIndex &&
    first.endIndex === second.endIndex &&
    first.topSpacerHeight === second.topSpacerHeight &&
    first.bottomSpacerHeight === second.bottomSpacerHeight &&
    first.totalHeight === second.totalHeight
  );
}

function StyleGridPlaceholderCells({
  gridColumns,
  presetCount,
}: {
  gridColumns: number;
  presetCount: number;
}) {
  const placeholderCount = Math.min(Math.max(0, presetCount), Math.max(gridColumns * 3, 3));

  if (placeholderCount <= 0) return null;

  return (
    <div
      data-style-grid-placeholder
      className="grid gap-2"
      style={{
        gridTemplateColumns: `repeat(${gridColumns}, minmax(0, 1fr))`,
      }}
    >
      {Array.from({ length: placeholderCount }, (_, index) => (
        <div
          key={index}
          data-style-grid-placeholder-card
          className="style-card-loading rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)]"
        />
      ))}
    </div>
  );
}

function StyleGridVirtualSpacer({
  align,
  gridColumns,
  height,
  presetCount,
}: {
  align: 'start' | 'end';
  gridColumns: number;
  height: number;
  presetCount: number;
}) {
  if (height <= 0) return null;

  return (
    <div
      aria-hidden="true"
      data-style-grid-virtual-spacer={align}
      className="relative overflow-hidden"
      style={{ height }}
    >
      <div
        className={`pointer-events-none absolute inset-x-0 ${
          align === 'end' ? 'bottom-0' : 'top-0'
        } opacity-55`}
      >
        <StyleGridPlaceholderCells gridColumns={gridColumns} presetCount={presetCount} />
      </div>
    </div>
  );
}

const StylePresetGroupSection = React.memo(
  ({
    groupKey,
    title,
    icon,
    presets,
    gridColumns,
    scrollRootRef,
    scrollContainerWidth,
    initiallyVisible,
    showHeader = true,
    headerClassName,
    accentClassName,
    titleClassName,
    dividerClassName,
    renderPresetCard,
  }: StylePresetGroupSectionProps & { showHeader?: boolean }) => {
    const sectionRef = useRef<HTMLDivElement>(null);
    const gridRef = useRef<HTMLDivElement>(null);
    const [isNearViewport, setIsNearViewport] = useState(() => initiallyVisible);
    const createInitialGridWindow = useCallback(
      () =>
        createStyleGridVirtualWindow({
          presetCount: presets.length,
          gridColumns,
          containerWidth: scrollContainerWidth,
          viewportTop: 0,
          viewportBottom: STYLE_GRID_DEFAULT_VIEWPORT_HEIGHT_PX,
        }),
      [gridColumns, presets.length, scrollContainerWidth],
    );
    const [gridWindow, setGridWindow] = useState(createInitialGridWindow);
    const placeholderHeight = estimateStyleGroupPlaceholderHeight({
      renderedPresetCount: presets.length,
      gridColumns,
      containerWidth: scrollContainerWidth,
      hasShowMore: false,
    });
    const visiblePresets = useMemo(
      () => presets.slice(gridWindow.startIndex, gridWindow.endIndex),
      [gridWindow.endIndex, gridWindow.startIndex, presets],
    );

    useLayoutEffect(() => {
      if (initiallyVisible || isNearViewport) return;
      const node = sectionRef.current;
      const root = scrollRootRef.current;
      if (!node) return;
      const rootRect = root?.getBoundingClientRect() ?? {
        top: 0,
        bottom: typeof window === 'undefined' ? 0 : window.innerHeight,
      };
      const rect = node.getBoundingClientRect();
      if (rect.bottom >= rootRect.top - 220 && rect.top <= rootRect.bottom + 220) {
        setIsNearViewport(true);
      }
    }, [initiallyVisible, isNearViewport, scrollRootRef]);

    useEffect(() => {
      if (initiallyVisible) {
        setIsNearViewport(true);
        return;
      }

      const node = sectionRef.current;
      const root = scrollRootRef.current;
      if (!node || typeof IntersectionObserver === 'undefined') {
        setIsNearViewport(true);
        return;
      }

      const observer = new IntersectionObserver(
        ([entry]) => {
          setIsNearViewport(Boolean(entry?.isIntersecting));
        },
        {
          root,
          rootMargin: STYLE_GROUP_VIEWPORT_ROOT_MARGIN,
        },
      );

      observer.observe(node);
      return () => observer.disconnect();
    }, [initiallyVisible, scrollRootRef]);

    useEffect(() => {
      if (!isNearViewport) return;

      const root = scrollRootRef.current;
      const grid = gridRef.current;
      if (!root || !grid) {
        setGridWindow(createInitialGridWindow());
        return;
      }

      let animationFrame = 0;
      const updateGridWindow = () => {
        animationFrame = 0;
        const rootRect = root.getBoundingClientRect();
        const gridRect = grid.getBoundingClientRect();
        const nextWindow = createStyleGridVirtualWindow({
          presetCount: presets.length,
          gridColumns,
          containerWidth: scrollContainerWidth,
          viewportTop: rootRect.top - gridRect.top,
          viewportBottom: rootRect.bottom - gridRect.top,
        });

        setGridWindow((currentWindow) =>
          areStyleGridVirtualWindowsEqual(currentWindow, nextWindow) ? currentWindow : nextWindow,
        );
      };
      const scheduleGridWindowUpdate = () => {
        if (animationFrame !== 0) return;
        animationFrame = window.requestAnimationFrame(updateGridWindow);
      };

      updateGridWindow();
      root.addEventListener('scroll', scheduleGridWindowUpdate, { passive: true });
      window.addEventListener('resize', scheduleGridWindowUpdate);

      return () => {
        root.removeEventListener('scroll', scheduleGridWindowUpdate);
        window.removeEventListener('resize', scheduleGridWindowUpdate);
        if (animationFrame !== 0) window.cancelAnimationFrame(animationFrame);
      };
    }, [
      createInitialGridWindow,
      gridColumns,
      isNearViewport,
      presets.length,
      scrollContainerWidth,
      scrollRootRef,
    ]);

    return (
      <div
        ref={sectionRef}
        data-style-group={groupKey}
        data-style-group-state={isNearViewport ? 'eager' : 'placeholder'}
        data-style-group-planned-cards={presets.length}
        data-style-group-mounted-cards={isNearViewport ? gridWindow.renderedPresetCount : 0}
        data-style-group-hidden-cards={0}
        className="relative"
        style={isNearViewport ? undefined : { minHeight: placeholderHeight }}
      >
        {showHeader ? (
          <div
            className={`sticky top-0 z-30 mb-1.5 flex items-center gap-2 border-y border-[color:var(--wb-line)] bg-[color:var(--studio-panel-surface)] px-2 py-1.5 ${headerClassName}`}
          >
            <div className={`h-3.5 w-1 rounded-[var(--wb-radius)] ${accentClassName}`} />
            {icon ? <span className="text-[color:var(--wb-muted)]">{icon}</span> : null}
            <h3
              className={`text-[length:var(--wbp-label)] font-semibold tracking-normal ${titleClassName}`}
            >
              {title}
            </h3>
            <div className={`h-px flex-1 ${dividerClassName}`} />
          </div>
        ) : null}

        {isNearViewport ? (
          <>
            <div
              ref={gridRef}
              data-style-group-grid={groupKey}
              data-style-grid-window={`${gridWindow.startIndex}:${gridWindow.endIndex}`}
              data-style-grid-total-cards={presets.length}
              data-style-grid-mounted-cards={gridWindow.renderedPresetCount}
            >
              <StyleGridVirtualSpacer
                align="end"
                gridColumns={gridColumns}
                height={gridWindow.topSpacerHeight}
                presetCount={presets.length}
              />
              <div
                className="grid gap-2"
                style={{
                  gridTemplateColumns: `repeat(${gridColumns}, minmax(0, 1fr))`,
                }}
              >
                {visiblePresets.map(renderPresetCard)}
              </div>
              <StyleGridVirtualSpacer
                align="start"
                gridColumns={gridColumns}
                height={gridWindow.bottomSpacerHeight}
                presetCount={presets.length}
              />
            </div>
          </>
        ) : (
          <div
            aria-hidden="true"
            data-style-group-placeholder
            className="relative overflow-hidden rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-panel)]/20 p-2"
            style={{ height: Math.max(120, placeholderHeight - 40) }}
          >
            <StyleGridPlaceholderCells gridColumns={gridColumns} presetCount={presets.length} />
            <div className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-linear-to-t from-[color:var(--studio-panel-surface)] to-transparent" />
          </div>
        )}
      </div>
    );
  },
);

function StyleCatalogDisplayOptions({
  model,
}: {
  model: Pick<
    StylesBrowserViewModel,
    | 'displayOptionsRef'
    | 'isDisplayOptionsOpen'
    | 'displayOptionsId'
    | 'setIsDisplayOptionsOpen'
    | 'sortOrder'
    | 'updateFilters'
    | 'isGlobalStyleBrowseTab'
    | 'activeStyleViewMode'
    | 'gridColumns'
    | 'fitColumns'
    | 'catalogExpanded'
    | 'setExplorerColumnPref'
    | 'setGridColumnPref'
    | 'currentPackId'
    | 'showFavoritesOnly'
    | 'toggleFavoritesOnly'
    | 'activeStyleFamilyId'
    | 'navigateToStyleTab'
  >;
}) {
  const { t } = useT();
  // The grouped and the flat list of every style are two tabs, so each keeps its link.
  const setLayout = (viewMode: 'grouped' | 'flat') =>
    model.isGlobalStyleBrowseTab
      ? model.navigateToStyleTab(
          viewMode === 'grouped' ? ALL_STYLE_CATEGORIES_TAB_ID : ALL_STYLE_CARDS_TAB_ID,
          { keepSearch: true },
        )
      : updateFilters({ viewMode });
  const {
    displayOptionsRef,
    isDisplayOptionsOpen,
    displayOptionsId,
    setIsDisplayOptionsOpen,
    sortOrder,
    updateFilters,
    activeStyleViewMode,
    gridColumns,
    fitColumns,
    catalogExpanded,
    setExplorerColumnPref,
    setGridColumnPref,
    currentPackId,
    showFavoritesOnly,
    toggleFavoritesOnly,
  } = model;

  return (
    <div className="relative">
      <Popover open={isDisplayOptionsOpen} onOpenChange={setIsDisplayOptionsOpen}>
        <PopoverTrigger
          render={<Button variant="ghost" size="icon" />}
          ref={displayOptionsRef}
          type="button"
          aria-label={t('styleBrowser.display.options')}
          aria-haspopup="dialog"
          aria-expanded={isDisplayOptionsOpen}
          aria-controls={displayOptionsId}
          data-tooltip={t('styleBrowser.display.tooltip')}
          className="style-catalog-icon"
        >
          <SlidersHorizontal width={16} height={16} />
        </PopoverTrigger>
        <PopoverContent
          id={displayOptionsId}
          side="bottom"
          align="end"
          aria-label={t('styleBrowser.display.options')}
          className="style-display-options"
        >
          {currentPackId !== 'collection/recent' && (
            <Field className="style-display-field">
              <FieldLabel
                aria-label={t('styleBrowser.display.sortLabel')}
                className="block min-w-0"
              >
                {t('styleBrowser.display.sort')}
              </FieldLabel>
              <Select<string>
                modal={false}
                value={String(sortOrder)}
                onValueChange={(nextValue: string | null) =>
                  updateFilters({
                    sortOrder: (nextValue ?? '') as StyleBrowserSortOrder,
                  })
                }
                items={[
                  ...[
                    STYLE_BROWSER_SORT_OPTIONS.map((option) => ({
                      value: String(option.value),
                      label: t(option.labelKey),
                    })),
                  ]
                    .flat()
                    .filter((item) => item != null && typeof item === 'object'),
                ]}
              >
                <SelectTrigger aria-label={t('styleBrowser.display.sortLabel')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {STYLE_BROWSER_SORT_OPTIONS.map((option) => (
                    <SelectItem key={option.value} value={String(option.value)}>
                      {t(option.labelKey)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          )}
          {!model.activeStyleFamilyId && currentPackId !== 'collection/recent' && (
            <div className="style-display-field">
              <span>{t('styleBrowser.display.layout')}</span>
              <div
                className="style-display-layout"
                role="group"
                aria-label={t('styleBrowser.display.layoutLabel')}
              >
                <Button
                  variant="ghost"
                  type="button"
                  onClick={() => setLayout('grouped')}
                  aria-label={t('styleBrowser.display.showGrouped')}
                  aria-pressed={activeStyleViewMode === 'grouped'}
                >
                  <Layers width={14} height={14} /> {t('settings.packs.categories')}
                </Button>
                <Button
                  variant="ghost"
                  type="button"
                  onClick={() => setLayout('flat')}
                  aria-label={t('styleBrowser.display.showFlat')}
                  aria-pressed={activeStyleViewMode === 'flat'}
                >
                  <LayoutGrid width={14} height={14} /> {t('library.view.cards')}
                </Button>
              </div>
            </div>
          )}
          <div className="style-display-field">
            <span>
              {t('styleBrowser.display.columns')} <output>{gridColumns}</output>
            </span>
            <Slider
              min={1}
              max={Math.max(1, fitColumns)}
              step={1}
              value={gridColumns}
              aria-label={t('styleBrowser.display.columnsLabel')}
              onValueChange={(nextValue) =>
                (catalogExpanded ? setExplorerColumnPref : setGridColumnPref)(nextValue)
              }
            />
          </div>
          {currentPackId !== FAVORITES_PACK_ID && (
            <Button
              variant="ghost"
              type="button"
              aria-label={t('styleBrowser.display.filterFavorites')}
              aria-pressed={showFavoritesOnly}
              onClick={() => toggleFavoritesOnly()}
              className="style-display-favorites"
            >
              {showFavoritesOnly ? (
                <HeartSolid width={15} height={15} />
              ) : (
                <Heart width={15} height={15} />
              )}{' '}
              {t('styleBrowser.display.favoritesOnly')}
            </Button>
          )}
        </PopoverContent>
      </Popover>
    </div>
  );
}

function StyleCatalogHeader({ model }: { model: StylesBrowserViewModel }) {
  const { t } = useT();
  const {
    standaloneCatalog,
    workflowPromptOnly,
    onReturnToCreate,
    catalogExpanded,
    searchQuery,
    updateFilters,
    closeStyleCatalog,
    selectedStyles,
    styleScopeCount,
  } = model;
  const selectionCount = workflowPromptOnly ? 0 : selectedStyles.length;
  const finishCatalog = standaloneCatalog
    ? selectionCount > 0
      ? onReturnToCreate
      : undefined
    : catalogExpanded
      ? closeStyleCatalog
      : undefined;

  return (
    <div className="styles-catalog-chrome">
      <div className="styles-catalog-bar">
        <Input
          leading={<Search width={16} height={16} aria-hidden="true" />}
          containerClassName="styles-catalog-search-well"
          type="search"
          aria-label={t('styleBrowser.search.label')}
          placeholder={
            styleScopeCount
              ? t('styleBrowser.search.count', { count: styleScopeCount })
              : t('styleBrowser.search.placeholder')
          }
          value={searchQuery}
          onClear={searchQuery ? () => updateFilters({ searchQuery: '' }) : undefined}
          clearLabel={t('styleBrowser.search.clear')}
          onChange={(event) => updateFilters({ searchQuery: event.target.value })}
        />
        <div className="styles-catalog-actions">
          {finishCatalog && (
            <Button
              variant="default"
              type="button"
              onClick={finishCatalog}
              className="styles-explorer-done styles-catalog-text-action"
            >
              {selectionCount > 0
                ? t(standaloneCatalog ? 'styleExplorer.useInCreate' : 'styleExplorer.useSelected', {
                    count: selectionCount,
                  })
                : t('styleExplorer.backToCreate')}
            </Button>
          )}
          <StyleCatalogDisplayOptions model={model} />
          {standaloneCatalog && <StylePacksMenu model={model} />}
          <StyleActionsMenu model={model} />
          {!standaloneCatalog && (
            <Button
              variant="ghost"
              size="icon"
              type="button"
              data-close-style-catalog
              aria-label={t('styleCatalog.close')}
              data-icon-action=""
              data-tooltip={t('viewer.closeShort')}
              onClick={closeStyleCatalog}
              className="style-catalog-icon"
            >
              <X width={16} height={16} />
            </Button>
          )}
        </div>
      </div>
      <StyleCatalogChips model={model} />
    </div>
  );
}

function StyleCatalogEmptyState({
  model,
}: {
  model: Pick<
    StylesBrowserViewModel,
    | 'currentPackId'
    | 'styleRuntimeError'
    | 'retryStylePacks'
    | 'styleCollectionsLoadError'
    | 'recentStyles'
    | 'retryStyleCollections'
    | 'showFavoritesOnly'
    | 'userStyleError'
    | 'refreshUserStyles'
    | 'isLoadingUserStyles'
    | 'normalizedStyleSearchQuery'
    | 'handleCreateUserStyle'
    | 'isLoadingStylePacks'
    | 'updateFilters'
    | 'navigateToStyleTab'
    | 'searchQuery'
  >;
}) {
  const { t } = useT();
  const {
    currentPackId,
    styleRuntimeError,
    retryStylePacks,
    styleCollectionsLoadError,
    retryStyleCollections,
    userStyleError,
    refreshUserStyles,
    isLoadingUserStyles,
    normalizedStyleSearchQuery,
    handleCreateUserStyle,
    isLoadingStylePacks,
    updateFilters,
    navigateToStyleTab,
    searchQuery,
  } = model;
  const isMine = currentPackId === USER_STYLE_PACK_ID;
  const pageClass = 'min-h-[50vh]';

  if (styleCollectionsLoadError && getStyleCollectionIdFromTabId(currentPackId))
    return (
      <EmptyState
        className={pageClass}
        tone="error"
        icon={<IconAlertTriangle />}
        title={styleCollectionsLoadError}
        actions={[
          {
            label: t('library.retry'),
            variant: 'secondary',
            onClick: retryStyleCollections,
          },
        ]}
      />
    );
  if ((!isMine && styleRuntimeError) || (isMine && userStyleError))
    return (
      <EmptyState
        className={pageClass}
        tone="error"
        icon={<IconAlertTriangle />}
        title={isMine ? t('emptyState.styles.loadError') : t('emptyState.styles.packError')}
        actions={[
          {
            label: t('library.retry'),
            variant: 'secondary',
            onClick: isMine ? () => void refreshUserStyles() : retryStylePacks,
          },
        ]}
      />
    );
  if (isLoadingUserStyles || isLoadingStylePacks)
    return (
      <div className="flex h-64 items-center justify-center text-[color:var(--wb-muted)]">
        <p role="status">{t('settings.styles.loading')}</p>
      </div>
    );
  if (currentPackId === 'collection/recent') {
    const recent = model.recentStyles;
    if (recent.failed)
      return (
        <EmptyState
          className={pageClass}
          tone="error"
          icon={<IconAlertTriangle />}
          title={t('recentStyles.loadError')}
          actions={[{ label: t('library.retry'), onClick: recent.retry }]}
        />
      );
    if (recent.loading) return <LazySurfaceFallback label={t('styleBrowser.loading.styles')} />;
    if (!normalizedStyleSearchQuery && !model.showFavoritesOnly)
      return (
        <EmptyState
          className={pageClass}
          icon={getStyleCollectionIcon('clock', 24)}
          title={recent.hasHistory ? t('recentStyles.unavailable') : t('recentStyles.title')}
          detail={t('recentStyles.empty')}
          actions={[
            {
              label: t('emptyState.styles.showAll'),
              onClick: () => navigateToStyleTab(ALL_STYLE_CARDS_TAB_ID),
            },
          ]}
        />
      );
  }
  if (isMine && normalizedStyleSearchQuery.length === 0)
    return (
      <EmptyState
        className={pageClass}
        icon={<Sparkles />}
        title={t('emptyState.styles.noCustom')}
        actions={[
          {
            label: t('emptyState.styles.create'),
            variant: 'default',
            tooltip: t('emptyState.styles.createTip'),
            onClick: handleCreateUserStyle,
          },
          ...(STYLE_RUNTIME_PACK_SUMMARIES.length
            ? [
                {
                  label: t('emptyState.styles.showAll'),
                  variant: 'ghost' as const,
                  onClick: () => navigateToStyleTab(ALL_STYLE_CARDS_TAB_ID),
                },
              ]
            : []),
        ]}
      />
    );
  if (currentPackId === FAVORITES_PACK_ID && normalizedStyleSearchQuery.length === 0)
    return (
      <EmptyState
        className={pageClass}
        icon={<HeartSolid />}
        title={t('emptyState.styles.noFavorites')}
        actions={[
          {
            label: t('emptyState.styles.showAll'),
            onClick: () => navigateToStyleTab(ALL_STYLE_CARDS_TAB_ID),
          },
        ]}
      />
    );
  return (
    <EmptyState
      className={pageClass}
      icon={<Search />}
      title={t('emptyState.styles.noMatches')}
      detail={
        normalizedStyleSearchQuery
          ? t('emptyState.styles.noMatchesQuery', { query: searchQuery.trim() })
          : undefined
      }
      actions={
        normalizedStyleSearchQuery
          ? [
              {
                label: t('emptyState.styles.searchAll'),
                variant: 'default',
                onClick: () => navigateToStyleTab(ALL_STYLE_CARDS_TAB_ID, { keepSearch: true }),
              },
              {
                label: t('emptyState.clearSearch'),
                variant: 'ghost',
                onClick: () => updateFilters({ searchQuery: '' }),
              },
            ]
          : undefined
      }
    />
  );
}

function StyleCatalogGroups({
  model,
}: {
  model: Pick<
    StylesBrowserViewModel,
    | 'currentPackId'
    | 'setTcgCatalogView'
    | 'tcgCatalogView'
    | 'searchQuery'
    | 'images'
    | 'generateTcgRecipeArt'
    | 'isGenerating'
    | 'processedData'
    | 'gridColumns'
    | 'styleScrollWidth'
    | 'styleScrollRootRef'
    | 'renderPresetCard'
    | 'visibleStyleGroupEntries'
    | 'activeStyleViewMode'
    | 'getPackNameForId'
    | 'getPackIdForPreset'
    | 'styleCategoryEagerBudget'
    | 'activeTheme'
    | 'filteredStylePresets'
    | 'styleRuntimeError'
    | 'retryStylePacks'
    | 'styleCollectionsLoadError'
    | 'recentStyles'
    | 'retryStyleCollections'
    | 'showFavoritesOnly'
    | 'userStyleError'
    | 'refreshUserStyles'
    | 'isLoadingUserStyles'
    | 'normalizedStyleSearchQuery'
    | 'handleCreateUserStyle'
    | 'isLoadingStylePacks'
    | 'updateFilters'
    | 'navigateToStyleTab'
  >;
}) {
  const { t } = useT();
  const {
    currentPackId,
    setTcgCatalogView,
    tcgCatalogView,
    searchQuery,
    images,
    generateTcgRecipeArt,
    isGenerating,
    processedData,
    gridColumns,
    styleScrollWidth,
    styleScrollRootRef,
    renderPresetCard,
    visibleStyleGroupEntries,
    activeStyleViewMode,
    getPackNameForId,
    getPackIdForPreset,
    styleCategoryEagerBudget,
    activeTheme,
    filteredStylePresets,
  } = model;

  const hasPackComponents = stylePackHasComponents(currentPackId);
  const packComponentsCount = getInstalledStylePackSummary(currentPackId)?.componentsCount;

  return (
    <div className="w-full space-y-6 pb-20">
      {hasPackComponents ? (
        <div
          className="flex w-fit flex-wrap gap-1 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-panel)] p-1"
          role="group"
          aria-label={t('styleBrowser.pack.sections')}
        >
          <Button
            variant="ghost"
            type="button"
            onClick={() => setTcgCatalogView('visual')}
            aria-pressed={tcgCatalogView === 'visual'}
            className="rounded-[var(--wb-radius)] px-3 py-1.5 text-xs font-semibold text-[color:var(--wb-ink)] transition-colors aria-pressed:bg-accent-tint"
          >
            {t('styleBrowser.pack.visualStyles')}
          </Button>
          <Button
            variant="ghost"
            type="button"
            onClick={() => setTcgCatalogView('components')}
            aria-pressed={tcgCatalogView === 'components'}
            className="rounded-[var(--wb-radius)] px-3 py-1.5 text-xs font-semibold text-[color:var(--wb-ink)] transition-colors aria-pressed:bg-accent-tint"
          >
            {packComponentsCount
              ? t('styleBrowser.pack.componentsCount', { count: packComponentsCount })
              : t('styleBrowser.pack.components')}
          </Button>
        </div>
      ) : null}
      {hasPackComponents && tcgCatalogView === 'components' ? (
        <TcgComponentStudio
          packId={currentPackId}
          query={searchQuery}
          images={images}
          onGenerateArtwork={generateTcgRecipeArt}
          isGenerating={isGenerating}
        />
      ) : (
        <>
          {/* FAVORITES SECTION (If any exist in current filter and not in favorites tab) */}
          {processedData.favorites.length > 0 && currentPackId !== FAVORITES_PACK_ID && (
            <StylePresetGroupSection
              key="favorites"
              groupKey="favorites"
              title={t('styleBrowser.group.pinned')}
              presets={processedData.favorites}
              gridColumns={gridColumns}
              scrollRootRef={styleScrollRootRef}
              scrollContainerWidth={styleScrollWidth}
              initiallyVisible
              headerClassName="opacity-100"
              accentClassName="bg-rose-500"
              titleClassName="text-[color:var(--wb-danger)]"
              dividerClassName="bg-linear-to-r from-rose-500/20 to-transparent"
              renderPresetCard={renderPresetCard}
            />
          )}

          {visibleStyleGroupEntries.map(([groupKey, presets], index) => {
            const isFlatStyleGroup =
              activeStyleViewMode === 'flat' && groupKey === STYLE_BROWSER_FLAT_GROUP_KEY;
            const categoryIdentity = isFlatStyleGroup
              ? null
              : resolveStyleCategoryIdentity(currentPackId, groupKey);
            return (
              <StylePresetGroupSection
                key={groupKey}
                groupKey={groupKey}
                showHeader={!isFlatStyleGroup}
                title={
                  isFlatStyleGroup
                    ? t('styleBrowser.group.all')
                    : presets[0]
                      ? `${groupKey.includes(' / ') ? `${getPackNameForId(getPackIdForPreset(presets[0]))} / ` : ''}${getStyleCategoryDisplayName(getPackIdForPreset(presets[0]), presets[0].category || 'General')}`
                      : groupKey
                }
                icon={
                  isFlatStyleGroup || !categoryIdentity ? (
                    <LayoutGrid width={12} height={12} />
                  ) : (
                    <StyleCategoryGlyph iconId={categoryIdentity.iconId} size={12} />
                  )
                }
                presets={presets}
                gridColumns={gridColumns}
                scrollRootRef={styleScrollRootRef}
                scrollContainerWidth={styleScrollWidth}
                initiallyVisible={index < styleCategoryEagerBudget}
                headerClassName=""
                accentClassName={categoryIdentity?.accentClassName ?? activeTheme.bg}
                titleClassName="text-[color:var(--wb-ink)]"
                dividerClassName="bg-[color-mix(in_srgb,var(--wb-ink)_8%,transparent)]"
                renderPresetCard={renderPresetCard}
              />
            );
          })}

          {filteredStylePresets.length === 0 && <StyleCatalogEmptyState model={model} />}
        </>
      )}
    </div>
  );
}

export function StyleCatalogPanel({ model }: { model: StylesBrowserViewModel }) {
  const { t } = useT();
  const {
    standaloneCatalog,
    workflowPromptOnly,
    catalogExpanded,
    catalogRootRef,
    closeStyleCatalog,
    favorites,
    isCatalogSearchOpen,
    handleCloseCatalogSearch,
    handleSelectCatalogPreset,
    handleChooseCompactStyle,
    selectedStyleIds,
    toggleFavorite,
    handleCatalogPrompt,
    styleDetail,
    inspectedStyle,
  } = model;
  const Root = standaloneCatalog ? 'section' : 'dialog';
  const galleryId = useId();
  const [catalogWidth, setCatalogWidth] = useState(0);
  const [galleryPreference, setGalleryPreference] = useWorkbenchPanelSize(
    'style-catalog-gallery',
    360,
  );
  const showDetail = catalogExpanded && Boolean(inspectedStyle);
  const canResize = showDetail && catalogWidth >= 720;
  const galleryMax = Math.max(240, catalogWidth - 380 - 12);
  const galleryWidth = Math.max(240, Math.min(galleryPreference, galleryMax));
  const measureCatalog = useCallback((node: HTMLDivElement | null) => {
    if (!node) return;
    const measure = () => setCatalogWidth(node.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return (
    <div
      className="studio-surface create-side-panel-dialog styles-catalog-panel"
      data-workspace-expanded={catalogExpanded}
      data-style-detail-open={showDetail}
      data-style-detail-split={canResize}
      ref={measureCatalog}
      style={{ '--style-catalog-gallery-width': `${galleryWidth}px` } as React.CSSProperties}
    >
      <Root
        open={standaloneCatalog ? undefined : true}
        ref={(element) => {
          catalogRootRef.current = element;
        }}
        data-style-browser-root
        aria-modal={standaloneCatalog ? undefined : false}
        aria-label={t('styleBrowser.catalogLabel')}
        tabIndex={-1}
        onKeyDown={(event) => {
          if (!standaloneCatalog && event.key === 'Escape' && !event.defaultPrevented) {
            event.preventDefault();
            event.stopPropagation();
            closeStyleCatalog();
          }
        }}
        className="studio-panel-dialog vt-style-browser-surface studio-surface relative flex h-full min-w-0 flex-1 flex-col bg-[color:var(--wb-bg)] outline-none"
      >
        <StyleCatalogHeader model={model} />

        <div id={galleryId} className="style-catalog-content">
          <StyleCatalogFolder model={model} />
        </div>

        {isCatalogSearchOpen && (
          <React.Suspense
            fallback={
              <LazySurfaceFallback
                label={t('styleBrowser.loading.catalog')}
                className="absolute inset-0 z-40 grid place-items-center bg-[color:var(--wb-panel)] text-[color:var(--wb-muted)]"
              />
            }
          >
            <StylePresetCatalogSearchSurface
              workflowPromptOnly={workflowPromptOnly}
              onClose={handleCloseCatalogSearch}
              onSelectPreset={handleSelectCatalogPreset}
              onApplyPreset={handleChooseCompactStyle}
              selectedIds={workflowPromptOnly ? undefined : selectedStyleIds}
              favorites={favorites}
              onToggleFavorite={toggleFavorite}
              onCopyPrompt={(result) => void handleCatalogPrompt(result, 'copy')}
              onUsePrompt={
                workflowPromptOnly ? undefined : (result) => void handleCatalogPrompt(result, 'use')
              }
            />
          </React.Suspense>
        )}
        {canResize && (
          <WorkbenchSplitHandle
            className="style-catalog-divider"
            label={t('styleBrowser.resizeGallery')}
            controls={galleryId}
            size={galleryWidth}
            minSize={240}
            maxSize={galleryMax}
            defaultSize={360}
            onResize={setGalleryPreference}
          />
        )}
        {showDetail && <div className="style-explorer-detail">{styleDetail}</div>}
      </Root>
    </div>
  );
}

function RecentStylesActions({
  recent,
  workspace,
}: {
  recent: StylesBrowserViewModel['recentStyles'];
  workspace: string;
}) {
  const { t } = useT();
  const [confirming, setConfirming] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [failed, setFailed] = useState(false);
  async function clear() {
    setClearing(true);
    setFailed(false);
    try {
      await recent.clear();
    } catch {
      setFailed(true);
    } finally {
      setClearing(false);
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-[color:var(--wb-line)] px-4 py-2 text-xs">
      <span className="flex min-w-0 flex-1 items-center gap-2 [overflow-wrap:anywhere]">
        {getStyleCollectionIcon('clock', 16)}
        {confirming ? t('recentStyles.confirm', { workspace }) : workspace}
      </span>
      {failed && (
        <span className="order-last basis-full text-[color:var(--wb-warning)]" role="alert">
          {t('recentStyles.clearError')}
        </span>
      )}
      {confirming && (
        <Button variant="secondary" size="sm" disabled={clearing} onClick={() => void clear()}>
          {clearing ? t('workspaces.info.loading') : t('recentStyles.clear')}
        </Button>
      )}
      <Button
        variant="secondary"
        size="sm"
        disabled={clearing}
        onClick={() => {
          setFailed(false);
          setConfirming(!confirming);
        }}
      >
        {confirming ? t('confirm.cancel') : t('recentStyles.clear')}
      </Button>
    </div>
  );
}

function StyleCatalogFolder({ model }: { model: StylesBrowserViewModel }) {
  const { t } = useT();
  const {
    searchQuery,
    sortOrder,
    activeStyleViewMode,
    gridColumns,
    currentPackId,
    showFavoritesOnly,
    navigateToStyleTab,
    favorites,
    userStylePresets,
    userStyleError,
    refreshUserStyles,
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
    activeCategory,
  } = model;
  const measureScrollRoot = useCallback(
    (node: HTMLDivElement | null) => {
      styleScrollRootRef.current = node;
      if (!node) return;
      const updateWidth = () => setStyleScrollWidth(node.clientWidth);
      updateWidth();
      const observer = new ResizeObserver(updateWidth);
      observer.observe(node);
      return () => {
        observer.disconnect();
        styleScrollRootRef.current = null;
      };
    },
    [styleScrollRootRef, setStyleScrollWidth],
  );
  return (
    <div
      data-style-folder={currentPackId}
      data-style-category={activeCategory ?? undefined}
      className="flex min-h-0 flex-1 flex-col"
    >
      {currentPackId === USER_STYLE_PACK_ID && userStyleError && userStylePresets.length > 0 ? (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 p-3 text-xs text-[color:var(--wb-warning)] "
        >
          <span>
            {userStyleError} {t('styleBrowser.listIncomplete')}
          </span>
          <Button variant="ghost" type="button" onClick={() => void refreshUserStyles()}>
            {t('startup.retry')}
          </Button>
        </div>
      ) : null}
      {currentPackId === 'collection/recent' && model.recentStyles.hasHistory && (
        <RecentStylesActions
          key={model.recentStyles.workspaceId}
          recent={model.recentStyles}
          workspace={model.projectStyles.workspaceName}
        />
      )}
      <div className="style-catalog-grid">
        {styleRuntimePackLoadRequest.loadAll && !onlyArchivedFavoritesSelected ? (
          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            {unsearchedFavoritesRoute && archivedFavoritePresets.length > 0 ? (
              <div
                ref={measureScrollRoot}
                data-style-archived-favorites
                className="max-h-[38vh] min-h-0 shrink-0 overflow-y-auto px-4 pb-3"
              >
                <StylePresetGroupSection
                  groupKey="archived-favorites"
                  title={t('styleBrowser.archivedFavorites')}
                  presets={archivedFavoritePresets}
                  gridColumns={gridColumns}
                  scrollRootRef={styleScrollRootRef}
                  scrollContainerWidth={styleScrollWidth}
                  initiallyVisible
                  headerClassName=""
                  accentClassName="bg-amber-500"
                  titleClassName="text-[color:var(--wb-muted)]"
                  dividerClassName="bg-[color-mix(in_srgb,var(--wb-ink)_8%,transparent)]"
                  renderPresetCard={renderPresetCard}
                />
              </div>
            ) : null}
            <React.Suspense
              fallback={<LazySurfaceFallback label={t('styleBrowser.loading.styles')} />}
            >
              <PagedStyleCatalog
                query={searchQuery}
                sortOrder={sortOrder}
                favorites={favorites}
                favoritesOnly={showFavoritesOnly || currentPackId === FAVORITES_PACK_ID}
                memberIds={
                  model.activeStyleFamilyId
                    ? (model.activeStyleFamily?.presetIds ?? null)
                    : undefined
                }
                extraIndex={userSearchIndex}
                loadedPacks={loadedStylePacksById}
                userStylePack={userStylePack}
                loadPacks={loadStyleRuntimePacks}
                renderCard={renderPresetCard}
                columns={gridColumns}
                onWidthChange={setStyleScrollWidth}
                grouped={activeStyleViewMode === 'grouped'}
                onClearSearch={() => model.updateFilters({ searchQuery: '' })}
                onShowAll={
                  currentPackId === FAVORITES_PACK_ID
                    ? () => navigateToStyleTab(ALL_STYLE_CARDS_TAB_ID)
                    : undefined
                }
                onSearchAll={
                  model.activeStyleFamilyId || currentPackId === FAVORITES_PACK_ID
                    ? () => navigateToStyleTab(ALL_STYLE_CARDS_TAB_ID, { keepSearch: true })
                    : undefined
                }
              />
            </React.Suspense>
          </div>
        ) : (
          <div
            ref={measureScrollRoot}
            className="min-h-0 min-w-0 overflow-y-auto pb-12 custom-scrollbar"
          >
            <React.Suspense
              fallback={
                <LazySurfaceFallback
                  label={t('styleBrowser.loading.cards')}
                  className="flex min-h-64 items-center justify-center text-[color:var(--wb-muted)]"
                />
              }
            >
              <StyleCatalogGroups model={model} />
            </React.Suspense>
          </div>
        )}
      </div>
    </div>
  );
}

const STYLE_BROWSER_SORT_OPTIONS = [
  { value: 'source', labelKey: 'styleBrowser.sort.source' },
  { value: 'az', labelKey: 'styleBrowser.sort.az' },
  { value: 'za', labelKey: 'styleBrowser.sort.za' },
  { value: 'created_desc', labelKey: 'styleBrowser.sort.createdDesc' },
  { value: 'created_asc', labelKey: 'styleBrowser.sort.createdAsc' },
  { value: 'updated_desc', labelKey: 'styleBrowser.sort.updatedDesc' },
  { value: 'updated_asc', labelKey: 'styleBrowser.sort.updatedAsc' },
] satisfies Array<{ value: StyleBrowserSortOrder; labelKey: TranslationKey }>;
const STYLE_GROUP_VIEWPORT_ROOT_MARGIN = '220px 0px';

const TcgComponentStudio = React.lazy(() =>
  import('./styles/TcgComponentStudio').then((module) => ({ default: module.TcgComponentStudio })),
);

const StylePresetCatalogSearchSurface = React.lazy(() =>
  import('./StylePresetCatalogSearchSurface').then((module) => ({
    default: module.StylePresetCatalogSearchSurface,
  })),
);

const PagedStyleCatalog = React.lazy(() =>
  import('./PagedStyleCatalog').then((module) => ({ default: module.PagedStyleCatalog })),
);
