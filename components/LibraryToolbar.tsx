import { Button } from '@/components/ui/button';
import { formatBytes, formatNumber, useT } from '../lib/i18n';
import { WorkspaceMark } from './workspaces/WorkspaceMark';
import React, { useState } from 'react';
import {
  IconDownloadFilled as Download,
  IconRefresh as RefreshCw,
  IconTrashFilled as Trash2,
  IconHeart as Heart,
  IconHeartFilled as HeartSolid,
  IconSquareCheckFilled as CheckSquare,
  IconSquare as Square,
  IconFolderPlus as FolderPlus,
  IconChevronDown as ChevronDown,
  IconDots as MoreHoriz,
  IconSearch as EmptySearchIcon,
} from '@tabler/icons-react';
import { ImageTagsMenu, ImageCollectionsMenu } from './ImageCollectionsMenu';
import { LibraryColorMenu } from './LibraryColorMenu';
import { LibraryOriginMenu } from './LibraryOriginMenu';
import { LibraryViewMenu } from './LibraryViewMenu';
import { LibrarySearchField } from './LibrarySearchField';
import { LibraryRankedSearch } from './LibraryRankedSearch';
import { OrganizeSuggestionsDialog } from './OrganizeSuggestionsDialog';
import { SmartCollectionDialog } from './SmartCollectionDialog';
import { Menu, MenuContent, MenuItem, MenuTrigger, MenuRadioGroup, MenuRadioItem } from './ui/menu';
import Tooltip from './StudioTooltip';
import { clearedLibraryFilters, LibraryFilterStatus } from './LibraryActiveFilters';
import type { ImageGridModel } from './ImageGrid';

export function LibraryToolbar({ model }: { model: ImageGridModel }) {
  const { t } = useT();
  const { searchQuery, onLibraryFiltersChange, sortOrder } = model;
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
  const [savingFilters, setSavingFilters] = useState(false);
  const canSaveFilters =
    !model.isTrash &&
    !model.isAllWorkspaces &&
    !model.ranked &&
    model.filterChips.some((chip) => !['origin', 'collection', 'models'].includes(chip.id));
  // A smart rule has no field for these three.
  const unsaved = [
    model.showModelsOnly && t('library.models'),
    model.originFilter === 'input' && t('library.origin.input'),
    model.collectionId && t('library.filters.oneCollection'),
  ].filter(Boolean);
  const result = {
    count: model.isCatalogLoading || model.catalogError ? null : model.totalCount,
    onSave: canSaveFilters ? () => setSavingFilters(true) : undefined,
    saveBlocked: unsaved.length
      ? t('library.filters.saveBlocked', { filters: unsaved.join(', ') })
      : undefined,
  };
  return (
    <div
      className="library-toolbar studio-bar"
      data-trash={model.isTrash || undefined}
      aria-label={t('library.controls')}
    >
      <div className="library-find" data-similar={similar ? '' : undefined}>
        {!model.ranked && (
          <>
            <EmptySearchIcon className="library-search-icon" size={16} aria-hidden="true" />
            <LibrarySearchField
              query={searchQuery}
              tagColors={model.tagColors}
              extraChips={model.filterChips.filter((chip) =>
                ['unorganized', 'models'].includes(chip.id),
              )}
              onCommit={(q) => onLibraryFiltersChange({ q })}
              onRemoveChip={(chip) => onLibraryFiltersChange(chip.remove)}
            />
          </>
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
      <div role="group" aria-label={t('library.tools.filter')} className="library-filters">
        {model.isTrash ? (
          <Menu modal={false}>
            <MenuTrigger
              render={<Button variant="ghost" size="sm" />}
              type="button"
              aria-label={t('library.trash.filterWorkspace')}
              className="library-tool library-filter-key"
              data-active={model.trashWorkspace ? '' : undefined}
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
                  <span className="library-filter-value">
                    {liveWs?.name || summaryWs?.name || selectedId}
                  </span>
                );
              })()}
              <ChevronDown aria-hidden="true" className="library-filter-chevron" />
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
        ) : (
          <>
            <LibraryOriginMenu
              scopeKey={model.workspaceId}
              origin={model.originFilter}
              unorganized={model.showUnorganizedOnly}
              models={model.showModelsOnly}
              revision={String(model.totalCount)}
              counts={model.viewCounts}
              result={result}
              onChange={onLibraryFiltersChange}
            />
            <ImageTagsMenu
              workspaceId={model.workspaceId}
              query={searchQuery}
              result={result}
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
              result={result}
              onOpenCollection={(collection) =>
                model.onLibraryFiltersChange({ collection, unorganized: false, origin: 'all' })
              }
              onCatalogChanged={model.onRetryCatalog}
            />
            <LibraryColorMenu
              color={model.colorFilter}
              pending={model.colorFilter || sortOrder === 'color' ? model.catalogColorPending : 0}
              result={result}
              onColorChange={(color) => onLibraryFiltersChange({ color })}
            />
          </>
        )}
        <ToolbarToggle
          label={t('library.favorites')}
          icon={
            model.showFavoritesOnly ? (
              <HeartSolid width={16} height={16} />
            ) : (
              <Heart width={16} height={16} />
            )
          }
          pressed={model.showFavoritesOnly}
          onPress={() => onLibraryFiltersChange({ favorites: !model.showFavoritesOnly })}
        />
        <LibraryFilterStatus
          chips={model.filterChips}
          shown={result.count}
          total={model.viewCounts?.all ?? null}
          onClear={() =>
            onLibraryFiltersChange(clearedLibraryFilters(model.isTrash, model.viewCounts))
          }
        />
      </div>
      <div className="library-toolbar-actions" role="toolbar" aria-label={t('library.actions')}>
        <LibraryViewMenu model={model} />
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
      {savingFilters && canSaveFilters && (
        <SmartCollectionDialog
          workspaceId={model.workspaceId}
          query={searchQuery}
          favorites={model.showFavoritesOnly}
          unorganized={model.showUnorganizedOnly}
          color={model.colorFilter}
          onClose={() => setSavingFilters(false)}
          onSaved={(collection) => {
            setSavingFilters(false);
            // The collection holds the filters now, so it opens without them on top.
            onLibraryFiltersChange({
              ...clearedLibraryFilters(false, null),
              collection: collection.id,
              origin: 'all',
            });
          }}
        />
      )}
    </div>
  );
}

/** A latching icon of the Library toolbar. */
function ToolbarToggle({
  label,
  icon,
  disabled = false,
  pressed,
  onPress,
}: {
  label: string;
  icon: React.ReactNode;
  disabled?: boolean;
  pressed: boolean;
  onPress: () => void;
}) {
  return (
    <Tooltip content={label} position="bottom">
      <Button
        variant="ghost"
        size="sm"
        type="button"
        disabled={disabled}
        aria-label={label}
        aria-pressed={pressed}
        onClick={onPress}
        className="library-tool library-icon-key"
      >
        {icon}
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
  const canExport = imageCount > 0 && !model.isPartialCatalog;
  return (
    <div className="library-actions">
      <ToolbarToggle
        label={
          isAllSelected || totalCount === 0
            ? t('library.deselectAll')
            : t('library.selectAll', { count: formatNumber(totalCount) })
        }
        icon={
          isAllSelected ? <CheckSquare width={16} height={16} /> : <Square width={16} height={16} />
        }
        disabled={!canSelect}
        pressed={isAllSelected}
        onPress={() => {
          if (isAllSelected || totalCount === 0) onDeselectAll();
          else void onSelectAllByQuery();
        }}
      />
      {showMenu && (
        <Menu modal={false}>
          <Tooltip content={t('library.actions')} position="bottom">
            <MenuTrigger
              render={<Button variant="ghost" size="sm" />}
              type="button"
              disabled={!canExport && !canSuggest}
              aria-label={t('library.actions')}
              className="library-tool library-icon-key"
            >
              <MoreHoriz width={16} height={16} />
            </MenuTrigger>
          </Tooltip>
          <MenuContent side="bottom" align="end" className="w-max p-1.5">
            {showSuggest && (
              <MenuItem
                disabled={!canSuggest}
                onClick={() => setSuggestionsWorkspace(model.workspaceId)}
              >
                <FolderPlus width={15} height={15} />
                <span>{t('library.suggestMenu')}</span>
              </MenuItem>
            )}
            <MenuItem
              disabled={model.isExporting || !canExport}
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
                disabled={!canExport}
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
