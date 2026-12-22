import { Button } from '@/components/ui/button';
import { organizeWithUndo } from '../hooks/useCatalogOrganization';
import React, { useEffect, useRef, useState } from 'react';
import { NewChipForm, OrganizeChip } from './OrganizeChips';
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
    <section aria-label={t('library.picker.imageCollections')} className="grid gap-2">
      <h3 className="text-xs text-[color:var(--wb-muted)]">{t('library.picker.collections')}</h3>
      {collections ? (
        <div className="flex flex-wrap gap-1.5">
          {collections.map(({ id, name: title, emoji, selectedImageCount }) => (
            <OrganizeChip
              key={id}
              role="checkbox"
              mark={emoji ? <span aria-hidden="true">{emoji}</span> : null}
              name={title}
              aria-label={title}
              held={selectedImageCount}
              total={imageIds.length}
              removeLabel={t('library.picker.removeSelectedFromCollection', { name: title })}
              disabled={busy}
              onToggle={() =>
                void save(() =>
                  organize(
                    selectedImageCount === imageIds.length
                      ? { removeFromCollection: title }
                      : { addToCollection: title },
                  ),
                )
              }
              onRemove={() => void save(() => organize({ removeFromCollection: title }))}
            />
          ))}
          <NewChipForm
            submitLabel={t('library.picker.create')}
            busy={busy}
            canSubmit={Boolean(name.trim())}
            // Adds the images to that collection, and creates it when the workspace has none.
            onSubmit={() => {
              if (name.trim()) void save(() => organize({ addToCollection: name.trim() }), true);
            }}
            aria-label={t('library.picker.newCollection')}
            placeholder={t('library.picker.newCollection')}
            value={name}
            maxLength={80}
            onChange={(event) => setName(event.target.value)}
          />
        </div>
      ) : (
        !error && (
          <p role="status" className="text-xs text-[color:var(--wb-muted)]">
            {t('library.picker.loadingCollections')}
          </p>
        )
      )}
      {busy && (
        <p role="status" className="sr-only">
          {t('library.picker.savingCollections')}
        </p>
      )}
      {error && (
        <div role="alert" className="text-xs text-[color:var(--wb-danger)]">
          {error}
          {!collections && (
            <Button
              variant="secondary"
              size="sm"
              type="button"
              onClick={() => setRevision((value) => value + 1)}
              className="ml-2"
            >
              {t('library.picker.retry')}
            </Button>
          )}
        </div>
      )}
    </section>
  );
}
