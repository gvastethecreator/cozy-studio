import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { CozyLoader as LoaderCircle } from '../CozyMascot';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  Xmark as X,
  ArrowRight,
  Database,
  Sparks as Sparkles,
  InfoCircle as Info,
  Heart,
  Copy,
  TextBox as TextPlus,
} from 'iconoir-react';
import {
  getStyleCategoryImage,
  getStyleThumbnail,
  STYLE_CATEGORY_PREVIEWS,
} from '../../lib/styleThumbnailCatalog';
import { styleCategoryImageKey } from '../../lib/recipeAssetKeys';
import { resolveStylePreviewImage } from '../../lib/stylePresetVisuals';
import { getLanguage, useT } from '../../lib/i18n';
import { StyleFilterCombobox } from './StyleFilterCombobox';
import { getPackIcon } from './stylePackIcons';

import {
  resolveStylePresetCatalogSearchPackIds,
  searchStylePresetCatalogIndex,
  type StylePresetCatalogSearchIndex,
  type StylePresetCatalogSearchResult,
} from './stylePresetManifests';
import {
  STYLE_PRESET_CATALOG_SEARCH_PACK_SUMMARIES,
  loadStylePresetCatalogSearchIndex,
} from './stylePresetCatalogSearchData';
import { buildStyleSearchFilters, STYLE_SEARCH_TASK_FILTERS } from './styleSearchProjection';

const SEARCH_RESULTS_PER_PAGE = 24;

interface StylePresetCatalogSearchSurfaceProps {
  workflowPromptOnly?: boolean;
  applyPresetLabel?: (name: string) => string;
  selectedIds?: ReadonlySet<string>;
  maxSlots?: number;
  favorites?: string[];
  onToggleFavorite?: (id: string) => void;
  onCopyPrompt?: (result: StylePresetCatalogSearchResult) => void;
  onUsePrompt?: (result: StylePresetCatalogSearchResult) => void;
  onClose: () => void;
  onSelectPreset: (result: StylePresetCatalogSearchResult) => void;
  onApplyPreset: (result: StylePresetCatalogSearchResult) => void;
}

type StyleCatalogLoadState =
  | { status: 'loading' }
  | { status: 'ready'; searchIndex: StylePresetCatalogSearchIndex }
  | { status: 'error' };

function useStylePresetCatalogSearchSurfaceController({
  workflowPromptOnly = false,
  applyPresetLabel,
  onClose,
  onSelectPreset,
  onApplyPreset,
  selectedIds,
  maxSlots = 5,
  favorites,
  onToggleFavorite,
  onCopyPrompt,
  onUsePrompt,
}: StylePresetCatalogSearchSurfaceProps) {
  const [catalogLoad, setCatalogLoad] = useState<StyleCatalogLoadState>({
    status: 'loading',
  });
  const searchIndex = catalogLoad.status === 'ready' ? catalogLoad.searchIndex : null;
  const [loadAttempt, setLoadAttempt] = useState(0);
  const favoriteIds = useMemo(() => new Set(favorites), [favorites]);
  const [query, setQuery] = useState('');
  const [information, setInformation] = useState<StylePresetCatalogSearchResult | null>(null);
  const [packId, setPackId] = useState('');
  const [task, setTask] = useState('');
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    searchInputRef.current?.focus();
  }, []);

  const filters = useMemo(
    () =>
      buildStyleSearchFilters({
        query,
        packId: packId || undefined,
        task: task || undefined,
        limit: 100000,
      }),
    [packId, query, task],
  );
  const packIdsToLoadKey = useMemo(
    () =>
      resolveStylePresetCatalogSearchPackIds({
        packSummaries: STYLE_PRESET_CATALOG_SEARCH_PACK_SUMMARIES,
        filters,
      }).join('|'),
    [filters],
  );
  const totalPresetCount = STYLE_PRESET_CATALOG_SEARCH_PACK_SUMMARIES.reduce(
    (total, pack) => total + pack.presetCount,
    0,
  );
  const packFilterOptions = useMemo(
    () => [
      { id: '', name: '', presetCount: totalPresetCount },
      ...STYLE_PRESET_CATALOG_SEARCH_PACK_SUMMARIES,
    ],
    [totalPresetCount],
  );

  useEffect(() => {
    let cancelled = false;
    setCatalogLoad({ status: 'loading' });
    const packIds = packIdsToLoadKey ? packIdsToLoadKey.split('|') : [];
    void loadStylePresetCatalogSearchIndex(packIds).then(
      (loaded) => {
        if (!cancelled) setCatalogLoad({ status: 'ready', searchIndex: loaded });
      },
      () => {
        if (!cancelled) setCatalogLoad({ status: 'error' });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [packIdsToLoadKey, loadAttempt]);

  const results = useMemo(
    () => (searchIndex ? searchStylePresetCatalogIndex(searchIndex, filters) : []),
    [filters, searchIndex],
  );

  return {
    catalogLoad,
    searchIndex,
    results,
    totalPresetCount,
    onClose,
    query,
    setQuery,
    searchInputRef,
    packFilterOptions,
    packId,
    setPackId,
    setTask,
    task,
    setLoadAttempt,
    selectedIds,
    maxSlots,
    workflowPromptOnly,
    applyPresetLabel,
    onApplyPreset,
    setInformation,
    onToggleFavorite,
    favoriteIds,
    onCopyPrompt,
    onUsePrompt,
    information,
    onSelectPreset,
  };
}

type StylePresetCatalogSearchSurfaceViewModel = ReturnType<
  typeof useStylePresetCatalogSearchSurfaceController
>;

function StylePresetCatalogSearchSurfaceView({
  model,
}: {
  model: StylePresetCatalogSearchSurfaceViewModel;
}) {
  const { t } = useT();
  const {
    catalogLoad,
    searchIndex,
    results,
    totalPresetCount,
    onClose,
    setInformation,
    information,
    onSelectPreset,
  } = model;

  return (
    <div
      lang={getLanguage()}
      data-style-catalog-root
      data-style-catalog-state={catalogLoad.status}
      data-style-catalog-results-count={searchIndex ? results.length : -1}
      className="absolute inset-0 z-40 flex flex-col bg-[color:var(--wba-bg)]"
    >
      <div className="flex h-16 shrink-0 items-center justify-between border-b border-[color:var(--wb-line)] px-6">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex size-9 items-center justify-center rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color-mix(in_srgb,var(--wb-ink)_6%,transparent)] text-[color:var(--wb-ink)]">
            <Database width={17} height={17} />
          </div>
          <div className="min-w-0">
            <h3 className="text-xs font-semibold tracking-normal text-[color:var(--wb-ink)]">
              {t('styleCatalog.title')}
            </h3>
            {searchIndex ? (
              <p className="mt-1 truncate text-[length:var(--wbp-label)] font-bold tracking-[0.16em] text-[color:var(--wb-muted)]">
                {t('styleCatalog.loaded', {
                  loaded: searchIndex.totalPresetCount,
                  total: totalPresetCount,
                })}
              </p>
            ) : catalogLoad.status === 'loading' ? (
              <div className="mt-1 flex items-center gap-1.5 text-[color:var(--wb-muted)]">
                <LoaderCircle size={10} className="animate-spin" />
                <span className="text-[length:var(--wbp-label)] font-bold tracking-[0.16em]">
                  {t('styleCatalog.loading')}
                </span>
              </div>
            ) : null}
          </div>
        </div>

        <Button
          variant="ghost"
          type="button"
          onClick={onClose}
          aria-label={t('styleCatalog.close')}
          className="flex size-9 items-center justify-center rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color-mix(in_srgb,var(--wb-ink)_6%,transparent)] text-[color:var(--wb-muted)] transition-colors hover:bg-[color-mix(in_srgb,var(--wb-ink)_8%,transparent)] hover:text-[color:var(--wb-ink)]"
        >
          <X width={16} height={16} />
        </Button>
      </div>

      <StyleCatalogSearchFilters model={model} />

      <StyleCatalogSearchResults
        key={JSON.stringify([model.query, model.packId, model.task])}
        model={model}
      />
      <Dialog
        open={Boolean(information)}
        onOpenChange={(open) => {
          if (!open) setInformation(null);
        }}
      >
        <DialogContent
          showCloseButton={false}
          aria-label={information ? t('styleCatalog.info', { name: information.name }) : undefined}
          className="style-detail-dialog gap-0 p-0"
        >
          {information && (
            <>
              <div className="flex items-center justify-between gap-4 p-4">
                <h3>{information.name}</h3>
                <Button
                  variant="ghost"
                  size="icon"
                  type="button"
                  aria-label={t('styleCatalog.closeInfo')}
                  onClick={() => setInformation(null)}
                >
                  <X width={16} height={16} />
                </Button>
              </div>
              <div className="p-4 space-y-3">
                <p>
                  {information.packName} · {information.categoryName}
                </p>
                <p>{information.styleAnchors?.join(', ') || information.tags.join(', ')}</p>
                <p>
                  {t('styleCatalog.supports', { tasks: information.supportedTasks.join(', ') })}
                </p>
                <Button
                  variant="ghost"
                  type="button"
                  onClick={() => {
                    onSelectPreset(information);
                    setInformation(null);
                  }}
                >
                  <ArrowRight width={14} height={14} /> {t('styleCatalog.browseCategory')}
                </Button>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

export const StylePresetCatalogSearchSurface: React.FC<StylePresetCatalogSearchSurfaceProps> = (
  props,
) => {
  const view = useStylePresetCatalogSearchSurfaceController(props);
  return <StylePresetCatalogSearchSurfaceView model={view} />;
};

function StyleCatalogSearchFilters({
  model,
}: {
  model: Pick<
    StylePresetCatalogSearchSurfaceViewModel,
    | 'query'
    | 'setQuery'
    | 'searchInputRef'
    | 'packFilterOptions'
    | 'packId'
    | 'setPackId'
    | 'setTask'
    | 'task'
  >;
}) {
  const { t, formatNumber } = useT();
  const { query, setQuery, searchInputRef, packFilterOptions, packId, setPackId, setTask, task } =
    model;

  return (
    <div className="flex shrink-0 flex-wrap items-center gap-3 border-b border-[color:var(--wb-line)] px-6 py-4">
      <div className="flex min-w-0 flex-1 basis-70 items-center gap-2 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] px-3 py-2">
        <Search width={15} height={15} className="text-[color:var(--wb-muted)]" />
        <Input
          data-style-catalog-search-input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t('styleCatalog.searchHint')}
          aria-label={t('styleCatalog.search')}
          className="w-full border-none bg-transparent text-xs font-medium text-[color:var(--wb-ink)] outline-none placeholder:text-[color:var(--wb-dim)]"
          ref={searchInputRef}
        />
        {query && (
          <Button
            variant="ghost"
            size="icon"
            type="button"
            onClick={() => setQuery('')}
            aria-label={t('styleCatalog.clearSearch')}
          >
            <X
              width={13}
              height={13}
              className="text-[color:var(--wb-muted)] hover:text-[color:var(--wb-ink)]"
            />
          </Button>
        )}
      </div>

      <StyleFilterCombobox
        className="style-search-pack-filter"
        label={t('styleCatalog.packFilter')}
        value={packId}
        options={packFilterOptions.map((pack) => ({
          value: pack.id,
          label: pack.id ? pack.name : t('styleCatalog.allPacks'),
          count: formatNumber(pack.presetCount),
          icon: pack.id ? getPackIcon(pack.id, 14) : undefined,
        }))}
        onChange={setPackId}
      />

      <div className="flex max-w-full flex-wrap items-center gap-1 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] p-1">
        {STYLE_SEARCH_TASK_FILTERS.map((filter) => (
          <Button
            variant="ghost"
            type="button"
            key={filter.id || 'all'}
            onClick={() => setTask(filter.id)}
            aria-pressed={task === filter.id}
            className="h-8 rounded-[var(--wb-radius)] px-2.5 text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-muted)] transition-colors hover:bg-[color-mix(in_srgb,var(--wb-ink)_8%,transparent)] hover:text-[color:var(--wb-ink)] aria-pressed:bg-[color:var(--wb-segment-selected)] aria-pressed:text-[color:var(--wb-ink)]"
          >
            {t(filter.labelKey)}
          </Button>
        ))}
      </div>
    </div>
  );
}

function StyleCatalogSearchResults({
  model,
}: {
  model: Pick<
    StylePresetCatalogSearchSurfaceViewModel,
    | 'catalogLoad'
    | 'setLoadAttempt'
    | 'searchIndex'
    | 'results'
    | 'selectedIds'
    | 'workflowPromptOnly'
    | 'applyPresetLabel'
    | 'maxSlots'
    | 'onApplyPreset'
    | 'setInformation'
    | 'onToggleFavorite'
    | 'favoriteIds'
    | 'onCopyPrompt'
    | 'onUsePrompt'
  >;
}) {
  const { t } = useT();
  const {
    catalogLoad,
    setLoadAttempt,
    searchIndex,
    results,
    selectedIds,
    workflowPromptOnly,
    applyPresetLabel,
    maxSlots,
    onApplyPreset,
    setInformation,
    onToggleFavorite,
    favoriteIds,
    onCopyPrompt,
    onUsePrompt,
  } = model;

  const [page, setPage] = useState(0);
  const scrollRef = useRef<HTMLDivElement>(null);
  const pageCount = Math.ceil(results.length / SEARCH_RESULTS_PER_PAGE);
  const currentPage = Math.min(page, Math.max(0, pageCount - 1));
  const firstResult = currentPage * SEARCH_RESULTS_PER_PAGE;
  const pageResults = results.slice(firstResult, firstResult + SEARCH_RESULTS_PER_PAGE);

  const changePage = (nextPage: number) => {
    setPage(nextPage);
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  };

  return (
    <>
      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto px-6 py-5 custom-scrollbar">
        {catalogLoad.status === 'error' ? (
          <div className="flex h-full min-h-80 flex-col items-center justify-center gap-4 text-[color:var(--wb-muted)]">
            <p role="alert" className="text-sm">
              {t('styleCatalog.loadError')}
            </p>
            <Button
              variant="ghost"
              type="button"
              onClick={() => setLoadAttempt((attempt) => attempt + 1)}
              className="rounded-[var(--wb-radius)] border border-[color:var(--wb-border)] px-4 py-2 text-sm font-semibold text-[color:var(--wb-ink)] transition-colors hover:bg-[color-mix(in_srgb,var(--wb-ink)_8%,transparent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            >
              {t('styleCatalog.retry')}
            </Button>
          </div>
        ) : !searchIndex ? (
          <div
            role="status"
            className="flex h-full min-h-80 flex-col items-center justify-center gap-4 text-[color:var(--wb-dim)]"
          >
            <LoaderCircle size={32} className="animate-spin opacity-25" />
            <span className="text-xs font-semibold tracking-normal">
              {t('styleCatalog.loading')}
            </span>
          </div>
        ) : results.length > 0 ? (
          <div
            data-style-catalog-results
            className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,24rem),1fr))] gap-3"
          >
            {pageResults.map((result) => {
              const resultImageFromDefault = getStyleThumbnail(result.id);
              const categoryImage = getStyleCategoryImage(
                styleCategoryImageKey(result.packId, result.categoryName),
              );
              const resultImageFromPreview = resolveStylePreviewImage({
                categoryImage,
                categoryPreviewImage: STYLE_CATEGORY_PREVIEWS[result.categoryName],
              });
              const resultImage = resultImageFromDefault || resultImageFromPreview;
              const resultImageIsPreview =
                !resultImageFromDefault && Boolean(resultImageFromPreview);
              return (
                <div
                  key={result.id}
                  data-style-catalog-result
                  data-style-catalog-result-id={result.id}
                  className="group relative flex min-w-0 gap-4 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color-mix(in_srgb,var(--wb-ink)_3%,transparent)] p-3 transition-colors hover:border-[color:var(--wb-border)] hover:bg-[color-mix(in_srgb,var(--wb-ink)_6%,transparent)]"
                >
                  <Button
                    variant="ghost"
                    type="button"
                    aria-label={
                      applyPresetLabel?.(result.name) ??
                      (workflowPromptOnly
                        ? t('styleCatalog.addToPrompt', { name: result.name })
                        : t(
                            selectedIds?.has(result.id)
                              ? 'styleCatalog.remove'
                              : 'styleCatalog.select',
                            {
                              name: result.name,
                            },
                          ))
                    }
                    aria-pressed={
                      workflowPromptOnly ? undefined : (selectedIds?.has(result.id) ?? false)
                    }
                    disabled={
                      !workflowPromptOnly &&
                      (selectedIds?.size ?? 0) >= maxSlots &&
                      !selectedIds?.has(result.id)
                    }
                    onClick={() => onApplyPreset(result)}
                    className="catalog-card-hit"
                  />
                  {selectedIds?.has(result.id) && (
                    <span className="catalog-selected-mark" aria-hidden="true">
                      ✓
                    </span>
                  )}
                  <div className="relative h-24 w-18 shrink-0 overflow-hidden rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-panel)]">
                    {resultImage ? (
                      <>
                        <img
                          src={resultImage}
                          alt={result.name}
                          loading="lazy"
                          decoding="async"
                          className="size-full object-cover transition-transform duration-200 motion-safe:group-hover:scale-[1.02]"
                        />
                        {resultImageIsPreview ? (
                          <div className="absolute left-2 top-2 z-10 rounded-full border border-sky-400/2 bg-sky-500/15 px-2 py-1 text-[length:var(--wbp-label)] font-semibold tracking-[0.14em] text-[color:var(--wb-info)]  shadow-lg">
                            {t('styleCatalog.preview')}
                          </div>
                        ) : null}
                      </>
                    ) : (
                      <div className="flex size-full items-center justify-center text-[color:var(--wb-dim)]">
                        <Sparkles width={18} height={18} />
                      </div>
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex min-w-0 items-start justify-between gap-3">
                      <div className="min-w-0">
                        <h4 className="line-clamp-2 text-sm font-semibold text-[color:var(--wb-ink)] [overflow-wrap:anywhere]">
                          {result.name}
                        </h4>
                        <p className="mt-1 flex min-w-0 items-center gap-1.5 text-[length:var(--wbp-label)] font-medium text-[color:var(--wb-muted)]">
                          {getPackIcon(result.packId, 13)}
                          <span className="min-w-0 truncate">{result.packName}</span>
                        </p>
                        <div className="mt-1 flex min-w-0 flex-wrap items-baseline gap-x-2 text-[length:var(--wbp-label)] text-[color:var(--wb-muted)]">
                          <span className="min-w-0 [overflow-wrap:anywhere]">
                            {result.categoryName}
                          </span>
                          <span className="min-w-0 font-mono [overflow-wrap:anywhere]">
                            {result.id}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {result.tags.slice(0, 5).map((tag) => (
                        <span
                          key={tag}
                          className="rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] px-1.5 py-1 text-[length:var(--wbp-label)] font-bold text-[color:var(--wb-muted)]"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>

                    <div className="catalog-hover-actions relative z-10 mt-4 flex flex-wrap items-center gap-2">
                      <Button
                        variant="ghost"
                        size="icon"
                        type="button"
                        aria-label={t('styleCatalog.info', { name: result.name })}
                        onClick={() => setInformation(result)}
                      >
                        <Info width={16} height={16} />
                      </Button>
                      {onToggleFavorite && (
                        <Button
                          variant="ghost"
                          size="icon"
                          type="button"
                          aria-label={t(
                            favoriteIds.has(result.id)
                              ? 'styleCatalog.unfavorite'
                              : 'styleCatalog.favorite',
                            {
                              name: result.name,
                            },
                          )}
                          aria-pressed={favoriteIds.has(result.id)}
                          onClick={() => onToggleFavorite(result.id)}
                        >
                          <Heart
                            width={16}
                            height={16}
                            fill={favoriteIds.has(result.id) ? 'currentColor' : 'none'}
                          />
                        </Button>
                      )}
                      {onCopyPrompt && (
                        <Button
                          variant="ghost"
                          size="icon"
                          type="button"
                          aria-label={t('styleCatalog.copy', { name: result.name })}
                          onClick={() => onCopyPrompt(result)}
                        >
                          <Copy width={16} height={16} />
                        </Button>
                      )}
                      {onUsePrompt && (
                        <Button
                          variant="ghost"
                          size="icon"
                          type="button"
                          aria-label={t('styleCatalog.usePrompt', { name: result.name })}
                          onClick={() => onUsePrompt(result)}
                        >
                          <TextPlus width={16} height={16} />
                        </Button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="flex h-full min-h-80 flex-col items-center justify-center gap-4 text-[color:var(--wb-dim)]">
            <Search width={32} height={32} className="opacity-25" />
            <span className="text-xs font-semibold tracking-normal">{t('styleCatalog.empty')}</span>
          </div>
        )}
      </div>
      {pageCount > 1 && (
        <nav
          aria-label={t('styleCatalog.pages')}
          className="studio-bar flex shrink-0 items-center justify-between gap-2 border-t border-[color:var(--wb-line)] px-3 py-2 sm:px-6"
        >
          <Button
            variant="secondary"
            type="button"
            disabled={currentPage === 0}
            onClick={() => changePage(currentPage - 1)}
            className=" px-3"
          >
            {t('styleCatalog.previous')}
          </Button>
          <span
            aria-live="polite"
            className="text-center text-xs tabular-nums text-[color:var(--wb-muted)]"
          >
            {t('styleCatalog.pageRange', {
              first: firstResult + 1,
              last: firstResult + pageResults.length,
              total: results.length,
            })}
          </span>
          <Button
            variant="secondary"
            type="button"
            disabled={currentPage + 1 >= pageCount}
            onClick={() => changePage(currentPage + 1)}
            className=" px-3"
          >
            {t('styleCatalog.next')}
          </Button>
        </nav>
      )}
    </>
  );
}
