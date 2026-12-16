import { EXTERNAL_IMPORT_TAG } from '../../../packages/shared/src/catalogOrigin';
import {
  BUILT_IN_PROVIDER_MANIFESTS,
  listCustomProviderManifests,
  listExtensionProviderManifests,
} from '../../../packages/shared/src/providers/registry';
import { CATALOG_TAG_COUNT_SQL } from './db/migrations';

const quote = (value: string) => `'${value.replaceAll("'", "''")}'`;

/**
 * SQL for an image that nobody tagged: it has no tags, or only the ones that older versions wrote on
 * every External Output Source import (that tag, a provider id and the source id). The interface
 * hides the same tags; `isImportTag` in `lib/sourceTags.ts` holds the rule there, so keep both in
 * step. The old tags were three at most, so the tag count settles most rows without reading tags.
 */
export function catalogUntaggedClause() {
  const providers = [
    'unknown-provider',
    ...[
      ...BUILT_IN_PROVIDER_MANIFESTS,
      ...listCustomProviderManifests(),
      ...listExtensionProviderManifests(),
    ].map(({ id }) => id),
  ];
  return `(${CATALOG_TAG_COUNT_SQL} IN (0, 1, 2, 3) AND (${CATALOG_TAG_COUNT_SQL} = 0 OR (
    origin = 'imported' AND instr(tags, ${quote(EXTERNAL_IMPORT_TAG)}) > 0
    AND NOT EXISTS (
      SELECT 1 FROM json_each(catalog_images.tags) AS image_tag
      WHERE image_tag.value NOT IN (${[EXTERNAL_IMPORT_TAG, ...providers].map(quote).join(', ')})
        AND NOT (image_tag.value GLOB 'source-????????*'
          AND substr(image_tag.value, 8) NOT GLOB '*[^0-9a-f]*')
    ))))`;
}
