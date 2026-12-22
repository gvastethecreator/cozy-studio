import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { IconPhotoFilled as Photo, IconSearch as Search } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { formatErrorMessage } from '../utils/runtimeLogger';
import { useT } from '../lib/i18n';
import { materializeCatalogEntryImage } from '../lib/studioCatalogImageAdapter';
import type { CatalogImage } from '../packages/shared/src';
import { queryCatalog } from '../services/studio-api/catalog';
import { EmptyState } from './EmptyState';

const PAGE = 60;
const NO_IMAGES: CatalogImage[] = [];

/** Picks up to `max` images of the Library, in the order the user chooses them. */
export default function LibraryImagePicker({
  workspaceId,
  max,
  onAdd,
  onClose,
}: {
  workspaceId: string;
  max: number;
  onAdd: (images: CatalogImage[]) => void;
  onClose: () => void;
}) {
  const { t } = useT();
  const [open, setOpen] = useState(true);
  const [query, setQuery] = useState('');
  const [everywhere, setEverywhere] = useState(false);
  const [page, setPage] = useState<{ images: CatalogImage[]; hasMore: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<CatalogImage[]>([]);
  const request = useRef(0);
  const images = page?.images ?? NO_IMAGES;

  const load = useCallback(
    async (previous: CatalogImage[]) => {
      const id = ++request.current;
      setError(null);
      try {
        const next = await queryCatalog({
          ...(everywhere ? { scope: 'all' as const } : { workspaceId }),
          origin: 'all',
          q: query.trim() || undefined,
          offset: previous.length,
          limit: PAGE,
        });
        if (request.current !== id) return;
        const known = new Set(previous.map((image) => image.id));
        setPage({
          images: [...previous, ...next.images.filter((image) => !known.has(image.id))],
          hasMore: next.hasMore,
        });
      } catch (cause) {
        if (request.current === id) setError(formatErrorMessage(cause));
      }
    },
    [everywhere, query, workspaceId],
  );
  useEffect(() => {
    const timer = setTimeout(() => void load(NO_IMAGES), query ? 200 : 0);
    return () => {
      clearTimeout(timer);
      request.current += 1;
    };
  }, [load, query]);

  const toggle = (image: CatalogImage) =>
    setSelected((current) =>
      current.some((item) => item.id === image.id)
        ? current.filter((item) => item.id !== image.id)
        : // With one free place, choosing another image replaces the first choice.
          max === 1
          ? [image]
          : current.length < max
            ? [...current, image]
            : current,
    );

  // The composer rail is its own containing block, so the dialog lives in the page body.
  return createPortal(
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setOpen(false);
      }}
      onOpenChangeComplete={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogContent className="library-picker" initialFocus="input">
        <DialogHeader>
          <DialogTitle>{t('referencePicker.title')}</DialogTitle>
          <DialogDescription className="sr-only">
            {t('referencePicker.hint', { count: max })}
          </DialogDescription>
        </DialogHeader>
        <label className="library-picker-search">
          <Search width={16} height={16} aria-hidden="true" />
          <Input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            aria-label={t('library.search')}
            placeholder={t('library.search')}
          />
        </label>
        <div
          className="library-picker-scroll custom-scrollbar"
          aria-busy={page === null && !error}
          onScroll={(event) => {
            const node = event.currentTarget;
            if (page?.hasMore && node.scrollHeight - node.scrollTop - node.clientHeight < 200) {
              setPage({ ...page, hasMore: false });
              void load(page.images);
            }
          }}
        >
          {error ? (
            <EmptyState
              icon={<Photo />}
              title={t('referencePicker.failed')}
              detail={error}
              actions={[
                {
                  label: t('library.retry'),
                  variant: 'default',
                  onClick: () => void load(images),
                },
              ]}
            />
          ) : page && images.length === 0 ? (
            <EmptyState
              icon={<Photo />}
              title={t(query.trim() ? 'library.noMatches' : 'library.emptyWorkspace')}
              actions={
                everywhere
                  ? []
                  : [
                      {
                        label: t('referencePicker.everywhere'),
                        variant: 'secondary',
                        onClick: () => setEverywhere(true),
                      },
                    ]
              }
            />
          ) : (
            <div className="library-picker-grid" role="group" aria-label={t('nav.library')}>
              {page === null
                ? Array.from({ length: 12 }, (_, index) => (
                    <span key={index} className="library-picker-tile is-loading" />
                  ))
                : images.map((image) => {
                    const position = selected.findIndex((item) => item.id === image.id) + 1;
                    const missing = image.sourceExists === false;
                    const name = image.title || image.prompt || t('referencePicker.image');
                    return (
                      <button
                        key={image.id}
                        type="button"
                        className="library-picker-tile"
                        aria-pressed={position > 0}
                        aria-label={name.slice(0, 120)}
                        disabled={missing || (!position && max > 1 && selected.length >= max)}
                        data-tooltip={
                          missing ? t('composer.ui.missingOriginal') : name.slice(0, 120)
                        }
                        onClick={() => toggle(image)}
                      >
                        <img
                          src={materializeCatalogEntryImage(image).thumbnail}
                          alt=""
                          loading="lazy"
                          decoding="async"
                        />
                        {position ? (
                          <span className="library-picker-order" aria-hidden="true">
                            {position}
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
            </div>
          )}
        </div>
        <DialogFooter className="library-picker-footer">
          <span role="status">
            {t('referencePicker.selected', { count: selected.length, max })}
          </span>
          <Button variant="ghost" type="button" onClick={() => setOpen(false)}>
            {t('confirm.cancel')}
          </Button>
          <Button
            type="button"
            disabled={selected.length === 0}
            onClick={() => {
              onAdd(selected);
              setOpen(false);
            }}
          >
            {t('referencePicker.add', { count: selected.length })}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>,
    document.body,
  );
}
