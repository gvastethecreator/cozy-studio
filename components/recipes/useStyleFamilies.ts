import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  getStyleLandingFolder,
  INSTALLED_STYLE_COLLECTION_FAMILIES,
  INSTALLED_STYLE_COLLECTIONS,
  INSTALLED_STYLE_PACK_SUMMARIES,
  stylePresetCopySources,
} from '../../lib/installedStylePacks';
import { loadStylePresetCatalogSearchIndex } from './stylePresetCatalogSearchData';
import type { StylePresetCatalogSearchIndex } from './stylePresetManifests';

/** The category chips of the installed packs; exact counts arrive with the catalog index. */
export function useStyleFamilies(
  collectionsModule: typeof import('./styles/collections') | null,
  enabled: boolean,
) {
  const [index, setIndex] = useState<StylePresetCatalogSearchIndex | null>(null);
  // Counts and the lazy grid share one read for this browser. StylesRecipe remounts it
  // when the installed packs change. A failed read must leave Retry free to start another.
  const pending = useRef<Promise<StylePresetCatalogSearchIndex> | null>(null);
  const loadStyleIndex = useCallback(() => {
    pending.current ??= loadStylePresetCatalogSearchIndex(
      INSTALLED_STYLE_PACK_SUMMARIES.map((pack) => pack.id),
    ).catch((error) => {
      pending.current = null;
      throw error;
    });
    return pending.current;
  }, []);
  useEffect(() => {
    if (!enabled || index) return;
    let cancelled = false;
    // The grid reads the same index and shows its error, so a failure only leaves out the counts.
    loadStyleIndex().then(
      (value) => !cancelled && setIndex(value),
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [enabled, index, loadStyleIndex]);
  const styleFamilies = useMemo(
    () =>
      collectionsModule?.resolveStyleFamilies({
        families: INSTALLED_STYLE_COLLECTION_FAMILIES,
        collections: INSTALLED_STYLE_COLLECTIONS,
        index,
        copiedFrom: stylePresetCopySources(),
        hasStyles: (id) => (getStyleLandingFolder(id)?.presetCount ?? 0) > 0,
      }) ?? [],
    [collectionsModule, index],
  );
  return { styleFamilies, loadStyleIndex };
}
