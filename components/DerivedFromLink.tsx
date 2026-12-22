import React, { useEffect, useState } from 'react';
import { useT } from '../lib/i18n';
import { readableFileTitle } from '../packages/shared/src/imageFileTitle';
import { toStudioAssetUrl } from '../services/studio-api/assetUrls';
import { getCatalogImageDetail } from '../services/studio-api/catalog';

type Source = { name: string; url: string };

/** What an entry records about its source: a catalog id and a short word such as "Cutout". */
export function readDerivedFrom(generationConfig: Record<string, unknown> | null | undefined) {
  const value = generationConfig?.derivedFrom;
  if (!value || typeof value !== 'object') return null;
  const { catalogId, relation } = value as Record<string, unknown>;
  if (typeof catalogId !== 'string' || !catalogId) return null;
  return { catalogId, relation: typeof relation === 'string' && relation ? relation : null };
}

/** One small link to the image an entry was made from; nothing when that image is gone. */
export function DerivedFromLink({ imageId, sourceId }: { imageId: string; sourceId?: string }) {
  const { t } = useT();
  const [state, setState] = useState<{
    id: string;
    relation: string | null;
    source: Source;
  } | null>(null);
  useEffect(() => {
    let live = true;
    setState(null);
    void (async () => {
      try {
        const derived = sourceId
          ? { catalogId: sourceId, relation: null }
          : readDerivedFrom((await getCatalogImageDetail(imageId)).generationConfig);
        if (!derived) return;
        const source = await getCatalogImageDetail(derived.catalogId);
        if (!live || source.isDeleted || source.sourceExists === false) return;
        const name =
          source.title ??
          readableFileTitle(source.importedFrom?.file ?? source.filePath) ??
          source.filePath.split(/[\\/]/).pop() ??
          source.id;
        setState({
          id: imageId,
          relation: derived.relation,
          source: { name, url: toStudioAssetUrl(source.publicUrl) },
        });
      } catch {
        // A deleted or unknown source shows nothing.
      }
    })();
    return () => {
      live = false;
    };
  }, [imageId, sourceId]);
  if (state?.id !== imageId) return null;
  const { relation, source } = state;
  return (
    <p
      className="viewer-derived text-xs text-[var(--wb-muted)]"
      data-tooltip={t('details.derivedFromTip')}
    >
      {relation ? t('details.derivedFrom', { relation }) : t('details.derivedFromPlain')}{' '}
      <a
        href={source.url}
        target="_blank"
        rel="noreferrer"
        className="underline underline-offset-2 hover:text-[var(--wb-text)]"
      >
        {source.name}
      </a>
    </p>
  );
}
