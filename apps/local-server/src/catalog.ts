import { portablePrompt } from '../../../packages/shared/src/libraryArchive';
import { serverText, withServerText } from '../../../packages/shared/src/serverMessages';
import { getLibraryForFilePath } from './libraries';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { Database } from 'bun:sqlite';
import { getDb } from './db/connection';
import { RANKED_RESULT_LIMIT, type RankedQuery } from '../../../packages/shared/src/catalogRanked';
import type { LibraryRanker } from '../../../packages/shared/src/catalogRanked';
import { catalogUntaggedClause } from './catalogUntaggedClause';
import { ensureDefaultLibrary, getLibrary } from './libraries';
import { isSharedInputPath } from './inputStore';
import { prepareImageDHash } from './catalogDHash';
import type { SqliteDatabase } from './storageAudit';
import {
  portableImageMetadata,
  portableMetadataKey,
} from '../../../packages/shared/src/libraryArchive';
import {
  findContentDuplicate,
  hashFileContentSync,
  prepareContentHashes,
  prepareRestoreHashes,
  readContentSha256,
  type ContentDuplicate,
} from './contentIdentity';
import { resolveLibraryPathFromRoot, toPublicAssetUrl } from './library';
import { buildCatalogWorkspaceClause } from './catalogWorkspaceClause';
import { catalogWildcardClause } from './catalogWildcards';
import { captureWorkspaceMove } from './workspaceMoveUndo';
import { recordCatalogTagUse } from './catalogTags';
import { addImageToNamedCollection } from './catalogCollections';
import {
  CATALOG_MODEL_SHA256,
  getCatalogModel,
  insertCatalogModel,
  isModelFileUsed,
  type CatalogModelInput,
} from './catalogModels';
import { removeThumbnailSizes } from './libraryAssetVariants';
import { currentModelStorePath } from './models/modelStore';
import {
  beginFilePurge,
  beginFileMove,
  deletePurgedEntry,
  finishFileMove,
  moveFileOnDisk,
} from './catalogFileMoves';
import { MAX_CATALOG_TAGS, parseCatalogSearch } from '../../../packages/shared/src/catalogTags';
import {
  parseCatalogSmartRule,
  type CatalogSmartRule,
  type CatalogFacets,
  type CatalogTrashSummaryFacet,
} from '../../../packages/shared/src/catalogCollections';
import {
  catalogColorBit,
  type CatalogColorName,
  type CatalogPaletteColor,
} from '../../../packages/shared/src/catalogColors';
import {
  IMPORTED_REFERENCE_TAG,
  CATALOG_MODEL_FIELDS,
  readCatalogProviderModel,
  MAX_CATALOG_SELECT_IDS,
  inferCatalogOrigin,
  isRecord,
  type CatalogCommandFilter,
  type CatalogIdsPage,
  type CatalogImportSource,
  type CatalogOrigin,
  type CatalogOriginFilter,
  type CatalogScope,
  type CatalogSortOption,
  type CatalogUnorganizedCount,
  type CatalogWorkspaceSummary,
  type ContentDuplicateNote,
} from '../../../packages/shared/src';

export interface CatalogImage {
  id: string;
  providerId?: string | null;
  providerModel?: string;
  providerLabel?: string;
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
  deletedFromPath?: string | null;
  deletedWorkspaceName?: string | null;
  tags: string[];
  origin: CatalogOrigin;
  generationConfig: Record<string, unknown> | null;
  createdAt: string;
  detailLevel?: 'summary' | 'detail';
  /** Detail reads only: the colors Studio read from the image, largest first. */
  palette?: CatalogPaletteColor[];
  /** The name a rename gave the image; absent until one does. */
  title?: string;
  collectionNames?: string[];
  importedFrom?: CatalogImportSource;
}

export interface QueryCatalogFilters {
  id?: string;
  wildcard?: string | null;
  recipeId?: string | null;
  libraryId?: string | null;
  workspaceId?: string | null;
  scope?: CatalogScope;
  origin?: CatalogOriginFilter;
  /** An External Output Source id: only the images copied from it. */
  sourceId?: string | null;
  jobId?: string | null;
  batchId?: string | null;
  /** true: only entries with a 3D model; false: only entries without one (ADR 0023). */
  hasModel?: boolean;
  favorite?: boolean;
  collectionId?: string | null;
  unorganized?: boolean;
  isDeleted?: boolean;
  q?: string | null;
  color?: CatalogColorName;
  /** A smart collection's rule that is not saved, to see what it would match. */
  rule?: CatalogSmartRule;
  sort?: CatalogSortOption;
  cursor?: string | null;
  offset?: number;
  limit?: number;
}

export interface CatalogPage {
  images: CatalogImage[];
  total: number;
  hasMore: boolean;
  nextCursor?: string | null;
  /** Present when the query uses color: images whose colors Studio has not read yet. */
  colorPending?: number;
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
  'deleted_from_path',
  'deleted_workspace_name',
  'tags',
  'origin',
  'created_at',
  'title',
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
  options: {
    includeGenerationConfig?: boolean;
    summary?: boolean;
    skipFileChecks?: boolean;
    db?: Database;
  } = {},
): CatalogImage {
  const summary = options.summary === true;
  const prompt = row.prompt ? portablePrompt(row.prompt) : row.prompt;
  const importedFrom = readImportSource(row.import_source);
  const providerModel = summary ? readCatalogProviderModel(row.provider_id, row) : undefined;
  return {
    id: row.id,
    providerId: row.provider_id ?? null,
    ...(providerModel && { providerModel }),
    ...(typeof row.provider_label === 'string' && { providerLabel: row.provider_label }),
    libraryId: row.library_id,
    filePath: row.file_path,
    thumbnailPath: row.thumbnail_path,
    publicUrl: row.public_url,
    thumbnailUrl: row.thumbnail_url,
    sourceExists: summary || options.skipFileChecks ? undefined : existsSync(row.file_path),
    thumbnailExists:
      summary || options.skipFileChecks
        ? undefined
        : row.thumbnail_path
          ? existsSync(row.thumbnail_path)
          : false,
    prompt: summary && prompt?.length > 240 ? `${prompt.slice(0, 240)}…` : prompt,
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
    ...(row.deleted_from_path ? { deletedFromPath: row.deleted_from_path } : {}),
    ...(row.deleted_workspace_name ? { deletedWorkspaceName: row.deleted_workspace_name } : {}),
    tags: parseJson<string[]>(row.tags, []),
    origin: row.origin,
    ...(typeof row.title === 'string' && row.title ? { title: row.title } : {}),
    ...(typeof row.style_name === 'string' && row.style_name.trim()
      ? { styleName: row.style_name.trim() }
      : {}),
    ...(typeof row.collection_names === 'string' && row.collection_names !== '[]'
      ? { collectionNames: parseJson<string[]>(row.collection_names, []) }
      : {}),
    ...(importedFrom ? { importedFrom } : {}),
    ...(row.model_sha256 ? { hasModel: true as const } : {}),
    generationConfig: options.includeGenerationConfig ? readGenerationConfig(row, options) : null,
    createdAt: row.created_at,
    detailLevel: summary ? 'summary' : 'detail',
    ...(typeof row.palette === 'string' && row.palette
      ? { palette: parseJson<CatalogPaletteColor[]>(row.palette, []) }
      : {}),
  };
}

function readImportSource(value: unknown): CatalogImportSource | null {
  if (typeof value !== 'string') return null;
  const source = parseJson<Record<string, unknown> | null>(value, null);
  return typeof source?.sourceId === 'string' && typeof source.relativePath === 'string'
    ? {
        sourceId: source.sourceId,
        label: typeof source.sourceLabel === 'string' ? source.sourceLabel : source.sourceId,
        file: source.relativePath,
      }
    : null;
}

/** An empty prompt in the stored config is the image's own prompt (migration 25 stores it once). */
function readGenerationConfig(row: any, options: { db?: Database; skipFileChecks?: boolean }) {
  const config = parseJson<Record<string, unknown> | null>(row.generation_config, null);
  // Local search data never travels in catalog responses, recipes or archive manifests.
  if (config?.wildcardIndex !== undefined) delete config.wildcardIndex;
  if (config?.prompt === '' && typeof row.prompt === 'string')
    config.prompt = portablePrompt(row.prompt);
  // Jobs keep local paths. The viewer needs a URL for the Library that owns each
  // input, which can differ from the Library holding the generated result.
  if (!options.skipFileChecks && Array.isArray(config?.attachments)) {
    for (const asset of config.attachments) {
      if (!isRecord(asset) || (asset.role !== 'input' && asset.role !== 'reference')) continue;
      const file = asset.localPath;
      if (asset.sourceUrl || asset.dataUrl || typeof file !== 'string' || !path.isAbsolute(file))
        continue;
      const library = getLibraryForFilePath(file, options.db);
      if (library) {
        asset.sourceUrl = toPublicAssetUrl(file, { libraryId: library.id, rootPath: library.path });
      }
    }
  }
  return config;
}

function storedGenerationConfig(config: Record<string, unknown> | null, prompt: string | null) {
  return JSON.stringify(prompt && config?.prompt === prompt ? { ...config, prompt: '' } : config);
}

// A new image can share a thumbnail. Repair can also change a row already
// counted by an in-progress purge, so a partial count must not outlive it.
let thumbnailRevision = 0;

export function invalidateThumbnailCounts() {
  thumbnailRevision++;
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
    /** The collection folder the job wrote the file to (ADR 0018). */
    collectionFolder?: string | null;
    generationConfig?: Record<string, unknown> | null;
    /** Defaults to the origin the job, tags and config imply (inferCatalogOrigin). */
    origin?: CatalogOrigin;
    /** SHA-256 of the file's bytes (Content Identity); hashed from the file when absent. */
    contentSha256?: string | null;
    dhash?: string | null;
    /** A checked GLB already in the Model Store, saved with the entry (ADR 0023). */
    model?: CatalogModelInput | null;
  },
  db?: Database,
  id: string = randomUUID(),
) {
  const database = getDb(db);
  const library = input.libraryId ? getLibrary(input.libraryId, database) : ensureDefaultLibrary();
  if (!library) throw new Error('No studio library registered.');
  const contentSha256 = input.contentSha256 || hashFileContentSync(input.filePath);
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
          file_size_bytes, job_id, workspace_id, batch_id, recipe_id, tags, generation_config, created_at, is_favorite,
          origin, content_sha256, dhash
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
        input.origin ?? inferCatalogOrigin(input),
        contentSha256,
        input.dhash ?? null,
      );
    if (input.thumbnailPath) invalidateThumbnailCounts();
    if (input.model) insertCatalogModel(database, id, input.model, createdAt);
    recordCatalogTagUse(workspaceId, input.tags ?? [], database);
    if (input.collectionName) {
      addImageToNamedCollection(database, {
        imageId: id,
        workspaceId,
        name: input.collectionName,
        timestamp: createdAt,
        folderName: input.collectionFolder,
      });
    }
    return getCatalogImage(id, database)!;
  })();
}

/**
 * Files a Create reference as an Input entry of a workspace. The file stays in the Input Store
 * (`.studio/inputs`, ADR 0022). One entry per workspace and image: an upload of the same file, or
 * of bytes the workspace already holds (Content Identity), returns that live entry or brings an
 * archived one back, with `duplicateOf`. Returns null for an unknown workspace.
 */
export async function registerReferenceInput(
  input: {
    libraryId?: string | null;
    filePath: string;
    name: string;
    mimeType: string;
    fileSizeBytes: number;
    width: number | null;
    height: number | null;
    workspaceId: string;
    /** SHA-256 of the stored file. */
    contentSha256?: string | null;
    /** SHA-256 and size of the bytes the user sent, before the store encoded them. */
    sourceSha256?: string | null;
    sourceByteLength?: number | null;
    restoreFile?: () => Promise<unknown>;
  },
  db?: Database,
): Promise<(CatalogImage & ContentDuplicateNote) | null> {
  const database = getDb(db);
  await prepareContentHashes(database, [input.fileSizeBytes, input.sourceByteLength ?? 0]);
  const dhash = await prepareImageDHash(input.filePath, database, input.contentSha256);
  // A purge rechecks the row in its own synchronous slice. Do not wait for the
  // rest of the batch to file or restore an input.
  if (!existsSync(input.filePath)) {
    await input.restoreFile?.();
    if (!existsSync(input.filePath)) throw new Error('Reference image could not be saved.');
  }
  return database.transaction(() => registerReferenceInputUnsafe(input, database, dhash))();
}

function registerReferenceInputUnsafe(
  input: Parameters<typeof registerReferenceInput>[0],
  database: Database,
  dhash: string | null,
): (CatalogImage & ContentDuplicateNote) | null {
  if (!database.query('SELECT 1 FROM workspaces WHERE id = ?').get(input.workspaceId)) return null;
  const existing = database
    .query(
      `SELECT id, is_deleted FROM catalog_images
       WHERE COALESCE(workspace_id, 'default') = ? AND file_path = ? AND origin = 'input'
       ORDER BY is_deleted ASC, created_at ASC LIMIT 1`,
    )
    .get(input.workspaceId, input.filePath) as { id: string; is_deleted: number } | null;
  const contentSha256 = input.contentSha256 || hashFileContentSync(input.filePath);
  const duplicate: ContentDuplicate | null = existing
    ? {
        kind: existing.is_deleted ? 'trash' : 'workspace',
        id: existing.id,
        workspaceId: input.workspaceId,
      }
    : findContentDuplicate(database, {
        sha256: [contentSha256, input.sourceSha256 ?? ''],
        workspaceId: input.workspaceId,
      });
  if (duplicate && duplicate.kind !== 'other_workspace') {
    const image =
      duplicate.kind === 'trash'
        ? restoreCatalogImage(duplicate.id, database)
        : getCatalogImage(duplicate.id, database);
    return image && { ...image, duplicateOf: duplicate.id, duplicateIn: duplicate.kind };
  }
  const image = registerCatalogImage(
    {
      libraryId: input.libraryId,
      filePath: input.filePath,
      prompt: input.name,
      mimeType: input.mimeType,
      fileSizeBytes: input.fileSizeBytes,
      width: input.width,
      height: input.height,
      workspaceId: input.workspaceId,
      origin: 'input',
      tags: [IMPORTED_REFERENCE_TAG],
      generationConfig: { source: 'create reference' },
      contentSha256,
      dhash,
    },
    database,
  );
  return duplicate
    ? {
        ...image,
        duplicateOf: duplicate.id,
        duplicateIn: duplicate.kind,
        duplicateWorkspaceId: duplicate.workspaceId,
      }
    : image;
}

export function getCatalogImage(id: string, db?: Database) {
  const row = getDb(db)
    .query(
      `SELECT *, ${CATALOG_PROVIDER} AS provider_id, ${CATALOG_IMPORT_SOURCE} AS import_source, ${CATALOG_MODEL_SHA256} AS model_sha256 FROM catalog_images WHERE id = ?`,
    )
    .get(id) as Record<string, unknown> | null;
  if (!row) return null;
  const image = mapCatalogImage(row, { includeGenerationConfig: true, db });
  const model = row.model_sha256 ? getCatalogModel(id, db) : null;
  if (!model) return image;
  const { catalogId: _catalogId, ...detail } = model;
  return { ...image, model: { ...detail, filePath: currentModelStorePath(model.sha256) } };
}

/** Compare only exact groups, one entry at a time. Private metadata never leaves this lookup. */
export function createDuplicateMetadataReader(db: SqliteDatabase) {
  const read =
    db.query(`SELECT *, ${CATALOG_PROVIDER} AS provider_id, ${CATALOG_COLLECTION_NAMES} AS collection_names,
    ${CATALOG_MODEL_SHA256} AS model_sha256 FROM catalog_images WHERE id = ?`);
  return (id: string) => {
    const row = read.get(id);
    if (!row) return null;
    const image = mapCatalogImage(row, { includeGenerationConfig: true, skipFileChecks: true });
    // When and in which batch a copy was made says nothing about a variant worth keeping.
    const { createdAt: _createdAt, batchId: _batchId, ...portable } = portableImageMetadata(image);
    const metadata = {
      ...portable,
      title: image.title,
      collectionNames: image.collectionNames?.sort(),
      model: (row as { model_sha256?: string | null }).model_sha256 ?? null,
    };
    return portableMetadataKey(metadata);
  };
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

function catalogTextPatterns(text: string) {
  const forms = new Set([text, text.normalize('NFC'), text.normalize('NFD')]);
  return [...forms].map((value) => {
    const nonAscii = value.replace(/[a-z]/gi, '');
    if (nonAscii.toLowerCase() === nonAscii.toUpperCase())
      return { op: 'LIKE', pattern: `%${value}%` };
    // Keep the existing LIKE wildcards. A literal GLOB metacharacter belongs in a class.
    const glob = Array.from(value, (char) => {
      if (char === '%') return '*';
      if (char === '_') return '?';
      if ('[*?'.includes(char)) return `[${char}]`;
      const upper = char.toUpperCase(),
        lower = char.toLowerCase();
      return upper !== lower && upper.length === 1 && lower.length === 1
        ? `[${lower}${upper}]`
        : char;
    }).join('');
    return { op: 'GLOB', pattern: `*${glob}*` };
  });
}

const SAFE_GENERATION_CONFIG =
  "CASE WHEN json_valid(generation_config) THEN generation_config ELSE '{}' END";
const CATALOG_PROVIDER = `COALESCE((SELECT provider_id FROM jobs WHERE jobs.id = catalog_images.job_id), json_extract(${SAFE_GENERATION_CONFIG}, '$.providerId'))`;
const CATALOG_PROVIDER_COLUMNS = CATALOG_MODEL_FIELDS.map(
  (key) => `json_extract(${SAFE_GENERATION_CONFIG}, '$.${key}') AS ${key}`,
).join(', ');
// Library cards title an image by its style; the summary list carries only that name.
const CATALOG_STYLE_NAME = `json_extract(${SAFE_GENERATION_CONFIG}, '$.recipeParams.presetName')`;
const IMPORT_SOURCE_PATH = '$.importedFromExternalOutputSource';
const CATALOG_IMPORT_SOURCE = `json_extract(${SAFE_GENERATION_CONFIG}, '${IMPORT_SOURCE_PATH}')`;
// Library rows list an image's manual collections; the image_id index keeps this a lookup per row.
const CATALOG_COLLECTION_NAMES = `(SELECT json_group_array(collection.name)
  FROM catalog_collection_images member
  CROSS JOIN catalog_collections collection ON collection.id = member.collection_id
  WHERE member.image_id = catalog_images.id AND collection.rule_json IS NULL)`;
const DEFAULT_RECIPE =
  "CASE WHEN recipe_id IS NULL OR recipe_id = '' OR recipe_id = 'styles' THEN 'default' ELSE recipe_id END";

// CROSS JOIN looks up the image's memberships by image_id; a plain JOIN walked every
// collection of the workspace for each image (808 in one workspace, 330 ms per count).
const NO_MANUAL_COLLECTION_SQL = `NOT EXISTS (
  SELECT 1 FROM catalog_collection_images
  CROSS JOIN catalog_collections ON catalog_collections.id = catalog_collection_images.collection_id
  WHERE catalog_collection_images.image_id = catalog_images.id
    AND catalog_collections.workspace_id = COALESCE(catalog_images.workspace_id, 'default')
    AND catalog_collections.rule_json IS NULL
)`;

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
    // Inputs stay out of Unorganized so uploaded references do not flood the counter.
    clauses.push(`origin <> 'input'
      AND ${catalogUntaggedClause()}
      AND ${NO_MANUAL_COLLECTION_SQL}`);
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
      // LIKE folds ASCII only. For accented words match both composed and combining forms.
      const patterns = catalogTextPatterns(search.text);
      // GLOB is several times slower than LIKE. Both forms share their plain letters: check those first.
      const plain = patterns.some(({ op }) => op === 'GLOB')
        ? (search.text.normalize('NFC').match(/[a-z0-9]+/gi) ?? []).sort(
            (a, b) => b.length - a.length,
          )[0]
        : undefined;
      const matches = ({ op, pattern }: { op: string; pattern: string }) => {
        params.push(pattern, pattern, pattern, pattern);
        // A matching name or tag avoids scanning the much longer prompt, especially for GLOB.
        return `(title ${op} ? OR tags ${op} ? OR prompt ${op} ? OR (origin = 'imported' AND
          json_extract(${SAFE_GENERATION_CONFIG}, '${IMPORT_SOURCE_PATH}.sourceLabel') || ' ' ||
          json_extract(${SAFE_GENERATION_CONFIG}, '${IMPORT_SOURCE_PATH}.relativePath') ${op} ?))`;
      };
      if (plain) clauses.push(matches({ op: 'LIKE', pattern: `%${plain}%` }));
      clauses.push(`(${patterns.map(matches).join(' OR ')})`);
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
  if (filters.color) {
    // An image without a read palette has no mask yet and matches no color.
    clauses.push('(COALESCE(color_mask, 0) & ?) <> 0');
    params.push(catalogColorBit(filters.color));
  }
}

/** Live images that nobody tagged, in no manual collection, per workspace that has any, in one query. */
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

/** What Suggest reads of one image: no file checks, and only the recipe part of the stored config. */
export type CatalogSuggestionImage = Pick<
  CatalogImage,
  'id' | 'prompt' | 'recipeId' | 'generationConfig' | 'thumbnailUrl'
>;

/**
 * The newest live outputs (or, for `references`, imported references) of a workspace that are in no
 * manual collection, tagged or not, with the count of all of them. A light read:
 * `queryCatalogDetails` checks two files on disk for each image. A reference has no thumbnail, so its
 * preview is the image itself.
 */
export function listSuggestionImages(
  workspaceId: string,
  limit: number,
  source: 'outputs' | 'references' = 'outputs',
  db?: Database,
): { images: CatalogSuggestionImage[]; total: number } {
  const database = getDb(db);
  const workspace = buildCatalogWorkspaceClause(workspaceId);
  const clauses = [
    'is_deleted = 0',
    source === 'references' ? "origin = 'input'" : "origin <> 'input'",
    NO_MANUAL_COLLECTION_SQL,
    ...(workspace ? [workspace.clause] : []),
  ];
  const where = `WHERE ${clauses.join(' AND ')}`;
  const params = workspace?.params ?? [];
  const total = countCatalogRows(database, where, params);
  const rows = database
    .query<
      {
        id: string;
        prompt: string | null;
        recipe_id: string | null;
        params: string | null;
        thumbnail_url: string | null;
        public_url: string | null;
      },
      any[]
    >(
      // An import without a prompt stores "Imported from <source>: <file>": no words to group by.
      `SELECT id, recipe_id, thumbnail_url, public_url,
        CASE WHEN origin = 'imported' AND prompt LIKE 'Imported from %: %' THEN NULL ELSE prompt END AS prompt,
        json_extract(${SAFE_GENERATION_CONFIG}, '$.recipeParams') AS params
      FROM catalog_images WHERE rowid IN (
        SELECT rowid FROM catalog_images ${where} ORDER BY ${CATALOG_ORDER_BY.desc} LIMIT ?
      ) ORDER BY ${CATALOG_ORDER_BY.desc}`,
    )
    .all(...params, limit);
  return {
    total,
    images: rows.map((row) => ({
      id: row.id,
      prompt: row.prompt,
      recipeId: row.recipe_id,
      thumbnailUrl: row.thumbnail_url ?? (source === 'references' ? row.public_url : null),
      generationConfig: row.params ? { recipeParams: parseJson(row.params, null) } : null,
    })),
  };
}

/** How many references of a workspace Suggest can group: live, in no manual collection. */
export function countSuggestionReferences(workspaceId: string, db?: Database): number {
  return listSuggestionImages(workspaceId, 1, 'references', db).total;
}

export function listCatalogFacets(workspaceId: string | null, db?: Database): CatalogFacets {
  const database = getDb(db);
  const where =
    workspaceId === null
      ? 'is_deleted = 0'
      : "is_deleted = 0 AND COALESCE(workspace_id, 'default') = ?";
  const params = workspaceId === null ? [] : [workspaceId];
  const providers = database
    .query(
      `WITH live AS MATERIALIZED (
        SELECT job_id, json_extract(${SAFE_GENERATION_CONFIG}, '$.providerId') AS fallback
        FROM catalog_images INDEXED BY idx_catalog_facets WHERE ${where}
      )
      SELECT COALESCE(jobs.provider_id, live.fallback) AS id, COUNT(*) AS count
      FROM live LEFT JOIN jobs INDEXED BY idx_jobs_provider ON jobs.id = live.job_id
      GROUP BY 1 HAVING COALESCE(jobs.provider_id, live.fallback, '') != '' ORDER BY 1 COLLATE NOCASE`,
    )
    .all(...params) as CatalogFacets['providers'];
  const recipes = database
    .query(
      `SELECT ${DEFAULT_RECIPE} AS id, COUNT(*) AS count FROM catalog_images WHERE ${where} GROUP BY 1 ORDER BY id COLLATE NOCASE`,
    )
    .all(...params) as CatalogFacets['recipes'];
  const styles = database
    .query(`WITH live AS (
      SELECT id AS image_id, json_extract(${SAFE_GENERATION_CONFIG}, '$.recipeParams.presetId') AS presetId,
        ${CATALOG_STYLE_NAME} AS name, ${SAFE_GENERATION_CONFIG} -> '$.recipeParams.selectedStyles' AS selected
      FROM catalog_images INDEXED BY idx_catalog_facets WHERE ${where}
    ), styles AS (
    SELECT image_id, presetId, name FROM live
    UNION ALL
    SELECT live.image_id, json_extract(CASE WHEN style.type = 'object' THEN style.value ELSE '{}' END, '$.presetId'), json_extract(CASE WHEN style.type = 'object' THEN style.value ELSE '{}' END, '$.presetName') FROM live, json_each(live.selected) AS style
  ) SELECT presetId, COALESCE(MAX(NULLIF(name, '')), presetId) AS name, COUNT(DISTINCT image_id) AS count FROM styles WHERE presetId IS NOT NULL AND presetId != '' GROUP BY presetId ORDER BY name COLLATE NOCASE`)
    .all(...params) as CatalogFacets['styles'];
  return { providers, recipes, styles };
}

export function listCatalogTrashFacets(db?: Database): CatalogTrashSummaryFacet {
  const database = getDb(db);
  const rows = database
    .query(
      `SELECT
        COALESCE(catalog_images.workspace_id, 'default') AS workspace_id,
        COALESCE(MAX(workspaces.name), MAX(NULLIF(catalog_images.deleted_workspace_name, ''))) AS name,
        COUNT(*) AS count,
        COALESCE(SUM(catalog_images.file_size_bytes), 0) AS total_file_size_bytes
      FROM catalog_images
      LEFT JOIN workspaces ON workspaces.id = COALESCE(catalog_images.workspace_id, 'default')
      WHERE catalog_images.is_deleted = 1
      GROUP BY COALESCE(catalog_images.workspace_id, 'default')
      ORDER BY count DESC, workspace_id ASC`,
    )
    .all() as Array<{
    workspace_id: string;
    name: string | null;
    count: number;
    total_file_size_bytes: number;
  }>;
  let totalCount = 0;
  let totalFileSizeBytes = 0;
  const workspaces = rows.map((row) => {
    totalCount += row.count;
    totalFileSizeBytes += row.total_file_size_bytes;
    return {
      workspaceId: row.workspace_id,
      name: row.name ?? null,
      count: row.count,
      totalFileSizeBytes: row.total_file_size_bytes,
    };
  });
  return { totalCount, totalFileSizeBytes, workspaces };
}

export interface CatalogCursor {
  createdAt: string;
  id: string;
}

export function parseCatalogCursor(cursor: string): CatalogCursor | null {
  try {
    const parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as Record<
      string,
      unknown
    > | null;
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      typeof parsed.createdAt !== 'string' ||
      !parsed.createdAt ||
      typeof parsed.id !== 'string' ||
      !parsed.id
    ) {
      return null;
    }
    return { createdAt: parsed.createdAt, id: parsed.id };
  } catch {
    return null;
  }
}

function encodeCatalogCursor(image: Pick<CatalogImage, 'createdAt' | 'id'>): string {
  return Buffer.from(JSON.stringify({ createdAt: image.createdAt, id: image.id }), 'utf8').toString(
    'base64url',
  );
}

const CATALOG_ORDER_BY: Record<CatalogSortOption, string> = {
  desc: 'created_at DESC, id DESC',
  asc: 'created_at ASC, id ASC',
  deleted_desc: 'COALESCE(deleted_at, created_at) DESC, id DESC',
  prompt: "COALESCE(NULLIF(prompt, ''), id) COLLATE NOCASE ASC, id ASC",
  prompt_desc: "COALESCE(NULLIF(prompt, ''), id) COLLATE NOCASE DESC, id DESC",
  ratio: "COALESCE(aspect_ratio, '1:1') ASC, id ASC",
  // The hue wheel, then white, gray and black; images not read yet go last.
  color: 'color_sort IS NULL, color_sort ASC, created_at DESC, id DESC',
  id: 'id ASC',
};

/** The WHERE of a catalog query, or null when it can match nothing (a missing collection). */
function buildCatalogQueryWhere(filters: QueryCatalogFilters, database: Database) {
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
  if (filters.scope !== 'all') {
    const workspaceClause = buildCatalogWorkspaceClause(filters.workspaceId);
    if (workspaceClause) {
      clauses.push(workspaceClause.clause);
      params.push(...workspaceClause.params);
    }
  }
  if (filters.origin && filters.origin !== 'all') {
    if (filters.origin === 'outputs') {
      clauses.push("origin IN ('generated', 'imported')");
    } else {
      clauses.push('origin = ?');
      params.push(filters.origin);
    }
  }
  if (filters.sourceId) {
    clauses.push(`origin = 'imported'
      AND json_extract(${SAFE_GENERATION_CONFIG}, '${IMPORT_SOURCE_PATH}.sourceId') = ?`);
    params.push(filters.sourceId);
  }
  if (filters.jobId) {
    clauses.push('job_id = ?');
    params.push(filters.jobId);
  }
  if (filters.hasModel !== undefined)
    clauses.push(`${CATALOG_MODEL_SHA256} IS ${filters.hasModel ? 'NOT ' : ''}NULL`);
  if (filters.batchId) {
    clauses.push('batch_id = ?');
    params.push(filters.batchId);
  }
  if (filters.wildcard != null) {
    const { clause, params: values } = catalogWildcardClause(filters.wildcard);
    clauses.push(clause);
    params.push(...values);
  }
  if (filters.collectionId) {
    const collection = database
      .query('SELECT workspace_id, rule_json FROM catalog_collections WHERE id = ?')
      .get(filters.collectionId) as { workspace_id: string; rule_json: string | null } | null;
    if (!collection) return null;
    if (collection.rule_json !== null) {
      let rule: CatalogSmartRule;
      try {
        rule = parseCatalogSmartRule(JSON.parse(collection.rule_json));
      } catch {
        return null;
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
  if (filters.rule) pushFilterClauses(filters.rule, clauses, params);
  pushFilterClauses(filters, clauses, params);
  if (filters.scope === 'all') {
    clauses.push('is_deleted = 0');
  } else if (filters.scope === 'trash') {
    clauses.push('is_deleted = 1');
  } else {
    clauses.push('is_deleted = ?');
    params.push(filters.isDeleted ? 1 : 0);
  }
  // Without statistics SQLite prefers the deletion or workspace index even for a single job.
  let hint = '';
  if (!filters.id && filters.jobId) hint = 'INDEXED BY idx_catalog_job ';
  else if (!filters.id && filters.batchId) hint = 'INDEXED BY idx_catalog_batch ';
  return { where: `${hint}WHERE ${clauses.join(' AND ')}`, params };
}

function countCatalogRows(database: Database, where: string, params: any[]): number {
  return (
    (database.query(`SELECT COUNT(*) as count FROM catalog_images ${where}`).get(...params) as any)
      ?.count ?? 0
  );
}

/** Rank the whole filtered set, even when it exceeds the select-all cap. Inference can
 * outlive a move, archive or collection edit, so check membership again before projecting. */
export async function queryRankedCatalog(
  filters: QueryCatalogFilters & { workspaceId: string },
  query: RankedQuery,
  engine: Pick<LibraryRanker, 'rank'>,
  db?: Database,
): Promise<CatalogPage> {
  const database = getDb(db);
  const visible: QueryCatalogFilters = {
    ...filters,
    scope: 'workspace',
    isDeleted: false,
    origin:
      filters.origin === 'generated' || filters.origin === 'imported' ? filters.origin : 'outputs',
  };
  const candidates = buildCatalogQueryWhere(visible, database);
  const ids = candidates
    ? database
        .query<{ id: string }, any[]>(`SELECT id FROM catalog_images ${candidates.where}`)
        .all(...candidates.params)
        .map((row) => row.id)
    : [];
  const example = 'imageId' in query ? query.imageId : null;
  if (example && !ids.includes(example)) throw new Error('Unavailable example');
  const ranked = await engine.rank(filters.workspaceId, query, ids, RANKED_RESULT_LIMIT);
  const current = buildCatalogQueryWhere(visible, database);
  if (
    !current ||
    (example &&
      !database
        .query(`SELECT 1 FROM catalog_images ${current.where} AND id = ?`)
        .get(...current.params, example))
  ) {
    throw new Error('Catalog changed');
  }
  const allowed = new Set(ids);
  const rankedIds = [...new Set(ranked.filter((id) => id !== example && allowed.has(id)))].slice(
    0,
    RANKED_RESULT_LIMIT,
  );
  const rows = database
    .query<{ id: string }, any[]>(
      `SELECT ${catalogColumns(false)} FROM catalog_images ${current.where}
       AND id IN (SELECT value FROM json_each(?))`,
    )
    .all(...current.params, JSON.stringify(rankedIds));
  const byId = new Map(rows.map((row) => [row.id, row]));
  const matches = rankedIds.filter((id) => byId.has(id));
  const offset = filters.offset ?? 0;
  const images = matches
    .slice(offset, offset + (filters.limit ?? 50))
    .map((id) => mapCatalogImage(byId.get(id), { summary: true }));
  return { images, total: matches.length, hasMore: offset + images.length < matches.length };
}

function catalogColumns(includeGenerationConfig = false) {
  const columns = includeGenerationConfig
    ? '*'
    : `${CATALOG_IMAGE_SUMMARY_COLUMNS}, ${CATALOG_PROVIDER_COLUMNS}, json_extract(${SAFE_GENERATION_CONFIG}, '$.customProvider.label') AS provider_label`;
  return `${columns}, ${CATALOG_PROVIDER} AS provider_id, ${CATALOG_STYLE_NAME} AS style_name, ${CATALOG_COLLECTION_NAMES} AS collection_names, ${CATALOG_IMPORT_SOURCE} AS import_source, ${CATALOG_MODEL_SHA256} AS model_sha256`;
}

function queryCatalogInternal(
  filters: QueryCatalogFilters = {},
  options: { includeGenerationConfig?: boolean; summary?: boolean } = {},
  db?: Database,
): CatalogPage {
  const database = getDb(db);
  const query = buildCatalogQueryWhere(filters, database);
  if (!query) return { images: [], total: 0, hasMore: false };
  const { where, params } = query;
  const sort = filters.sort ?? 'desc';
  const limit = Math.min(Math.max(Number(filters.limit ?? 50), 1), 200);
  const offset = Math.max(Number(filters.offset ?? 0), 0);
  const total = countCatalogRows(database, where, params);
  if (!filters.cursor && offset >= total) return { images: [], total, hasMore: false };
  const selectColumns = catalogColumns(options.includeGenerationConfig);
  let images: CatalogImage[];
  let hasMore: boolean;
  if (filters.cursor) {
    if (sort !== 'desc' && sort !== 'asc') {
      throw new Error('Invalid catalog cursor');
    }
    const cursor = parseCatalogCursor(filters.cursor);
    if (!cursor) {
      throw new Error('Invalid catalog cursor');
    }
    const op = sort === 'asc' ? '>' : '<';
    const pageWhere = `${where} AND (created_at, id) ${op} (?, ?)`;
    const rows = database
      .query(
        `SELECT ${selectColumns} FROM catalog_images ${pageWhere} ORDER BY ${CATALOG_ORDER_BY[sort]} LIMIT ?`,
      )
      .all(...params, cursor.createdAt, cursor.id, limit + 1);
    hasMore = rows.length > limit;
    images = (hasMore ? rows.slice(0, limit) : rows).map((row) => mapCatalogImage(row, options));
  } else {
    // Sort narrow keys first. Only the returned page needs JSON, jobs and collection names.
    const order = CATALOG_ORDER_BY[sort];
    const sql =
      (sort === 'asc' || sort === 'desc') && !filters.unorganized
        ? `SELECT ${selectColumns} FROM catalog_images ${where} ORDER BY ${order} LIMIT ? OFFSET ?`
        : `SELECT ${selectColumns} FROM catalog_images WHERE rowid IN (
          SELECT rowid FROM catalog_images ${where} ORDER BY ${order} LIMIT ? OFFSET ?
        ) ORDER BY ${order}`;
    images = database
      .query(sql)
      .all(...params, limit, offset)
      .map((row) => mapCatalogImage(row, options));
    hasMore = offset + images.length < total;
  }
  const nextCursor =
    (sort === 'desc' || sort === 'asc') && hasMore && images.length > 0
      ? encodeCatalogCursor(images.at(-1)!)
      : null;
  return { images, total, hasMore, ...(nextCursor ? { nextCursor } : {}) };
}

/**
 * Ids of every entry a Library query matches, in its order, up to MAX_CATALOG_SELECT_IDS. Offset and
 * limit do not apply: select all covers the whole result.
 */
/** True when a Library query filters or sorts by color, also through a smart collection's rule. */
export function catalogQueryUsesColor(
  filters: Pick<QueryCatalogFilters, 'color' | 'rule' | 'sort' | 'collectionId'>,
  db?: Database,
) {
  if (filters.color || filters.rule?.color || filters.sort === 'color') return true;
  if (!filters.collectionId) return false;
  const row = getDb(db)
    .query('SELECT rule_json FROM catalog_collections WHERE id = ?')
    .get(filters.collectionId) as { rule_json: string | null } | null;
  return Boolean(row?.rule_json && parseJson<{ color?: unknown }>(row.rule_json, {}).color);
}

export function queryCatalogIds(filters: QueryCatalogFilters = {}, db?: Database): CatalogIdsPage {
  const database = getDb(db);
  const query = buildCatalogQueryWhere(filters, database);
  if (!query) return { ids: [], total: 0, truncated: false };
  const { where, params } = query;
  const total = countCatalogRows(database, where, params);
  const ids = database
    .query(
      `SELECT id FROM catalog_images ${where} ORDER BY ${CATALOG_ORDER_BY[filters.sort ?? 'desc']} LIMIT ?`,
    )
    .all(...params, MAX_CATALOG_SELECT_IDS)
    .map((row: any) => String(row.id));
  return { ids, total, truncated: ids.length < total };
}

export function countCatalogMatches(filters: QueryCatalogFilters, db?: Database) {
  const database = getDb(db);
  const query = buildCatalogQueryWhere(filters, database);
  return query ? countCatalogRows(database, query.where, query.params) : 0;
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

export type FolderImage = Pick<
  CatalogImage,
  'id' | 'workspaceId' | 'libraryId' | 'filePath' | 'isDeleted'
>;

/** Folder moves need paths, not a full recipe, job and two file probes per image. */
export function listLiveFolderImages(workspaceId?: string, db?: Database): FolderImage[] {
  const workspace = buildCatalogWorkspaceClause(workspaceId);
  return getDb(db)
    .query<Omit<FolderImage, 'isDeleted'>, string[]>(
      `SELECT id, workspace_id AS workspaceId, library_id AS libraryId, file_path AS filePath
       FROM catalog_images WHERE is_deleted = 0 ${workspace ? 'AND ' + workspace.clause : ''}
       ORDER BY created_at DESC, id DESC`,
    )
    .all(...(workspace?.params ?? []))
    .map((image) => ({ ...image, isDeleted: false }));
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
  const hint = filters.batchId ? 'INDEXED BY idx_catalog_batch' : '';
  return getDb(db)
    .query(`SELECT id FROM catalog_images ${hint} ${where} ORDER BY created_at DESC`)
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
  move?: { operationId: string; originalPath: string },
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
    throw withServerText(new Error('Unknown workspace.'), serverText('library.workspace'));
  }
  const { tags } = image;
  const write = () => {
    const saveMove = moving && move ? captureWorkspaceMove(database, image, to, move) : null;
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
          AND EXISTS (SELECT 1 FROM catalog_collections c
            WHERE c.id = catalog_collection_images.collection_id AND c.workspace_id <> ?)`)
        .run(id, to);
      recordCatalogTagUse(to, tags, database);
      saveMove?.();
    }
  };
  // The move and its undo record commit together.
  if (moving) database.transaction(write)();
  else write();
  return getCatalogImage(id, database);
}

function repointJobAsset(
  database: Database,
  jobId: string | null,
  from: string,
  targetPath: string,
  publicUrl: string,
) {
  if (!jobId) return;
  // Keyed lookups: assets and jobs have no file path index. A multi-output job has one asset row
  // per output.
  database
    .query('UPDATE assets SET file_path = ?, public_url = ? WHERE job_id = ? AND file_path = ?')
    .run(targetPath, publicUrl, jobId, from);
  database
    .query('UPDATE jobs SET finalization_file_path = ? WHERE id = ? AND finalization_file_path = ?')
    .run(targetPath, jobId, from);
}

/**
 * Moves a live image's file inside its own registered root and repoints the catalog entry, the
 * job asset and the job finalization path. The File Move Log records the move before the file
 * moves; the rows and its `done` mark commit as one unit, and startup puts back a move that
 * never committed.
 */
export function moveCatalogImageFile(
  id: string,
  targetPath: string,
  options: { db?: Database; operationId?: string | null; onRepoint?: () => void } = {},
) {
  const database = getDb(options.db);
  const image = getCatalogImage(id, database);
  if (!image || image.isDeleted) return null;
  const library = getLibrary(image.libraryId, database);
  if (!library)
    throw withServerText(
      new Error('The image root is no longer registered.'),
      serverText('library.root'),
    );
  const relative = path.relative(library.path, targetPath);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative))
    throw withServerText(
      new Error('The target must stay inside the image root.'),
      serverText('library.target'),
    );
  if (path.resolve(targetPath) === path.resolve(image.filePath)) return image;
  if (existsSync(targetPath))
    throw withServerText(
      new Error('A file already exists at the target path.'),
      serverText('library.exists'),
    );
  mkdirSync(path.dirname(targetPath), { recursive: true });
  const moveId = beginFileMove(
    { imageId: id, fromPath: image.filePath, toPath: targetPath, operationId: options.operationId },
    database,
  );
  try {
    moveFileOnDisk(image.filePath, targetPath);
  } catch (error) {
    finishFileMove(moveId, 'failed', database);
    throw error;
  }
  const publicUrl = toPublicAssetUrl(targetPath, { libraryId: library.id, rootPath: library.path });
  const repoint = database.transaction(() => {
    finishFileMove(moveId, 'done', database);
    database
      .query('UPDATE catalog_images SET file_path = ?, public_url = ? WHERE id = ?')
      .run(targetPath, publicUrl, id);
    // Style cards store the Library URL, including the file name. Keep unrelated assets intact.
    const cards = database
      .query<{ id: string; assets_json: string }, [string]>(
        'SELECT id,assets_json FROM user_style_presets WHERE instr(assets_json,?) > 0',
      )
      .all(image.publicUrl);
    for (const card of cards) {
      const assets = parseJson<Record<string, unknown> | null>(card.assets_json, null);
      if (!assets) continue;
      for (const key of ['previewImage', 'referenceImage', 'defaultImage'])
        if (assets[key] === image.publicUrl) assets[key] = publicUrl;
      database
        .query('UPDATE user_style_presets SET assets_json = ? WHERE id = ?')
        .run(JSON.stringify(assets), card.id);
    }
    options.onRepoint?.();
    // A job that used this file as a source keeps finding it on retry and in its details. Only a
    // job created after the image can name it.
    database
      .query(`UPDATE jobs SET source_spec_json = replace(source_spec_json, ?, ?)
        WHERE created_at >= ? AND instr(source_spec_json, ?) > 0`)
      .run(
        JSON.stringify(image.filePath),
        JSON.stringify(targetPath),
        image.createdAt,
        JSON.stringify(image.filePath),
      );
    repointJobAsset(database, image.jobId, image.filePath, targetPath, publicUrl);
  });
  try {
    repoint();
  } catch (error) {
    // The rows still name the old path, so the file goes back there.
    moveFileOnDisk(targetPath, image.filePath);
    finishFileMove(moveId, 'rolled_back', database);
    throw error;
  }
  return getCatalogImage(id, database);
}

/** The file's bytes changed (embedded metadata): its size updates and its Content Identity is rehashed. */
export function updateCatalogImageFileSize(id: string, fileSizeBytes: number) {
  const database = getDb();
  const row = database.query('SELECT file_path FROM catalog_images WHERE id = ?').get(id) as {
    file_path: string;
  } | null;
  database
    .query('UPDATE catalog_images SET file_size_bytes = ?, content_sha256 = ? WHERE id = ?')
    .run(fileSizeBytes, row ? hashFileContentSync(row.file_path) : null, id);
  return getCatalogImage(id);
}

/**
 * Inputs live once in the Input Store (or the legacy Create reference store), and jobs read them
 * there on retry and replay. Their Input entries are archived, restored and purged without moving
 * or deleting that file.
 */
function isSharedReferenceFile(image: CatalogImage, db?: Database) {
  if (image.origin !== 'input') return false;
  const library = getLibrary(image.libraryId, getDb(db)) ?? ensureDefaultLibrary();
  return isSharedInputPath(library.path, image.filePath);
}

export function softDeleteCatalogImage(id: string, db?: Database) {
  const database = getDb(db);
  const image = getCatalogImage(id, database);
  if (!image || image.isDeleted) return image;
  const workspaceRow = database
    .query('SELECT name FROM workspaces WHERE id = ?')
    .get(image.workspaceId ?? 'default') as { name: string } | null;
  const deletedWorkspaceName = workspaceRow?.name ?? null;
  if (isSharedReferenceFile(image, database)) {
    database
      .query(
        'UPDATE catalog_images SET is_deleted = 1, deleted_at = ?, deleted_workspace_name = ? WHERE id = ?',
      )
      .run(now(), deletedWorkspaceName, id);
    return getCatalogImage(id, database);
  }
  const library = getLibrary(image.libraryId, database) ?? ensureDefaultLibrary();
  const trashLibrary = library.kind === 'output' ? ensureDefaultLibrary() : library;
  const trashDir = resolveLibraryPathFromRoot(trashLibrary.path, '.trash', 'assets');
  mkdirSync(trashDir, { recursive: true });
  const relativeFromLibrary = path.relative(library.path, image.filePath);
  const deletedFromPath =
    relativeFromLibrary &&
    !relativeFromLibrary.startsWith('..') &&
    !path.isAbsolute(relativeFromLibrary)
      ? relativeFromLibrary
      : null;
  const trashedPath = path.join(trashDir, `${id}-${path.basename(image.filePath)}`);
  const hasFile = existsSync(image.filePath);
  let moveId: number | null = null;
  if (hasFile) {
    moveId = beginFileMove(
      { imageId: id, fromPath: image.filePath, toPath: trashedPath },
      database,
    );
    try {
      moveFileOnDisk(image.filePath, trashedPath);
    } catch (error) {
      try {
        finishFileMove(moveId, 'failed', database);
      } catch {
        // Preserve the original file-move error.
      }
      throw error;
    }
  }
  const commitDelete = database.transaction(() => {
    if (moveId !== null) finishFileMove(moveId, 'done', database);
    database
      .query(
        'UPDATE catalog_images SET is_deleted = 1, deleted_at = ?, deleted_from_path = ?, deleted_workspace_name = ?, file_path = ?, public_url = ? WHERE id = ?',
      )
      .run(
        now(),
        deletedFromPath,
        deletedWorkspaceName,
        trashedPath,
        toPublicAssetUrl(trashedPath, { libraryId: trashLibrary.id, rootPath: trashLibrary.path }),
        id,
      );
  });
  try {
    commitDelete();
  } catch (error) {
    if (moveId !== null) {
      try {
        moveFileOnDisk(trashedPath, image.filePath);
        finishFileMove(moveId, 'rolled_back', database);
      } catch {
        // Leave the move log row pending so startup recovery can put the file back.
      }
    }
    throw error;
  }
  return getCatalogImage(id, database);
}

/**
 * Deleting a workspace leaves its trashed images behind. Restoring one of them files it in the
 * default workspace, so it never comes back as a live entry of a workspace that no longer exists.
 */
function resolveRestoreWorkspaceId(image: CatalogImage, database: Database) {
  const workspaceId = image.workspaceId ?? 'default';
  return database.query('SELECT 1 FROM workspaces WHERE id = ?').get(workspaceId)
    ? workspaceId
    : 'default';
}

export async function prepareCatalogRestore(filters: CatalogCommandFilter, db?: Database) {
  const database = getDb(db);
  const ids = listCatalogImageIds({ ...filters, isDeleted: true }, database);
  await prepareRestoreHashes(database, ids);
}

/**
 * The live entry of the workspace an archived image would return to that already holds its bytes
 * (Content Identity), or null. Outputs compare with outputs; Input entries with every entry.
 */
export function findRestoreDuplicate(id: string, db?: Database) {
  const database = getDb(db);
  const image = getCatalogImage(id, database);
  if (!image?.isDeleted) return null;
  const sha256 = readContentSha256(database, id);
  if (!sha256) return null;
  const duplicate = findContentDuplicate(database, {
    sha256,
    workspaceId: resolveRestoreWorkspaceId(image, database),
    outputsOnly: image.origin !== 'input',
    excludeId: id,
    // A copy with another model, or none, does not hold this entry back (ADR 0023).
    modelSha256: getCatalogModel(id, database)?.sha256 ?? null,
  });
  return duplicate?.kind === 'workspace' ? duplicate.id : null;
}

export function restoreCatalogImage(id: string, db?: Database) {
  const database = getDb(db);
  const image = getCatalogImage(id, database);
  if (!image || !image.isDeleted) return image;
  if (!existsSync(image.filePath))
    throw withServerText(
      new Error('The source image is no longer available.'),
      serverText('library.source'),
    );
  const library = getLibrary(image.libraryId, database) ?? ensureDefaultLibrary();
  const workspaceId = resolveRestoreWorkspaceId(image, database);
  if (isSharedReferenceFile(image, database)) {
    database
      .query(
        'UPDATE catalog_images SET is_deleted = 0, deleted_at = NULL, deleted_workspace_name = NULL, workspace_id = ? WHERE id = ?',
      )
      .run(workspaceId, id);
    recordCatalogTagUse(workspaceId, image.tags, database);
    return getCatalogImage(id, database);
  }
  let targetDir =
    library.kind === 'output' ? library.path : resolveLibraryPathFromRoot(library.path, 'assets');
  let desired = path.parse(
    path.join(targetDir, path.basename(image.filePath).replace(`${id}-`, '')),
  );
  if (image.deletedFromPath) {
    const candidate = path.resolve(library.path, image.deletedFromPath);
    const relative = path.relative(library.path, candidate);
    if (relative && !relative.startsWith('..') && !path.isAbsolute(relative)) {
      targetDir = path.dirname(candidate);
      desired = path.parse(candidate);
    }
  }
  mkdirSync(targetDir, { recursive: true });
  let restoredPath = path.join(desired.dir, `${desired.name}${desired.ext}`);
  for (let index = 2; existsSync(restoredPath); index += 1)
    restoredPath = path.join(desired.dir, `${desired.name}-${index}${desired.ext}`);
  const moveId = beginFileMove(
    { imageId: id, fromPath: image.filePath, toPath: restoredPath },
    database,
  );
  try {
    moveFileOnDisk(image.filePath, restoredPath);
  } catch (error) {
    try {
      finishFileMove(moveId, 'failed', database);
    } catch {
      // Preserve the original file-move error.
    }
    throw error;
  }
  const restoredUrl = toPublicAssetUrl(restoredPath, {
    libraryId: library.id,
    rootPath: library.path,
  });
  const commitRestore = database.transaction(() => {
    finishFileMove(moveId, 'done', database);
    database
      .query(
        'UPDATE catalog_images SET is_deleted = 0, deleted_at = NULL, deleted_from_path = NULL, deleted_workspace_name = NULL, workspace_id = ?, file_path = ?, public_url = ? WHERE id = ?',
      )
      .run(workspaceId, restoredPath, restoredUrl, id);
    if (image.deletedFromPath && desired.base !== path.basename(restoredPath))
      repointJobAsset(database, image.jobId, path.format(desired), restoredPath, restoredUrl);
    // A workspace delete removes its tag rows, so a restored image brings its tags back.
    recordCatalogTagUse(workspaceId, image.tags, database);
  });
  try {
    commitRestore();
  } catch (error) {
    try {
      moveFileOnDisk(restoredPath, image.filePath);
      finishFileMove(moveId, 'rolled_back', database);
    } catch {
      // Leave the move log row pending so startup recovery can put the file back.
    }
    throw error;
  }
  return getCatalogImage(id, database);
}

export async function purgeCatalogImage(
  id: string,
  db?: Database,
  batch: { thumbnailUses?: Map<string, number>; revision?: string } = {},
): Promise<CatalogImage | null> {
  const database = getDb(db);
  // The maintenance CLI uses a separate SQLite connection. data_version
  // observes its commits, while the counter observes our own writes.
  const version = database.query<{ data_version: number }, []>('PRAGMA data_version');
  const revisionNow = () => thumbnailRevision + '/' + version.get()!.data_version;
  while (!batch.thumbnailUses || batch.revision !== revisionNow()) {
    const revision = revisionNow();
    const uses = new Map<string, number>();
    const page = database.query<{ cursor: number; thumbnail_path: string | null }, [number]>(
      'SELECT rowid AS cursor, thumbnail_path FROM catalog_images WHERE rowid > ? ORDER BY rowid LIMIT 96',
    );
    let cursor = 0;
    let start = performance.now();
    for (;;) {
      const rows = page.all(cursor);
      for (const row of rows) {
        if (row.thumbnail_path)
          uses.set(row.thumbnail_path, (uses.get(row.thumbnail_path) ?? 0) + 1);
        cursor = row.cursor;
      }
      if (rows.length < 96) break;
      if (performance.now() - start >= 24) {
        await new Promise<void>((resolve) => setTimeout(resolve, 1));
        start = performance.now();
      }
    }
    batch.thumbnailUses = uses;
    batch.revision = revision;
  }
  const image = getCatalogImage(id, database);
  // A reference can restore this entry while the thumbnail count yields.
  // No awaits between this read and the last deletion.
  if (!image?.isDeleted) return null;
  const sharedFiles = isSharedReferenceFile(image, database) ? [] : [image.filePath];

  const { thumbnailUses } = batch;
  let purgeId: number | undefined;
  for (const filePath of new Set([image.thumbnailPath, ...sharedFiles])) {
    if (
      !filePath ||
      (thumbnailUses.get(filePath) ?? 0) > (filePath === image.thumbnailPath ? 1 : 0)
    )
      continue;
    if (
      database
        .query('SELECT 1 FROM catalog_images WHERE file_path = ? AND id != ? LIMIT 1')
        .get(filePath, id)
    )
      continue;
    if (filePath === image.thumbnailPath && filePath !== image.filePath) {
      // Pair the last count check and unlink with repair's check and update.
      const current = database
        .transaction(() => {
          if (batch.revision !== revisionNow()) return false;
          removeThumbnailSizes(filePath);
          rmSync(filePath, { force: true });
          return true;
        })
        .immediate();
      if (!current) return purgeCatalogImage(id, database, batch);
      continue;
    }
    if (!existsSync(filePath)) continue;
    if (filePath === image.filePath) purgeId = beginFilePurge(id, filePath, database);
    rmSync(filePath, { force: true });
  }

  const model = getCatalogModel(id, database);
  // The attachment row goes with the entry through ON DELETE CASCADE.
  database.transaction(() => {
    deletePurgedEntry(database, id, image.filePath);
    if (purgeId !== undefined) finishFileMove(purgeId, 'done', database);
  })();
  if (image.thumbnailPath)
    thumbnailUses.set(image.thumbnailPath, (thumbnailUses.get(image.thumbnailPath) ?? 1) - 1);
  // The Model Store file goes only when no other entry names it (ADR 0023).
  if (model && !isModelFileUsed(model.sha256, database))
    rmSync(currentModelStorePath(model.sha256), { force: true });
  return image;
}
