import { getLibraryForFilePath } from './libraries';
import {
  existsSync,
  mkdirSync,
  copyFileSync,
  unlinkSync,
  constants,
  rmSync,
  renameSync,
} from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { Database } from 'bun:sqlite';
import { getDb } from './db/connection';
import { CATALOG_TAG_COUNT_SQL } from './db/migrations';
import { ensureDefaultLibrary, getLibrary } from './libraries';
import { resolveLibraryPathFromRoot, toPublicAssetUrl } from './library';
import { buildCatalogWorkspaceClause } from './catalogWorkspaceClause';
import { recordCatalogTagUse } from './catalogTags';
import { addImageToNamedCollection } from './catalogCollections';
import { MAX_CATALOG_TAGS, parseCatalogSearch } from '../../../packages/shared/src/catalogTags';
import {
  parseCatalogSmartRule,
  type CatalogSmartRule,
  type CatalogFacets,
} from '../../../packages/shared/src/catalogCollections';
import type {
  CatalogCommandFilter,
  CatalogSortOption,
  CatalogUnorganizedCount,
  CatalogWorkspaceSummary,
} from '../../../packages/shared/src';

export interface CatalogImage {
  id: string;
  providerId?: string | null;
  libraryId: string;
  filePath: string;
  thumbnailPath: string | null;
  publicUrl: string;
  thumbnailUrl: string | null;
  sourceExists?: boolean;
  thumbnailExists?: boolean;
  prompt: string | null;
  negativePrompt: string | null;
  aspectRatio: string | null;
  imageSize: string | null;
  width: number | null;
  height: number | null;
  mimeType: string;
  fileSizeBytes: number | null;
  jobId: string | null;
  workspaceId: string | null;
  batchId: string | null;
  recipeId: string | null;
  isFavorite: boolean;
  isDeleted: boolean;
  deletedAt: string | null;
  tags: string[];
  generationConfig: Record<string, unknown> | null;
  createdAt: string;
  detailLevel?: 'summary' | 'detail';
}

export interface CatalogPage {
  images: CatalogImage[];
  total: number;
  hasMore: boolean;
}

function now() {
  return new Date().toISOString();
}

function parseJson<T>(value: string | null, fallback: T): T {
  if (!value) return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

const CATALOG_IMAGE_SUMMARY_COLUMNS = [
  'id',
  'library_id',
  'file_path',
  'thumbnail_path',
  'public_url',
  'thumbnail_url',
  'prompt',
  'negative_prompt',
  'aspect_ratio',
  'image_size',
  'width',
  'height',
  'mime_type',
  'file_size_bytes',
  'job_id',
  'workspace_id',
  'batch_id',
  'recipe_id',
  'is_favorite',
  'is_deleted',
  'deleted_at',
  'tags',
  'created_at',
].join(', ');

const CATALOG_WORKSPACE_AGGREGATE_COLUMNS = [
  "COALESCE(workspace_id, 'default') AS normalized_workspace_id",
  'COUNT(*) AS image_count',
  'COALESCE(SUM(file_size_bytes), 0) AS total_file_size_bytes',
  'COUNT(file_size_bytes) AS known_file_size_count',
  'MIN(created_at) AS first_created_at',
  'MAX(created_at) AS latest_created_at',
].join(', ');

function mapCatalogImage(
  row: any,
  options: { includeGenerationConfig?: boolean; summary?: boolean } = {},
): CatalogImage {
  const summary = options.summary === true;
  return {
    id: row.id,
    providerId: row.provider_id ?? null,
    libraryId: row.library_id,
    filePath: row.file_path,
    thumbnailPath: row.thumbnail_path,
    publicUrl: row.public_url,
    thumbnailUrl: row.thumbnail_url,
    sourceExists: summary ? undefined : existsSync(row.file_path),
    thumbnailExists: summary
      ? undefined
      : row.thumbnail_path
        ? existsSync(row.thumbnail_path)
        : false,
    prompt:
      summary && typeof row.prompt === 'string' && row.prompt.length > 240
        ? `${row.prompt.slice(0, 240)}…`
        : row.prompt,
    negativePrompt: summary ? null : row.negative_prompt,
    aspectRatio: row.aspect_ratio,
    imageSize: row.image_size,
    width: row.width,
    height: row.height,
    mimeType: row.mime_type,
    fileSizeBytes: row.file_size_bytes,
    jobId: row.job_id,
    workspaceId: row.workspace_id,
    batchId: row.batch_id,
    recipeId: row.recipe_id,
    isFavorite: Boolean(row.is_favorite),
    isDeleted: Boolean(row.is_deleted),
    deletedAt: row.deleted_at,
    tags: parseJson<string[]>(row.tags, []),
    ...(typeof row.style_name === 'string' && row.style_name.trim()
      ? { styleName: row.style_name.trim() }
      : {}),
    generationConfig: options.includeGenerationConfig ? readGenerationConfig(row) : null,
    createdAt: row.created_at,
    detailLevel: summary ? 'summary' : 'detail',
  };
}

/** An empty prompt in the stored config is the image's own prompt (migration 25 stores it once). */
function readGenerationConfig(row: any) {
  const config = parseJson<Record<string, unknown> | null>(row.generation_config, null);
  if (config?.prompt === '' && typeof row.prompt === 'string') config.prompt = row.prompt;
  return config;
}

function storedGenerationConfig(config: Record<string, unknown> | null, prompt: string | null) {
  return JSON.stringify(prompt && config?.prompt === prompt ? { ...config, prompt: '' } : config);
}

export function registerCatalogImage(
  input: {
    libraryId?: string | null;
    filePath: string;
    thumbnailPath?: string | null;
    prompt?: string | null;
    negativePrompt?: string | null;
    aspectRatio?: string | null;
    imageSize?: string | null;
    width?: number | null;
    height?: number | null;
    mimeType: string;
    fileSizeBytes?: number | null;
    jobId?: string | null;
    workspaceId?: string | null;
    batchId?: string | null;
    recipeId?: string | null;
    tags?: string[];
    createdAt?: string;
    isFavorite?: boolean;
    /** Collection of the image's workspace to join, created if missing. */
    collectionName?: string | null;
    generationConfig?: Record<string, unknown> | null;
  },
  db?: Database,
) {
  const database = getDb(db);
  const library = input.libraryId ? getLibrary(input.libraryId, database) : ensureDefaultLibrary();
  if (!library) throw new Error('No studio library registered.');
  const id = randomUUID();
  const createdAt = input.createdAt ?? now();
  const libraryContext = { libraryId: library.id, rootPath: library.path };
  const publicUrl = toPublicAssetUrl(input.filePath, libraryContext);
  const thumbnailLibrary = input.thumbnailPath
    ? getLibraryForFilePath(input.thumbnailPath, database)
    : null;
  const thumbnailUrl = input.thumbnailPath
    ? toPublicAssetUrl(
        input.thumbnailPath,
        thumbnailLibrary
          ? { libraryId: thumbnailLibrary.id, rootPath: thumbnailLibrary.path }
          : libraryContext,
      )
    : null;
  const workspaceId = input.workspaceId ?? 'default';
  // The row, its tags and its collection membership commit together, so a resumed
  // finalization that finds the row never needs to file it again.
  return database.transaction(() => {
    database
      .query(`
        INSERT INTO catalog_images (
          id, library_id, file_path, thumbnail_path, public_url, thumbnail_url,
          prompt, negative_prompt, aspect_ratio, image_size, width, height, mime_type,
          file_size_bytes, job_id, workspace_id, batch_id, recipe_id, tags, generation_config, created_at, is_favorite
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        id,
        library.id,
        input.filePath,
        input.thumbnailPath ?? null,
        publicUrl,
        thumbnailUrl,
        input.prompt ?? null,
        input.negativePrompt ?? null,
        input.aspectRatio ?? null,
        input.imageSize ?? null,
        input.width ?? null,
        input.height ?? null,
        input.mimeType,
        input.fileSizeBytes ?? null,
        input.jobId ?? null,
        input.workspaceId ?? null,
        input.batchId ?? null,
        input.recipeId ?? null,
        JSON.stringify(input.tags ?? []),
        input.generationConfig === undefined
          ? null
          : storedGenerationConfig(input.generationConfig, input.prompt ?? null),
        createdAt,
        input.isFavorite ? 1 : 0,
      );
    recordCatalogTagUse(workspaceId, input.tags ?? [], database);
    if (input.collectionName) {
      addImageToNamedCollection(database, {
        imageId: id,
        workspaceId,
        name: input.collectionName,
        timestamp: createdAt,
      });
    }
    return getCatalogImage(id, database)!;
  })();
}

export function getCatalogImage(id: string, db?: Database) {
  const row = getDb(db)
    .query(`SELECT *, ${CATALOG_PROVIDER} AS provider_id FROM catalog_images WHERE id = ?`)
    .get(id);
  return row ? mapCatalogImage(row, { includeGenerationConfig: true }) : null;
}

export function getCatalogImageByJobId(jobId: string, filePath?: string | null) {
  const row = filePath
    ? getDb()
        .query(
          'SELECT * FROM catalog_images WHERE job_id = ? AND file_path = ? ORDER BY created_at ASC LIMIT 1',
        )
        .get(jobId, filePath)
    : getDb()
        .query('SELECT * FROM catalog_images WHERE job_id = ? ORDER BY created_at ASC LIMIT 1')
        .get(jobId);
  return row ? mapCatalogImage(row, { includeGenerationConfig: true }) : null;
}

const SAFE_GENERATION_CONFIG =
  "CASE WHEN json_valid(generation_config) THEN generation_config ELSE '{}' END";
const CATALOG_PROVIDER = `COALESCE((SELECT provider_id FROM jobs WHERE jobs.id = catalog_images.job_id), json_extract(${SAFE_GENERATION_CONFIG}, '$.providerId'))`;
// Library cards title an image by its style; the summary list carries only that name.
const CATALOG_STYLE_NAME = `json_extract(${SAFE_GENERATION_CONFIG}, '$.recipeParams.presetName')`;
const DEFAULT_RECIPE =
  "CASE WHEN recipe_id IS NULL OR recipe_id = '' OR recipe_id = 'styles' THEN 'default' ELSE recipe_id END";

function pushFilterClauses(
  filters: Omit<CatalogSmartRule, 'q' | 'recipeId'> & {
    q?: string | null;
    recipeId?: string | null;
  },
  clauses: string[],
  params: (string | number)[],
) {
  if (filters.recipeId !== undefined) {
    if (filters.recipeId === null || filters.recipeId === 'default')
      clauses.push(
        "(recipe_id IS NULL OR recipe_id = '' OR recipe_id = 'styles' OR recipe_id = 'default')",
      );
    else {
      clauses.push('recipe_id = ?');
      params.push(filters.recipeId);
    }
  }
  if (filters.unorganized) {
    // CROSS JOIN looks up the image's memberships by image_id; a plain JOIN walked every
    // collection of the workspace for each image (808 in one workspace, 330 ms per count).
    clauses.push(`${CATALOG_TAG_COUNT_SQL} = 0
      AND NOT EXISTS (
        SELECT 1 FROM catalog_collection_images
        CROSS JOIN catalog_collections ON catalog_collections.id = catalog_collection_images.collection_id
        WHERE catalog_collection_images.image_id = catalog_images.id
          AND catalog_collections.workspace_id = COALESCE(catalog_images.workspace_id, 'default')
          AND catalog_collections.rule_json IS NULL
      )`);
  }
  if (filters.favorite !== undefined) {
    clauses.push('is_favorite = ?');
    params.push(filters.favorite ? 1 : 0);
  }
  if (filters.q) {
    const search = parseCatalogSearch(filters.q);
    if (search.tags.length > MAX_CATALOG_TAGS) clauses.push('0');
    for (const tag of search.tags) {
      clauses.push(
        "EXISTS (SELECT 1 FROM json_each(CASE WHEN json_valid(tags) THEN tags ELSE '[]' END) AS image_tag WHERE image_tag.value = ? COLLATE NOCASE)",
      );
      params.push(tag);
    }
    if (search.text) {
      clauses.push('(prompt LIKE ? OR tags LIKE ?)');
      params.push(`%${search.text}%`, `%${search.text}%`);
    }
  }
  if (filters.providerId) {
    clauses.push(`${CATALOG_PROVIDER} = ?`);
    params.push(filters.providerId);
  }
  if (filters.stylePresetId) {
    // ponytail: style match scans generation_config JSON per row; add a generated column + index if a workspace gets slow.
    clauses.push(`(json_extract(${SAFE_GENERATION_CONFIG}, '$.recipeParams.presetId') = ? OR EXISTS (
      SELECT 1 FROM json_each(${SAFE_GENERATION_CONFIG}, '$.recipeParams.selectedStyles') AS style
      WHERE json_extract(CASE WHEN style.type = 'object' THEN style.value ELSE '{}' END, '$.presetId') = ?
    ))`);
    params.push(filters.stylePresetId, filters.stylePresetId);
  }
  if (filters.withinDays) {
    clauses.push('julianday(created_at) >= julianday(?)');
    params.push(new Date(Date.now() - filters.withinDays * 86400000).toISOString());
  }
  if (filters.createdFrom) {
    // Imported ISO timestamps may omit milliseconds; compare instants, not their spelling.
    clauses.push('julianday(created_at) >= julianday(?)');
    params.push(filters.createdFrom);
  }
  if (filters.createdTo) {
    clauses.push('julianday(created_at) < julianday(?)');
    params.push(filters.createdTo);
  }
}

/** Live images with no tag and no manual collection, per workspace that has any, in one query. */
export function countUnorganizedCatalogImages(db?: Database): CatalogUnorganizedCount[] {
  const clauses: string[] = [];
  const params: (string | number)[] = [];
  pushFilterClauses({ unorganized: true }, clauses, params);
  return getDb(db)
    .query(
      `SELECT COALESCE(workspace_id, 'default') AS workspaceId, COUNT(*) AS count FROM catalog_images
      WHERE is_deleted = 0 AND ${clauses.join(' AND ')} GROUP BY 1 ORDER BY 1`,
    )
    .all(...params) as CatalogUnorganizedCount[];
}

export function listCatalogFacets(workspaceId: string, db?: Database): CatalogFacets {
  const database = getDb(db);
  const where = "is_deleted = 0 AND COALESCE(workspace_id, 'default') = ?";
  const providers = database
    .query(
      `SELECT ${CATALOG_PROVIDER} AS id, COUNT(*) AS count FROM catalog_images WHERE ${where} GROUP BY 1 HAVING ${CATALOG_PROVIDER} IS NOT NULL AND ${CATALOG_PROVIDER} != '' ORDER BY id COLLATE NOCASE`,
    )
    .all(workspaceId) as CatalogFacets['providers'];
  const recipes = database
    .query(
      `SELECT ${DEFAULT_RECIPE} AS id, COUNT(*) AS count FROM catalog_images WHERE ${where} GROUP BY 1 ORDER BY id COLLATE NOCASE`,
    )
    .all(workspaceId) as CatalogFacets['recipes'];
  const styles = database
    .query(`WITH live AS (SELECT id, ${SAFE_GENERATION_CONFIG} AS config FROM catalog_images WHERE ${where}), styles AS (
    SELECT live.id AS image_id, json_extract(config, '$.recipeParams.presetId') AS presetId, json_extract(config, '$.recipeParams.presetName') AS name FROM live
    UNION ALL
    SELECT live.id AS image_id, json_extract(CASE WHEN style.type = 'object' THEN style.value ELSE '{}' END, '$.presetId'), json_extract(CASE WHEN style.type = 'object' THEN style.value ELSE '{}' END, '$.presetName') FROM live, json_each(live.config, '$.recipeParams.selectedStyles') AS style
  ) SELECT presetId, COALESCE(MAX(NULLIF(name, '')), presetId) AS name, COUNT(DISTINCT image_id) AS count FROM styles WHERE presetId IS NOT NULL AND presetId != '' GROUP BY presetId ORDER BY name COLLATE NOCASE`)
    .all(workspaceId) as CatalogFacets['styles'];
  return { providers, recipes, styles };
}

function queryCatalogInternal(
  filters: {
    id?: string;
    libraryId?: string | null;
    workspaceId?: string | null;
    recipeId?: string | null;
    jobId?: string | null;
    batchId?: string | null;
    collectionId?: string | null;
    unorganized?: boolean;
    favorite?: boolean;
    isDeleted?: boolean;
    q?: string | null;
    sort?: CatalogSortOption;
    offset?: number;
    limit?: number;
  } = {},
  options: { includeGenerationConfig?: boolean; summary?: boolean } = {},
  db?: Database,
): CatalogPage {
  const database = getDb(db);
  const clauses: string[] = [];
  const params: any[] = [];
  if (filters.id) {
    clauses.push('id = ?');
    params.push(filters.id);
  }
  if (filters.libraryId) {
    clauses.push('library_id = ?');
    params.push(filters.libraryId);
  }
  const workspaceClause = buildCatalogWorkspaceClause(filters.workspaceId);
  if (workspaceClause) {
    clauses.push(workspaceClause.clause);
    params.push(...workspaceClause.params);
  }
  if (filters.jobId) {
    clauses.push('job_id = ?');
    params.push(filters.jobId);
  }
  if (filters.batchId) {
    clauses.push('batch_id = ?');
    params.push(filters.batchId);
  }
  if (filters.collectionId) {
    const collection = database
      .query('SELECT workspace_id, rule_json FROM catalog_collections WHERE id = ?')
      .get(filters.collectionId) as { workspace_id: string; rule_json: string | null } | null;
    if (!collection) return { images: [], total: 0, hasMore: false };
    if (collection.rule_json !== null) {
      let rule: CatalogSmartRule;
      try {
        rule = parseCatalogSmartRule(JSON.parse(collection.rule_json));
      } catch {
        return { images: [], total: 0, hasMore: false };
      }
      clauses.push("COALESCE(workspace_id, 'default') = ?");
      params.push(collection.workspace_id);
      pushFilterClauses(rule, clauses, params);
    } else {
      clauses.push(
        `EXISTS (
        SELECT 1 FROM catalog_collection_images
        JOIN catalog_collections ON catalog_collections.id = catalog_collection_images.collection_id
        WHERE catalog_collection_images.image_id = catalog_images.id
          AND catalog_collection_images.collection_id = ?
          AND catalog_collections.workspace_id = COALESCE(catalog_images.workspace_id, 'default')
      )`,
      );
      params.push(filters.collectionId);
    }
  }
  pushFilterClauses(filters, clauses, params);
  clauses.push('is_deleted = ?');
  params.push(filters.isDeleted ? 1 : 0);
  const where = `WHERE ${clauses.join(' AND ')}`;
  const limit = Math.min(Math.max(Number(filters.limit ?? 50), 1), 200);
  const offset = Math.max(Number(filters.offset ?? 0), 0);
  const orderBy: Record<CatalogSortOption, string> = {
    desc: 'created_at DESC, id DESC',
    asc: 'created_at ASC, id ASC',
    prompt: "COALESCE(NULLIF(prompt, ''), id) COLLATE NOCASE ASC, id ASC",
    prompt_desc: "COALESCE(NULLIF(prompt, ''), id) COLLATE NOCASE DESC, id DESC",
    ratio: "COALESCE(aspect_ratio, '1:1') ASC, id ASC",
    id: 'id ASC',
  };
  const total =
    (database.query(`SELECT COUNT(*) as count FROM catalog_images ${where}`).get(...params) as any)
      ?.count ?? 0;
  const images = database
    .query(
      `SELECT ${
        options.includeGenerationConfig ? '*' : CATALOG_IMAGE_SUMMARY_COLUMNS
      }, ${CATALOG_PROVIDER} AS provider_id, ${CATALOG_STYLE_NAME} AS style_name FROM catalog_images ${where} ORDER BY ${orderBy[filters.sort ?? 'desc']} LIMIT ? OFFSET ?`,
    )
    .all(...params, limit, offset)
    .map((row) => mapCatalogImage(row, options));
  return { images, total, hasMore: offset + images.length < total };
}

export function queryCatalog(
  filters: Parameters<typeof queryCatalogInternal>[0] = {},
  db?: Database,
) {
  return queryCatalogInternal(filters, { includeGenerationConfig: false, summary: true }, db);
}

export function queryCatalogDetails(filters: Parameters<typeof queryCatalogInternal>[0] = {}) {
  return queryCatalogInternal(filters, { includeGenerationConfig: true });
}

export function queryCatalogWorkspaceSummaries(
  filters: { isDeleted?: boolean; libraryId?: string | null } = {},
): CatalogWorkspaceSummary[] {
  const clauses = ['is_deleted = ?'];
  const params: any[] = [filters.isDeleted ? 1 : 0];

  if (filters.libraryId) {
    clauses.push('library_id = ?');
    params.push(filters.libraryId);
  }

  const where = `WHERE ${clauses.join(' AND ')}`;
  const latestClauses = [
    'candidate.is_deleted = ?',
    "COALESCE(candidate.workspace_id, 'default') = summaries.normalized_workspace_id",
  ];
  const latestParams: any[] = [filters.isDeleted ? 1 : 0];

  if (filters.libraryId) {
    latestClauses.splice(1, 0, 'candidate.library_id = ?');
    latestParams.push(filters.libraryId);
  }

  const rows = getDb()
    .query(
      `
        WITH summaries AS (
          SELECT ${CATALOG_WORKSPACE_AGGREGATE_COLUMNS}
          FROM catalog_images
          ${where}
          GROUP BY COALESCE(workspace_id, 'default')
        )
        SELECT
          summaries.normalized_workspace_id,
          summaries.image_count,
          summaries.total_file_size_bytes,
          summaries.known_file_size_count,
          summaries.first_created_at,
          summaries.latest_created_at,
          latest_image.${CATALOG_IMAGE_SUMMARY_COLUMNS.replaceAll(', ', ', latest_image.')}
        FROM summaries
        LEFT JOIN catalog_images AS latest_image
          ON latest_image.id IN (
            SELECT candidate.id
            FROM catalog_images AS candidate
            WHERE ${latestClauses.join(' AND ')}
            ORDER BY candidate.created_at DESC, candidate.id DESC
            LIMIT 3
          )
        ORDER BY summaries.latest_created_at DESC, summaries.normalized_workspace_id, latest_image.created_at DESC, latest_image.id DESC
      `,
    )
    .all(...params, ...latestParams) as any[];

  const grouped = new Map<string, CatalogWorkspaceSummary>();
  for (const row of rows) {
    const lastImage: CatalogWorkspaceSummary['lastImage'] = row.id
      ? {
          ...mapCatalogImage(row, { includeGenerationConfig: false, summary: true }),
          generationConfig: null,
        }
      : null;

    const existing = grouped.get(row.normalized_workspace_id);
    if (existing) {
      if (lastImage) existing.recentImages?.push(lastImage);
      continue;
    }
    grouped.set(row.normalized_workspace_id, {
      workspaceId: row.normalized_workspace_id,
      imageCount: row.image_count ?? 0,
      totalFileSizeBytes: row.total_file_size_bytes ?? 0,
      knownFileSizeCount: row.known_file_size_count ?? 0,
      firstCreatedAt: row.first_created_at ?? null,
      latestCreatedAt: row.latest_created_at ?? null,
      sampleFilePath: lastImage?.filePath ?? null,
      lastImage,
      recentImages: lastImage ? [lastImage] : [],
    });
  }
  return [...grouped.values()];
}

export function listCatalogImageIds(filters: CatalogCommandFilter = {}, db?: Database) {
  const clauses: string[] = [];
  const params: any[] = [];

  if (filters.ids && filters.ids.length > 0) {
    clauses.push(`id IN (${filters.ids.map(() => '?').join(', ')})`);
    params.push(...filters.ids);
  }

  const workspaceClause = buildCatalogWorkspaceClause(filters.workspaceId);
  if (workspaceClause) {
    clauses.push(workspaceClause.clause);
    params.push(...workspaceClause.params);
  }

  if (filters.batchId) {
    clauses.push('batch_id = ?');
    params.push(filters.batchId);
  }

  if (filters.isDeleted !== undefined) {
    clauses.push('is_deleted = ?');
    params.push(filters.isDeleted ? 1 : 0);
  }

  const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  return getDb(db)
    .query(`SELECT id FROM catalog_images ${where} ORDER BY created_at DESC`)
    .all(...params)
    .map((row: any) => String(row.id));
}

/**
 * Updates favorite or workspace; tags change through organizeCatalogImages. A move to another
 * workspace keeps the image's tags (a tag missing there is created with the source color) and
 * leaves every collection outside the new workspace. An unknown workspace throws.
 */
export function updateCatalogImage(
  id: string,
  patch: { isFavorite?: boolean; workspaceId?: string | null },
) {
  const database = getDb();
  const image = getCatalogImage(id, database);
  if (!image) return null;
  const from = image.workspaceId ?? 'default';
  const to = patch.workspaceId === undefined ? from : (patch.workspaceId ?? 'default');
  const moving = to !== from;
  if (
    moving &&
    to !== 'default' &&
    !database.query('SELECT 1 FROM workspaces WHERE id = ?').get(to)
  ) {
    throw new Error('Unknown workspace.');
  }
  const { tags } = image;
  const write = () => {
    database
      .query(`
        UPDATE catalog_images
        SET is_favorite = COALESCE(?, is_favorite),
            workspace_id = ?
        WHERE id = ?
      `)
      .run(
        patch.isFavorite === undefined ? null : patch.isFavorite ? 1 : 0,
        patch.workspaceId === undefined ? image.workspaceId : patch.workspaceId,
        id,
      );
    if (moving) {
      // The image keeps its tags: a missing tag is created in the destination with the source color.
      if (tags.length) {
        database
          .query(`INSERT OR IGNORE INTO catalog_tags (workspace_id, name, color)
            SELECT ?, name, color FROM catalog_tags
            WHERE workspace_id = ? AND name IN (${tags.map(() => '?').join(', ')})`)
          .run(to, from, ...tags);
      }
      // It leaves every collection outside its new workspace.
      database
        .query(`DELETE FROM catalog_collection_images WHERE image_id = ?
          AND collection_id IN (SELECT id FROM catalog_collections WHERE workspace_id <> ?)`)
        .run(id, to);
      recordCatalogTagUse(to, tags, database);
    }
  };
  // A move writes three tables, so it commits as one unit.
  if (moving) database.transaction(write)();
  else write();
  return getCatalogImage(id, database);
}

/**
 * Moves a live image's file inside its own registered root and repoints the catalog entry, the
 * job asset and the job finalization path. The rename runs first; the rows commit as one unit.
 */
export function moveCatalogImageFile(id: string, targetPath: string, db?: Database) {
  const database = getDb(db);
  const image = getCatalogImage(id, database);
  if (!image || image.isDeleted) return null;
  const library = getLibrary(image.libraryId, database);
  if (!library) throw new Error('The image root is no longer registered.');
  const relative = path.relative(library.path, targetPath);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative))
    throw new Error('The target must stay inside the image root.');
  if (path.resolve(targetPath) === path.resolve(image.filePath)) return image;
  if (existsSync(targetPath)) throw new Error('A file already exists at the target path.');
  mkdirSync(path.dirname(targetPath), { recursive: true });
  renameSync(image.filePath, targetPath);
  const publicUrl = toPublicAssetUrl(targetPath, { libraryId: library.id, rootPath: library.path });
  const repoint = database.transaction(() => {
    database
      .query('UPDATE catalog_images SET file_path = ?, public_url = ? WHERE id = ?')
      .run(targetPath, publicUrl, id);
    if (!image.jobId) return;
    // Keyed lookups: assets and jobs have no file path index.
    database
      .query(`UPDATE assets SET file_path = ?, public_url = ?
        WHERE id = (SELECT finalization_asset_id FROM jobs WHERE id = ?) AND file_path = ?`)
      .run(targetPath, publicUrl, image.jobId, image.filePath);
    database
      .query(
        'UPDATE jobs SET finalization_file_path = ? WHERE id = ? AND finalization_file_path = ?',
      )
      .run(targetPath, image.jobId, image.filePath);
  });
  try {
    repoint();
  } catch (error) {
    // The rows still name the old path, so the file goes back there.
    renameSync(targetPath, image.filePath);
    throw error;
  }
  return getCatalogImage(id, database);
}

export function updateCatalogImageFileSize(id: string, fileSizeBytes: number) {
  getDb()
    .query('UPDATE catalog_images SET file_size_bytes = ? WHERE id = ?')
    .run(fileSizeBytes, id);
  return getCatalogImage(id);
}

export function softDeleteCatalogImage(id: string) {
  const image = getCatalogImage(id);
  if (!image || image.isDeleted) return image;
  const library = getLibrary(image.libraryId) ?? ensureDefaultLibrary();
  const trashLibrary = library.kind === 'output' ? ensureDefaultLibrary() : library;
  const trashDir = resolveLibraryPathFromRoot(trashLibrary.path, '.trash', 'assets');
  mkdirSync(trashDir, { recursive: true });
  const trashedPath = path.join(trashDir, `${id}-${path.basename(image.filePath)}`);
  if (existsSync(image.filePath)) {
    copyFileSync(image.filePath, trashedPath, constants.COPYFILE_EXCL);
    unlinkSync(image.filePath);
  }
  getDb()
    .query(
      'UPDATE catalog_images SET is_deleted = 1, deleted_at = ?, file_path = ?, public_url = ? WHERE id = ?',
    )
    .run(
      now(),
      trashedPath,
      toPublicAssetUrl(trashedPath, { libraryId: trashLibrary.id, rootPath: trashLibrary.path }),
      id,
    );
  return getCatalogImage(id);
}

export function restoreCatalogImage(id: string) {
  const image = getCatalogImage(id);
  if (!image || !image.isDeleted) return image;
  const library = getLibrary(image.libraryId) ?? ensureDefaultLibrary();
  const assetsDir =
    library.kind === 'output' ? library.path : resolveLibraryPathFromRoot(library.path, 'assets');
  mkdirSync(assetsDir, { recursive: true });
  const desired = path.parse(
    path.join(assetsDir, path.basename(image.filePath).replace(`${id}-`, '')),
  );
  let restoredPath = path.join(desired.dir, `${desired.name}${desired.ext}`);
  for (let index = 2; existsSync(restoredPath); index += 1)
    restoredPath = path.join(desired.dir, `${desired.name}-${index}${desired.ext}`);
  if (existsSync(image.filePath)) {
    copyFileSync(image.filePath, restoredPath, constants.COPYFILE_EXCL);
    unlinkSync(image.filePath);
  }
  getDb()
    .query(
      'UPDATE catalog_images SET is_deleted = 0, deleted_at = NULL, file_path = ?, public_url = ? WHERE id = ?',
    )
    .run(
      restoredPath,
      toPublicAssetUrl(restoredPath, { libraryId: library.id, rootPath: library.path }),
      id,
    );
  // A workspace delete removes its tag rows, so a restored image brings its tags back.
  recordCatalogTagUse(image.workspaceId ?? 'default', image.tags);
  return getCatalogImage(id);
}

export function purgeCatalogImage(id: string) {
  const image = getCatalogImage(id);
  // Only trashed images can be purged; this guard covers every caller.
  if (!image?.isDeleted) return null;

  for (const filePath of [image.filePath, image.thumbnailPath]) {
    if (filePath && existsSync(filePath)) {
      rmSync(filePath, { force: true });
    }
  }

  getDb().query('DELETE FROM catalog_images WHERE id = ?').run(id);
  return image;
}
