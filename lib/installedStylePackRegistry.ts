import {
  resolveStylePackExtensions,
  type ExtensionManifest,
  type StylePackLanding,
  type StylePackLandingFolder,
  type StylePackSummary,
  type StylePresetSource,
} from '../packages/shared/src/extensions';
import type {
  StyleCollection,
  StyleCollectionEntry,
  StyleCollectionFamily,
} from '../packages/shared/src/styleCollections';
import { compareStylePackSummariesForDisplay } from '../components/recipes/styles/packOrdering';

/** Product-owned personal collection family; catalog families come from installed packs. */
export const PERSONAL_STYLE_COLLECTION_FAMILY: StyleCollectionFamily = {
  id: 'personal',
  title: 'Personal',
  description: 'Local user styles and fast return paths.',
  order: 10,
};

/** Product-owned personal collections; editorial collections come declaratively from installed packs. */
export const PERSONAL_STYLE_COLLECTIONS: readonly StyleCollection[] = [
  {
    id: 'my_styles',
    title: 'My Styles',
    familyId: 'personal',
    description: 'Local user-authored styles.',
    icon: 'sparkles',
    order: 10,
    sourcePackIds: ['user_styles'],
    entries: [{ id: 'user-styles-pack', kind: 'pack', packId: 'user_styles' }],
    facets: { workflow: ['image', 'edit', 'style-card'] },
  },
  {
    id: 'favorites',
    title: 'Favorites',
    familyId: 'personal',
    description: 'Styles the user has saved for quick reuse.',
    icon: 'heart',
    order: 20,
    sourcePackIds: ['favorites'],
    entries: [{ id: 'favorites-pack', kind: 'pack', packId: 'favorites' }],
  },
  {
    id: 'recent',
    title: 'Recent',
    familyId: 'personal',
    description: 'Recently used styles.',
    icon: 'clock',
    order: 30,
    sourcePackIds: [],
    entries: [],
  },
];

/** Live list of installed style pack summaries in display order; filled in place at startup. */
export const INSTALLED_STYLE_PACK_SUMMARIES: StylePackSummary[] = [];

/** Live merged collection families from personal defaults + installed packs. */
export const INSTALLED_STYLE_COLLECTION_FAMILIES: StyleCollectionFamily[] = [
  PERSONAL_STYLE_COLLECTION_FAMILY,
];

/** Live merged style collections from personal defaults + installed packs. */
export const INSTALLED_STYLE_COLLECTIONS: StyleCollection[] = [...PERSONAL_STYLE_COLLECTIONS];

/** Live map of installed style collections by id. */
export const INSTALLED_STYLE_COLLECTIONS_BY_ID = new Map<string, StyleCollection>(
  INSTALLED_STYLE_COLLECTIONS.map((collection) => [collection.id, collection]),
);

let extensionByPackId = new Map<string, ExtensionManifest>();
let extensionById = new Map<string, ExtensionManifest>();

let catalogSignature: string | null = null;
let catalogVersion = 0;
const catalogListeners = new Set<() => void>();

/** Runs when the installed pack list changes. Derived caches reset here, then style surfaces remount. */
export function subscribeInstalledStylePacks(listener: () => void) {
  catalogListeners.add(listener);
  return () => {
    catalogListeners.delete(listener);
  };
}

/** Counts the changes to the installed pack list, so a surface can remount on a new list. */
export function getInstalledStylePacksVersion() {
  return catalogVersion;
}

export function hasRegisteredInstalledStylePacks() {
  return catalogSignature !== null;
}

const packIdsWithCards = new Set<string>();

// Copied presets hidden because their source pack is installed.
let hiddenPresetIdsByPack = new Map<string, Set<string>>();

function mergeCollectionFamilies(summaries: readonly StylePackSummary[]): StyleCollectionFamily[] {
  const byId = new Map<string, StyleCollectionFamily>([
    [PERSONAL_STYLE_COLLECTION_FAMILY.id, PERSONAL_STYLE_COLLECTION_FAMILY],
  ]);
  for (const summary of summaries) {
    for (const family of summary.collectionFamilies ?? []) {
      if (!byId.has(family.id)) byId.set(family.id, family);
    }
  }
  return [...byId.values()].sort((a, b) => a.order - b.order || a.title.localeCompare(b.title));
}

function mergeCollections(summaries: readonly StylePackSummary[]): StyleCollection[] {
  const personalIds = new Set(PERSONAL_STYLE_COLLECTIONS.map((item) => item.id));
  const merged = new Map<
    string,
    {
      collection: StyleCollection;
      entryIds: Set<string>;
      sourcePackIds: Set<string>;
      featuredPresetIds: Set<string>;
    }
  >();

  for (const summary of summaries) {
    for (const item of summary.collections ?? []) {
      if (personalIds.has(item.id)) continue;
      const existing = merged.get(item.id);
      if (!existing) {
        const entryIds = new Set<string>();
        const entries: StyleCollectionEntry[] = [];
        for (const entry of item.entries) {
          if (entryIds.has(entry.id)) continue;
          entryIds.add(entry.id);
          entries.push(entry);
        }
        const sourcePackIds = new Set(item.sourcePackIds);
        const featuredPresetIds = new Set(item.featuredPresetIds ?? []);
        merged.set(item.id, {
          collection: {
            ...item,
            entries,
            sourcePackIds: [...sourcePackIds],
            ...(featuredPresetIds.size > 0 ? { featuredPresetIds: [...featuredPresetIds] } : {}),
          },
          entryIds,
          sourcePackIds,
          featuredPresetIds,
        });
        continue;
      }
      for (const entry of item.entries) {
        if (existing.entryIds.has(entry.id)) continue;
        existing.entryIds.add(entry.id);
        existing.collection.entries.push(entry);
      }
      for (const packId of item.sourcePackIds) {
        if (existing.sourcePackIds.has(packId)) continue;
        existing.sourcePackIds.add(packId);
        existing.collection.sourcePackIds.push(packId);
      }
      for (const presetId of item.featuredPresetIds ?? []) {
        if (existing.featuredPresetIds.has(presetId)) continue;
        existing.featuredPresetIds.add(presetId);
        existing.collection.featuredPresetIds = [
          ...(existing.collection.featuredPresetIds ?? []),
          presetId,
        ];
      }
    }
  }

  const catalogCollections = [...merged.values()]
    .map((item) => item.collection)
    .sort((a, b) => a.order - b.order || a.title.localeCompare(b.title));

  return [...PERSONAL_STYLE_COLLECTIONS, ...catalogCollections];
}

export function registerInstalledStylePacks(
  extensions: readonly ExtensionManifest[],
  installedLayers: Readonly<Record<string, readonly string[]>> = {},
) {
  const signature = JSON.stringify([extensions, installedLayers]);
  const changed = catalogSignature !== signature;
  catalogSignature = signature;
  ({ byPackId: extensionByPackId, hiddenPresetIds: hiddenPresetIdsByPack } =
    resolveStylePackExtensions(extensions));
  extensionById = new Map(
    [...extensionByPackId.values()].map((extension) => [extension.id, extension]),
  );
  packIdsWithCards.clear();
  for (const extension of extensionByPackId.values())
    if (installedLayers[extension.id]?.includes('cards'))
      packIdsWithCards.add(extension.stylePack.id);
  const summaries = [...extensionByPackId.values()]
    .map(({ stylePack }) => {
      const hiddenCount = hiddenPresetIdsByPack.get(stylePack.id)?.size ?? 0;
      return hiddenCount > 0
        ? {
            ...stylePack,
            presetCount: stylePack.presetCount - hiddenCount,
            landing: stylePack.landing && withoutHiddenCopies(stylePack.landing),
          }
        : stylePack;
    })
    .filter((summary) => summary.presetCount > 0)
    .sort(compareStylePackSummariesForDisplay);
  INSTALLED_STYLE_PACK_SUMMARIES.splice(0, INSTALLED_STYLE_PACK_SUMMARIES.length, ...summaries);

  const nextFamilies = mergeCollectionFamilies(summaries);
  INSTALLED_STYLE_COLLECTION_FAMILIES.splice(
    0,
    INSTALLED_STYLE_COLLECTION_FAMILIES.length,
    ...nextFamilies,
  );
  const nextCollections = mergeCollections(summaries);
  INSTALLED_STYLE_COLLECTIONS.splice(0, INSTALLED_STYLE_COLLECTIONS.length, ...nextCollections);
  INSTALLED_STYLE_COLLECTIONS_BY_ID.clear();
  for (const collection of nextCollections) {
    INSTALLED_STYLE_COLLECTIONS_BY_ID.set(collection.id, collection);
  }

  if (!changed) return;
  catalogVersion += 1;
  for (const listener of [...catalogListeners]) listener();
}

/** Drops copies whose source pack is installed from each collection share. */
function withoutHiddenCopies(landing: StylePackLanding): StylePackLanding {
  const collections: StylePackLanding['collections'] = {};
  for (const [id, share] of Object.entries(landing.collections)) {
    const hidden = Object.entries(share.copiedFromPackCounts ?? {})
      .filter(([packId]) => extensionByPackId.has(packId))
      .reduce((total, [, count]) => total + count, 0);
    if (share.presetCount > hidden)
      collections[id] = { ...share, presetCount: share.presetCount - hidden };
  }
  return { ...landing, collections };
}

/** Summary of an installed pack by pack id or extension id, if present. */
export function getInstalledStylePackSummary(id: string): StylePackSummary | undefined {
  return extensionByPackId.get(id)?.stylePack ?? extensionById.get(id)?.stylePack;
}

export function getInstalledStylePackExtension(packId: string): ExtensionManifest | undefined {
  return extensionByPackId.get(packId);
}

/** True when an installed pack ships a declarative components atlas (`files.components`). */
export function stylePackHasComponents(packId: string) {
  return Boolean(extensionByPackId.get(packId)?.files.components);
}

/** Copied presets of every installed pack, by copy preset id. */
export function stylePresetCopySources(): Record<string, StylePresetSource> {
  return Object.assign(
    {},
    ...[...extensionByPackId.values()].map(({ stylePack }) => stylePack.copiedFrom ?? {}),
  );
}

/** Installed packs that hold copies from any of `packIds`, so a collection loads them too. */
export function stylePackIdsCopyingFrom(packIds: readonly string[]) {
  const sources = new Set(packIds);
  return [...extensionByPackId.values()].flatMap(({ stylePack }) =>
    Object.values(stylePack.copiedFrom ?? {}).some((source) => sources.has(source.packId))
      ? [stylePack.id]
      : [],
  );
}

/** True for a copied preset that Studio hides because its source pack is installed. */
export function isHiddenStylePreset(packId: string, presetId: string) {
  return hiddenPresetIdsByPack.get(packId)?.has(presetId) ?? false;
}

export function isInstalledStylePack(packId: string) {
  return extensionByPackId.has(packId);
}

/** Packs that ship retired presets for old favorites. */
export function stylePackIdsWithArchivedPresets() {
  return [...extensionByPackId.values()].flatMap((extension) =>
    extension.files.archived ? [extension.stylePack.id] : [],
  );
}

const LANDING_IMAGE_LIMIT = 6;

/**
 * Landing folder data for a style pack or a style collection, summed across the installed packs
 * in display order. Null when no installed pack contributes to it.
 */
export function getStyleLandingFolder(id: string): StylePackLandingFolder | null {
  const pack = INSTALLED_STYLE_PACK_SUMMARIES.find((summary) => summary.id === id);
  if (pack) return { presetCount: pack.presetCount, imageKeys: pack.landing?.imageKeys ?? [] };
  let folder: StylePackLandingFolder | null = null;
  for (const summary of INSTALLED_STYLE_PACK_SUMMARIES) {
    const share = summary.landing?.collections[id];
    if (!share) continue;
    folder ??= { presetCount: 0, imageKeys: [] };
    folder.presetCount += share.presetCount;
    folder.imageKeys.push(...share.imageKeys);
  }
  if (folder) folder.imageKeys = folder.imageKeys.slice(0, LANDING_IMAGE_LIMIT);
  return folder;
}

/** True when the pack's optional full-quality `cards` layer is installed. */
export function stylePackHasFullCards(packId: string) {
  return packIdsWithCards.has(packId);
}
