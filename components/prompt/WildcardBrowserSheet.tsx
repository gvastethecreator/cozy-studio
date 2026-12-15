// The wildcard browser (ADR 0021): every list of every source, by source and category, with search,
// favorites, prompt templates and the entries of one list.
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  IconBookmarkPlus as SaveTemplate,
  IconFolderOpen as FolderOpen,
  IconPalette as Palette,
  IconPlus as Plus,
  IconPuzzle as Puzzle,
  IconRefresh as Refresh,
  IconStar as StarOutline,
  IconStarFilled as Star,
  IconUser as UserIcon,
} from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { useT } from '../../lib/i18n';
import { downloadBlob } from '../../utils/fileUtils';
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
  return <Icon width={13} height={13} aria-hidden="true" />;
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
  const lists = useWildcardLists();
  const [info, setInfo] = useState<WildcardSearchResult | null>(null);
  const [nav, setNav] = useState<Nav>({ type: 'all' });
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [page, setPage] = useState<{ id: string; total: number; entries: WildcardEntry[] } | null>(
    null,
  );
  const entries = page?.id === selectedId ? page : null;
  const indexedId = selectedId && lists?.byId.has(selectedId) ? selectedId : null;
  const [busy, setBusy] = useState(false);
  const [action, setAction] = useState<WildcardListAction | null>(null);

  const infoRequest = useRef(0);
  const loadInfo = () => {
    const request = ++infoRequest.current;
    return searchWildcards('', { limit: 1, context })
      .then((result) => {
        if (request === infoRequest.current) setInfo(result);
      })
      .catch(() => {});
  };

  useEffect(() => {
    if (!open) return;
    void refreshWildcardLists(true);
    void loadInfo();
    setQuery('');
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

  useEffect(() => {
    if (!open || !indexedId) {
      setPage(null);
      return;
    }
    let live = true;
    getWildcardList(indexedId, { limit: ENTRY_PAGE })
      .then(
        (result) =>
          live && setPage({ id: indexedId, total: result.total, entries: result.entries }),
      )
      .catch(() => live && setPage(null));
    return () => {
      live = false;
    };
  }, [open, indexedId, lists?.revision]);

  const sources = info?.sources ?? [];
  const sourceById = useMemo(
    () => new Map(sources.map((source) => [source.id, source])),
    [sources],
  );
  const all = lists?.lists ?? [];
  const styleBoost = (list: WildcardListIndexEntry) => {
    const source = sourceById.get(list.source);
    return source ? wildcardStyleBoost(list, source, context) : 0;
  };

  const visible = useMemo(() => {
    let scoped = all;
    if (nav.type === 'favorites') scoped = all.filter((list) => list.favorite);
    else if (nav.type === 'styles') scoped = all.filter((list) => styleBoost(list) > 0);
    else if (nav.type === 'source')
      scoped = all.filter(
        (list) =>
          list.source === nav.id &&
          (nav.category === null || categoryOf(list.path) === nav.category),
      );
    return query.trim()
      ? rankByMatch(scoped, query, (list) => [list.path, list.title], 500, styleBoost)
      : scoped;
    // styleBoost reads sourceById and context, both listed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all, nav, query, sourceById, context]);

  const selected = selectedId ? (lists?.byId.get(selectedId) ?? null) : null;
  const favoriteCount = all.filter((list) => list.favorite).length;
  const styleCount = context ? all.filter((list) => styleBoost(list) > 0).length : 0;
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
    } finally {
      setBusy(false);
    }
  };

  const navButton = (target: Nav, label: string, count: number | null, extra?: React.ReactNode) => {
    const active =
      nav.type === target.type &&
      (target.type !== 'source' ||
        (nav.type === 'source' && nav.id === target.id && nav.category === target.category));
    return (
      <button
        type="button"
        className={`wildcard-browser-nav${target.type === 'source' && target.category ? ' is-category' : ''}`}
        aria-pressed={active}
        onClick={() => setNav(target)}
      >
        {extra}
        <span className="wildcard-menu-main">{label}</span>
        {count !== null ? <span className="wildcard-menu-meta">{count}</span> : null}
      </button>
    );
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange} side="right">
      <SheetContent className="wildcard-browser" backdropBlur={false} showHandle={false}>
        <SheetHeader className="wildcard-browser-head">
          <SheetTitle>{t('wildcards.browser.title')}</SheetTitle>
          <SheetDescription className="sr-only">
            {t(onInsert ? 'wildcards.browser.description' : 'wildcards.manage.description')}
          </SheetDescription>
          <div className="wildcard-browser-tools">
            <Input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t('wildcards.browser.search')}
              aria-label={t('wildcards.browser.search')}
              className="wildcard-browser-search"
            />
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={busy}
              onClick={() => {
                const source = nav.type === 'source' ? sourceById.get(nav.id) : undefined;
                setAction({ kind: 'create', collection: source?.kind === 'user' ? source.id : '' });
              }}
            >
              <Plus width={13} height={13} aria-hidden="true" />
              {t('wildcards.manage.new')}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={() => setAction({ kind: 'import' })}
            >
              {t('wildcards.manage.import')}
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
                <SaveTemplate width={15} height={15} aria-hidden="true" />
              </Button>
            ) : null}
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={t('wildcards.browser.rescan')}
              data-tooltip={t('wildcards.browser.rescanTooltip')}
              disabled={busy}
              onClick={() => void rescan()}
            >
              <Refresh width={15} height={15} aria-hidden="true" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={t('wildcards.browser.openFolder')}
              data-tooltip={t('wildcards.browser.openFolderTooltip')}
              onClick={() => void revealWildcardsFolder().catch(() => {})}
            >
              <FolderOpen width={15} height={15} aria-hidden="true" />
            </Button>
          </div>
        </SheetHeader>
        <div className="wildcard-browser-body">
          <nav className="wildcard-browser-sources" aria-label={t('wildcards.browser.sources')}>
            {navButton({ type: 'all' }, t('wildcards.browser.all'), all.length)}
            {context
              ? navButton({ type: 'styles' }, t('wildcards.menu.forStyles'), styleCount)
              : null}
            {navButton({ type: 'favorites' }, t('wildcards.browser.favorites'), favoriteCount)}
            <div className="wildcard-menu-group">{t('wildcards.browser.sources')}</div>
            {sources.map((source) =>
              source.enabled ? (
                <div key={source.id}>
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
                  .slice(0, 8)
                  .map((skip) => `${skip.path}: ${skip.reason}`)
                  .join('\n')}
              >
                {t('wildcards.browser.skipped', { count: String(skippedCount) })}
              </div>
            ) : null}
          </nav>
          <div
            className="wildcard-browser-lists"
            role="listbox"
            aria-label={t('wildcards.menu.lists')}
          >
            {visible.length ? (
              visible.map((list) => (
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
                  {list.favorite ? <Star width={11} height={11} aria-hidden="true" /> : null}
                  <span className="wildcard-menu-meta">{list.entryCount}</span>
                </div>
              ))
            ) : (
              <p className="wildcard-browser-empty">
                {all.length ? t('wildcards.browser.noMatch') : t('wildcards.browser.none')}
              </p>
            )}
          </div>
          <section className="wildcard-browser-entries" aria-label={t('wildcards.browser.entries')}>
            {selected ? (
              <>
                <div className="wildcard-chip-head">
                  <span className="wildcard-chip-title">{selected.title}</span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    aria-pressed={selected.favorite}
                    aria-label={t('wildcards.browser.favorite')}
                    data-tooltip={t('wildcards.browser.favoriteTooltip')}
                    onClick={() => void toggleFavorite(selected)}
                  >
                    {selected.favorite ? (
                      <Star width={13} height={13} aria-hidden="true" />
                    ) : (
                      <StarOutline width={13} height={13} aria-hidden="true" />
                    )}
                  </Button>
                </div>
                <div className="wildcard-browser-meta">
                  {sourceById.get(selected.source)?.title ?? selected.source} · {selected.path}
                </div>
                {selected.sourceKind === 'user' ? (
                  <div className="my-2 flex flex-wrap gap-1">
                    <Button
                      type="button"
                      size="xs"
                      variant="secondary"
                      disabled={busy}
                      onClick={() => setAction({ kind: 'edit', list: selected })}
                    >
                      {t('wildcards.manage.edit')}
                    </Button>
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      disabled={busy}
                      data-tooltip={t('wildcards.manage.exportHint', {
                        name: sourceById.get(selected.source)?.title ?? selected.source,
                      })}
                      onClick={() => void download(selected.source)}
                    >
                      {t('wildcards.manage.export')}
                    </Button>
                  </div>
                ) : null}
                {onInsert ? (
                  <Button
                    type="button"
                    variant="secondary"
                    size="xs"
                    className="wildcard-browser-insert"
                    data-tooltip={t(
                      selected.kind === 'template'
                        ? 'wildcards.browser.randomTemplateTooltip'
                        : 'wildcards.browser.insertTooltip',
                    )}
                    onClick={() => insert(selected)}
                  >
                    <Plus width={12} height={12} aria-hidden="true" />
                    {t(
                      selected.kind === 'template'
                        ? 'wildcards.browser.randomTemplate'
                        : 'wildcards.browser.insert',
                    )}
                  </Button>
                ) : null}
                {onInsert && selected.kind === 'template' && entries?.entries.length ? (
                  <p className="wildcard-browser-note">{t('wildcards.browser.editTemplate')}</p>
                ) : null}
                <div className="wildcard-browser-entry-list" data-kind={selected.kind}>
                  {entries?.entries.map((entry, index) =>
                    onInsert ? (
                      <button
                        key={`${index}:${entry.text}`}
                        type="button"
                        className="wildcard-menu-option"
                        data-tooltip={t(
                          selected.kind === 'template'
                            ? 'wildcards.menu.templateTooltip'
                            : 'wildcards.browser.pinTooltip',
                        )}
                        onClick={() => insert(selected, entry.text)}
                      >
                        <span className="wildcard-menu-main">{entry.text}</span>
                        {entry.weight !== 1 ? (
                          <span className="wildcard-menu-meta">×{entry.weight}</span>
                        ) : null}
                      </button>
                    ) : (
                      <p key={index} className="break-words py-1">
                        {entry.text}
                        {entry.weight !== 1 && (
                          <span className="wildcard-menu-meta"> ×{entry.weight}</span>
                        )}
                      </p>
                    ),
                  )}
                  {entries && entries.total > entries.entries.length ? (
                    <p className="wildcard-browser-note">
                      {t('wildcards.browser.more', {
                        count: String(entries.total - entries.entries.length),
                      })}
                    </p>
                  ) : null}
                </div>
              </>
            ) : (
              <p className="wildcard-browser-empty">{t('wildcards.browser.pick')}</p>
            )}
          </section>
        </div>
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
