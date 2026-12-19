// The wildcard browser (ADR 0021): every list of every source, by source and category, with search,
// favorites, prompt templates and the entries of one list.
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  IconAlertTriangleFilled as Alert,
  IconArrowLeft as Back,
  IconAt as At,
  IconBookmarkPlus as SaveTemplate,
  IconDots as More,
  IconDownload as Download,
  IconFolderOpen as FolderOpen,
  IconLayoutListFilled as ListIcon,
  IconPaletteFilled as Palette,
  IconPencil as Pencil,
  IconPlaylistAdd as AddLists,
  IconPlus as Plus,
  IconPuzzleFilled as Puzzle,
  IconRefresh as Refresh,
  IconSearch as Search,
  IconStar as StarOutline,
  IconStarFilled as Star,
  IconUserFilled as UserIcon,
} from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Menu, MenuContent, MenuItem, MenuTrigger } from '@/components/ui/menu';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { useExtensionTitle } from '../../lib/codeExtensionState';
import { formatNumber, useT } from '../../lib/i18n';
import { downloadBlob } from '../../utils/fileUtils';
import { EmptyState } from '../EmptyState';
import { WildcardListDialog, type WildcardListAction } from './WildcardListDialog';
import { rankByMatch, wildcardStyleBoost } from '../../packages/shared/src/wildcards/rank';
import { serializeToken } from '../../packages/shared/src/wildcards/syntax';
import type {
  WildcardEntry,
  WildcardRankContext,
  WildcardSourceKind,
} from '../../packages/shared/src/wildcards/types';
import { useToastUi } from '../../contexts/GlobalContext';
import { refreshWildcardLists, useWildcardLists } from '../../hooks/useWildcardLists';
import {
  addStarterWildcards,
  exportWildcardCollection,
  getWildcardList,
  revealWildcardsFolder,
  rescanWildcards,
  saveWildcardTemplate,
  searchWildcards,
  setWildcardFavorite,
  type WildcardListIndexEntry,
  type WildcardSearchResult,
} from '../../services/studio-api/wildcards';

const ENTRY_PAGE = 200;

type Nav =
  | { type: 'all' }
  | { type: 'favorites' }
  | { type: 'styles' }
  | { type: 'source'; id: string; category: string | null };

function SourceIcon({ kind }: { kind: WildcardSourceKind }) {
  const Icon = kind === 'pack' ? Palette : kind === 'extension' ? Puzzle : UserIcon;
  return <Icon width={14} height={14} aria-hidden="true" />;
}

function categoryOf(path: string) {
  const slash = path.indexOf('/');
  return slash > 0 ? path.slice(0, slash) : '';
}

export function WildcardBrowserSheet({
  open,
  onOpenChange,
  focusListId = null,
  context,
  prompt = '',
  onInsert,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Opens on this list (the chip's Open list). */
  focusListId?: string | null;
  context?: WildcardRankContext;
  /** The prompt Save prompt as template keeps. */
  prompt?: string;
  /** Inserts a token or an editable template at the editor's caret. */
  onInsert?: (token: string) => void;
}) {
  const { t } = useT();
  const extensionTitle = useExtensionTitle();
  const lists = useWildcardLists();
  const [info, setInfo] = useState<WildcardSearchResult | null>(null);
  const [nav, setNav] = useState<Nav>({ type: 'all' });
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [infoFailed, setInfoFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [starter, setStarter] = useState<'idle' | 'adding' | 'failed'>('idle');
  const [action, setAction] = useState<WildcardListAction | null>(null);

  const infoRequest = useRef(0);
  const loadInfo = () => {
    const request = ++infoRequest.current;
    return searchWildcards('', { limit: 1, context })
      .then((result) => {
        if (request !== infoRequest.current) return;
        setInfo(result);
        setInfoFailed(false);
      })
      .catch(() => {
        if (request === infoRequest.current) setInfoFailed(true);
      });
  };

  useEffect(() => {
    if (!open) return;
    void refreshWildcardLists(true);
    void loadInfo();
    setQuery('');
    setStarter('idle');
    if (focusListId) {
      const focused = lists?.byId.get(focusListId);
      setSelectedId(focusListId);
      setNav(
        focused
          ? { type: 'source', id: focused.source, category: categoryOf(focused.path) || null }
          : { type: 'all' },
      );
    } else {
      setSelectedId(null);
      setNav(context ? { type: 'styles' } : { type: 'all' });
    }
    // Opening is the trigger; the lists and context read at that moment are enough.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, focusListId]);

  const sources = useMemo(
    () =>
      (info?.sources ?? []).map((source) => ({
        ...source,
        title: extensionTitle(source.id, source.title),
      })),
    [info, extensionTitle],
  );
  const sourceById = useMemo(
    () => new Map(sources.map((source) => [source.id, source])),
    [sources],
  );
  const all = lists?.lists ?? [];
  const styleBoost = (list: WildcardListIndexEntry) => {
    const source = sourceById.get(list.source);
    return source ? wildcardStyleBoost(list, source, context) : 0;
  };

  const styleCount = context ? all.filter((list) => styleBoost(list) > 0).length : 0;
  // The styles in use may have no list: the browser then shows every list, not an empty scope.
  const scope: Nav = nav.type === 'styles' && !styleCount ? { type: 'all' } : nav;
  const visible = useMemo(() => {
    let scoped = all;
    if (scope.type === 'favorites') scoped = all.filter((list) => list.favorite);
    else if (scope.type === 'styles') scoped = all.filter((list) => styleBoost(list) > 0);
    else if (scope.type === 'source')
      scoped = all.filter(
        (list) =>
          list.source === scope.id &&
          (scope.category === null || categoryOf(list.path) === scope.category),
      );
    return query.trim()
      ? rankByMatch(scoped, query, (list) => [list.path, list.title], 500, styleBoost)
      : scoped;
    // styleBoost and scope read nav, sourceById and context, all listed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all, nav, query, sourceById, context]);

  const selected = selectedId ? (lists?.byId.get(selectedId) ?? null) : null;
  const favoriteCount = all.filter((list) => list.favorite).length;
  const skippedCount =
    (info?.skipped.length ?? 0) + sources.reduce((sum, source) => sum + source.skipped.length, 0);

  const insert = (list: WildcardListIndexEntry, value: string | null = null) => {
    if (!onInsert) {
      setSelectedId(list.id);
      return;
    }
    onInsert(
      list.kind === 'template' && value !== null
        ? value
        : serializeToken({ source: list.source, path: list.path, value }),
    );
    onOpenChange(false);
  };

  const toggleFavorite = async (list: WildcardListIndexEntry) => {
    await setWildcardFavorite(list.id, !list.favorite).catch(() => {});
    await refreshWildcardLists(true);
  };

  const { addToast } = useToastUi();
  const download = async (source: string) => {
    setBusy(true);
    try {
      const { blob, filename } = await exportWildcardCollection(source);
      downloadBlob(blob, filename);
    } catch {
      addToast(t('wildcards.manage.exportFailed'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const saveTemplate = async () => {
    setBusy(true);
    try {
      const saved = await saveWildcardTemplate({ prompt });
      addToast(
        t(saved.created ? 'wildcards.template.saved' : 'wildcards.template.exists', {
          list: saved.id,
        }),
        'info',
      );
      await Promise.all([refreshWildcardLists(true), loadInfo()]);
      setNav({ type: 'all' });
      setQuery('');
      setSelectedId(saved.id);
    } catch (error) {
      addToast(error instanceof Error ? error.message : t('wildcards.template.failed'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const rescan = async () => {
    setBusy(true);
    try {
      await rescanWildcards();
      await Promise.all([refreshWildcardLists(true), loadInfo()]);
    } catch {
      setInfoFailed(true);
    } finally {
      setBusy(false);
    }
  };
  const addStarter = async () => {
    setBusy(true);
    setStarter('adding');
    try {
      const { added } = await addStarterWildcards();
      setNav({ type: 'all' });
      await Promise.all([refreshWildcardLists(true), loadInfo()]);
      setStarter('idle');
      addToast(
        added
          ? t('settings.wildcards.starterAdded', { added: String(added) })
          : t('settings.wildcards.starterNothing'),
        added ? 'success' : 'info',
      );
    } catch {
      setStarter('failed');
    } finally {
      setBusy(false);
    }
  };
  const create = () => {
    const source = nav.type === 'source' ? sourceById.get(nav.id) : undefined;
    setAction({ kind: 'create', collection: source?.kind === 'user' ? source.id : '' });
  };

  const navButton = (target: Nav, label: string, count: number | null, extra?: React.ReactNode) => {
    const active =
      scope.type === target.type &&
      (target.type !== 'source' ||
        (scope.type === 'source' && scope.id === target.id && scope.category === target.category));
    return (
      <button
        type="button"
        className={`wildcard-browser-nav${target.type === 'source' && target.category ? ' is-category' : ''}`}
        aria-pressed={active}
        onClick={() => {
          setNav(target);
          setSelectedId(null);
        }}
      >
        {extra}
        <span className="wildcard-menu-main">{label}</span>
        {count !== null ? <span className="wildcard-menu-meta">{formatNumber(count)}</span> : null}
      </button>
    );
  };

  // Skipped files keep the source columns visible even when there is no list yet.
  const starterAction =
    !all.length && sources.every((source) => source.listCount === 0) ? (
      <div className="flex flex-col items-center gap-1 pt-2">
        <Button
          type="button"
          variant="secondary"
          disabled={busy}
          aria-busy={starter === 'adding'}
          data-tooltip={t('settings.wildcards.addStarterTip')}
          onClick={() => void addStarter()}
        >
          <AddLists aria-hidden="true" />
          {t(
            starter === 'adding'
              ? 'wildcards.browser.addingStarter'
              : 'settings.wildcards.addStarter',
          )}
        </Button>
        <p className="text-xs text-muted-foreground">{t('wildcards.browser.starterCopy')}</p>
        {starter === 'failed' ? (
          <p role="alert" className="text-sm text-[color:var(--wb-danger)]">
            {t('wildcards.browser.starterFailed')}
          </p>
        ) : null}
      </div>
    ) : null;

  const state = all.length
    ? 'ready'
    : lists
      ? // A source that is off or a skipped file still needs the columns to explain itself.
        info?.sources.length || skippedCount
        ? 'ready'
        : 'empty'
      : infoFailed
        ? 'failed'
        : 'loading';

  return (
    <Sheet open={open} onOpenChange={onOpenChange} side="right">
      <SheetContent
        className="wildcard-browser"
        backdropBlur={false}
        showHandle={false}
        initialFocus=".wildcard-browser-search input"
      >
        <SheetHeader className="wildcard-browser-head">
          <div className="wildcard-browser-title">
            <At width={18} height={18} aria-hidden="true" />
            <SheetTitle>{t('wildcards.browser.title')}</SheetTitle>
            {all.length ? (
              <span className="wildcard-menu-meta">
                {t('wildcards.browser.count', { count: all.length })}
              </span>
            ) : null}
            <span className="wildcard-browser-title-actions">
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={t('wildcards.browser.rescan')}
                data-tooltip={t('wildcards.browser.rescanTooltip')}
                disabled={busy}
                onClick={() => void rescan()}
              >
                <Refresh width={16} height={16} aria-hidden="true" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={t('wildcards.browser.openFolder')}
                data-tooltip={t('wildcards.browser.openFolderTooltip')}
                onClick={() => void revealWildcardsFolder().catch(() => {})}
              >
                <FolderOpen width={16} height={16} aria-hidden="true" />
              </Button>
            </span>
          </div>
          <SheetDescription className="sr-only">
            {t(onInsert ? 'wildcards.browser.description' : 'wildcards.manage.description')}
          </SheetDescription>
          {state === 'ready' ? (
            <div className="wildcard-browser-tools">
              <div className="wildcard-browser-search">
                <Search width={15} height={15} aria-hidden="true" />
                <Input
                  type="search"
                  value={query}
                  onChange={(event) => {
                    setQuery(event.target.value);
                    setSelectedId(null);
                  }}
                  placeholder={t('wildcards.browser.search')}
                  aria-label={t('wildcards.browser.search')}
                />
              </div>
              <Button type="button" variant="secondary" size="sm" disabled={busy} onClick={create}>
                <Plus width={14} height={14} aria-hidden="true" />
                {t('wildcards.manage.new')}
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={busy}
                data-tooltip={t('wildcards.manage.importTooltip')}
                onClick={() => setAction({ kind: 'import' })}
              >
                {t('wildcards.manage.importShort')}
              </Button>
              {onInsert ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={t('wildcards.template.save')}
                  data-tooltip={t('wildcards.template.saveTooltip')}
                  disabled={busy || !prompt.trim()}
                  onClick={() => void saveTemplate()}
                >
                  <SaveTemplate width={16} height={16} aria-hidden="true" />
                </Button>
              ) : null}
            </div>
          ) : null}
        </SheetHeader>
        {state === 'loading' ? (
          <div className="wildcard-browser-loading" role="status">
            <span className="sr-only">{t('wildcards.browser.loading')}</span>
            {Array.from({ length: 6 }, (_, index) => (
              <Skeleton key={index} className="h-[30px] w-full" />
            ))}
          </div>
        ) : state === 'failed' ? (
          <EmptyState
            className="flex-1"
            tone="error"
            role="alert"
            icon={<Alert />}
            title={t('wildcards.browser.failed')}
            actions={[
              {
                label: t('wildcards.browser.retry'),
                variant: 'default',
                disabled: busy,
                onClick: () => void rescan(),
              },
            ]}
          />
        ) : state === 'empty' ? (
          <EmptyState
            className="flex-1"
            icon={<At />}
            title={t('wildcards.browser.none')}
            info={t('wildcards.browser.noneInfo')}
            actions={[
              {
                label: t('wildcards.manage.new'),
                variant: 'default',
                icon: <Plus aria-hidden="true" />,
                disabled: busy,
                onClick: create,
              },
              {
                label: t('wildcards.manage.importShort'),
                tooltip: t('wildcards.manage.importTooltip'),
                disabled: busy,
                onClick: () => setAction({ kind: 'import' }),
              },
            ]}
          >
            {starterAction}
          </EmptyState>
        ) : (
          <div className="wildcard-browser-body" data-detail={selected ? '' : undefined}>
            <nav className="wildcard-browser-sources" aria-label={t('wildcards.browser.sources')}>
              {navButton(
                { type: 'all' },
                t('wildcards.browser.all'),
                all.length,
                <ListIcon width={14} height={14} aria-hidden="true" />,
              )}
              {styleCount
                ? navButton(
                    { type: 'styles' },
                    t('wildcards.menu.forStyles'),
                    styleCount,
                    <Palette width={14} height={14} aria-hidden="true" />,
                  )
                : null}
              {navButton(
                { type: 'favorites' },
                t('wildcards.browser.favorites'),
                favoriteCount,
                <Star width={14} height={14} aria-hidden="true" />,
              )}
              <div className="wildcard-menu-group">{t('wildcards.browser.sources')}</div>
              {sources.map((source) =>
                source.enabled ? (
                  <div key={source.id} className="wildcard-browser-source">
                    {navButton(
                      { type: 'source', id: source.id, category: null },
                      source.title,
                      source.listCount,
                      <SourceIcon kind={source.kind} />,
                    )}
                    {nav.type === 'source' && nav.id === source.id
                      ? [
                          ...new Set(
                            all
                              .filter((list) => list.source === source.id)
                              .map((list) => categoryOf(list.path)),
                          ),
                        ]
                          .filter(Boolean)
                          .sort()
                          .map((category) => (
                            <div key={category}>
                              {navButton(
                                { type: 'source', id: source.id, category },
                                category,
                                all.filter(
                                  (list) =>
                                    list.source === source.id && categoryOf(list.path) === category,
                                ).length,
                              )}
                            </div>
                          ))
                      : null}
                  </div>
                ) : (
                  <div
                    key={source.id}
                    className="wildcard-browser-nav is-off"
                    data-tooltip={t('wildcards.browser.sourceOff')}
                  >
                    <SourceIcon kind={source.kind} />
                    <span className="wildcard-menu-main">{source.title}</span>
                  </div>
                ),
              )}
              {skippedCount ? (
                <div
                  className="wildcard-browser-note"
                  data-tooltip={[
                    ...(info?.skipped ?? []),
                    ...sources.flatMap((source) => source.skipped),
                  ]
                    .slice(0, 3)
                    .map((skip) => `${skip.path}: ${skip.reason}`)
                    .join('\n')}
                >
                  {t('wildcards.browser.skipped', { count: String(skippedCount) })}
                </div>
              ) : null}
            </nav>
            {visible.length ? (
              <div
                className="wildcard-browser-lists"
                role="listbox"
                aria-label={t('wildcards.menu.lists')}
              >
                {visible.map((list) => (
                  <div
                    key={list.id}
                    role="option"
                    aria-selected={list.id === selectedId}
                    tabIndex={0}
                    className="wildcard-menu-option"
                    data-tooltip={list.description ?? undefined}
                    onClick={() => setSelectedId(list.id)}
                    onDoubleClick={() => insert(list)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') insert(list);
                      if (event.key === ' ') {
                        event.preventDefault();
                        setSelectedId(list.id);
                      }
                    }}
                  >
                    <SourceIcon kind={list.sourceKind} />
                    <span className="wildcard-menu-main">{list.path}</span>
                    {list.favorite ? <Star width={12} height={12} aria-hidden="true" /> : null}
                    <span className="wildcard-menu-meta">{formatNumber(list.entryCount)}</span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="wildcard-browser-lists">
                {query.trim() ? (
                  <EmptyState
                    size="compact"
                    backdrop={false}
                    icon={<Search />}
                    title={t('wildcards.browser.noMatch')}
                    actions={[
                      { label: t('wildcards.browser.clearSearch'), onClick: () => setQuery('') },
                    ]}
                  />
                ) : scope.type === 'favorites' ? (
                  <EmptyState
                    size="compact"
                    backdrop={false}
                    icon={<Star />}
                    title={t('wildcards.browser.noFavorites')}
                    info={t('wildcards.browser.noFavoritesInfo')}
                  />
                ) : (
                  <EmptyState
                    size="compact"
                    backdrop={false}
                    icon={<ListIcon />}
                    title={t('wildcards.browser.noneHere')}
                  >
                    {starterAction}
                  </EmptyState>
                )}
              </div>
            )}
            <section
              className="wildcard-browser-entries"
              aria-label={t('wildcards.browser.entries')}
            >
              {selected ? (
                <>
                  <div className="wildcard-browser-detail">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      className="wildcard-browser-back"
                      aria-label={t('wildcards.browser.back')}
                      onClick={() => setSelectedId(null)}
                    >
                      <Back width={16} height={16} aria-hidden="true" />
                    </Button>
                    <div className="wildcard-browser-detail-name">
                      <span className="wildcard-chip-title" data-tooltip={selected.title}>
                        {selected.title}
                      </span>
                      <span className="wildcard-menu-meta" data-tooltip={selected.path}>
                        {sourceById.get(selected.source)?.title ?? selected.source}
                        {selected.path === selected.title ? '' : ` · ${selected.path}`}
                      </span>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-pressed={selected.favorite}
                      aria-label={t('wildcards.browser.favorite')}
                      data-tooltip={t('wildcards.browser.favoriteTooltip')}
                      onClick={() => void toggleFavorite(selected)}
                    >
                      {selected.favorite ? (
                        <Star width={15} height={15} aria-hidden="true" />
                      ) : (
                        <StarOutline width={15} height={15} aria-hidden="true" />
                      )}
                    </Button>
                    {selected.sourceKind === 'user' ? (
                      <Menu>
                        <MenuTrigger
                          render={
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              disabled={busy}
                              aria-label={t('wildcards.browser.moreActions')}
                              data-tooltip={t('wildcards.browser.moreActions')}
                            />
                          }
                        >
                          <More width={16} height={16} aria-hidden="true" />
                        </MenuTrigger>
                        <MenuContent align="end" className="w-60 p-1.5">
                          {onInsert ? (
                            <MenuItem onClick={() => setAction({ kind: 'edit', list: selected })}>
                              <Pencil aria-hidden="true" />
                              <span className="truncate">{t('wildcards.manage.edit')}</span>
                            </MenuItem>
                          ) : null}
                          <MenuItem onClick={() => void download(selected.source)}>
                            <Download aria-hidden="true" />
                            <span className="truncate">
                              {t('wildcards.manage.exportCollection', {
                                name: sourceById.get(selected.source)?.title ?? selected.source,
                              })}
                            </span>
                          </MenuItem>
                        </MenuContent>
                      </Menu>
                    ) : null}
                    {onInsert ? (
                      <Button
                        type="button"
                        size="sm"
                        data-tooltip={t(
                          selected.kind === 'template'
                            ? 'wildcards.browser.randomTemplateTooltip'
                            : 'wildcards.browser.insertTooltip',
                        )}
                        onClick={() => insert(selected)}
                      >
                        {t('wildcards.browser.insert')}
                      </Button>
                    ) : selected.sourceKind === 'user' ? (
                      <Button
                        type="button"
                        size="sm"
                        disabled={busy}
                        onClick={() => setAction({ kind: 'edit', list: selected })}
                      >
                        {t('wildcards.manage.editShort')}
                      </Button>
                    ) : null}
                  </div>
                  <ListEntries
                    key={JSON.stringify([selected.id, lists?.revision])}
                    selected={selected}
                    onInsert={onInsert ? (text) => insert(selected, text) : undefined}
                  />
                </>
              ) : visible.length ? (
                <EmptyState
                  size="compact"
                  backdrop={false}
                  icon={<ListIcon />}
                  title={t('wildcards.browser.pick')}
                />
              ) : null}
            </section>
          </div>
        )}
        {action && (
          <WildcardListDialog
            action={action}
            sources={sources}
            onClose={() => setAction(null)}
            onSaved={(result) => {
              setQuery('');
              setNav({ type: 'source', id: result.source, category: null });
              setSelectedId('id' in result ? result.id : null);
              addToast(
                'id' in result
                  ? t('wildcards.manage.saved', { name: result.path })
                  : t('wildcards.manage.imported', { count: String(result.listCount) }) +
                      (result.unresolvedCalls > 0
                        ? ' ' +
                          t('wildcards.manage.importedUnresolved', {
                            count: String(result.unresolvedCalls),
                          })
                        : ''),
                'info',
              );
              void refreshWildcardLists(true);
              void loadInfo();
            }}
          />
        )}
      </SheetContent>
    </Sheet>
  );
}

function ListEntries({
  selected,
  onInsert,
}: {
  selected: WildcardListIndexEntry;
  onInsert?: (text: string) => void;
}) {
  const { t } = useT();
  const [request, setRequest] = useState({ q: '', offset: 0 });
  const [page, setPage] = useState<{ total: number; entries: WildcardEntry[] } | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading');

  useEffect(() => {
    let live = true;
    const load = () => {
      getWildcardList(selected.id, { ...request, limit: ENTRY_PAGE })
        .then(({ total, entries }) => {
          if (!live) return;
          setPage((previous) => ({
            total,
            entries: previous ? [...previous.entries, ...entries] : entries,
          }));
          setStatus('ready');
        })
        .catch(() => {
          if (live) setStatus('failed');
        });
    };
    const timer = request.q && !request.offset ? setTimeout(load, 180) : undefined;
    if (!timer) load();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [selected.id, request]);

  function read(q: string, offset: number) {
    if (!offset) setPage(null);
    setStatus('loading');
    setRequest({ q, offset });
  }

  return (
    <>
      <div className="wildcard-browser-search">
        <Search width={15} height={15} aria-hidden="true" />
        <Input
          type="search"
          maxLength={200}
          value={request.q}
          onChange={(event) => read(event.target.value, 0)}
          placeholder={t('wildcards.browser.searchEntries')}
          aria-label={t('wildcards.browser.searchEntries')}
        />
      </div>
      <div className="wildcard-menu-group">
        {t(
          onInsert && selected.kind === 'template'
            ? 'wildcards.browser.editTemplate'
            : onInsert
              ? 'wildcards.browser.pinEntry'
              : 'wildcards.browser.entries',
        )}
        <span aria-live="polite">{page ? formatNumber(page.total) : '…'}</span>
      </div>

      {page ? (
        <div className="wildcard-browser-entry-list" data-kind={selected.kind}>
          {!page.total && (
            <p role="status" className="wildcard-browser-note">
              {t('wildcards.browser.noEntries')}
            </p>
          )}
          {page.entries.map((entry, index) =>
            onInsert ? (
              <button
                key={`${index}:${entry.text}`}
                type="button"
                className="wildcard-menu-option"
                onClick={() => onInsert(entry.text)}
              >
                <span className="wildcard-menu-main" data-tooltip={entry.text}>
                  {entry.text}
                </span>
                {entry.weight !== 1 ? (
                  <span className="wildcard-menu-meta">×{entry.weight}</span>
                ) : null}
              </button>
            ) : (
              <p key={index} className="wildcard-browser-entry">
                <span>{entry.text}</span>
                {entry.weight !== 1 && <span className="wildcard-menu-meta">×{entry.weight}</span>}
              </p>
            ),
          )}

          {status === 'failed' ? (
            <p role="alert" className="wildcard-browser-note">
              {t('wildcards.browser.entriesFailed')}
            </p>
          ) : null}
          {page.total > page.entries.length && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="w-full"
              status={status === 'loading' ? 'pending' : undefined}
              disabled={status === 'loading'}
              onClick={() => read(request.q, page.entries.length)}
            >
              {status === 'failed'
                ? t('wildcards.browser.retry')
                : t('wildcards.browser.more', {
                    count: formatNumber(page.total - page.entries.length),
                  })}
            </Button>
          )}
        </div>
      ) : status === 'failed' ? (
        <EmptyState
          size="compact"
          tone="error"
          role="alert"
          icon={<Alert />}
          title={t('wildcards.browser.entriesFailed')}
          actions={[
            {
              label: t('wildcards.browser.retry'),
              onClick: () => read(request.q, 0),
            },
          ]}
        />
      ) : (
        <div className="wildcard-browser-loading" aria-hidden="true">
          {Array.from({ length: 4 }, (_, index) => (
            <Skeleton key={index} className="h-[30px] w-full" />
          ))}
        </div>
      )}
    </>
  );
}
