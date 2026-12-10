import { openStudioSettings } from '../../lib/studioSettingsDomains';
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
  IconChevronLeft as ChevronLeft,
  IconChevronRight as ChevronRight,
  IconArrowsMinimize as Collapse,
  IconCopyFilled as Copy,
  IconArrowsMaximize as Expand,
  IconFilterFilled as Filter,
  IconHeart as Heart,
  IconHeartFilled as HeartSolid,
  IconLayoutGridFilled as LayoutGrid,
  IconStack2Filled as Layers,
  IconDots as MoreHoriz,
  IconPencilFilled as PenTool,
  IconPlus as Plus,
  IconSearchFilled as Search,
  IconAdjustmentsHorizontalFilled as SlidersHorizontal,
  IconSparklesFilled as Sparkles,
  IconWandFilled as Wand2,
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
import { Menu, MenuContent, MenuTrigger, MenuItem } from '../ui/menu';
import { LazySurfaceFallback } from '../ui/LazySurfaceFallback';
import { StyleFilterCombobox } from './StyleFilterCombobox';
import { WorkbenchSplitHandle, useWorkbenchPanelSize } from '../ui/WorkbenchSplitHandle';
import { STYLE_BROWSER_FLAT_GROUP_KEY, type StyleBrowserSortOrder } from './styleBrowserRenderPlan';
import {
  STYLE_GRID_DEFAULT_VIEWPORT_HEIGHT_PX,
  createStyleGridVirtualWindow,
  estimateStyleGroupPlaceholderHeight,
  type StyleGridVirtualWindow,
} from './styleGridVirtualization';
import { type StyleRuntimePreset } from './stylesData';
import { getStyleCollectionTabId, STYLE_PACKS_TAB_ID } from './styleTabRouting';
import { USER_STYLE_PACK_ID, USER_STYLE_PACK_NAME } from './userStyleRuntimeAdapter';
import { FAVORITES_PACK_ID, ALL_STYLE_CARDS_TAB_ID } from './styleTabRouting';
import type { StylesBrowserViewModel } from './StylesBrowser';
import { useT } from '../../lib/i18n';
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
          className="style-card-loading rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-panel)]/32 shadow-[inset_0_1px_0_rgba(255,255,255,0.035)]"
        >
          <div className="h-full rounded-[var(--wb-radius)] bg-linear-to-b from-white/[0.035] via-transparent to-black/20" />
        </div>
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
            className={`sticky top-0 z-30 mb-1.5 flex items-center gap-2 border-y border-[color:var(--wb-line)] bg-[color:var(--wb-panel)] px-2 py-1.5 ${headerClassName}`}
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
            <div className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-linear-to-t from-zinc-950/90 to-transparent" />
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
  >;
}) {
  const {
    displayOptionsRef,
    isDisplayOptionsOpen,
    displayOptionsId,
    setIsDisplayOptionsOpen,
    sortOrder,
    updateFilters,
    isGlobalStyleBrowseTab,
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
          render={<Button variant="secondary" size="icon" />}
          ref={displayOptionsRef}
          type="button"
          aria-label="Style display options"
          aria-haspopup="dialog"
          aria-expanded={isDisplayOptionsOpen}
          aria-controls={displayOptionsId}
          data-tooltip="Display options"
          className=" style-catalog-control style-catalog-icon"
        >
          <SlidersHorizontal width={16} height={16} />
        </PopoverTrigger>
        <PopoverContent
          id={displayOptionsId}
          side="bottom"
          align="end"
          aria-label="Style display options"
          className="style-display-options"
        >
          <Field className="style-display-field">
            <FieldLabel aria-label="Sort style cards" className="block min-w-0">
              Sort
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
                    label: String(option.label),
                  })),
                ]
                  .flat()
                  .filter((item) => item != null && typeof item === 'object'),
              ]}
            >
              <SelectTrigger aria-label="Sort style cards">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {STYLE_BROWSER_SORT_OPTIONS.map((option) => (
                  <SelectItem key={option.value} value={String(option.value)}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          {!isGlobalStyleBrowseTab && (
            <div className="style-display-field">
              <span>Layout</span>
              <div className="style-display-layout" role="group" aria-label="Style card layout">
                <Button
                  variant="ghost"
                  type="button"
                  onClick={() => updateFilters({ viewMode: 'grouped' })}
                  aria-label="Show grouped style categories"
                  aria-pressed={activeStyleViewMode === 'grouped'}
                >
                  <Layers width={14} height={14} /> Categories
                </Button>
                <Button
                  variant="ghost"
                  type="button"
                  onClick={() => updateFilters({ viewMode: 'flat' })}
                  aria-label="Show all style cards in one grid"
                  aria-pressed={activeStyleViewMode === 'flat'}
                >
                  <LayoutGrid width={14} height={14} /> Cards
                </Button>
              </div>
            </div>
          )}
          <div className="style-display-field">
            <span>
              Columns <output>{gridColumns}</output>
            </span>
            <Slider
              min={1}
              max={Math.max(1, fitColumns)}
              step={1}
              value={gridColumns}
              aria-label="Style grid columns"
              onValueChange={(nextValue) =>
                (catalogExpanded ? setExplorerColumnPref : setGridColumnPref)(nextValue)
              }
            />
          </div>
          {currentPackId !== FAVORITES_PACK_ID && (
            <Button
              variant="ghost"
              type="button"
              aria-label="Filter favorite styles"
              aria-pressed={showFavoritesOnly}
              onClick={() => toggleFavoritesOnly()}
              className="style-display-favorites"
            >
              {showFavoritesOnly ? (
                <HeartSolid width={15} height={15} />
              ) : (
                <Heart width={15} height={15} />
              )}{' '}
              Favorites only
            </Button>
          )}
        </PopoverContent>
      </Popover>
    </div>
  );
}

function StyleCatalogManagement({
  model,
}: {
  model: Pick<
    StylesBrowserViewModel,
    | 'manageStylesButtonRef'
    | 'manageStylesMenuId'
    | 'isManageStylesOpen'
    | 'setIsManageStylesOpen'
    | 'handleCreateUserStyle'
    | 'handleSaveSelectedStyleBlend'
    | 'canSaveStyleBlend'
    | 'canEditActiveUserStyle'
    | 'handleEditActiveUserStyle'
    | 'handleCloneActiveStyle'
    | 'canCloneActiveStyle'
  >;
}) {
  const {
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
  } = model;

  return (
    <div className="relative">
      <Menu open={isManageStylesOpen} onOpenChange={setIsManageStylesOpen} modal={false}>
        <MenuTrigger
          render={<Button variant="secondary" size="icon" />}
          ref={manageStylesButtonRef}
          type="button"
          aria-haspopup="menu"
          aria-label="Style actions"
          aria-controls={manageStylesMenuId}
          aria-expanded={isManageStylesOpen}
          data-tooltip="Style actions"
          className=" style-catalog-control style-catalog-icon"
        >
          <MoreHoriz width={18} height={18} aria-hidden="true" />
        </MenuTrigger>
        <MenuContent
          id={manageStylesMenuId}
          side="bottom"
          align="end"
          aria-label="Style actions"
          className="grid w-48 gap-1 p-2"
        >
          <MenuItem
            onClick={() => {
              setIsManageStylesOpen(false);
              handleCreateUserStyle();
            }}
            className="studio-ghost-control style-catalog-control style-catalog-menu-action"
            data-style-create-user-style
          >
            <Plus width={15} height={15} /> New style
          </MenuItem>
          <MenuItem
            onClick={() => {
              setIsManageStylesOpen(false);
              handleSaveSelectedStyleBlend();
            }}
            disabled={!canSaveStyleBlend}
            data-style-save-blend
            className="studio-ghost-control style-catalog-control style-catalog-menu-action"
          >
            <Layers width={15} height={15} />
            <span>Save blend</span>
          </MenuItem>

          <MenuItem
            onClick={() => {
              setIsManageStylesOpen(false);
              if (canEditActiveUserStyle) handleEditActiveUserStyle();
              else handleCloneActiveStyle();
            }}
            disabled={!canEditActiveUserStyle && !canCloneActiveStyle}
            data-style-edit-or-clone
            className="studio-ghost-control style-catalog-control style-catalog-menu-action"
          >
            {canEditActiveUserStyle ? (
              <PenTool width={15} height={15} />
            ) : (
              <Copy width={15} height={15} />
            )}
            <span>{canEditActiveUserStyle ? 'Edit style' : 'Clone style'}</span>
          </MenuItem>
        </MenuContent>
      </Menu>
    </div>
  );
}

function StyleCatalogTabs({
  model,
}: {
  model: Pick<
    StylesBrowserViewModel,
    'getStyleTabHash' | 'navigateToStyleTab' | 'isPackLandingOpen' | 'currentPackId'
  >;
}) {
  const { getStyleTabHash, navigateToStyleTab, isPackLandingOpen, currentPackId } = model;

  return (
    <div className="styles-catalog-tabs vt-recipe-tabs vt-style-tabs">
      <div className="styles-catalog-tab-group">
        <Button
          variant="ghost"
          type="button"
          onClick={() => navigateToStyleTab(ALL_STYLE_CARDS_TAB_ID)}
          data-style-tab-url={`#${getStyleTabHash(ALL_STYLE_CARDS_TAB_ID)}`}
          aria-label="Show all styles"
          aria-pressed={!isPackLandingOpen && currentPackId === ALL_STYLE_CARDS_TAB_ID}
          className={styleCatalogTabClass(
            !isPackLandingOpen && currentPackId === ALL_STYLE_CARDS_TAB_ID,
          )}
        >
          <LayoutGrid width={15} height={15} />
          All styles
        </Button>
        <Button
          variant="ghost"
          type="button"
          onClick={() => navigateToStyleTab(STYLE_PACKS_TAB_ID)}
          data-style-tab-url={`#${getStyleTabHash(STYLE_PACKS_TAB_ID)}`}
          aria-label="Show collections"
          aria-pressed={isPackLandingOpen}
          className={styleCatalogTabClass(isPackLandingOpen)}
        >
          <Layers width={15} height={15} />
          Collections
        </Button>
        <Button
          variant="ghost"
          type="button"
          onClick={() => navigateToStyleTab(USER_STYLE_PACK_ID)}
          data-style-pack-id={USER_STYLE_PACK_ID}
          data-style-pack-active={
            !isPackLandingOpen && currentPackId === USER_STYLE_PACK_ID ? 'true' : 'false'
          }
          data-style-tab-url={`#${getStyleTabHash(USER_STYLE_PACK_ID)}`}
          aria-label={`Show ${USER_STYLE_PACK_NAME}`}
          aria-pressed={!isPackLandingOpen && currentPackId === USER_STYLE_PACK_ID}
          className={styleCatalogTabClass(
            !isPackLandingOpen && currentPackId === USER_STYLE_PACK_ID,
          )}
        >
          <Sparkles width={15} height={15} />
          {USER_STYLE_PACK_NAME}
        </Button>
        <Button
          variant="ghost"
          type="button"
          onClick={() => navigateToStyleTab(FAVORITES_PACK_ID)}
          data-style-tab-url={`#${getStyleTabHash(FAVORITES_PACK_ID)}`}
          aria-label="Show favorite styles"
          aria-pressed={!isPackLandingOpen && currentPackId === FAVORITES_PACK_ID}
          className={styleCatalogTabClass(
            !isPackLandingOpen && currentPackId === FAVORITES_PACK_ID,
          )}
        >
          {!isPackLandingOpen && currentPackId === FAVORITES_PACK_ID ? (
            <HeartSolid width={15} height={15} />
          ) : (
            <Heart width={15} height={15} />
          )}
          Favorites
        </Button>
      </div>
    </div>
  );
}

function StyleCatalogHeader({
  model,
}: {
  model: Pick<
    StylesBrowserViewModel,
    | 'standaloneCatalog'
    | 'workflowPromptOnly'
    | 'onReturnToCreate'
    | 'catalogExpanded'
    | 'searchQuery'
    | 'isPackLandingOpen'
    | 'applyStyleTab'
    | 'writeStyleTabHash'
    | 'updateFilters'
    | 'openStyleCatalog'
    | 'closeStyleCatalog'
    | 'selectedStyles'
    | 'displayOptionsRef'
    | 'isDisplayOptionsOpen'
    | 'displayOptionsId'
    | 'setIsDisplayOptionsOpen'
    | 'sortOrder'
    | 'isGlobalStyleBrowseTab'
    | 'activeStyleViewMode'
    | 'gridColumns'
    | 'fitColumns'
    | 'setExplorerColumnPref'
    | 'setGridColumnPref'
    | 'currentPackId'
    | 'showFavoritesOnly'
    | 'toggleFavoritesOnly'
    | 'manageStylesButtonRef'
    | 'manageStylesMenuId'
    | 'isManageStylesOpen'
    | 'setIsManageStylesOpen'
    | 'handleCreateUserStyle'
    | 'handleSaveSelectedStyleBlend'
    | 'canSaveStyleBlend'
    | 'canEditActiveUserStyle'
    | 'handleEditActiveUserStyle'
    | 'handleCloneActiveStyle'
    | 'canCloneActiveStyle'
    | 'navigateToStyleTab'
    | 'getStyleTabHash'
  >;
}) {
  const { t } = useT();
  const {
    standaloneCatalog,
    workflowPromptOnly,
    onReturnToCreate,
    catalogExpanded,
    searchQuery,
    isPackLandingOpen,
    applyStyleTab,
    writeStyleTabHash,
    updateFilters,
    openStyleCatalog,
    closeStyleCatalog,
    selectedStyles,
  } = model;
  const selectionCount = workflowPromptOnly ? 0 : selectedStyles.length;
  const finishCatalog = standaloneCatalog
    ? selectionCount > 0
      ? onReturnToCreate
      : undefined
    : catalogExpanded
      ? closeStyleCatalog
      : undefined;

  const search = (
    <div className="styles-catalog-search">
      <Input
        leading={<Search width={15} height={15} aria-hidden="true" />}
        containerClassName="styles-catalog-search-well"
        type="search"
        aria-label="Search styles"
        placeholder="Search styles…"
        value={searchQuery}
        onClear={
          searchQuery
            ? () => {
                updateFilters({ searchQuery: '' });
              }
            : undefined
        }
        clearLabel="Clear search"
        onChange={(event) => {
          const nextQuery = event.target.value;
          if (isPackLandingOpen) {
            applyStyleTab(ALL_STYLE_CARDS_TAB_ID, {
              browserStatePatch: { searchQuery: nextQuery },
            });
            writeStyleTabHash(ALL_STYLE_CARDS_TAB_ID);
          } else updateFilters({ searchQuery: nextQuery });
        }}
      />
    </div>
  );

  return (
    <div className="styles-catalog-chrome">
      <div className="styles-catalog-header" data-search-inline={standaloneCatalog || undefined}>
        {standaloneCatalog && <h2 className="styles-catalog-title">Styles</h2>}
        <StyleCatalogTabs model={model} />
        {/* The full Styles view keeps search in the title row; the docked panel gives it its own row. */}
        {standaloneCatalog && search}
        <div className="styles-catalog-actions">
          {!standaloneCatalog && (
            <Button
              variant="ghost"
              size="icon"
              type="button"
              onClick={() => openStyleCatalog(!catalogExpanded)}
              aria-label={catalogExpanded ? 'Collapse style catalog' : 'Expand style catalog'}
              aria-pressed={catalogExpanded}
              data-tooltip={catalogExpanded ? 'Dock panel' : 'Expand explorer'}
              className="style-catalog-control style-catalog-icon"
            >
              {catalogExpanded ? (
                <Collapse width={15} height={15} />
              ) : (
                <Expand width={15} height={15} />
              )}
            </Button>
          )}
          {!isPackLandingOpen && <StyleCatalogDisplayOptions model={model} />}
          {standaloneCatalog && !isPackLandingOpen && (
            <Button
              variant="secondary"
              type="button"
              className="styles-catalog-text-action"
              onClick={() => openStudioSettings('extensions')}
            >
              Manage packs
            </Button>
          )}
          <StyleCatalogManagement model={model} />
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
          {!standaloneCatalog && (
            <Button
              variant="ghost"
              size="icon"
              type="button"
              data-close-style-catalog
              aria-label="Close style catalog"
              data-tooltip="Close"
              onClick={closeStyleCatalog}
              className="style-catalog-control style-catalog-icon"
            >
              <X width={15} height={15} />
            </Button>
          )}
        </div>
      </div>
      {!standaloneCatalog && <div className="styles-catalog-toolbar">{search}</div>}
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
    | 'userStyleError'
    | 'refreshUserStyles'
    | 'isLoadingUserStyles'
    | 'normalizedStyleSearchQuery'
    | 'handleCreateUserStyle'
    | 'isLoadingStylePacks'
  >;
}) {
  const {
    currentPackId,
    styleRuntimeError,
    retryStylePacks,
    userStyleError,
    refreshUserStyles,
    isLoadingUserStyles,
    normalizedStyleSearchQuery,
    handleCreateUserStyle,
    isLoadingStylePacks,
  } = model;

  return (
    <div className="h-64 flex flex-col items-center justify-center text-[color:var(--wb-dim)] gap-4">
      {currentPackId !== USER_STYLE_PACK_ID && styleRuntimeError ? (
        <>
          <Filter width={32} height={32} className="opacity-20" />
          <span className="text-xs font-bold tracking-normal">Could not load this style pack</span>
          <Button
            variant="ghost"
            type="button"
            onClick={retryStylePacks}
            className="flex h-9 items-center gap-2 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color-mix(in_srgb,var(--wb-ink)_6%,transparent)] px-3 text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-ink)] transition-colors hover:bg-[color-mix(in_srgb,var(--wb-ink)_8%,transparent)] hover:text-[color:var(--wb-ink)]"
          >
            <Wand2 width={13} height={13} />
            Retry
          </Button>
        </>
      ) : currentPackId === USER_STYLE_PACK_ID && userStyleError ? (
        <>
          <Filter width={32} height={32} className="opacity-20" />
          <span className="text-xs font-bold tracking-normal">Could not load styles</span>
          <Button
            variant="ghost"
            type="button"
            onClick={() => void refreshUserStyles()}
            className="flex h-9 items-center gap-2 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color-mix(in_srgb,var(--wb-ink)_6%,transparent)] px-3 text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-ink)] transition-colors hover:bg-[color-mix(in_srgb,var(--wb-ink)_8%,transparent)] hover:text-[color:var(--wb-ink)]"
          >
            <Wand2 width={13} height={13} />
            Retry
          </Button>
        </>
      ) : currentPackId === USER_STYLE_PACK_ID &&
        !isLoadingUserStyles &&
        normalizedStyleSearchQuery.length === 0 ? (
        <>
          <Sparkles width={32} height={32} className="opacity-30 text-[color:var(--wb-info)] " />
          <span className="text-xs font-bold tracking-normal text-[color:var(--wb-muted)]">
            No custom styles yet
          </span>
          <Button
            variant="ghost"
            type="button"
            onClick={handleCreateUserStyle}
            className="flex h-9 items-center gap-2 rounded-[var(--wb-radius)] border border-sky-400/2 bg-sky-500/10 px-3 text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-info)]  transition-colors hover:bg-sky-500/16"
          >
            <Plus width={13} height={13} />
            Create Style
          </Button>
        </>
      ) : (
        <>
          <Filter width={32} height={32} className="opacity-20" />
          <span className="text-xs font-bold tracking-normal">
            {isLoadingUserStyles || isLoadingStylePacks
              ? 'Loading styles'
              : 'No styles found matching criteria'}
          </span>
        </>
      )}
    </div>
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
    | 'userStyleError'
    | 'refreshUserStyles'
    | 'isLoadingUserStyles'
    | 'normalizedStyleSearchQuery'
    | 'handleCreateUserStyle'
    | 'isLoadingStylePacks'
  >;
}) {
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
          aria-label="Pack component sections"
        >
          <Button
            variant="ghost"
            type="button"
            onClick={() => setTcgCatalogView('visual')}
            aria-pressed={tcgCatalogView === 'visual'}
            className="rounded-[var(--wb-radius)] px-3 py-1.5 text-xs font-semibold text-[color:var(--wb-ink)] transition-colors aria-pressed:bg-[color-mix(in_srgb,var(--wb-ink)_12%,transparent)]"
          >
            Visual styles
          </Button>
          <Button
            variant="ghost"
            type="button"
            onClick={() => setTcgCatalogView('components')}
            aria-pressed={tcgCatalogView === 'components'}
            className="rounded-[var(--wb-radius)] px-3 py-1.5 text-xs font-semibold text-[color:var(--wb-ink)] transition-colors aria-pressed:bg-[color-mix(in_srgb,var(--wb-ink)_12%,transparent)]"
          >
            {packComponentsCount ? `Components · ${packComponentsCount}` : 'Components'}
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
              title="Pinned / Favorites"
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
                    ? 'All Styles'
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
                titleClassName={categoryIdentity?.titleClassName ?? 'text-[color:var(--wb-ink)]'}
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

export function StyleCatalogPanel({
  model,
}: {
  model: Pick<
    StylesBrowserViewModel,
    | 'standaloneCatalog'
    | 'workflowPromptOnly'
    | 'onReturnToCreate'
    | 'catalogExpanded'
    | 'catalogRootRef'
    | 'closeStyleCatalog'
    | 'searchQuery'
    | 'isPackLandingOpen'
    | 'applyStyleTab'
    | 'writeStyleTabHash'
    | 'updateFilters'
    | 'openStyleCatalog'
    | 'selectedStyles'
    | 'displayOptionsRef'
    | 'isDisplayOptionsOpen'
    | 'displayOptionsId'
    | 'setIsDisplayOptionsOpen'
    | 'sortOrder'
    | 'isGlobalStyleBrowseTab'
    | 'activeStyleViewMode'
    | 'gridColumns'
    | 'fitColumns'
    | 'setExplorerColumnPref'
    | 'setGridColumnPref'
    | 'currentPackId'
    | 'showFavoritesOnly'
    | 'toggleFavoritesOnly'
    | 'manageStylesButtonRef'
    | 'manageStylesMenuId'
    | 'isManageStylesOpen'
    | 'setIsManageStylesOpen'
    | 'handleCreateUserStyle'
    | 'handleSaveSelectedStyleBlend'
    | 'canSaveStyleBlend'
    | 'canEditActiveUserStyle'
    | 'handleEditActiveUserStyle'
    | 'handleCloneActiveStyle'
    | 'canCloneActiveStyle'
    | 'navigateToStyleTab'
    | 'favorites'
    | 'userStylePresets'
    | 'isStyleNavigationPanelOpen'
    | 'getStyleTabHash'
    | 'prefetchStyleTab'
    | 'toggleStylePanel'
    | 'userStyleError'
    | 'refreshUserStyles'
    | 'previousStyleTab'
    | 'currentStyleTabId'
    | 'styleTabNavigationItems'
    | 'nextStyleTab'
    | 'styleRuntimePackLoadRequest'
    | 'onlyArchivedFavoritesSelected'
    | 'unsearchedFavoritesRoute'
    | 'archivedFavoritePresets'
    | 'styleScrollRootRef'
    | 'styleScrollWidth'
    | 'renderPresetCard'
    | 'userSearchIndex'
    | 'loadedStylePacksById'
    | 'userStylePack'
    | 'loadStyleRuntimePacks'
    | 'setStyleScrollWidth'
    | 'styleRecipeNavigationSections'
    | 'styleCategories'
    | 'activeCategory'
    | 'chooseStyleCategory'
    | 'setTcgCatalogView'
    | 'tcgCatalogView'
    | 'images'
    | 'generateTcgRecipeArt'
    | 'isGenerating'
    | 'processedData'
    | 'visibleStyleGroupEntries'
    | 'getPackNameForId'
    | 'getPackIdForPreset'
    | 'styleCategoryEagerBudget'
    | 'activeTheme'
    | 'filteredStylePresets'
    | 'styleRuntimeError'
    | 'retryStylePacks'
    | 'isLoadingUserStyles'
    | 'normalizedStyleSearchQuery'
    | 'isLoadingStylePacks'
    | 'isCatalogSearchOpen'
    | 'handleCloseCatalogSearch'
    | 'handleSelectCatalogPreset'
    | 'handleChooseCompactStyle'
    | 'selectedStyleIds'
    | 'toggleFavorite'
    | 'handleCatalogPrompt'
    | 'styleDetail'
    | 'inspectedStyle'
    | 'projectStyles'
  >;
}) {
  const {
    standaloneCatalog,
    workflowPromptOnly,
    catalogExpanded,
    catalogRootRef,
    closeStyleCatalog,
    isPackLandingOpen,
    navigateToStyleTab,
    favorites,
    userStylePresets,
    isStyleNavigationPanelOpen,
    getStyleTabHash,
    prefetchStyleTab,
    toggleStylePanel,
    isCatalogSearchOpen,
    handleCloseCatalogSearch,
    handleSelectCatalogPreset,
    handleChooseCompactStyle,
    selectedStyleIds,
    toggleFavorite,
    handleCatalogPrompt,
    styleDetail,
    inspectedStyle,
    projectStyles,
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
  const navigateFromLanding = (tabId: string) => {
    if (document.activeElement?.closest('.style-navigation-tree, .style-filter-combobox')) {
      catalogRootRef.current?.focus({ preventScroll: true });
    }
    navigateToStyleTab(tabId);
  };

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
        aria-label="Style catalog"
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
          {isPackLandingOpen ? (
            <React.Suspense
              fallback={
                <LazySurfaceFallback
                  label="Loading collections"
                  className="flex flex-1 items-center justify-center bg-[color:var(--wb-panel)]/40 text-[color:var(--wb-muted)]"
                />
              }
            >
              <StyleCollectionsLandingSurface
                favoritesCount={favorites.length}
                userStyleCount={userStylePresets.length}
                isNavigationPanelOpen={isStyleNavigationPanelOpen}
                getCollectionTabId={getStyleCollectionTabId}
                getStyleTabHash={getStyleTabHash}
                onNavigateToStyleTab={navigateFromLanding}
                onPrefetchStyleTab={prefetchStyleTab}
                onToggleNavigationPanel={() => toggleStylePanel('navigation')}
                projectStyles={projectStyles}
              />
            </React.Suspense>
          ) : (
            <StyleCatalogFolder model={model} />
          )}
        </div>

        {isCatalogSearchOpen && (
          <React.Suspense
            fallback={
              <LazySurfaceFallback
                label="Loading catalog"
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
            label="Resize style gallery"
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

function StyleCatalogFolder({
  model,
}: {
  model: React.ComponentProps<typeof StyleCatalogPanel>['model'];
}) {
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
    isStyleNavigationPanelOpen,
    toggleStylePanel,
    userStyleError,
    refreshUserStyles,
    currentStyleTabId,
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
    activeCategory,
    chooseStyleCategory,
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
          <span>{userStyleError} The list may be incomplete.</span>
          <Button variant="ghost" type="button" onClick={() => void refreshUserStyles()}>
            Retry
          </Button>
        </div>
      ) : null}
      {/* Pack Header Info + Category Filter */}
      {!model.isGlobalStyleBrowseTab || model.activeCategory ? (
        <div
          data-nav-open={isStyleNavigationPanelOpen ? 'true' : 'false'}
          className={`style-folder-heading grid min-h-10 min-w-0 items-center gap-3 border-b border-[color:var(--wb-line)] px-3 py-1.5 sm:px-4 ${
            isStyleNavigationPanelOpen ? 'lg:hidden' : 'lg:grid-cols-[40px_minmax(0,1fr)]'
          }`}
        >
          <div className="hidden lg:block" aria-hidden="true" />
          <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
            <StyleCategoryNavigation model={model} />
          </div>
        </div>
      ) : null}

      <div
        className={`style-folder-layout grid min-h-0 min-w-0 flex-1 gap-4 px-4 py-3 sm:px-5 2xl:px-6 ${
          isStyleNavigationPanelOpen
            ? 'lg:grid-cols-[260px_minmax(0,1fr)]'
            : 'lg:grid-cols-[40px_minmax(0,1fr)]'
        }`}
      >
        {isStyleNavigationPanelOpen ? (
          <React.Suspense
            fallback={
              <LazySurfaceFallback label="Loading style map" className="hidden min-h-0 lg:flex" />
            }
          >
            <StyleRecipeNavigationPanel
              sections={styleRecipeNavigationSections}
              activeTabId={currentStyleTabId}
              categories={styleCategories}
              activeCategory={activeCategory}
              onOpen={navigateToStyleTab}
              onChooseCategory={chooseStyleCategory}
              onClose={() => toggleStylePanel('navigation')}
            />
          </React.Suspense>
        ) : (
          <aside
            data-style-detail-navigation-rail
            className="hidden min-h-0 min-w-0 items-start justify-center rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-panel)]/70 p-1.5 lg:flex"
          >
            <Button
              variant="ghost"
              type="button"
              onClick={() => toggleStylePanel('navigation')}
              data-style-detail-navigation-toggle
              aria-label="Show style map"
              data-tooltip="Show style map"
              className="flex size-[30px] min-h-0 min-w-0 items-center justify-center rounded-[var(--wb-radius)] text-[color:var(--wb-muted)] transition-colors hover:bg-[color-mix(in_srgb,var(--wb-ink)_8%,transparent)] hover:text-[color:var(--wb-ink)]"
            >
              <ChevronRight width={14} height={14} />
            </Button>
          </aside>
        )}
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
                  title="Archived favorites"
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
            <React.Suspense fallback={<LazySurfaceFallback label="Loading styles" />}>
              <PagedStyleCatalog
                query={searchQuery}
                sortOrder={sortOrder}
                favorites={favorites}
                favoritesOnly={showFavoritesOnly || currentPackId === FAVORITES_PACK_ID}
                extraIndex={userSearchIndex}
                loadedPacks={loadedStylePacksById}
                userStylePack={userStylePack}
                loadPacks={loadStyleRuntimePacks}
                renderCard={renderPresetCard}
                columns={gridColumns}
                onWidthChange={setStyleScrollWidth}
                grouped={activeStyleViewMode === 'grouped'}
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
                  label="Loading style cards"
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

function StyleCategoryNavigation({
  model,
}: {
  model: React.ComponentProps<typeof StyleCatalogFolder>['model'];
}) {
  const {
    navigateToStyleTab,
    previousStyleTab,
    currentStyleTabId,
    styleTabNavigationItems,
    nextStyleTab,
    styleCategories,
    activeCategory,
    chooseStyleCategory,
  } = model;
  const categoryIndex = styleCategories.findIndex((category) => category.id === activeCategory);
  const browsingCategory = categoryIndex >= 0;
  const previous = browsingCategory ? styleCategories[categoryIndex - 1] : previousStyleTab;
  const next = browsingCategory ? styleCategories[categoryIndex + 1] : nextStyleTab;
  const adjacentScope = browsingCategory ? 'category' : 'style folder';
  const selectAdjacent = (destination: typeof previous) => {
    if (!destination) return;
    if (browsingCategory) chooseStyleCategory(destination.id);
    else navigateToStyleTab(destination.id);
  };
  return (
    <div className="styles-category-navigation">
      <Button
        variant="ghost"
        size="icon"
        type="button"
        onClick={() => selectAdjacent(previous)}
        disabled={!previous}
        data-style-tab-previous
        aria-label={`Previous ${adjacentScope}`}
        data-tooltip={previous ? `Previous: ${previous.label}` : undefined}
      >
        <ChevronLeft width={15} height={15} />
      </Button>
      <StyleFilterCombobox
        className="styles-catalog-map-select"
        label="Browse collections, packs and categories"
        value={activeCategory ? `category:${activeCategory}` : currentStyleTabId}
        options={[
          ...styleTabNavigationItems.map((item) => ({
            value: item.id,
            label: item.label,
            description: item.description,
            icon: item.icon,
          })),
          ...styleCategories.map((category) => ({
            value: `category:${category.id}`,
            label: category.label,
            description: 'Category in this pack or collection',
            count: category.count,
          })),
        ]}
        onChange={(value) => {
          if (value.startsWith('category:')) chooseStyleCategory(value.slice('category:'.length));
          else navigateToStyleTab(value);
        }}
      />
      <Button
        variant="ghost"
        size="icon"
        type="button"
        onClick={() => selectAdjacent(next)}
        disabled={!next}
        data-style-tab-next
        aria-label={`Next ${adjacentScope}`}
        data-tooltip={next ? `Next: ${next.label}` : undefined}
      >
        <ChevronRight width={15} height={15} />
      </Button>
    </div>
  );
}

function styleCatalogTabClass(active: boolean) {
  return `styles-catalog-tab${active ? ' is-active' : ''}`;
}

const STYLE_BROWSER_SORT_OPTIONS = [
  { value: 'source', label: 'Source' },
  { value: 'az', label: 'Name A-Z' },
  { value: 'za', label: 'Name Z-A' },
  { value: 'created_desc', label: 'Created New' },
  { value: 'created_asc', label: 'Created Old' },
  { value: 'updated_desc', label: 'Updated New' },
  { value: 'updated_asc', label: 'Updated Old' },
] satisfies Array<{ value: StyleBrowserSortOrder; label: string }>;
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

const StyleCollectionsLandingSurface = React.lazy(() =>
  import('./StyleCollectionsLandingSurface').then((module) => ({
    default: module.StyleCollectionsLandingSurface,
  })),
);

const StyleRecipeNavigationPanel = React.lazy(() =>
  import('./StyleRecipeNavigationPanel').then((module) => ({
    default: module.StyleRecipeNavigationPanel,
  })),
);
