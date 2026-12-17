import type { CozyRecipeWildcards } from '../../../packages/shared/src/cozyRecipe';
import { isPlainToken, parsePrompt } from '../../../packages/shared/src/wildcards/syntax';

/** A list id or a short path, optionally followed by an exact value (which can contain '='). */
export function parseCatalogWildcard(raw: string) {
  const equals = raw.indexOf('=');
  const list = (equals < 0 ? raw : raw.slice(0, equals)).trim();
  const value = equals < 0 ? null : raw.slice(equals + 1).trim();
  if (!list || list.length > 512 || value === '' || (value && value.length > 4096)) return null;
  const parts = parsePrompt('@{' + list + '}');
  const token = parts.length === 1 && parts[0]?.type === 'token' ? parts[0].token : null;
  if (!token || !isPlainToken(token)) return null;
  return { source: token.source, path: token.path, value };
}

/** Copies without a job can only index the positive picks that survived in their recipe. */
export function localWildcardIndex(wildcards: CozyRecipeWildcards | null | undefined) {
  const pairs = wildcards?.picks.flatMap((pick) =>
    (pick.selections ?? [pick])
      .filter(({ list }) => !list.startsWith('{'))
      .map(({ list, value }) => ({ list, value })),
  );
  return pairs?.length ? { wildcardIndex: pairs } : {};
}

/** Only wildcard queries visit job JSON. A legacy multi-pick has one recorded, joined value. */
export function catalogWildcardClause(raw: string) {
  const filter = parseCatalogWildcard(raw);
  if (!filter) throw new Error('Invalid wildcard filter');
  const list = "json_extract(choice.value, '$.list')";
  const match = filter.source ? list : `substr(${list}, instr(${list}, ':') + 1)`;
  return {
    // Narrow the scan with the partial indexes before opening JSON for each candidate.
    clause: `catalog_images.rowid IN (
      SELECT image.rowid FROM jobs
      CROSS JOIN catalog_images AS image ON image.job_id = jobs.id
      WHERE json_type(CASE WHEN json_valid(source_spec_json) THEN source_spec_json END,
        '$.metadata.wildcards.picks') IS NOT NULL
      UNION ALL
      SELECT rowid FROM catalog_images INDEXED BY idx_catalog_wildcards WHERE job_id IS NULL
        AND json_type(CASE WHEN json_valid(generation_config) THEN generation_config END,
          '$.wildcardIndex') IS NOT NULL
    ) AND EXISTS (
      SELECT 1 FROM json_each(
        CASE WHEN catalog_images.job_id IS NOT NULL THEN (
          SELECT CASE WHEN json_valid(source_spec_json) THEN source_spec_json END
          FROM jobs WHERE jobs.id = catalog_images.job_id
        ) WHEN json_valid(catalog_images.generation_config) THEN catalog_images.generation_config END,
        CASE WHEN catalog_images.job_id IS NOT NULL THEN '$.metadata.wildcards.picks' ELSE '$.wildcardIndex' END
      ) AS pick,
      json_each(CASE
        WHEN pick.type <> 'object' THEN NULL
        WHEN json_type(pick.value, '$.selections') = 'array' THEN json_extract(pick.value, '$.selections')
        ELSE json_array(json(pick.value))
      END) AS choice
      WHERE CASE WHEN choice.type = 'object' THEN ${match} = ?
        ${filter.value === null ? '' : "AND json_extract(choice.value, '$.value') = ?"} END
    )`,
    params: [
      filter.source ? filter.source + ':' + filter.path : filter.path,
      ...(filter.value === null ? [] : [filter.value]),
    ],
  };
}
