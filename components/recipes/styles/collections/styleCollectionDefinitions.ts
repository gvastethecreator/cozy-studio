// Catalog collections are declared by installed style packs (ADR 0011) and merged at runtime in
// `installedStylePacks.ts`. Studio defines only the user's personal collections.
export {
  INSTALLED_STYLE_COLLECTION_FAMILIES as STYLE_COLLECTION_FAMILIES,
  INSTALLED_STYLE_COLLECTIONS as STYLE_COLLECTIONS,
  INSTALLED_STYLE_COLLECTIONS_BY_ID as STYLE_COLLECTIONS_BY_ID,
  PERSONAL_STYLE_COLLECTION_FAMILY,
  PERSONAL_STYLE_COLLECTIONS,
} from '../../../../lib/installedStylePackRegistry';
