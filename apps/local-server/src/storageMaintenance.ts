import type { Database } from 'bun:sqlite';
import { catalogBatch } from './catalogBatch';
import { serverText } from '../../../packages/shared/src/serverMessages';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, statSync } from 'node:fs';
import { copyFile, rename, rm } from 'node:fs/promises';
import path from 'node:path';

import type {
  CatalogDuplicateImage,
  CatalogDuplicateScanResult,
  CatalogDuplicateScanRequest,
  StorageMaintenanceAuditReport,
  StorageMaintenanceBackup,
  StorageMaintenanceCompactResult,
  StorageMaintenanceMode,
  StorageMaintenanceThumbnailBackfillResult,
} from '../../../packages/shared/src';
import { storageVolume } from './studioStorage';
import { getSettings } from './config';
import { ensureThumbnailVariant } from './libraryAssetVariants';
import { catalogUntaggedClause } from './catalogUntaggedClause';
import { backfillContentHashes } from './contentIdentity';
import { resolveLibraryPathFromRoot } from './library';
import { computeImageDHash } from './catalogDHash';
import { createDuplicateMetadataReader, invalidateThumbnailCounts } from './catalog';
import {
  PAYLOAD_FIELDS,
  formatBytes,
  openStorageMaintenanceDatabase,
  readStorageAuditReport,
  type SqliteDatabase,
  type StorageAuditPaths,
} from './storageAudit';
import type { VacuumCheckpoint } from './storageVacuum';

export { readReferenceDedupeStats } from './storageAudit';
export { computeImageDHash } from './catalogDHash';

/** The one server lock for work that rewrites the Library: only one task runs at a time. */
export type MaintenanceTask =
  | 'vacuuming'
  | 'compacting'
  | 'backfilling'
  | 'scanning'
  | 'moving_inputs'
  | 'resetting';

/** Another maintenance task, a VACUUM or a reset already runs; the route answers 409. */
export class StorageMaintenanceBusyError extends Error {
  get errorText() {
    return serverText(this.task ? `maintenance.${this.task}` : 'maintenance.vacuumBusy');
  }

  constructor(
    message: string,
    readonly task: MaintenanceTask | null = null,
  ) {
    super(message);
  }
}

let maintenanceTask: MaintenanceTask | null = null;

export function runningMaintenanceTask() {
  return maintenanceTask;
}

/** Takes the lock before any await. Call the returned function when the task ends. */
export function claimMaintenance(task: MaintenanceTask) {
  if (maintenanceTask) {
    throw new StorageMaintenanceBusyError(
      `Studio is busy: ${maintenanceTask.replace('_', ' ')} is running.`,
      maintenanceTask,
    );
  }
  maintenanceTask = task;
  return () => {
    if (maintenanceTask === task) maintenanceTask = null;
  };
}

type JsonObject = Record<string, unknown>;

interface InlinePayloadMarker {
  omittedInlinePayload: true;
  kind: 'image_data_url';
  mimeType: string;
  byteCount: number;
  sha256: string;
  recoverable: boolean;
  localPath?: string;
  missingLocalPath?: string;
}

interface CompactResult {
  value: unknown;
  changed: boolean;
  replacements: number;
  omittedBytes: number;
  recoverablePayloads: number;
  nonRecoverablePayloads: number;
}

export interface StorageMaintenanceOptions {
  libraryDir?: string;
  dbPath?: string;
}

export interface StorageMaintenanceWriteOptions extends StorageMaintenanceOptions {
  write?: boolean;
  confirm?: string | null;
}

export interface CompactStorageMaintenanceOptions extends StorageMaintenanceWriteOptions {
  vacuum?: boolean;
}

export interface ThumbnailBackfillStorageMaintenanceOptions extends StorageMaintenanceWriteOptions {
  limit?: number;
}

export const CATALOG_DUPLICATE_MAX_DISTANCE = 16;

export interface CatalogDuplicateScanOptions extends CatalogDuplicateScanRequest {
  maxDistance?: number;
}

function hashWords(hash: string) {
  return Array.from({ length: 8 }, (_, index) =>
    Number.parseInt(hash.slice(index * 8, index * 8 + 8), 16),
  );
}

function hashDistance(left: number[], right: number[]) {
  let distance = 0;
  for (let index = 0; index < 8; index += 1) {
    let word = left[index]! ^ right[index]!;
    word -= (word >>> 1) & 0x55555555;
    word = (word & 0x33333333) + ((word >>> 2) & 0x33333333);
    distance += (((word + (word >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
  }
  return distance;
}

export async function findCatalogDuplicates(
  db: SqliteDatabase,
  {
    workspaceId,
    hashLimit = 50,
    maxDistance = CATALOG_DUPLICATE_MAX_DISTANCE,
    retrySkipped = false,
    mode = 'both',
  }: CatalogDuplicateScanOptions,
  {
    computeDHash = computeImageDHash,
    fileExists = existsSync,
  }: {
    computeDHash?: (filePath: string) => Promise<string>;
    fileExists?: (filePath: string) => boolean;
  } = {},
): Promise<CatalogDuplicateScanResult> {
  const liveScope = "is_deleted = 0 AND COALESCE(workspace_id, 'default') = ?";
  const similar = mode !== 'exact';
  const exact = mode !== 'similar';
  const limit = Math.min(50, Math.max(1, Math.floor(hashLimit)));
  if (retrySkipped) {
    if (similar)
      db.query(`UPDATE catalog_images SET dhash = NULL WHERE ${liveScope} AND dhash = ''`).run(
        workspaceId,
      );
    // A file that was unreadable at the first scan (a drive that was away) gets another try.
    db.query(
      `UPDATE catalog_images SET content_sha256 = NULL WHERE ${liveScope} AND content_sha256 = ''`,
    ).run(workspaceId);
  }
  const rows = similar
    ? (db
        .query(`SELECT id, file_path FROM catalog_images
    WHERE ${liveScope} AND dhash IS NULL ORDER BY created_at DESC, id ASC LIMIT ?`)
        .all(workspaceId, limit) as Array<{ id: string; file_path: string }>)
    : [];
  for await (const row of catalogBatch('hash', rows)) {
    let hash = '';
    try {
      if (fileExists(row.file_path)) hash = await computeDHash(row.file_path);
    } catch {
      // Unreadable images remain visible in the scan's skipped count.
    }
    db.query(
      'UPDATE catalog_images SET dhash = ? WHERE id = ? AND file_path = ? AND dhash IS NULL',
    ).run(hash, row.id, row.file_path);
  }
  // Similar-only scans also need Content Identity to exclude byte-for-byte copies.
  const { pending: contentPending } = await backfillContentHashes(db, { workspaceId, limit });
  const counts = db
    .query(`SELECT COUNT(*) AS total,
    COALESCE(SUM(dhash IS NULL), 0) AS pending, COALESCE(SUM(dhash = ''), 0) AS skipped
    FROM catalog_images WHERE ${liveScope}`)
    .get(workspaceId) as { total: number; pending: number; skipped: number };
  if (!similar) Object.assign(counts, { pending: 0, skipped: 0 });
  const result: CatalogDuplicateScanResult = {
    ...counts,
    checked: counts.total - counts.pending,
    hashedNow: rows.length,
    contentPending,
    exactGroups: [],
    groups: [],
  };

  // Keeper first: favorite, then organized, then oldest (the same rule for both kinds of group).
  const selectImages = (where: string, ...params: string[]) =>
    db
      .query(`SELECT id, thumbnail_url AS thumbnailUrl, public_url AS publicUrl,
    created_at AS createdAt, is_favorite AS isFavorite, recipe_id AS recipeId,
    width, height, file_size_bytes AS fileSizeBytes, dhash, content_sha256 AS contentSha256,
    (NOT ${catalogUntaggedClause()} OR EXISTS (
      SELECT 1 FROM catalog_collection_images
      CROSS JOIN catalog_collections ON catalog_collections.id = catalog_collection_images.collection_id
      WHERE catalog_collection_images.image_id = catalog_images.id
        AND catalog_collections.workspace_id = COALESCE(catalog_images.workspace_id, 'default')
        AND catalog_collections.rule_json IS NULL
    )) AS organized
    FROM catalog_images WHERE ${liveScope} AND ${where}
    ORDER BY is_favorite DESC, organized DESC, julianday(created_at) ASC, id ASC`)
      .all(workspaceId, ...params) as Array<
      Omit<CatalogDuplicateImage, 'isFavorite'> & {
        isFavorite: number;
        dhash: string | null;
        contentSha256: string | null;
        organized: number;
      }
    >;
  const toImage = ({
    dhash: _dhash,
    contentSha256: _sha,
    organized: _organized,
    ...row
  }: ReturnType<typeof selectImages>[number]): CatalogDuplicateImage => ({
    ...row,
    isFavorite: Boolean(row.isFavorite),
  });

  const exactCopies = new Set<string>();
  if (exact || (counts.pending === 0 && contentPending === 0)) {
    const bySha = new Map<string, CatalogDuplicateImage[]>();
    for (const row of selectImages(
      `content_sha256 IN (SELECT content_sha256 FROM catalog_images
      WHERE ${liveScope} AND content_sha256 <> '' GROUP BY content_sha256 HAVING COUNT(*) > 1)`,
      workspaceId,
    )) {
      const group = bySha.get(row.contentSha256!) ?? [];
      group.push(toImage(row));
      bySha.set(row.contentSha256!, group);
    }
    const readMetadata = createDuplicateMetadataReader(db);
    for (const images of bySha.values()) {
      const keeperId = images[0]!.id;
      const copies = images.slice(1);
      for (const image of copies) exactCopies.add(image.id);
      if (!exact) continue;
      const keeperMetadata = readMetadata(keeperId);
      const metadataDiffers =
        keeperMetadata === null ||
        copies.some((image) => readMetadata(image.id) !== keeperMetadata);
      result.exactGroups.push({
        keeperId,
        images,
        ...(metadataDiffers && { metadataDiffers: true }),
      });
    }
    result.exactGroups.sort((left, right) => right.images.length - left.images.length);
  }
  // Look-alike groups need every dHash, and every exact hash to leave out the exact copies.
  if (!similar || counts.pending > 0 || contentPending > 0) return result;

  const groups: Array<{ keeperId: string; words: number[]; images: CatalogDuplicateImage[] }> = [];
  // ponytail: O(n x groups) per workspace, about 1 s at 10k images; bucket by hash prefix if workspaces grow past that.
  for (const row of selectImages("dhash <> ''")) {
    if (exactCopies.has(row.id)) continue;
    const words = hashWords(row.dhash!);
    const image = toImage(row);
    const group = groups.find((candidate) => hashDistance(words, candidate.words) <= maxDistance);
    if (group) group.images.push(image);
    else groups.push({ keeperId: row.id, words, images: [image] });
  }
  result.groups = groups
    .filter((group) => group.images.length > 1)
    .sort((left, right) => right.images.length - left.images.length)
    .map(({ keeperId, images }) => ({ keeperId, images }));
  return result;
}

const INLINE_IMAGE_DATA_URL_RE = /^data:(image\/[a-z0-9.+-]+);base64,(.*)$/is;
const COMPACT_CONFIRMATION = 'compact-inline-payloads';
const THUMBNAIL_BACKFILL_CONFIRMATION = 'backfill-thumbnails';

function resolveStorageMaintenanceOptions(options: StorageMaintenanceOptions = {}) {
  const libraryDir = options.libraryDir || getSettings().libraryDir;
  const dbPath = options.dbPath || resolveLibraryPathFromRoot(libraryDir, 'library.sqlite');
  return { libraryDir, dbPath };
}

function parseInlineImageDataUrl(value: string) {
  const match = value.match(INLINE_IMAGE_DATA_URL_RE);
  if (!match) return null;
  const mimeType = match[1].toLowerCase();
  const base64 = match[2];
  const bytes = Buffer.from(base64, 'base64');
  return {
    mimeType,
    byteCount: bytes.byteLength,
    sha256: createHash('sha256').update(bytes).digest('hex'),
  };
}

function createInlinePayloadMarker(value: string, localPath?: unknown): InlinePayloadMarker | null {
  const parsed = parseInlineImageDataUrl(value);
  if (!parsed) return null;
  const candidatePath = typeof localPath === 'string' && localPath.trim() ? localPath : null;
  const recoverable = Boolean(candidatePath && existsSync(candidatePath));
  return {
    omittedInlinePayload: true,
    kind: 'image_data_url',
    mimeType: parsed.mimeType,
    byteCount: parsed.byteCount,
    sha256: parsed.sha256,
    recoverable,
    ...(recoverable && candidatePath ? { localPath: candidatePath } : {}),
    ...(!recoverable && candidatePath ? { missingLocalPath: candidatePath } : {}),
  };
}

function compactValue(value: unknown, key: string | null = null): CompactResult {
  if (typeof value === 'string') {
    const marker = createInlinePayloadMarker(value);
    if (!marker) {
      return {
        value,
        changed: false,
        replacements: 0,
        omittedBytes: 0,
        recoverablePayloads: 0,
        nonRecoverablePayloads: 0,
      };
    }
    return {
      value: key === 'dataUrl' ? undefined : marker,
      changed: true,
      replacements: 1,
      omittedBytes: marker.byteCount,
      recoverablePayloads: marker.recoverable ? 1 : 0,
      nonRecoverablePayloads: marker.recoverable ? 0 : 1,
    };
  }

  if (Array.isArray(value)) {
    let changed = false;
    let replacements = 0;
    let omittedBytes = 0;
    let recoverablePayloads = 0;
    let nonRecoverablePayloads = 0;
    const items = value.map((item) => {
      const result = compactValue(item);
      changed ||= result.changed;
      replacements += result.replacements;
      omittedBytes += result.omittedBytes;
      recoverablePayloads += result.recoverablePayloads;
      nonRecoverablePayloads += result.nonRecoverablePayloads;
      return result.value;
    });
    return {
      value: items,
      changed,
      replacements,
      omittedBytes,
      recoverablePayloads,
      nonRecoverablePayloads,
    };
  }

  if (value && typeof value === 'object') {
    const record = value as JsonObject;
    const output: JsonObject = {};
    let changed = false;
    let replacements = 0;
    let omittedBytes = 0;
    let recoverablePayloads = 0;
    let nonRecoverablePayloads = 0;

    for (const [childKey, childValue] of Object.entries(record)) {
      if (childKey === 'dataUrl' && typeof childValue === 'string') {
        const marker = createInlinePayloadMarker(childValue, record.localPath);
        if (marker) {
          changed = true;
          replacements += 1;
          omittedBytes += marker.byteCount;
          recoverablePayloads += marker.recoverable ? 1 : 0;
          nonRecoverablePayloads += marker.recoverable ? 0 : 1;
          output.omittedInlinePayload = true;
          output.inlinePayloadSummary = marker;
          continue;
        }
      }

      const result = compactValue(childValue, childKey);
      changed ||= result.changed;
      replacements += result.replacements;
      omittedBytes += result.omittedBytes;
      recoverablePayloads += result.recoverablePayloads;
      nonRecoverablePayloads += result.nonRecoverablePayloads;
      if (result.value !== undefined) {
        output[childKey] = result.value;
      }
    }

    return {
      value: output,
      changed,
      replacements,
      omittedBytes,
      recoverablePayloads,
      nonRecoverablePayloads,
    };
  }

  return {
    value,
    changed: false,
    replacements: 0,
    omittedBytes: 0,
    recoverablePayloads: 0,
    nonRecoverablePayloads: 0,
  };
}

export function compactInlineImagePayloads(value: unknown) {
  return compactValue(value);
}

function toPublicAssetUrlForLibrary(libraryDir: string, filePath: string) {
  const relative = path.relative(libraryDir, filePath).replaceAll(path.sep, '/');
  return `/library/${encodeURIComponent(relative).replaceAll('%2F', '/')}`;
}

interface ThumbnailBackfillDependencies {
  ensureThumbnailVariant(sourceFilePath: string, options: { libraryDir: string }): Promise<string>;
  fileExists(filePath: string): boolean;
}

export async function backfillMissingThumbnails(
  db: Pick<Database, 'query' | 'transaction'>,
  args: { libraryDir: string; write: boolean; limit: number },
  dependencies: ThumbnailBackfillDependencies,
) {
  const rows = db
    .query(
      `
      SELECT id, file_path as filePath
      FROM catalog_images
      WHERE is_deleted = 0
        AND (thumbnail_path IS NULL OR thumbnail_url IS NULL)
      ORDER BY created_at DESC
      LIMIT ?
    `,
    )
    .all(args.limit) as { id: string; filePath: string }[];
  const updateCatalog = args.write
    ? db.query(
        'UPDATE catalog_images SET thumbnail_path = ?, thumbnail_url = ? WHERE id = ? AND file_path = ? AND is_deleted = 0 RETURNING id',
      )
    : null;
  const updateAssets = args.write
    ? db.query(
        "UPDATE assets SET thumbnail_path = ? WHERE file_path = ? AND (thumbnail_path IS NULL OR thumbnail_path = '')",
      )
    : null;

  let plannedRows = 0;
  let missingSourceFiles = 0;
  let wroteRows = 0;
  let errors = 0;

  for await (const row of catalogBatch('thumbnail', rows)) {
    if (!dependencies.fileExists(row.filePath)) {
      missingSourceFiles += 1;
      continue;
    }

    plannedRows += 1;
    if (!args.write) continue;

    try {
      const thumbnailPath = await dependencies.ensureThumbnailVariant(row.filePath, {
        libraryDir: args.libraryDir,
      });
      db.transaction(() => {
        // A purge may have removed a shared thumbnail while it was being read.
        if (!dependencies.fileExists(thumbnailPath)) {
          errors += 1;
          return;
        }
        const updated = updateCatalog?.get(
          thumbnailPath,
          toPublicAssetUrlForLibrary(args.libraryDir, thumbnailPath),
          row.id,
          row.filePath,
        );
        if (!updated) return;
        updateAssets?.run(thumbnailPath, row.filePath);
        invalidateThumbnailCounts();
        wroteRows += 1;
      }).immediate();
    } catch {
      errors += 1;
    }
  }

  return {
    mode: (args.write ? 'write' : 'dry-run') as StorageMaintenanceMode,
    limit: args.limit,
    scannedRows: rows.length,
    plannedRows,
    missingSourceFiles,
    wroteRows,
    errors,
  };
}

function compactField(db: SqliteDatabase, field: (typeof PAYLOAD_FIELDS)[number], write: boolean) {
  const rows = db
    .query(
      `SELECT ${field.idColumn} as id, ${field.field} as value FROM ${field.table} WHERE ${field.field} LIKE '%data:image/%'`,
    )
    .all() as { id: string; value: string }[];
  const update = write
    ? db.query(`UPDATE ${field.table} SET ${field.field} = ? WHERE ${field.idColumn} = ?`)
    : null;
  let changedRows = 0;
  let replacements = 0;
  let omittedBytes = 0;
  let recoverablePayloads = 0;
  let nonRecoverablePayloads = 0;

  for (const row of rows) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(row.value);
    } catch {
      continue;
    }

    const compacted = compactInlineImagePayloads(parsed);
    if (!compacted.changed) continue;
    changedRows += 1;
    replacements += compacted.replacements;
    omittedBytes += compacted.omittedBytes;
    recoverablePayloads += compacted.recoverablePayloads;
    nonRecoverablePayloads += compacted.nonRecoverablePayloads;
    update?.run(JSON.stringify(compacted.value), row.id);
  }

  return {
    table: field.table,
    field: field.field,
    scannedRows: rows.length,
    changedRows,
    replacements,
    omittedBytes,
    formattedOmittedBytes: formatBytes(omittedBytes),
    recoverablePayloads,
    nonRecoverablePayloads,
    wrote: write,
  };
}

async function createBackup(
  options: Required<StorageMaintenanceOptions>,
): Promise<StorageMaintenanceBackup> {
  const backupDir = resolveLibraryPathFromRoot(
    options.libraryDir,
    'state',
    `storage-backup-${new Date().toISOString().replace(/[:.]/g, '-')}`,
  );
  const parent = path.dirname(backupDir);
  mkdirSync(parent, { recursive: true });

  const files = [options.dbPath, `${options.dbPath}-wal`, `${options.dbPath}-shm`].filter(
    existsSync,
  );
  const required = files.reduce((sum, file) => sum + statSync(file).size, 0);
  if (storageVolume(parent).libraryFreeBytes < required)
    throw Object.assign(new Error('Not enough space for the backup. Free space and retry.'), {
      code: 'ENOSPC',
    });

  const partial = backupDir + '.partial';
  mkdirSync(partial);
  try {
    // Asynchronous: the database can be hundreds of MB, and a synchronous copy stops every request.
    for (const file of files) {
      await copyFile(file, path.join(partial, path.basename(file)));
    }
    await rename(partial, backupDir);
  } catch (error) {
    await rm(partial, { recursive: true, force: true });
    throw error;
  }

  return {
    backupDir,
    files: files.map((file) => path.basename(file)),
  };
}

async function createBackupForWrite(options: Required<StorageMaintenanceOptions>) {
  const checkpointDb = await openStorageMaintenanceDatabase(options.dbPath);
  try {
    checkpointDb.run('PRAGMA wal_checkpoint(FULL)');
  } finally {
    checkpointDb.close();
  }
  return createBackup(options);
}

export function resolveStorageAuditPaths(options: StorageMaintenanceOptions): StorageAuditPaths {
  const resolvedOptions = resolveStorageMaintenanceOptions(options);
  if (!existsSync(resolvedOptions.dbPath)) {
    throw new Error(`Studio SQLite database was not found at ${resolvedOptions.dbPath}`);
  }
  const studioDir = resolveLibraryPathFromRoot(resolvedOptions.libraryDir, '.studio');
  return {
    ...resolvedOptions,
    inputStoreDir: resolveLibraryPathFromRoot(resolvedOptions.libraryDir, 'inputs'),
    directories: {
      models: resolveLibraryPathFromRoot(resolvedOptions.libraryDir, 'models'),
      transcripts: path.join(studioDir, 'transcripts'),
      logs: path.join(studioDir, 'logs'),
      references: path.join(studioDir, 'references'),
      outputs: resolveLibraryPathFromRoot(resolvedOptions.libraryDir, 'outputs'),
      thumbnails: resolveLibraryPathFromRoot(resolvedOptions.libraryDir, 'thumbnails'),
      toolingLogs: path.resolve(process.cwd(), 'logs', 'tooling'),
    },
  };
}

export async function readStorageMaintenanceAudit(
  options: StorageMaintenanceOptions = {},
): Promise<StorageMaintenanceAuditReport> {
  return readStorageAuditReport(resolveStorageAuditPaths(options));
}

let runningAudit: Promise<StorageMaintenanceAuditReport> | null = null;

/**
 * The audit walks and hashes the Library files and scans every payload column. A Bun Worker keeps
 * that work off the request thread, and callers during a run share it.
 */
export function readStorageMaintenanceAuditInWorker(
  options: StorageMaintenanceOptions = {},
): Promise<StorageMaintenanceAuditReport> {
  if (runningAudit) return runningAudit;
  const paths = resolveStorageAuditPaths(options);
  runningAudit = new Promise<StorageMaintenanceAuditReport>((resolve, reject) => {
    const worker = new Worker(new URL('./storageAuditWorker.ts', import.meta.url).href);
    worker.onmessage = (
      event: MessageEvent<
        { ok: true; report: StorageMaintenanceAuditReport } | { ok: false; error: string }
      >,
    ) => {
      worker.terminate();
      if (event.data.ok) resolve(event.data.report);
      else reject(new Error(event.data.error));
    };
    worker.onerror = (event) => {
      worker.terminate();
      reject(new Error(event.message || 'The storage audit worker failed.'));
    };
    worker.postMessage(paths);
  }).finally(() => {
    runningAudit = null;
  });
  return runningAudit;
}

let vacuumActive = false;

/** True from the start of a compaction with VACUUM until it ends; Studio refuses writes meanwhile. */
export function isStorageVacuumRunning() {
  return vacuumActive;
}

/**
 * VACUUM holds the database write lock for its whole run, 18 s on a 551 MB database. A Bun Worker
 * with its own connection keeps Studio answering meanwhile. Reads keep working (WAL); a write from
 * Studio would block its main thread until VACUUM ends, so appFactory answers 503 to API writes
 * meanwhile and the maintenance route refuses to start while jobs run.
 */
function vacuumInWorker(dbPath: string): Promise<VacuumCheckpoint> {
  return new Promise<VacuumCheckpoint>((resolve, reject) => {
    const worker = new Worker(new URL('./storageVacuumWorker.ts', import.meta.url).href);
    worker.onmessage = (
      event: MessageEvent<
        { ok: true; checkpoint: VacuumCheckpoint } | { ok: false; error: string }
      >,
    ) => {
      worker.terminate();
      if (event.data.ok) resolve(event.data.checkpoint);
      else reject(new Error(event.data.error));
    };
    worker.onerror = (event) => {
      worker.terminate();
      reject(new Error(event.message || 'The VACUUM worker failed.'));
    };
    worker.postMessage({ dbPath });
  });
}

export interface CompactStorageDependencies {
  /** Runs VACUUM and the WAL checkpoint; the default uses a Bun Worker. */
  runVacuum?: (dbPath: string) => Promise<VacuumCheckpoint>;
}

export async function compactStorageInlinePayloadFields(
  options: CompactStorageMaintenanceOptions = {},
  { runVacuum = vacuumInWorker }: CompactStorageDependencies = {},
): Promise<StorageMaintenanceCompactResult> {
  const resolvedOptions = resolveStorageMaintenanceOptions(options);
  const write = options.write === true;
  if (!existsSync(resolvedOptions.dbPath)) {
    throw new Error(`Studio SQLite database was not found at ${resolvedOptions.dbPath}`);
  }
  if (write && options.confirm !== COMPACT_CONFIRMATION) {
    throw new Error(
      'Refusing to compact without explicit confirmation. Re-run after reviewing the dry-run output.',
    );
  }
  const vacuum = write && options.vacuum === true;
  if (vacuum) {
    // Claimed before the first await, so two requests cannot both pass this check.
    if (vacuumActive) {
      throw new StorageMaintenanceBusyError('A storage compaction with VACUUM is already running.');
    }
    vacuumActive = true;
  }
  try {
    const backup = write ? await createBackupForWrite(resolvedOptions) : null;
    const db = await openStorageMaintenanceDatabase(resolvedOptions.dbPath, { readonly: !write });
    let results: StorageMaintenanceCompactResult['results'];
    try {
      results = PAYLOAD_FIELDS.map((field) => compactField(db, field, write));
    } finally {
      // Closed before VACUUM: an open connection of this thread must not stand in its way.
      db.close();
    }
    const checkpoint = vacuum ? await runVacuum(resolvedOptions.dbPath) : null;
    return {
      libraryDir: resolvedOptions.libraryDir,
      dbPath: resolvedOptions.dbPath,
      mode: write ? 'write' : 'dry-run',
      backup,
      vacuumRan: vacuum,
      checkpoint,
      results,
    };
  } finally {
    if (vacuum) vacuumActive = false;
  }
}

export async function backfillStorageThumbnails(
  options: ThumbnailBackfillStorageMaintenanceOptions = {},
): Promise<StorageMaintenanceThumbnailBackfillResult> {
  const resolvedOptions = resolveStorageMaintenanceOptions(options);
  const write = options.write === true;
  const parsedLimit = Number.parseInt(String(options.limit ?? '100'), 10);
  const limit = Number.isFinite(parsedLimit) ? Math.max(1, parsedLimit) : 100;

  if (!existsSync(resolvedOptions.dbPath)) {
    throw new Error(`Studio SQLite database was not found at ${resolvedOptions.dbPath}`);
  }
  if (write && options.confirm !== THUMBNAIL_BACKFILL_CONFIRMATION) {
    throw new Error(
      'Refusing to backfill thumbnails without explicit confirmation. Re-run after reviewing the dry-run output.',
    );
  }

  const backup = write ? await createBackupForWrite(resolvedOptions) : null;
  const db = await openStorageMaintenanceDatabase(resolvedOptions.dbPath, { readonly: !write });
  try {
    const result = await backfillMissingThumbnails(
      db,
      { libraryDir: resolvedOptions.libraryDir, limit, write },
      {
        ensureThumbnailVariant,
        fileExists: existsSync,
      },
    );
    return {
      libraryDir: resolvedOptions.libraryDir,
      dbPath: resolvedOptions.dbPath,
      backup,
      ...result,
    };
  } finally {
    db.close();
  }
}
