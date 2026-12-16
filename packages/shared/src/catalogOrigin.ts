/**
 * Where a Catalog Entry came from. `generated`: a Studio job made it. `input`: an image the user gave
 * Studio to work from (a Create reference, an MCP or Prompt Wizard reference import). `imported`: an
 * image Studio did not make, brought in from elsewhere (External Output Source, Library Archive).
 */
export const CATALOG_ORIGINS = ['generated', 'input', 'imported'] as const;
export type CatalogOrigin = (typeof CATALOG_ORIGINS)[number];

/** Read scopes supported by the catalog query API. */
export const CATALOG_SCOPES = ['workspace', 'all', 'trash'] as const;
export type CatalogScope = (typeof CATALOG_SCOPES)[number];

/** Origin filters supported by the catalog query API (`outputs` = generated + imported). */
export const CATALOG_ORIGIN_FILTERS = ['generated', 'input', 'imported', 'outputs', 'all'] as const;
export type CatalogOriginFilter = (typeof CATALOG_ORIGIN_FILTERS)[number];

/** Tag that reference imports carry. It keeps them out of Unorganized and marks them as inputs. */
export const IMPORTED_REFERENCE_TAG = 'imported reference';

/** Tag that older versions wrote on every External Output Source import. New imports have none. */
export const EXTERNAL_IMPORT_TAG = 'external-output-source';

/**
 * The origin that an entry's existing metadata implies. Migration 29 backfills old rows with the
 * same rule in SQL (`db/migrations.ts`); keep the two in step.
 */
export function inferCatalogOrigin(entry: {
  jobId?: string | null;
  tags?: readonly string[] | null;
  generationConfig?: Record<string, unknown> | null;
}): CatalogOrigin {
  const config = entry.generationConfig ?? null;
  if (entry.tags?.includes(IMPORTED_REFERENCE_TAG) || config?.source === IMPORTED_REFERENCE_TAG)
    return 'input';
  const conversion = config?.imageConversion;
  const convertedFromJob =
    typeof conversion === 'object' &&
    conversion !== null &&
    (conversion as { sourceJobId?: unknown }).sourceJobId != null;
  if (entry.jobId || convertedFromJob) return 'generated';
  return 'imported';
}
