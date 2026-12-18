import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { organizeWithUndo } from '../hooks/useCatalogOrganization';
import React, { useEffect, useId, useRef, useState } from 'react';
import { useT } from '../lib/i18n';
import type { CatalogCollectionSelection, CatalogOrganizeInput } from '../packages/shared/src';
import {
  getCatalogCollectionSelection,
  CATALOG_ORGANIZATION_CHANGED,
} from '../services/studio-api/catalog';

export function ImageCollectionsEditor({
  workspaceId,
  imageIds,
  onSaved,
}: {
  workspaceId: string;
  imageIds: string[];
  onSaved?: () => void;
}) {
  const { t } = useT();
  const inputId = useId();
  const [collectionState, setCollectionState] = useState<{
    key: string;
    list: CatalogCollectionSelection[];
  } | null>(null);
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const refresh = () => setRevision((value) => value + 1);
    window.addEventListener(CATALOG_ORGANIZATION_CHANGED, refresh);
    return () => window.removeEventListener(CATALOG_ORGANIZATION_CHANGED, refresh);
  }, []);
  const selectionKey = JSON.stringify(imageIds);
  const requestKey = `${workspaceId}:${selectionKey}`;
  const collections = collectionState?.key === requestKey ? collectionState.list : null;

  useEffect(() => {
    let cancelled = false;
    setCollectionState((current) => (current?.key === requestKey ? current : null));
    setError('');
    void getCatalogCollectionSelection(workspaceId, JSON.parse(selectionKey)).then(
      (list) => {
        if (!cancelled) setCollectionState({ key: requestKey, list });
      },
      (cause: unknown) => {
        if (!cancelled)
          setError(
            cause instanceof Error ? cause.message : t('library.picker.loadCollectionsError'),
          );
      },
    );
    return () => {
      cancelled = true;
    };
  }, [workspaceId, selectionKey, requestKey, revision, t]);

  // All or nothing: a rejected call changes no image.
  const organize = (
    change: Pick<CatalogOrganizeInput, 'addToCollection' | 'removeFromCollection'>,
  ) => organizeWithUndo({ workspaceId, imageIds, ...change });

  const save = async (work: () => Promise<unknown>, clearName = false) => {
    if (saving.current) return;
    saving.current = true;
    setBusy(true);
    setError('');
    try {
      await work();
      if (clearName) setName('');
      onSaved?.();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('library.picker.updateCollectionsError'));
    } finally {
      saving.current = false;
      setBusy(false);
    }
  };

  return (
    <section aria-label={t('library.picker.imageCollections')} className="space-y-2 text-xs">
      <h3 className="text-[color:var(--wb-muted)]">{t('library.picker.collections')}</h3>
      {collections ? (
        <div className="max-h-60 space-y-1 overflow-y-auto">
          {collections.map((collection) => {
            const all = collection.selectedImageCount === imageIds.length;
            const some = collection.selectedImageCount > 0;
            return (
              <div key={collection.id} className="flex items-center gap-1">
                <Button
                  variant="secondary"
                  type="button"
                  role="checkbox"
                  aria-checked={all ? true : some ? 'mixed' : false}
                  aria-label={collection.name}
                  disabled={busy}
                  onClick={() =>
                    void save(() =>
                      organize(
                        all
                          ? { removeFromCollection: collection.name }
                          : { addToCollection: collection.name },
                      ),
                    )
                  }
                  className=" flex min-h-9 min-w-0 flex-1 items-center gap-2 rounded px-2 text-left"
                >
                  <span
                    aria-hidden="true"
                    className="flex size-4 shrink-0 items-center justify-center rounded border border-[color:var(--wb-border)]"
                  >
                    {all ? '✓' : some ? '−' : ''}
                  </span>
                  <span aria-hidden="true">{collection.emoji ?? '📁'}</span>
                  <span className="min-w-0 flex-1 whitespace-normal wrap-anywhere">
                    {collection.name}
                  </span>
                  {imageIds.length > 1 && (
                    <span className="text-[color:var(--wb-muted)]">
                      {collection.selectedImageCount}/{imageIds.length}
                    </span>
                  )}
                </Button>
                {some && !all && (
                  <Button
                    variant="secondary"
                    type="button"
                    aria-label={t('library.picker.removeSelectedFromCollection', {
                      name: collection.name,
                    })}
                    disabled={busy}
                    onClick={() =>
                      void save(() => organize({ removeFromCollection: collection.name }))
                    }
                    className=" rounded px-2 py-1"
                  >
                    ×
                  </Button>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        !error && <p role="status">{t('library.picker.loadingCollections')}</p>
      )}
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          // Adds the images to that collection, and creates it when the workspace has none.
          if (name.trim()) void save(() => organize({ addToCollection: name.trim() }), true);
        }}
      >
        <label htmlFor={inputId} className="sr-only">
          {t('library.picker.newCollection')}
        </label>
        <Input
          id={inputId}
          value={name}
          maxLength={80}
          disabled={busy || !collections}
          onChange={(event) => setName(event.target.value)}
          placeholder={t('library.picker.newCollection')}
          className="studio-well min-h-(--control-height-lg) min-w-0 flex-1 px-2 py-1"
        />
        <Button
          variant="secondary"
          type="submit"
          disabled={busy || !collections || !name.trim()}
          size="lg"
          className="px-3 text-sm"
        >
          {t('library.picker.create')}
        </Button>
      </form>
      {busy && <p role="status">{t('library.picker.savingCollections')}</p>}
      {error && (
        <div role="alert" className="text-[color:var(--wb-danger)]">
          {error}
          {!collections && (
            <Button
              variant="secondary"
              type="button"
              onClick={() => setRevision((value) => value + 1)}
              className=" ml-2 rounded px-2 py-1"
            >
              {t('library.picker.retry')}
            </Button>
          )}
        </div>
      )}
    </section>
  );
}
