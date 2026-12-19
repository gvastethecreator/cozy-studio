import { useState } from 'react';
import { parseAsBoolean, parseAsString, parseAsStringLiteral, useQueryStates } from 'nuqs';
import type { ImageGridSortOption } from '../lib/imageGridPresentation';
import { CATALOG_COLORS, type CatalogColorName } from '../packages/shared/src/catalogColors';

export const LIBRARY_ORIGIN_FILTERS = ['outputs', 'input', 'all'] as const;
export type LibraryOriginFilter = (typeof LIBRARY_ORIGIN_FILTERS)[number];

export const libraryQueryParsers = {
  workspace: parseAsString,
  scope: parseAsStringLiteral(['all', 'trash'] as const),
  trashWorkspace: parseAsString,
  origin: parseAsStringLiteral(LIBRARY_ORIGIN_FILTERS).withDefault('outputs'),
  q: parseAsString.withDefault(''),
  collection: parseAsString,
  favorites: parseAsBoolean.withDefault(false),
  unorganized: parseAsBoolean.withDefault(false),
  models: parseAsBoolean.withDefault(false),
  color: parseAsStringLiteral(CATALOG_COLORS),
  sort: parseAsStringLiteral([
    'desc',
    'asc',
    'deleted_desc',
    'prompt',
    'prompt_desc',
    'ratio',
    'color',
    'id',
  ] as const).withDefault('desc'),
};

export interface LibraryFilters {
  scope?: 'all' | 'trash' | null;
  trashWorkspace?: string | null;
  origin?: LibraryOriginFilter;
  q: string;
  favorites: boolean;
  /** Only images with no tags and no collection, the same filter agents page with. */
  unorganized?: boolean;
  /** Only images that keep a 3D model. */
  models?: boolean;
  sort: ImageGridSortOption;
  collection?: string | null;
  /** Named color filter read from each image's palette. */
  color?: CatalogColorName | null;
}

export function useLibraryUrlState() {
  // Capture intent before hydration writes the effective workspace into a plain startup URL.
  const [hasInitialLibraryLink] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    return Object.keys(libraryQueryParsers).some((key) => params.has(key));
  });
  const [query, setQuery] = useQueryStates(libraryQueryParsers, {
    history: 'replace',
    clearOnDefault: true,
  });
  return { query, setQuery, hasInitialLibraryLink };
}
