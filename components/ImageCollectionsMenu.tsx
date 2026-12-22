import Tooltip from './StudioTooltip';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { organizeWithUndo } from '../hooks/useCatalogOrganization';
import React, { useEffect, useRef, useState } from 'react';
import {
  IconFolderFilled as Folder,
  IconSettings as Settings,
  IconSparkles as Sparkles,
  IconTagFilled as Tag,
} from '@tabler/icons-react';
import {
  useCatalogOrganization,
  summarizeOrganizeCounts,
  undoOrganization,
} from '../hooks/useCatalogOrganization';
import {
  parseCatalogSearch,
  formatCatalogSearchTag,
  type CatalogColorName,
  type CatalogCollection,
  type CatalogOrganizeHistoryEntry,
} from '../packages/shared/src';
import { openStudioSettings } from '../lib/studioSettingsDomains';
import { useWorkspaceState } from '../contexts/WorkspaceContext';
import { formatDateTime, formatNumber, formatTime, useT } from '../lib/i18n';
import { OrganizationCreatePopover } from './OrganizationCreatePopover';
import { LibraryFilterMenu, type LibraryFilterResult } from './LibraryFilterMenu';
import {
  deleteCatalogCollection,
  notifyCatalogOrganizationChanged,
  listCatalogOrganizeHistory,
  CATALOG_ORGANIZATION_CHANGED,
} from '../services/studio-api/catalog';
import { ConfirmationModal } from './ConfirmationModal';
import { SmartCollectionDialog } from './SmartCollectionDialog';

const EMPTY_IMAGE_IDS: string[] = [];

/** The time for a change of today, the date as well for an older one. */
function formatHistoryTime(createdAt: string) {
  const time = { hour: '2-digit', minute: '2-digit' } as const;
  return new Date(createdAt).toDateString() === new Date().toDateString()
    ? formatTime(createdAt, time)
    : formatDateTime(createdAt, { day: 'numeric', month: 'short', ...time });
}

function OrganizationMenuFooter({
  history,
  historyError,
  active,
  selectedImageIds,
  busy,
  onChange,
  onDelete,
  onEditRules,
}: {
  history: CatalogOrganizeHistoryEntry[];
  historyError: string;
  active: CatalogCollection | undefined;
  selectedImageIds: string[];
  busy: boolean;
  onChange: (action: () => Promise<unknown>) => Promise<void>;
  onDelete: () => void;
  onEditRules: () => void;
}) {
  const { t } = useT();
  // Only the newest change that still stands can be undone.
  const newest = history.find((change) => !change.undoneAt);
  return (
    <>
      {historyError && <p role="alert">{historyError}</p>}
      {history.length > 0 && (
        <details className="studio-disclosure organization-history">
          <summary>{t('library.organize.recent')}</summary>
          <ul>
            {history.slice(0, 5).map((entry) => {
              const summary = summarizeOrganizeCounts(entry.counts);
              return (
                <li key={entry.operationId} data-undone={entry.undoneAt ? '' : undefined}>
                  <p>{summary}</p>
                  <small>
                    <time dateTime={entry.createdAt}>{formatHistoryTime(entry.createdAt)}</time>
                    {' · '}
                    {entry.source === 'ui'
                      ? t('library.organize.you')
                      : t('library.organize.agent')}
                  </small>
                  {entry.undoneAt ? (
                    <span>{t('library.organize.undone')}</span>
                  ) : (
                    newest?.operationId === entry.operationId && (
                      <Button
                        variant="ghost"
                        size="sm"
                        type="button"
                        disabled={busy}
                        aria-label={t('library.organize.undoLabel', { summary })}
                        onClick={() =>
                          void onChange(() => undoOrganization(entry.operationId, summary))
                        }
                      >
                        {t('library.organize.undo')}
                      </Button>
                    )
                  )}
                </li>
              );
            })}
          </ul>
        </details>
      )}
      {active?.kind === 'smart' && (
        <button type="button" role="menuitem" disabled={busy} onClick={onEditRules}>
          {t('smartCollection.editRules')}
        </button>
      )}
      {active && active.kind !== 'smart' && selectedImageIds.length > 0 && (
        <>
          <button
            type="button"
            role="menuitem"
            disabled={busy}
            onClick={() =>
              void onChange(() =>
                organizeWithUndo({
                  workspaceId: active.workspaceId,
                  imageIds: selectedImageIds,
                  addToCollection: active.name,
                }),
              )
            }
          >
            {t('library.organize.addSelected', {
              count: String(selectedImageIds.length),
              name: active.name,
            })}
          </button>
          <button
            type="button"
            role="menuitem"
            disabled={busy}
            onClick={() =>
              void onChange(() =>
                organizeWithUndo({
                  workspaceId: active.workspaceId,
                  imageIds: selectedImageIds,
                  removeFromCollection: active.name,
                }),
              )
            }
          >
            {t('library.organize.removeSelected', {
              count: String(selectedImageIds.length),
              name: active.name,
            })}
          </button>
        </>
      )}
      {active && (
        <button type="button" role="menuitem" disabled={busy} onClick={onDelete}>
          {t('library.organize.deleteMenu', { name: active.name })}
        </button>
      )}
    </>
  );
}

function OrganizationMenu({
  workspaceId,
  kind,
  collectionId,
  onOpenCollection,
  selectedImageIds = EMPTY_IMAGE_IDS,
  query = '',
  favorites = false,
  unorganized = false,
  color = null,
  result,
  onQueryChange,
  onCatalogChanged,
}: {
  workspaceId: string;
  kind: 'tag' | 'collection';
  collectionId?: string | null;
  onOpenCollection?: (id: string | null) => void;
  selectedImageIds?: string[];
  query?: string;
  favorites?: boolean;
  unorganized?: boolean;
  color?: CatalogColorName | null;
  result: LibraryFilterResult;
  onQueryChange?: (query: string) => void;
  onCatalogChanged?: () => void | Promise<void>;
}) {
  const { t } = useT();
  const { workspaces } = useWorkspaceState();
  const [open, setOpen] = useState(false);
  const [smartDialog, setSmartDialog] = useState<CatalogCollection | null | undefined>();
  const [history, setHistory] = useState<CatalogOrganizeHistoryEntry[]>([]);
  const [historyError, setHistoryError] = useState('');
  useEffect(() => {
    setHistory([]);
    setHistoryError('');
    if (!open) return;
    let cancelled = false;
    let revision = 0;
    const refreshHistory = () => {
      const request = ++revision;
      void listCatalogOrganizeHistory(workspaceId).then(
        (entries) => {
          if (!cancelled && request === revision) {
            setHistory(entries);
            setHistoryError('');
          }
        },
        (cause: unknown) => {
          if (!cancelled && request === revision)
            setHistoryError(
              cause instanceof Error ? cause.message : t('library.organize.historyError'),
            );
        },
      );
    };
    refreshHistory();
    window.addEventListener(CATALOG_ORGANIZATION_CHANGED, refreshHistory);
    return () => {
      cancelled = true;
      window.removeEventListener(CATALOG_ORGANIZATION_CHANGED, refreshHistory);
    };
  }, [workspaceId, open, t]);
  const [limit, setLimit] = useState(15);
  const [filter, setFilter] = useState('');
  const [busy, setBusy] = useState(false);
  const actionRunning = useRef(false);
  const [actionError, setActionError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const { tags, collections, loading, errors, refresh } = useCatalogOrganization(workspaceId);
  const error = errors[kind];
  const active = collections.find((collection) => collection.id === collectionId);
  const search = parseCatalogSearch(query);
  const searchTags = new Set(search.tags);
  const isTag = kind === 'tag';
  const isAllScope = workspaceId === '@all';
  const title = t(isTag ? 'library.organize.tags' : 'library.organize.collections');
  const isBlocked = isAllScope && !isTag;
  const manageLabel = t(
    isTag ? 'library.organize.manageTags' : 'library.organize.manageCollections',
  );
  const changeCollection = async (action: () => Promise<unknown>) => {
    if (actionRunning.current) return;
    actionRunning.current = true;
    setBusy(true);
    setActionError('');
    try {
      await action();
      notifyCatalogOrganizationChanged();
      await onCatalogChanged?.();
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : t('library.organize.updateError'));
    } finally {
      actionRunning.current = false;
      setBusy(false);
    }
  };
  const items = isTag
    ? tags.map((tag) => ({
        id: tag.name,
        name: `#${tag.name}`,
        color: tag.color,
        emoji: null,
        count: tag.imageCount,
        colorPending: 0,
        selected: searchTags.has(tag.name),
        smart: false,
      }))
    : collections.map((collection) => ({
        id: collection.id,
        name: collection.name,
        color: null,
        emoji: collection.emoji,
        count: collection.imageCount,
        colorPending: collection.colorPending ?? 0,
        selected: collection.id === collectionId,
        smart: collection.kind === 'smart',
      }));
  const filtered = items.filter((item) =>
    item.name.toLocaleLowerCase().includes(filter.trim().toLocaleLowerCase()),
  );
  const filterLabel = t(
    isTag ? 'library.organize.searchTags' : 'library.organize.searchCollections',
  );
  return (
    <div className="relative">
      <LibraryFilterMenu
        title={title}
        value={
          active?.name ??
          (isTag && search.tags.length > 0
            ? t('library.organize.tagsCount', { count: search.tags.length })
            : title)
        }
        mark={active?.emoji && <span aria-hidden="true">{active.emoji}</span>}
        icon={isTag ? <Tag size={18} /> : <Folder size={18} />}
        tip={isBlocked ? t('library.collections.scope') : (active?.name ?? title)}
        active={isTag ? search.tags.length > 0 : Boolean(active)}
        disabled={isBlocked}
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          setLimit(15);
          setFilter('');
          if (next) refresh();
        }}
        result={result}
        onClear={() => {
          if (isTag) onQueryChange?.(search.text);
          else onOpenCollection?.(null);
        }}
        headerActions={
          <>
            <OrganizationCreatePopover
              kind={kind}
              iconOnly
              side="bottom"
              align="end"
              workspaceId={workspaceId}
              imageIds={selectedImageIds}
              onCreated={(value) => {
                refresh();
                if (!isTag && value.id) onOpenCollection?.(value.id);
              }}
            />
            {!isTag && (
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={t('smartCollection.new')}
                data-tooltip={t('smartCollection.new')}
                onClick={() => {
                  setOpen(false);
                  setSmartDialog(null);
                }}
              >
                <Sparkles aria-hidden="true" />
              </Button>
            )}
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={manageLabel}
              data-tooltip={manageLabel}
              onClick={() => {
                setOpen(false);
                openStudioSettings({ section: 'organization', tab: kind });
              }}
            >
              <Settings aria-hidden="true" />
            </Button>
          </>
        }
      >
        {(items.length > 8 || filter) && (
          <Input
            type="search"
            aria-label={filterLabel}
            placeholder={filterLabel}
            value={filter}
            onChange={(event) => {
              setFilter(event.target.value);
              setLimit(15);
            }}
          />
        )}
        <OrganizationMenuList
          items={filtered}
          limit={limit}
          isTag={isTag}
          filter={filter}
          loading={loading}
          error={error}
          onLoadMore={() => setLimit((value) => value + 15)}
          onRetry={refresh}
          onSelectItem={(item) => {
            if (isTag) {
              const next = item.selected
                ? search.tags.filter((tag) => tag !== item.id)
                : [...search.tags, item.id];
              onQueryChange?.(
                [search.text, ...next.map(formatCatalogSearchTag)].filter(Boolean).join(' '),
              );
            } else onOpenCollection?.(item.selected ? null : item.id);
          }}
        />
        <OrganizationMenuFooter
          history={history}
          historyError={historyError}
          active={active}
          selectedImageIds={selectedImageIds}
          busy={busy}
          onChange={changeCollection}
          onEditRules={() => {
            setOpen(false);
            setSmartDialog(active);
          }}
          onDelete={() => {
            setOpen(false);
            setConfirmDelete(true);
          }}
        />
        {actionError && <p role="alert">{actionError}</p>}
      </LibraryFilterMenu>
      {smartDialog !== undefined && (!smartDialog || smartDialog.workspaceId === workspaceId) && (
        <SmartCollectionDialog
          key={`${workspaceId}-${smartDialog?.id ?? 'new'}`}
          workspaceId={workspaceId}
          collection={smartDialog ?? undefined}
          query={query}
          favorites={favorites}
          unorganized={unorganized}
          color={color}
          onClose={() => setSmartDialog(undefined)}
          onSaved={(collection) => {
            setSmartDialog(undefined);
            refresh();
            void changeCollection(async () => {
              onOpenCollection?.(collection.id);
            });
          }}
        />
      )}
      <ConfirmationModal
        isOpen={confirmDelete && Boolean(active)}
        title={t('library.organize.deleteTitle', {
          name: active?.name ?? t('library.organize.collection'),
        })}
        description={t(
          workspaces.find((workspace) => workspace.id === workspaceId)?.collectionFolders &&
            active?.kind !== 'smart'
            ? 'library.organize.deleteHintFolders'
            : 'library.organize.deleteHint',
        )}
        confirmLabel={t('library.organize.deleteCollection')}
        onClose={() => setConfirmDelete(false)}
        onConfirm={() =>
          changeCollection(async () => {
            if (!active) return;
            await deleteCatalogCollection(active.id);
            onOpenCollection?.(null);
            setConfirmDelete(false);
          })
        }
      />
      {!open && actionError && <p role="alert">{actionError}</p>}
    </div>
  );
}

interface OrganizationMenuItemRow {
  id: string;
  name: string;
  color: string | null;
  emoji?: string | null;
  count: number;
  /** Images whose colors are still being read: the count is not final yet. */
  colorPending: number;
  selected: boolean;
  smart: boolean;
}

function OrganizationMenuList({
  items,
  limit,
  isTag,
  filter,
  loading,
  error,
  onLoadMore,
  onRetry,
  onSelectItem,
}: {
  items: OrganizationMenuItemRow[];
  limit: number;
  isTag: boolean;
  filter: string;
  loading: boolean;
  error: string | null | undefined;
  onLoadMore: () => void;
  onRetry: () => void;
  onSelectItem: (item: OrganizationMenuItemRow) => void;
}) {
  const { t } = useT();
  return (
    <>
      <div
        className="organization-scroll"
        onScroll={(event) => {
          const node = event.currentTarget;
          if (node.scrollHeight - node.scrollTop - node.clientHeight < 64) onLoadMore();
        }}
      >
        {items.slice(0, limit).map((item) => (
          <button
            key={item.id}
            type="button"
            role={isTag ? 'menuitemcheckbox' : 'menuitemradio'}
            aria-checked={item.selected}
            onClick={() => onSelectItem(item)}
          >
            {item.emoji ? (
              <span aria-hidden="true" className="organization-mark">
                {item.emoji}
              </span>
            ) : isTag ? (
              <span
                aria-hidden="true"
                className="library-tag-dot"
                style={item.color ? { background: item.color } : undefined}
              />
            ) : (
              <Folder size={14} aria-hidden="true" className="text-[var(--wb-muted)]" />
            )}
            <span className="min-w-0 flex-1 whitespace-normal wrap-anywhere">{item.name}</span>
            {item.smart && (
              <span className="text-[var(--wb-muted)]">{t('smartCollection.marker')}</span>
            )}
            {item.colorPending > 0 ? (
              <Tooltip
                content={t('library.color.reading', { count: formatNumber(item.colorPending) })}
              >
                <span
                  className="text-[var(--wb-dim)]"
                  role="img"
                  aria-label={t('library.color.reading', {
                    count: formatNumber(item.colorPending),
                  })}
                >
                  …
                </span>
              </Tooltip>
            ) : (
              <span className="library-filter-count">{formatNumber(item.count)}</span>
            )}
          </button>
        ))}
        {!loading && !error && items.length === 0 && (
          <p role="status" className="px-2 py-3 text-xs text-[var(--wb-muted)]">
            {t(
              filter
                ? 'library.organize.noMatch'
                : isTag
                  ? 'library.organize.noTags'
                  : 'library.organize.noCollections',
            )}
          </p>
        )}
        {limit < items.length && (
          <button type="button" role="menuitem" onClick={onLoadMore}>
            {t('library.organize.showMore')}
          </button>
        )}
      </div>
      {loading && <p role="status">{t('library.organize.loading')}</p>}
      {error && (
        <p role="alert">
          {error}{' '}
          <Button variant="ghost" type="button" onClick={onRetry}>
            {t('library.organize.retry')}
          </Button>
        </p>
      )}
    </>
  );
}

export function ImageCollectionsMenu(props: {
  workspaceId: string;
  collectionId: string | null;
  selectedImageIds: string[];
  query?: string;
  favorites?: boolean;
  unorganized?: boolean;
  color?: CatalogColorName | null;
  result: LibraryFilterResult;
  onOpenCollection: (collectionId: string | null) => void;
  onCatalogChanged?: () => void | Promise<void>;
}) {
  return <OrganizationMenu kind="collection" {...props} />;
}

export function ImageTagsMenu(props: {
  workspaceId: string;
  query: string;
  result: LibraryFilterResult;
  onQueryChange: (query: string) => void;
}) {
  return <OrganizationMenu kind="tag" {...props} />;
}
