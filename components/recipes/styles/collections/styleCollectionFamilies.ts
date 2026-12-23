import type { StylePresetSource } from '../../../../packages/shared/src/extensions';
import type { StyleRuntimePack, StyleRuntimePreset } from '../runtimeTypes';
import type { StylePresetCatalogSearchIndex } from '../../stylePresetManifests';
import {
  createStyleCollectionSourceIndex,
  resolveStyleCollection,
} from './styleCollectionProjection';
import type { StyleCollection, StyleCollectionFamily } from './styleCollectionTypes';

/** One category chip: every style that the family's collections hold, each counted once. */
export interface ResolvedStyleFamily {
  id: string;
  title: string;
  /** Null until the catalog index is loaded. */
  presetIds: ReadonlySet<string> | null;
  /** `count` is null until then. */
  collections: Array<{ id: string; title: string; count: number | null }>;
}

/** The catalog index as packs that hold only what a collection needs to match a style. */
function packsFromIndex(index: StylePresetCatalogSearchIndex): StyleRuntimePack[] {
  const packs = new Map<string, StyleRuntimePack>();
  for (const { id, name, packId, packName, categoryName } of index.presets) {
    let pack = packs.get(packId);
    if (!pack)
      packs.set(packId, (pack = { id: packId, name: packName, description: '', presets: [] }));
    pack.presets.push({ id, name, category: categoryName } as StyleRuntimePreset);
  }
  return [...packs.values()];
}

/**
 * The families with at least one installed style, in display order. Before the index loads,
 * `hasStyles` says which collections the installed packs declare styles for.
 */
export function resolveStyleFamilies({
  families,
  collections,
  index,
  copiedFrom,
  hasStyles,
}: {
  families: readonly StyleCollectionFamily[];
  collections: readonly StyleCollection[];
  index: StylePresetCatalogSearchIndex | null;
  copiedFrom?: Readonly<Record<string, StylePresetSource>>;
  hasStyles: (collectionId: string) => boolean;
}): ResolvedStyleFamily[] {
  const source = index && createStyleCollectionSourceIndex(packsFromIndex(index), copiedFrom);
  return families
    .filter((family) => family.id !== 'personal')
    .map((family) => {
      const presetIds = source ? new Set<string>() : null;
      const items = collections
        .filter((collection) => collection.familyId === family.id)
        .flatMap((collection): ResolvedStyleFamily['collections'] => {
          const { id, title } = collection;
          if (!source) return hasStyles(id) ? [{ id, title, count: null }] : [];
          const { presets } = resolveStyleCollection(collection, source);
          for (const { presetId } of presets) presetIds?.add(presetId);
          return presets.length > 0 ? [{ id, title, count: presets.length }] : [];
        });
      return { id: family.id, title: family.title, presetIds, collections: items };
    })
    .filter((family) => family.collections.length > 0);
}
