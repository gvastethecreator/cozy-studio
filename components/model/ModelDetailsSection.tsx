import React, { useEffect, useState } from 'react';
import { IconCube as CubeIcon, IconDownloadFilled as DownloadIcon } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { formatBytes, formatNumber, useT } from '../../lib/i18n';
import type { CatalogImageModel } from '../../packages/shared/src';
import { getCatalogImageDetail } from '../../services/studio-api/catalog';
import type { GeneratedImage } from '../../types';
import { DerivedFromLink } from '../DerivedFromLink';
import { exportCatalogModel } from './exportModel';

/**
 * The details panel's 3D model group (ADR 0023): what the model holds, in label and value rows,
 * and Export model. A list entry has no facts yet, so the group reads them once.
 */
export function ModelDetailsSection({
  image,
  idPrefix,
}: {
  image: Pick<GeneratedImage, 'id' | 'hasModel' | 'model'>;
  idPrefix: string;
}) {
  const { t } = useT();
  const [read, setRead] = useState<{
    id: string;
    model: CatalogImageModel | null;
    failed: boolean;
  } | null>(null);
  const [exportState, setExportState] = useState<'idle' | 'pending' | 'failed'>('idle');
  const needsRead = Boolean(image.hasModel && !image.model);

  useEffect(() => {
    if (!needsRead) return;
    let current = true;
    getCatalogImageDetail(image.id).then(
      (detail) =>
        current && setRead({ id: image.id, model: detail.model ?? null, failed: !detail.model }),
      () => current && setRead({ id: image.id, model: null, failed: true }),
    );
    return () => {
      current = false;
    };
  }, [image.id, needsRead]);

  if (!image.hasModel) return null;
  const model = image.model ?? (read?.id === image.id ? read.model : null);
  const failed = !model && read?.id === image.id && read.failed;
  const rows: [string, string][] = model
    ? [
        [t('model.format'), 'GLB'],
        [t('model.size'), formatBytes(model.sizeBytes)],
        [t('model.triangles'), formatNumber(model.stats.triangles)],
        [t('model.meshes'), formatNumber(model.stats.meshes)],
        [t('model.materials'), formatNumber(model.stats.materials)],
        [t('model.textures'), formatNumber(model.stats.textures)],
      ]
    : [];
  const headingId = `${idPrefix}-model-heading`;

  return (
    <section className="viewer-section viewer-model" aria-labelledby={headingId}>
      <header className="viewer-section-head">
        <h3 id={headingId} className="viewer-model-title">
          <CubeIcon width={14} height={14} aria-hidden="true" />
          {t('model.title')}
        </h3>
      </header>
      {model ? (
        <dl className="viewer-technical-list viewer-model-facts">
          {rows.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      ) : failed ? (
        <p role="alert" className="viewer-empty">
          {t('model.factsFailed')}
        </p>
      ) : (
        <p role="status" className="viewer-empty">
          {t('model.factsLoading')}
        </p>
      )}
      {model?.sourceCatalogId && (
        <DerivedFromLink imageId={image.id} sourceId={model.sourceCatalogId} />
      )}
      <Button
        variant="secondary"
        size="sm"
        type="button"
        status={
          exportState === 'pending' ? 'pending' : exportState === 'failed' ? 'error' : undefined
        }
        data-tooltip={t('model.exportHint')}
        onClick={() => {
          setExportState('pending');
          exportCatalogModel(image.id).then(
            () => setExportState('idle'),
            () => setExportState('failed'),
          );
        }}
        className="viewer-model-export"
      >
        <DownloadIcon width={16} height={16} aria-hidden="true" />
        {t('model.export')}
      </Button>
      {exportState === 'failed' ? (
        <p role="alert" className="viewer-empty viewer-organize-error">
          {t('model.exportFailed')}
        </p>
      ) : null}
    </section>
  );
}
