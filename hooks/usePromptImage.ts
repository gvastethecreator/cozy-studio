import { useEffect, useState } from 'react';
import { getCatalogImageDetail } from '../services/studio-api/catalog';
import type { GeneratedImageWithConfig } from '../types';
import { buildGenerationConfigFromCatalogImage } from '../utils/catalogImageGenerationConfig';

export function isPromptPending(image: GeneratedImageWithConfig) {
  return image.detailLevel === 'summary' && !image.config.prompt?.trim();
}

// Only the active viewer image hydrates automatically. A card, a filmstrip menu or the
// Library panel can still be showing a summary with the prompt in the saved config.
export function usePromptImage(image: GeneratedImageWithConfig, open: boolean) {
  const [loaded, setLoaded] = useState<Pick<GeneratedImageWithConfig, 'id' | 'config'> | null>(
    null,
  );
  const id = open && isPromptPending(image) ? image.id : null;
  useEffect(() => {
    if (!id) return;
    let active = true;
    void getCatalogImageDetail(id).then(
      (detail) => {
        if (active) setLoaded({ id, config: buildGenerationConfigFromCatalogImage(detail) });
      },
      () => {
        // A failed read is not evidence that the image has no prompt.
      },
    );
    return () => {
      active = false;
    };
  }, [id]);
  return loaded?.id === id
    ? { ...image, config: loaded.config, detailLevel: 'detail' as const }
    : image;
}
