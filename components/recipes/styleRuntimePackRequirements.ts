export interface StyleRuntimePackLoadRequest {
  requiredPackIds: string[];
  loadAll: boolean;
  requiredThumbnailPackIds: string[];
}

export interface ResolveStyleRuntimePackLoadRequestOptions {
  currentPackId: string;
  activeCollectionSourcePackIds: readonly string[];
  isGlobalStyleBrowseTab: boolean;
  favoritesCount: number;
  runtimePackIds: readonly string[];
  favoritesPackId: string;
}

const VIRTUAL_PACK_IDS = new Set([
  'favorites',
  'user_styles',
  'user-styles',
  'all_cards',
  'all_categories',
  'all-style-cards',
  'packs',
]);

export function isStyleThumbnailPackId(packId: string) {
  return Boolean(packId) && !VIRTUAL_PACK_IDS.has(packId) && !packId.startsWith('collection:');
}

function uniquePackIds(packIds: readonly string[]) {
  return [...new Set(packIds)];
}

function listNumericPackIds(packIds: readonly string[]) {
  return uniquePackIds(packIds.filter(isStyleThumbnailPackId));
}

/** Pack modules stay unloaded until the user opens a pack, a collection or a tab that needs all. */
export function resolveStyleRuntimePackLoadRequest({
  currentPackId,
  activeCollectionSourcePackIds,
  isGlobalStyleBrowseTab,
  favoritesCount,
  runtimePackIds,
  favoritesPackId,
}: ResolveStyleRuntimePackLoadRequestOptions): StyleRuntimePackLoadRequest {
  const requiredPackIds = runtimePackIds.includes(currentPackId)
    ? [currentPackId, ...activeCollectionSourcePackIds]
    : [...activeCollectionSourcePackIds];

  const loadAll =
    isGlobalStyleBrowseTab || (currentPackId === favoritesPackId && favoritesCount > 0);

  return {
    requiredPackIds,
    loadAll,
    requiredThumbnailPackIds: listNumericPackIds(loadAll ? runtimePackIds : requiredPackIds),
  };
}
