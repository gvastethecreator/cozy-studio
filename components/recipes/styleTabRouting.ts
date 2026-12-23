export const FAVORITES_PACK_ID = 'favorites';
export const ALL_STYLE_CARDS_TAB_ID = 'all_cards';
/** Every style under a heading for its pack and category; the grouped layout of "All". */
export const ALL_STYLE_CATEGORIES_TAB_ID = 'all_categories';
export const STYLE_PACKS_TAB_ID = 'packs';
export const STYLE_RECIPE_HASH_PREFIX = 'recipes';
export const STYLE_COLLECTION_TAB_PREFIX = 'collection/';
export const STYLE_FAMILY_TAB_PREFIX = 'family/';

export type StyleTabId = string;

export interface StyleTabRouteOptions {
  favoritesPackId: string;
  runtimePackIds: readonly string[];
  specialTabIds?: readonly string[];
  /** Collection families of the installed packs. */
  familyIds?: readonly string[];
  userStylePackId: string;
}

export function getStyleCollectionTabId(collectionId: string): StyleTabId {
  return `${STYLE_COLLECTION_TAB_PREFIX}${collectionId}`;
}

export function getStyleCollectionIdFromTabId(tabId: string | null | undefined) {
  const cleanTabId = (tabId ?? '').trim();
  if (!cleanTabId.startsWith(STYLE_COLLECTION_TAB_PREFIX)) return null;
  const collectionId = cleanTabId.slice(STYLE_COLLECTION_TAB_PREFIX.length).trim();
  return collectionId || null;
}

export function getStyleFamilyTabId(familyId: string): StyleTabId {
  return `${STYLE_FAMILY_TAB_PREFIX}${familyId}`;
}

export function getStyleFamilyIdFromTabId(tabId: string | null | undefined) {
  const cleanTabId = (tabId ?? '').trim();
  return cleanTabId.startsWith(STYLE_FAMILY_TAB_PREFIX)
    ? cleanTabId.slice(STYLE_FAMILY_TAB_PREFIX.length) || null
    : null;
}

/** Styles opens on every style, so empty, old and unknown tabs lead there. */
export function normalizeStyleTabId(
  tabId: string | null | undefined,
  options: StyleTabRouteOptions,
): StyleTabId {
  const cleanTabId = (tabId ?? '').trim();
  if (cleanTabId === options.favoritesPackId || cleanTabId === options.userStylePackId) {
    return cleanTabId;
  }

  if (options.specialTabIds?.includes(cleanTabId)) {
    return cleanTabId;
  }

  const collectionId = getStyleCollectionIdFromTabId(cleanTabId);
  if (collectionId === options.favoritesPackId) return options.favoritesPackId;
  if (collectionId === 'my_styles') return options.userStylePackId;
  if (collectionId) return getStyleCollectionTabId(collectionId);

  const familyId = getStyleFamilyIdFromTabId(cleanTabId);
  if (familyId && options.familyIds?.includes(familyId)) return getStyleFamilyTabId(familyId);

  return options.runtimePackIds.includes(cleanTabId) ? cleanTabId : ALL_STYLE_CARDS_TAB_ID;
}

export function readStyleTabIdFromHash(
  rawHash: string,
  options: StyleTabRouteOptions,
): StyleTabId | null {
  const hash = rawHash.replace(/^#/, '');
  if (hash !== STYLE_RECIPE_HASH_PREFIX && !hash.startsWith(`${STYLE_RECIPE_HASH_PREFIX}/`))
    return null;

  const segment = hash
    .slice(STYLE_RECIPE_HASH_PREFIX.length)
    .replace(/^\//, '')
    .split(/[?#]/)[0]
    .replace(/\/$/, '');

  if (!segment) return null;

  return normalizeStyleTabId(segment, options);
}

export function getStyleTabHash(tabId: StyleTabId, options: StyleTabRouteOptions) {
  return `${STYLE_RECIPE_HASH_PREFIX}/${normalizeStyleTabId(tabId, options)}`;
}
