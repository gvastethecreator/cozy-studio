import { useEffect, useRef, useState } from 'react';
import { useStudioOpenRequest } from '../../hooks/useStudioOpenRequest';
import { getCatalogImageDetail } from '../../services/studio-api/catalog';
import { materializeCatalogEntryImageWithConfig } from '../../lib/studioCatalogImageAdapter';
import { addToastToStore } from '../../contexts/toastStore';
import { t } from '../../lib/i18n';
import { COMPARE_MAX_IMAGES, ImageComparison } from '../ImageComparison';
import type { GeneratedImageWithConfig } from '../../types';

export function ExtensionComparison({
  workspaceId,
  onToggleFavorite,
}: {
  workspaceId: string;
  onToggleFavorite: (id: string) => void;
}) {
  const [images, setImages] = useState<GeneratedImageWithConfig[]>([]);
  const sequence = useRef(0);
  useEffect(
    () => () => {
      sequence.current++;
    },
    [],
  );
  useStudioOpenRequest('compare', ({ imageIds }) => {
    const token = ++sequence.current;
    const ids = [...new Set(imageIds)].slice(0, COMPARE_MAX_IMAGES);
    void Promise.all(ids.map((id) => getCatalogImageDetail(id)))
      .then((results) => {
        if (sequence.current !== token) return;
        if (results.length < 2) throw new Error('Comparison needs two images');
        setImages(results.map((image) => materializeCatalogEntryImageWithConfig(image)));
      })
      .catch(() => {
        if (sequence.current === token)
          addToastToStore(t('extensions.view.compareFailed'), 'warning');
      });
  });
  return images.length >= 2 ? (
    <ImageComparison
      key={images.map((image) => image.id).join(':')}
      images={images}
      workspaceId={workspaceId}
      onToggleFavorite={onToggleFavorite}
      onClose={() => setImages([])}
    />
  ) : null;
}
