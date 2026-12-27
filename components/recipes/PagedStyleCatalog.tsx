import { IconAlertTriangle, IconSearch, IconStarFilled } from '@tabler/icons-react';
import { EmptyState } from '../EmptyState';
import { useLookInStore } from './lookInStore';
import { NoStylePacksNotice } from './NoStylePacksNotice';
import { useT } from '../../lib/i18n';
import { getStyleCategoryDisplayName } from './styles/collections/categoryDisplayNames';
import { getPackIcon } from './stylePackIcons';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import type {
  StylePresetCatalogSearchIndex,
  StylePresetCatalogSearchIndexEntry,
} from './stylePresetManifests';
import type { StyleRuntimePack, StyleRuntimePreset } from './styles/runtimeTypes';
import type { StyleBrowserSortOrder } from './styleBrowserRenderPlan';
import {
  createStyleGridMetrics,
  createStyleGridVirtualWindow,
  STYLE_GRID_CARD_GAP_PX,
  STYLE_GRID_DEFAULT_VIEWPORT_HEIGHT_PX,
  STYLE_GRID_GROUP_HEADER_HEIGHT_PX,
} from './styleGridVirtualization';
import { measureStyleGridWidth } from './styleGridWidth';

export function PagedStyleCatalog({
  loadIndex,
  query,
  sortOrder,
  favorites,
  favoritesOnly,
  memberIds,
  extraIndex,
  loadedPacks,
  userStylePack,
  loadPacks,
  renderCard,
  columns,
  grouped,
  onWidthChange,
  onClearSearch,
  onShowAll,
  onSearchAll,
}: {
  loadIndex: () => Promise<StylePresetCatalogSearchIndex>;
  query: string;
  sortOrder: StyleBrowserSortOrder;
  favorites: string[];
  favoritesOnly: boolean;
  /** Lists only these styles; null while they are not known yet. */
  memberIds?: ReadonlySet<string> | null;
  extraIndex: StylePresetCatalogSearchIndex | null;
  loadedPacks: Record<string, StyleRuntimePack>;
  userStylePack?: StyleRuntimePack;
  loadPacks: (ids: readonly string[]) => Promise<StyleRuntimePack[]>;
  renderCard: (preset: StyleRuntimePreset) => React.ReactNode;
  columns: number;
  grouped: boolean;
  onWidthChange: (width: number) => void;
  onClearSearch?: () => void;
  onShowAll?: () => void;
  /** Runs the same search over every style; set while the list holds only some. */
  onSearchAll?: () => void;
}) {
  const { t } = useT();
  const [index, setIndex] = useState<StylePresetCatalogSearchIndex | null>(null);
  const [indexError, setIndexError] = useState(false);
  const [packsError, setPacksError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [viewport, setViewport] = useState({
    top: 0,
    height: STYLE_GRID_DEFAULT_VIEWPORT_HEIGHT_PX,
    width: 0,
  });
  useEffect(() => {
    const element = scrollRef.current;
    if (!element) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      const width = measureStyleGridWidth(element);
      const next = {
        top: element.scrollTop,
        height: element.clientHeight || STYLE_GRID_DEFAULT_VIEWPORT_HEIGHT_PX,
        width,
      };
      setViewport((current) =>
        current.top === next.top && current.height === next.height && current.width === next.width
          ? current
          : next,
      );
      onWidthChange(width);
    };
    const scheduleUpdate = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    element.addEventListener('scroll', scheduleUpdate, { passive: true });
    return () => {
      observer.disconnect();
      element.removeEventListener('scroll', scheduleUpdate);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [onWidthChange]);
  useEffect(() => {
    let cancelled = false;
    loadIndex().then(
      (value) => {
        if (!cancelled) {
          setIndex(value);
          setIndexError(false);
        }
      },
      () => {
        if (!cancelled) setIndexError(true);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [attempt, loadIndex]);
  const results = useMemo(() => {
    const search = query.trim().toLowerCase();
    const favoriteIds = new Set(favorites);
    const entries = [...(extraIndex?.presets ?? []), ...(index?.presets ?? [])].filter(
      (entry) =>
        (!memberIds || memberIds.has(entry.id)) &&
        (!search || entry.searchableText.includes(search)) &&
        (!favoritesOnly || favoriteIds.has(entry.id)),
    );
    if (sortOrder === 'az' || sortOrder === 'za')
      entries.sort(
        (a, b) =>
          a.name.localeCompare(b.name, undefined, { numeric: true }) *
          (sortOrder === 'za' ? -1 : 1),
      );
    else if (sortOrder !== 'source') {
      const key = sortOrder.startsWith('created') ? 'createdAt' : 'updatedAt';
      const timestamp = (entry: StylePresetCatalogSearchIndexEntry) =>
        typeof entry[key] === 'number'
          ? (entry[key] as number)
          : Date.parse(String(entry[key] ?? '')) || 0;
      entries.sort((a, b) => (timestamp(a) - timestamp(b)) * (sortOrder.endsWith('desc') ? -1 : 1));
    }
    return entries;
  }, [extraIndex, favorites, favoritesOnly, index, memberIds, query, sortOrder]);
  const layout = useMemo(() => {
    const groups = new Map<string, StylePresetCatalogSearchIndexEntry[]>();
    for (const entry of results) {
      const key = grouped ? JSON.stringify([entry.packId, entry.categoryId]) : '';
      const entries = groups.get(key);
      if (entries) entries.push(entry);
      else groups.set(key, [entry]);
    }
    let height = 0;
    const sections = [...groups].map(([groupKey, entries]) => {
      const metrics = createStyleGridMetrics({
        presetCount: entries.length,
        gridColumns: columns,
        containerWidth: viewport.width,
      });
      const headerHeight = groupKey ? STYLE_GRID_GROUP_HEADER_HEIGHT_PX : 0;
      const top = height;
      height += headerHeight + metrics.totalHeight + STYLE_GRID_CARD_GAP_PX;
      return { groupKey, entries, top, headerHeight, metrics };
    });
    return { sections, height };
  }, [results, grouped, columns, viewport.width]);
  const visibleSections = useMemo(() => {
    const top = Math.max(0, viewport.top - 12);
    const bottom = top + viewport.height;
    return layout.sections
      .filter((section) => {
        const overscan = section.metrics.rowHeight * 2;
        return (
          section.top <= bottom + overscan &&
          section.top + section.headerHeight + section.metrics.totalHeight >= top - overscan
        );
      })
      .map((section) => ({
        ...section,
        window: createStyleGridVirtualWindow({
          presetCount: section.entries.length,
          gridColumns: columns,
          containerWidth: viewport.width,
          viewportTop: top - section.top - section.headerHeight,
          viewportBottom: bottom - section.top - section.headerHeight,
          overscanRows: 2,
          targetPresetCount: 0,
        }),
      }));
  }, [layout, viewport, columns]);
  const visibleEntries = useMemo(
    () =>
      visibleSections.flatMap((section) =>
        section.entries.slice(section.window.startIndex, section.window.endIndex),
      ),
    [visibleSections],
  );
  const visiblePackIds = useMemo(
    () => [...new Set(visibleEntries.map((entry) => entry.packId))],
    [visibleEntries],
  );
  const presetById = useMemo(
    () =>
      new Map(
        visiblePackIds.flatMap((id) => {
          const pack = userStylePack && id === userStylePack.id ? userStylePack : loadedPacks[id];
          return (pack?.presets ?? []).map((preset) => [preset.id, preset] as const);
        }),
      ),
    [loadedPacks, userStylePack, visiblePackIds],
  );
  const unloadedPackKey = useMemo(
    () =>
      visiblePackIds
        .filter((id) => !(userStylePack && id === userStylePack.id) && !loadedPacks[id])
        .join('|'),
    [loadedPacks, userStylePack, visiblePackIds],
  );
  useEffect(() => {
    if (!unloadedPackKey) {
      setPacksError(false);
      return;
    }
    let cancelled = false;
    setPacksError(false);
    void loadPacks(unloadedPackKey.split('|')).catch(() => {
      if (!cancelled) setPacksError(true);
    });
    return () => {
      cancelled = true;
    };
  }, [unloadedPackKey, loadPacks, attempt]);
  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
    setViewport((current) => (current.top ? { ...current, top: 0 } : current));
  }, [query, sortOrder, favoritesOnly, grouped, memberIds]);
  return (
    <div className="paged-style-catalog">
      <div
        ref={scrollRef}
        className="paged-style-catalog-scroll custom-scrollbar"
        aria-busy={!index || Boolean(unloadedPackKey)}
      >
        {indexError || packsError ? (
          <EmptyState
            tone="error"
            icon={<IconAlertTriangle />}
            title={t('emptyState.styles.loadError')}
            actions={[
              {
                label: t('library.retry'),
                variant: 'secondary',
                onClick: () => setAttempt((value) => value + 1),
              },
            ]}
          />
        ) : !index || memberIds === null ? (
          <p role="status">{t('settings.styles.loading')}</p>
        ) : !results.length ? (
          <PagedStyleCatalogEmpty
            query={query.trim()}
            favoritesOnly={favoritesOnly}
            hasFavorites={favorites.length > 0}
            hasStyles={Boolean(index.presets.length || extraIndex?.presets.length)}
            onClearSearch={onClearSearch}
            onShowAll={onShowAll}
            onSearchAll={onSearchAll}
          />
        ) : null}
        <div style={{ position: 'relative', height: layout.height }}>
          {visibleSections.map(({ groupKey, entries, top, headerHeight, window }) => (
            <section key={groupKey} style={{ position: 'absolute', top, width: '100%' }}>
              {groupKey && (
                <h3 className="style-group-heading" style={{ height: headerHeight }}>
                  {getPackIcon(entries[0].packId, 14)}
                  <span className="min-w-0 truncate">
                    {entries[0].packName} /{' '}
                    {getStyleCategoryDisplayName(entries[0].packId, entries[0].categoryName)}
                  </span>
                  <small>{entries.length}</small>
                </h3>
              )}
              <div style={{ position: 'relative', height: window.totalHeight }}>
                <div
                  className="paged-style-grid"
                  style={{
                    gridTemplateColumns: `repeat(${Math.max(1, columns)}, minmax(0, 1fr))`,
                    position: 'absolute',
                    top: window.topSpacerHeight,
                    width: '100%',
                    gap: STYLE_GRID_CARD_GAP_PX,
                  }}
                >
                  {entries.slice(window.startIndex, window.endIndex).map((entry) => {
                    const preset = presetById.get(entry.id);
                    return preset ? (
                      renderCard(preset)
                    ) : (
                      <div
                        key={entry.id}
                        className="style-card-loading"
                        aria-label={t('styleBrowser.loading.named', { name: entry.name })}
                      />
                    );
                  })}
                </div>
              </div>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}

function PagedStyleCatalogEmpty({
  query,
  favoritesOnly,
  hasFavorites,
  hasStyles,
  onClearSearch,
  onShowAll,
  onSearchAll,
}: {
  query: string;
  favoritesOnly: boolean;
  hasFavorites: boolean;
  hasStyles: boolean;
  onClearSearch?: () => void;
  onShowAll?: () => void;
  onSearchAll?: () => void;
}) {
  const { t } = useT();
  const lookInStore = useLookInStore();
  if (!hasStyles) return <NoStylePacksNotice />;
  if (query)
    return (
      <EmptyState
        icon={<IconSearch />}
        title={t('emptyState.styles.noMatches')}
        detail={t('emptyState.styles.noMatchesQuery', { query })}
        actions={[
          ...(onSearchAll
            ? [
                {
                  label: t('emptyState.styles.searchAll'),
                  variant: 'default' as const,
                  onClick: onSearchAll,
                },
              ]
            : []),
          ...(onSearchAll ? lookInStore : []),
          ...(onClearSearch
            ? [
                {
                  label: t('emptyState.clearSearch'),
                  variant: onSearchAll ? ('ghost' as const) : ('default' as const),
                  onClick: onClearSearch,
                },
              ]
            : []),
          ...(onSearchAll ? [] : lookInStore),
        ]}
      />
    );
  return (
    <EmptyState
      icon={favoritesOnly ? <IconStarFilled /> : <IconSearch />}
      title={
        !favoritesOnly
          ? t('emptyState.styles.noMatches')
          : hasFavorites
            ? t('emptyState.styles.favoritesUnavailable')
            : t('emptyState.styles.noFavorites')
      }
      actions={
        onShowAll
          ? [{ label: t('emptyState.styles.showAll'), variant: 'ghost', onClick: onShowAll }]
          : undefined
      }
    />
  );
}
