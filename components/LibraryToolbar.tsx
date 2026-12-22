import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Slider } from '@/components/ui/Slider';
import { formatBytes, formatNumber, useT } from '../lib/i18n';
import type { MessageKey } from '../lib/i18n/en';
import type { LibraryOriginFilter } from '../hooks/useLibraryUrlState';
import { WorkspaceMark } from './workspaces/WorkspaceMark';
import React, { useEffect, useEffectEvent, useState } from 'react';
import {
  IconDownloadFilled as Download,
  IconRefresh as RefreshCw,
  IconTrashFilled as Trash2,
  IconHeart as Heart,
  IconHeartFilled as HeartSolid,
  IconTagFilled as Label,
  IconCube as Cube,
  IconArrowsSort as ArrowUpDown,
  IconLayoutGridFilled as LayoutGrid,
  IconColumns3 as LayoutCollage,
  IconList as LayoutList,
  IconPolaroid as LayoutCards,
  IconSquareCheckFilled as CheckSquare,
  IconSquare as Square,
  IconFolderPlus as FolderPlus,
  IconDots as MoreHoriz,
  IconTextCaption as TitleCaption,
  IconSearch as EmptySearchIcon,
  IconLayoutSidebarRight as SidebarRight,
} from '@tabler/icons-react';
import { ImageTagsMenu, ImageCollectionsMenu } from './ImageCollectionsMenu';
import { LibraryColorMenu } from './LibraryColorMenu';
import { LibraryRankedSearch } from './LibraryRankedSearch';
import { OrganizeSuggestionsDialog } from './OrganizeSuggestionsDialog';
import { Menu, MenuContent, MenuItem, MenuTrigger, MenuRadioGroup, MenuRadioItem } from './ui/menu';
import Tooltip from './StudioTooltip';
import {
  MAX_THUMBNAIL_SIZE,
  MIN_THUMBNAIL_SIZE,
  THUMBNAIL_SIZE_STEP,
  type ImageGridSortOption,
  type ImageGridViewMode,
} from '../lib/imageGridPresentation';
import { clearedLibraryFilters } from './LibraryActiveFilters';
import type { ImageGridModel } from './ImageGrid';

export const IMAGE_GRID_SORT_OPTIONS = [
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

export const IMAGE_GRID_VIEW_OPTIONS = [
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

export function LibraryToolbar({ model }: { model: ImageGridModel }) {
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
