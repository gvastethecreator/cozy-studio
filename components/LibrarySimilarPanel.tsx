import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  IconPhotoSearch,
  IconSearch,
  IconX,
  IconLibraryPhoto,
  IconRefresh,
} from '@tabler/icons-react';
import type { GeneratedImage, GeneratedImageWithConfig } from '../types';
import type { RankedQuery } from '../packages/shared/src/catalogRanked';
import { useT } from '../lib/i18n';
import { computeImageGridLayout, resolveQuantizedImageGridWindow } from '../lib/imageGridLayout';
import type { ImageGridModel, ImageItemProps } from './ImageGrid';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { CozyLoader } from './CozyMascot';

export type ChangeSimilarity = (query: RankedQuery | null, example?: GeneratedImage) => void;

export interface SimilarResults {
  query: RankedQuery;
  example?: GeneratedImage;
  images: GeneratedImageWithConfig[];
  loading: boolean;
  error: boolean;
  retry: () => void;
  open: (image: GeneratedImageWithConfig) => void;
}

interface Props {
  model: ImageGridModel;
  results: SimilarResults;
  onChange: ChangeSimilarity;
  Card: React.ComponentType<ImageItemProps>;
}

function SearchField({ query, onChange }: Pick<Props, 'onChange'> & { query: RankedQuery }) {
  const { t } = useT();
  const input = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    const frame = requestAnimationFrame(() => input.current?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(frame);
  }, []);
  const [text, setText] = useState('text' in query ? query.text : '');
  return (
    <form
      className="flex min-w-0 flex-1 gap-1"
      onSubmit={(event) => {
        event.preventDefault();
        if (text.trim()) onChange({ text: text.trim() });
      }}
    >
      <Input
        ref={input}
        aria-label={t('library.similar.prompt')}
        className="min-w-0"
        autoComplete="off"
        maxLength={512}
        placeholder={t('library.similar.newSearch')}
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
      <Button
        type="submit"
        size="icon"
        variant="secondary"
        disabled={!text.trim()}
        aria-label={t('library.similar.submit')}
        data-tooltip={t('library.similar.submit')}
      >
        <IconSearch aria-hidden />
      </Button>
    </form>
  );
}

export function LibrarySimilarPanel({ model, results, onChange, Card }: Props) {
  const { t, formatNumber } = useT();
  const { images, example, loading, error, query } = results;
  const status = model.searchStatus;
  const phase = status?.phase;
  const partial = phase === 'indexing' || phase === 'paused';
  const notReady =
    status && ((!partial && phase !== 'ready' && phase !== 'checking') || status.indexed === 0);
  const selected = model.searchExample;
  const showSelected =
    selected && !error && !notReady && images.some((image) => image.id === selected.id);
  const title = t('library.similar.panel');
  const queryKey = JSON.stringify(query);
  const scroller = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(316);
  const [scrollTop, setScrollTop] = useState(0);
  const anchor = useRef(0);
  useLayoutEffect(() => {
    const node = scroller.current!;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => {
    scroller.current!.scrollTop = 0;
    setScrollTop(0);
    anchor.current = 0;
  }, [queryKey]);
  const layout = useMemo(
    () =>
      computeImageGridLayout({
        entries: images,
        viewMode: 'mosaic',
        titleMode: 'hover',
        thumbnailSize: 144,
        gap: 6,
        containerWidth: width,
        viewportWidth: model.viewportWidth,
        columns: width >= 294 ? 2 : 1,
      }),
    [images, width, model.viewportWidth],
  );
  const { indices } = resolveQuantizedImageGridWindow(null, {
    layout,
    scrollTop,
    viewportHeight: model.viewportHeight,
    overscanPx: 300,
  });
  return (
    <>
      <header className="studio-panel-header">
        <IconPhotoSearch size={17} aria-hidden />
        <h2 className="studio-panel-title">{title}</h2>
        {selected && selected.id !== example?.id && (
          <Button
            className="studio-panel-icon"
            size="icon"
            variant="ghost"
            data-tooltip={t('library.similar.useExample')}
            aria-label={t('library.similar.useExample')}
            onClick={() => onChange({ imageId: selected.id }, selected)}
          >
            <img
              src={selected.thumbnail || selected.src}
              className="size-5 rounded object-cover"
              alt=""
            />
          </Button>
        )}
        {showSelected && (
          <Button
            className="studio-panel-icon"
            size="icon"
            variant="ghost"
            data-tooltip={t('library.similar.reveal')}
            aria-label={t('library.similar.reveal')}
            onClick={() => model.revealResult(selected.id)}
          >
            <IconLibraryPhoto aria-hidden />
          </Button>
        )}
        <span className="studio-panel-count" role="status">
          {!error && !loading && !notReady ? formatNumber(images.length) : null}
        </span>
        <Button
          className="studio-panel-icon"
          variant="ghost"
          size="icon"
          onClick={model.closeResults}
          aria-label={t('viewer.closeShort')}
          data-tooltip={t('viewer.closeShort')}
        >
          <IconX aria-hidden />
        </Button>
      </header>
      <div className="similar-controls">
        <div className="flex items-center gap-2">
          {example && (
            <img
              src={example.thumbnail || example.src}
              alt={t('library.similar.example')}
              data-tooltip={t('library.similar.example')}
              className="size-9 rounded object-cover"
            />
          )}
          <SearchField key={queryKey} query={query} onChange={onChange} />
        </div>
        {status && partial && (
          <div className="flex items-center gap-1 text-xs text-muted-foreground">
            <span className="flex-1">
              {t(`library.similar.phase.${phase}`)} ·{' '}
              {t('library.similar.indexed', {
                indexed: formatNumber(status.indexed),
                total: formatNumber(status.total),
              })}
            </span>
            <Button
              size="icon"
              variant="ghost"
              className="studio-panel-icon"
              disabled={loading}
              onClick={results.retry}
              aria-label={t('library.retry')}
              data-tooltip={t('library.retry')}
            >
              <IconRefresh aria-hidden />
            </Button>
          </div>
        )}
      </div>
      <div
        ref={scroller}
        className="similar-matches"
        aria-busy={loading}
        onScroll={(event) => setScrollTop(Math.floor(event.currentTarget.scrollTop / 120) * 120)}
        onKeyDown={(event) => {
          if (
            event.defaultPrevented ||
            (event.target instanceof Element && event.target.closest('[role=menu]'))
          )
            return;
          if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a') {
            event.preventDefault();
            model.onSelectIds(
              images.map((image) => image.id),
              'replace',
            );
            return;
          }
          const card = (event.target as HTMLElement).closest<HTMLElement>(
            '[data-catalog-image-id]',
          );
          const i = layout.indexById.get(card?.dataset.catalogImageId ?? '');
          if (i === undefined) return;
          const step =
            event.key === 'ArrowLeft'
              ? -1
              : event.key === 'ArrowRight'
                ? 1
                : event.key === 'ArrowDown'
                  ? layout.columnCount
                  : event.key === 'ArrowUp'
                    ? -layout.columnCount
                    : 0;
          if (step) {
            event.preventDefault();
            scroller.current
              ?.querySelector<HTMLElement>(`[aria-posinset="${i + step + 1}"] [data-card-open]`)
              ?.focus();
          }
        }}
      >
        {loading && !images.length ? (
          <div role="status" className="similar-message">
            <CozyLoader size={24} />
            {t('library.similar.searching')}
          </div>
        ) : error || notReady || !images.length ? (
          <div role={error ? 'alert' : 'status'} className="similar-message">
            <IconPhotoSearch size={28} aria-hidden />
            <strong>
              {notReady
                ? t(`library.similar.phase.${status.phase}`)
                : error
                  ? t('library.catalogError')
                  : t('library.similar.noResults')}
            </strong>
            {notReady
              ? t('library.similar.notReady')
              : error
                ? t('library.similar.searchError')
                : t('library.similar.noResultsHint')}
            {error && !notReady && (
              <Button variant="secondary" size="sm" onClick={results.retry}>
                {t('library.retry')}
              </Button>
            )}
            <Button variant="ghost" size="sm" onClick={() => model.searchTrigger.current?.click()}>
              {t('library.similar.manage')}
            </Button>
          </div>
        ) : (
          <div
            role="list"
            aria-label={title}
            style={{ height: layout.totalHeight }}
            className="relative"
          >
            {indices.map((i) => {
              const image = images[i];
              return (
                <div
                  role="listitem"
                  aria-posinset={i + 1}
                  aria-setsize={images.length}
                  key={image.id}
                  className="absolute"
                  style={{
                    width: layout.w[i],
                    height: layout.h[i],
                    top: layout.y[i],
                    left: layout.x[i],
                  }}
                >
                  <Card
                    workspaceId={model.workspaceId}
                    image={image}
                    isSelected={model.selectedImageIdSet.has(image.id)}
                    onImageClick={(_, __, modifiers) => {
                      const add = modifiers.ctrlKey || modifiers.metaKey;
                      if (modifiers.shiftKey) {
                        model.onSelectIds(
                          layout.ids.slice(
                            Math.min(i, anchor.current),
                            Math.max(i, anchor.current) + 1,
                          ),
                          add ? 'add' : 'replace',
                        );
                        return;
                      }
                      anchor.current = i;
                      if (add)
                        model.onSelectionChange(image.id, !model.selectedImageIdSet.has(image.id));
                      else model.onSelectIds([image.id], 'replace');
                    }}
                    onImageOpen={results.open}
                    onSelectionChange={model.onSelectionChange}
                    onRegenerate={model.onRegenerate}
                    onAddToContext={model.onAddToContext}
                    onLoadConfig={model.onLoadConfig}
                    onLoadFromImage={model.onLoadFromImage}
                    onDelete={model.onDelete}
                    onToggleFavorite={model.onToggleFavorite}
                    extensionBadge={model.extensionBadges.get(image.id)}
                    viewMode="mosaic"
                    thumbnailSize={144}
                    itemWidth={layout.w[i]}
                    itemHeight={layout.h[i]}
                    titleMode="hover"
                    isCoarsePointer={model.isCoarsePointer}
                    language={model.language}
                    labels={model.cardLabels}
                  />
                </div>
              );
            })}
          </div>
        )}
      </div>
    </>
  );
}
