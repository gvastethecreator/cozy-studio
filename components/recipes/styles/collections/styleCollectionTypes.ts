import type { StylePresetSource } from '../../../../packages/shared/src/extensions';
import type {
  StyleCollection,
  StyleCollectionEntry,
  StyleCollectionEntryKind,
  StyleCollectionFacets,
  StyleCollectionFamily,
  StyleCollectionQuery,
  StyleCollectionRole,
} from '../../../../packages/shared/src/styleCollections';
import type { StyleRuntimePack, StyleRuntimePreset } from '../runtimeTypes';

export type {
  StyleCollection,
  StyleCollectionEntry,
  StyleCollectionEntryKind,
  StyleCollectionFacets,
  StyleCollectionFamily,
  StyleCollectionQuery,
  StyleCollectionRole,
};

export interface StyleCollectionRuntimePreset {
  preset: StyleRuntimePreset;
  presetId: string;
  sourcePackId: string;
  sourceCategory: string;
  displayCategory: string;
  collectionId: string;
  collectionEntryId: string;
  collectionRole: StyleCollectionRole;
  facetOverrides?: StyleCollectionFacets;
}

export interface StyleCollectionRuntimeSummary {
  id: string;
  title: string;
  familyId: string;
  description: string;
  icon: string;
  order: number;
  presetCount: number;
  sourcePackIds: string[];
  featuredPresetIds: string[];
  facets?: StyleCollectionFacets;
}

export interface ResolvedStyleCollection {
  collection: StyleCollection;
  summary: StyleCollectionRuntimeSummary;
  presets: StyleCollectionRuntimePreset[];
}

/** A copied preset whose source pack can resolve it inside style collections. */
export interface StyleCollectionCopy {
  pack: StyleRuntimePack;
  preset: StyleRuntimePreset;
  source: StylePresetSource;
}

export interface StyleCollectionSourceIndex {
  packsById: Map<string, StyleRuntimePack>;
  presetsById: Map<string, { pack: StyleRuntimePack; preset: StyleRuntimePreset }>;
  categoryNamesByPackId: Map<string, Set<string>>;
  copies: StyleCollectionCopy[];
}
