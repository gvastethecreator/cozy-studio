import type { StylePackManifest, StylePresetManifest } from './styles/manifestTypes';
import { compareStylePackIdsForDisplay } from './styles/packOrdering';
import { createStylePresetCatalog, type StylePresetCatalog } from './stylePresetManifests';
import type { StylePresetCatalogPackData } from './stylePresetCatalogYaml';
import { loadStyleThumbnailPack } from '../../lib/styleThumbnailCatalog';

export interface LoadedStylePresetCatalog extends StylePresetCatalog {
  packManifests: StylePackManifest[];
  presetManifests: StylePresetManifest[];
}

export const STYLE_PRESET_CATALOG_PACK_IDS = [
  'fixture_pack',
  'fixture_pack',
  'fixture_pack',
  'fixture_pack',
  'fixture_pack',
  'fixture_pack',
  'fixture_pack',
  'fixture_pack',
  'fixture_pack',
  'fixture_pack',
  'fixture_pack',
  'fixture_pack',
  'fixture_pack',
  'fixture_pack',
  'fixture_pack',
  'fixture_pack',
  'fixture_pack',
  'fixture_pack',
  'fixture_pack',
  'fixture_pack',
  'fixture_pack',
  'fixture_pack',
  'fixture_pack',
  'fixture_pack',
  'fixture_pack',
  'fixture_pack',
  'fixture_pack',
] as const;

export type StylePresetCatalogPackId = (typeof STYLE_PRESET_CATALOG_PACK_IDS)[number];

const catalogPackDataLoaders: Record<
  StylePresetCatalogPackId,
  () => Promise<StylePresetCatalogPackData>
> = {
  fixture_pack: () =>
    import('./stylePresetCatalogData.fixture_pack').then((module) =>
      module.loadStylePresetCatalogPackData(),
    ),
  fixture_pack: () =>
    import('./stylePresetCatalogData.fixture_pack').then((module) =>
      module.loadStylePresetCatalogPackData(),
    ),
  fixture_pack: () =>
    import('./stylePresetCatalogData.fixture_pack').then((module) =>
      module.loadStylePresetCatalogPackData(),
    ),
  fixture_pack: () =>
    import('./stylePresetCatalogData.fixture_pack').then((module) =>
      module.loadStylePresetCatalogPackData(),
    ),
  fixture_pack: () =>
    import('./stylePresetCatalogData.fixture_pack').then((module) =>
      module.loadStylePresetCatalogPackData(),
    ),
  fixture_pack: () =>
    import('./stylePresetCatalogData.fixture_pack').then((module) =>
      module.loadStylePresetCatalogPackData(),
    ),
  fixture_pack: () =>
    import('./stylePresetCatalogData.fixture_pack').then((module) =>
      module.loadStylePresetCatalogPackData(),
    ),
  fixture_pack: () =>
    import('./stylePresetCatalogData.fixture_pack').then((module) =>
      module.loadStylePresetCatalogPackData(),
    ),
  fixture_pack: () =>
    import('./stylePresetCatalogData.fixture_pack').then((module) =>
      module.loadStylePresetCatalogPackData(),
    ),
  fixture_pack: () =>
    import('./stylePresetCatalogData.fixture_pack').then((module) =>
      module.loadStylePresetCatalogPackData(),
    ),
  fixture_pack: () =>
    import('./stylePresetCatalogData.fixture_pack').then((module) =>
      module.loadStylePresetCatalogPackData(),
    ),
  fixture_pack: () =>
    import('./stylePresetCatalogData.fixture_pack').then((module) =>
      module.loadStylePresetCatalogPackData(),
    ),
  fixture_pack: () =>
    import('./stylePresetCatalogData.fixture_pack').then((module) =>
      module.loadStylePresetCatalogPackData(),
    ),
  fixture_pack: () =>
    import('./stylePresetCatalogData.fixture_pack').then((module) =>
      module.loadStylePresetCatalogPackData(),
    ),
  fixture_pack: () =>
    import('./stylePresetCatalogData.fixture_pack').then((module) =>
      module.loadStylePresetCatalogPackData(),
    ),
  fixture_pack: () =>
    import('./stylePresetCatalogData.fixture_pack').then((module) =>
      module.loadStylePresetCatalogPackData(),
    ),
  fixture_pack: () =>
    import('./stylePresetCatalogData.fixture_pack').then((module) =>
      module.loadStylePresetCatalogPackData(),
    ),
  fixture_pack: () =>
    import('./stylePresetCatalogData.fixture_pack').then((module) =>
      module.loadStylePresetCatalogPackData(),
    ),
  fixture_pack: () =>
    import('./stylePresetCatalogData.fixture_pack').then((module) =>
      module.loadStylePresetCatalogPackData(),
    ),
  fixture_pack: () =>
    import('./stylePresetCatalogData.fixture_pack').then((module) =>
      module.loadStylePresetCatalogPackData(),
    ),
  fixture_pack: () =>
    import('./stylePresetCatalogData.fixture_pack').then((module) =>
      module.loadStylePresetCatalogPackData(),
    ),
  fixture_pack: () =>
    import('./stylePresetCatalogData.fixture_pack').then((module) =>
      module.loadStylePresetCatalogPackData(),
    ),
  fixture_pack: () =>
    import('./stylePresetCatalogData.fixture_pack').then((module) =>
      module.loadStylePresetCatalogPackData(),
    ),
  fixture_pack: () =>
    import('./stylePresetCatalogData.fixture_pack').then((module) =>
      module.loadStylePresetCatalogPackData(),
    ),
  fixture_pack: () =>
    import('./stylePresetCatalogData.fixture_pack').then((module) =>
      module.loadStylePresetCatalogPackData(),
    ),
  fixture_pack: () =>
    import('./stylePresetCatalogData.fixture_pack').then((module) =>
      module.loadStylePresetCatalogPackData(),
    ),
  fixture_pack: () =>
    import('./stylePresetCatalogData.fixture_pack').then((module) =>
      module.loadStylePresetCatalogPackData(),
    ),
};

const packDataCache = new Map<string, Promise<StylePresetCatalogPackData>>();
let catalogCache: LoadedStylePresetCatalog | null = null;
let catalogPromise: Promise<LoadedStylePresetCatalog> | null = null;

function isStylePresetCatalogPackId(packId: string): packId is StylePresetCatalogPackId {
  return STYLE_PRESET_CATALOG_PACK_IDS.includes(packId as StylePresetCatalogPackId);
}

export function loadStylePresetCatalogPackData(
  packId: string,
): Promise<StylePresetCatalogPackData | null> {
  if (!isStylePresetCatalogPackId(packId)) return Promise.resolve(null);

  const cached = packDataCache.get(packId);
  if (cached) return cached;

  const promise = loadStyleThumbnailPack(packId).then(() => catalogPackDataLoaders[packId]());
  packDataCache.set(packId, promise);
  return promise;
}

async function loadStylePresetCatalogPacksData(packIds = STYLE_PRESET_CATALOG_PACK_IDS) {
  const loaded = await Promise.all(packIds.map((packId) => loadStylePresetCatalogPackData(packId)));
  return loaded.filter((packData): packData is StylePresetCatalogPackData => Boolean(packData));
}

export async function loadStylePresetCatalog(): Promise<LoadedStylePresetCatalog> {
  if (catalogCache) return catalogCache;
  if (catalogPromise) return catalogPromise;

  catalogPromise = (async () => {
    const packData = await loadStylePresetCatalogPacksData();
    const packManifests = packData
      .map((data) => data.packManifest)
      .sort((a, b) => compareStylePackIdsForDisplay(a.id, b.id));
    const presetManifests = packData.flatMap((data) => data.presetManifests);
    const catalog = createStylePresetCatalog(packManifests, presetManifests);
    const loaded: LoadedStylePresetCatalog = {
      ...catalog,
      packManifests,
      presetManifests,
    };
    catalogCache = loaded;
    return loaded;
  })();

  return catalogPromise;
}
