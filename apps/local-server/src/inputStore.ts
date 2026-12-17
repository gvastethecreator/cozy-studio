import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import type { Database } from 'bun:sqlite';
import type {
  GenerationTaskSpec,
  InputStoreMoveResult,
  InputStoreStatus,
} from '../../../packages/shared/src';
import { getDb } from './db/connection';
import { resolveLibraryPathFromRoot, toPublicAssetUrl } from './library';
import { placeManagedFile } from './managedFile';

/**
 * The Input Store (ADR 0022): every input image a workflow or provider reads, stored once in
 * `.studio/inputs/<sha256>.<ext>`, named by the SHA-256 of the stored bytes. `input_blobs` indexes
 * the files, `input_blob_aliases` maps source bytes and an encoding to the stored file, and
 * `job_inputs` links each Persistent Job to the store files it read. Files are never rewritten.
 */

/** How the source bytes became the stored bytes. A new encoder gets a new name. */
export type InputEncoding = 'reference-webp-v1' | 'lossless-png-v1' | 'original';

export interface StoredInput {
  sha256: string;
  path: string;
  mimeType: string;
  byteLength: number;
  width: number | null;
  height: number | null;
}

const EXTENSIONS: Record<string, string> = {
  'image/webp': 'webp',
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
};
const MIME_BY_EXTENSION: Record<string, string> = {
  webp: 'image/webp',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
};

/** The folders that held input files before the Input Store. Their files keep working in place. */
const LEGACY_INPUT_FOLDERS = [
  ['references', 'content'],
  ['references', 'imports'],
] as const;
const LEGACY_FILE_NAME = /^[0-9a-f]{64}\.(webp|png|jpe?g|gif)$/i;
/** Files per transaction in the move: their rows change together, and a crash loses no work. */
const MOVE_CHUNK = 50;

function now() {
  return new Date().toISOString();
}

function isInside(root: string, filePath: string) {
  const relative = path.relative(path.resolve(root), path.resolve(filePath));
  return Boolean(relative) && !relative.startsWith('..') && !path.isAbsolute(relative);
}

export function inputStoreDir(libraryDir: string) {
  return resolveLibraryPathFromRoot(libraryDir, 'inputs');
}

export function inputStorePath(libraryDir: string, sha256: string, mimeType: string) {
  const extension = EXTENSIONS[mimeType];
  if (!extension || !/^[0-9a-f]{64}$/.test(sha256))
    throw new Error('Input Store file needs a SHA-256 name and an image type.');
  return path.join(inputStoreDir(libraryDir), `${sha256}.${extension}`);
}

export function isInputStorePath(libraryDir: string, filePath: string) {
  return isInside(inputStoreDir(libraryDir), filePath);
}

/** Store and legacy input files are shared: archiving an Input entry never moves them. */
export function isSharedInputPath(libraryDir: string, filePath: string) {
  return (
    isInputStorePath(libraryDir, filePath) ||
    isInside(resolveLibraryPathFromRoot(libraryDir, 'references', 'content'), filePath)
  );
}

function readBlob(database: Database, libraryDir: string, sha256: string): StoredInput | null {
  const row = database
    .query('SELECT sha256, mime_type, byte_length, width, height FROM input_blobs WHERE sha256 = ?')
    .get(sha256) as {
    sha256: string;
    mime_type: string;
    byte_length: number;
    width: number | null;
    height: number | null;
  } | null;
  if (!row) return null;
  const filePath = inputStorePath(libraryDir, row.sha256, row.mime_type);
  if (!existsSync(filePath)) return null;
  return {
    sha256: row.sha256,
    path: filePath,
    mimeType: row.mime_type,
    byteLength: row.byte_length,
    width: row.width,
    height: row.height,
  };
}

/** The stored file these source bytes became with this encoding, when it is still on disk. */
export function findStoredInput(
  database: Database,
  libraryDir: string,
  sourceSha256: string,
  encoding: InputEncoding,
) {
  if (encoding === 'original') return readBlob(database, libraryDir, sourceSha256);
  const alias = database
    .query('SELECT sha256 FROM input_blob_aliases WHERE source_sha256 = ? AND encoding = ?')
    .get(sourceSha256, encoding) as { sha256: string } | null;
  return alias ? readBlob(database, libraryDir, alias.sha256) : null;
}

/**
 * Writes the stored bytes once, then indexes them. The file is durable before its row, so a crash
 * leaves at most a file the next write of the same bytes indexes.
 */
export function putStoredInput(
  database: Database,
  libraryDir: string,
  input: {
    bytes: Uint8Array;
    mimeType: string;
    width: number | null;
    height: number | null;
    sourceSha256: string;
    encoding: InputEncoding;
  },
): StoredInput {
  const sha256 = createHash('sha256').update(input.bytes).digest('hex');
  const filePath = inputStorePath(libraryDir, sha256, input.mimeType);
  placeManagedFile(filePath, input.bytes);
  const timestamp = now();
  database.transaction(() => {
    upsertBlob(database, {
      sha256,
      mimeType: input.mimeType,
      byteLength: input.bytes.length,
      width: input.width,
      height: input.height,
      timestamp,
    });
    if (input.encoding !== 'original')
      database
        .query(
          `INSERT INTO input_blob_aliases (source_sha256, encoding, sha256, created_at)
           VALUES (?, ?, ?, ?)
           ON CONFLICT(source_sha256, encoding) DO UPDATE SET sha256 = excluded.sha256`,
        )
        .run(input.sourceSha256, input.encoding, sha256, timestamp);
  })();
  return {
    sha256,
    path: filePath,
    mimeType: input.mimeType,
    byteLength: input.bytes.length,
    width: input.width,
    height: input.height,
  };
}

function upsertBlob(
  database: Database,
  blob: {
    sha256: string;
    mimeType: string;
    byteLength: number;
    width: number | null;
    height: number | null;
    timestamp: string;
  },
) {
  database
    .query(
      `INSERT INTO input_blobs (sha256, mime_type, byte_length, width, height, created_at, last_used_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(sha256) DO UPDATE SET last_used_at = excluded.last_used_at,
         width = COALESCE(input_blobs.width, excluded.width),
         height = COALESCE(input_blobs.height, excluded.height)`,
    )
    .run(
      blob.sha256,
      blob.mimeType,
      blob.byteLength,
      blob.width,
      blob.height,
      blob.timestamp,
      blob.timestamp,
    );
}

function storeShaOf(libraryDir: string, filePath: string) {
  if (!isInputStorePath(libraryDir, filePath)) return null;
  const match = /^([0-9a-f]{64})\.[a-z]+$/.exec(path.basename(filePath));
  return match?.[1] ?? null;
}

function legacyRelativePath(libraryDir: string, filePath: string) {
  const relative = path.relative(libraryDir, path.resolve(filePath)).replaceAll('\\', '/');
  return relative.startsWith('.studio/references/') ? relative : null;
}

/**
 * Points each asset that names a moved legacy input file at its Input Store file. Runs inside the
 * job insert, which serializes with the move: a job is rewritten by the move or forwarded here.
 */
export function forwardMovedInputs(
  database: Database,
  spec: GenerationTaskSpec | null,
  libraryDir: string | null | undefined,
): GenerationTaskSpec | null {
  if (!spec || !libraryDir || spec.assets.length === 0) return spec;
  let changed = false;
  const assets = spec.assets.map((asset) => {
    const moved = asset.localPath && resolveMovedInputPath(database, libraryDir, asset.localPath);
    if (!moved) return asset;
    changed = true;
    return { ...asset, localPath: moved };
  });
  return changed ? { ...spec, assets } : spec;
}

/** The Input Store file a moved legacy input file now lives in, or null. */
export function resolveMovedInputPath(database: Database, libraryDir: string, filePath: string) {
  const relative = legacyRelativePath(libraryDir, filePath);
  if (!relative) return null;
  const row = database
    .query('SELECT sha256, mime_type FROM input_store_moves WHERE from_path = ?')
    .get(relative) as { sha256: string; mime_type: string } | null;
  return row ? inputStorePath(libraryDir, row.sha256, row.mime_type) : null;
}

/** Links a new job to the Input Store files its assets read. Runs inside the job insert. */
export function recordJobInputs(
  database: Database,
  jobId: string,
  spec: GenerationTaskSpec | null,
  libraryDir: string | null | undefined,
) {
  if (!spec || !libraryDir) return;
  const insert = database.query(
    `INSERT OR IGNORE INTO job_inputs (job_id, position, role, sha256) VALUES (?, ?, ?, ?)`,
  );
  const touch = database.query('UPDATE input_blobs SET last_used_at = ? WHERE sha256 = ?');
  const timestamp = now();
  spec.assets.forEach((asset, position) => {
    const sha256 = asset.localPath ? storeShaOf(libraryDir, asset.localPath) : null;
    if (!sha256) return;
    insert.run(jobId, position, asset.role, sha256);
    touch.run(timestamp, sha256);
  });
}

function listLegacyFiles(libraryDir: string) {
  const files: { path: string; relative: string; bytes: number }[] = [];
  for (const segments of LEGACY_INPUT_FOLDERS) {
    const folder = resolveLibraryPathFromRoot(libraryDir, ...segments);
    if (!existsSync(folder)) continue;
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      if (!entry.isFile() || !LEGACY_FILE_NAME.test(entry.name)) continue;
      const filePath = path.join(folder, entry.name);
      files.push({
        path: filePath,
        relative: path.relative(libraryDir, filePath).replaceAll('\\', '/'),
        bytes: statSync(filePath).size,
      });
    }
  }
  return files;
}

function folderStats(folder: string) {
  if (!existsSync(folder)) return { files: 0, bytes: 0 };
  let files = 0;
  let bytes = 0;
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    if (!entry.isFile() || entry.name.endsWith('.partial')) continue;
    files += 1;
    bytes += statSync(path.join(folder, entry.name)).size;
  }
  return { files, bytes };
}

export function readInputStoreStatus(libraryDir: string): InputStoreStatus {
  const legacyFiles = listLegacyFiles(libraryDir);
  const legacy = {
    files: legacyFiles.length,
    bytes: legacyFiles.reduce((total, file) => total + file.bytes, 0),
  };
  return {
    store: folderStats(inputStoreDir(libraryDir)),
    legacy,
    moveRecommended: legacy.files > 0,
  };
}

function libraryUrlPath(libraryDir: string, filePath: string) {
  return path.relative(libraryDir, filePath).replaceAll('\\', '/');
}

function jsonText(value: string) {
  return JSON.stringify(value).slice(1, -1);
}

/** Every text form a path takes in a row: as written, inside JSON, and as a Library URL path. */
function pathForms(libraryDir: string, fromPath: string, toPath: string) {
  const forms: [string, string][] = [
    [fromPath, toPath],
    [jsonText(fromPath), jsonText(toPath)],
    [libraryUrlPath(libraryDir, fromPath), libraryUrlPath(libraryDir, toPath)],
  ];
  return forms.filter(([from], index) => forms.findIndex(([other]) => other === from) === index);
}

function replaceAll(text: string, forms: [string, string][]) {
  let next = text;
  for (const [from, to] of forms) if (next.includes(from)) next = next.split(from).join(to);
  return next;
}

interface MovePlan {
  fromPath: string;
  relative: string;
  toPath: string;
  sha256: string;
  mimeType: string;
  byteLength: number;
}

const jobColumns = [
  'source_spec_json',
  'execution_json',
  'original_prompt',
  'expanded_prompt',
  'final_prompt_used',
] as const;

// Scan each payload column once per move, not once per group of 50 files. Keep only
// rowids. The full path comparison and updates still run inside each batch transaction.
function indexLegacyRows(database: Database) {
  function index(table: string, columns: readonly string[]) {
    const byFile = new Map<string, Set<number>>();
    const rows = database.query<{ rowid: number } & Record<string, string | null>, []>(
      `SELECT rowid, ${columns.join(', ')} FROM ${table}
       WHERE ${columns.map((column) => `instr(${column}, 'references') > 0`).join(' OR ')}`,
    );
    for (const row of rows.iterate()) {
      for (const column of columns) {
        const text = row[column];
        if (!text) continue;
        for (const match of text.matchAll(/[0-9a-f]{64}\.(?:webp|png|jpe?g|gif)/gi)) {
          const ids = byFile.get(match[0]) ?? new Set<number>();
          ids.add(row.rowid);
          byFile.set(match[0], ids);
        }
      }
    }
    return (plans: MovePlan[]) =>
      JSON.stringify(
        plans.flatMap((plan) => [...(byFile.get(path.basename(plan.fromPath)) ?? [])]),
      );
  }
  return {
    configs: index('catalog_images', ['generation_config']),
    jobs: index('jobs', jobColumns),
    attempts: index('job_attempts', ['job_json']),
  };
}

/** Repoints every row that names a planned file. Runs inside the move transaction. */
function rewriteRows(
  database: Database,
  libraryDir: string,
  libraryId: string,
  plans: MovePlan[],
  candidates: ReturnType<typeof indexLegacyRows>,
) {
  const forms = plans.flatMap((plan) => pathForms(libraryDir, plan.fromPath, plan.toPath));
  let rows = 0;

  const setCatalog = database.query(
    'UPDATE catalog_images SET file_path = ?, public_url = ? WHERE id = ?',
  );
  for (const plan of plans) {
    const images = database
      .query('SELECT id FROM catalog_images WHERE file_path = ?')
      .all(plan.fromPath) as { id: string }[];
    const publicUrl = toPublicAssetUrl(plan.toPath, { libraryId, rootPath: libraryDir });
    for (const image of images) rows += setCatalog.run(plan.toPath, publicUrl, image.id).changes;
  }
  const configRows = database
    .query(
      `SELECT id, generation_config FROM catalog_images WHERE rowid IN (SELECT value FROM json_each(?))`,
    )
    .all(candidates.configs(plans)) as { id: string; generation_config: string }[];
  const setConfig = database.query('UPDATE catalog_images SET generation_config = ? WHERE id = ?');
  for (const row of configRows) {
    const next = replaceAll(row.generation_config, forms);
    if (next !== row.generation_config) rows += setConfig.run(next, row.id).changes;
  }

  const jobRows = database
    .query(
      `SELECT id, ${jobColumns.join(', ')} FROM jobs WHERE rowid IN (SELECT value FROM json_each(?))`,
    )
    .all(candidates.jobs(plans)) as Array<
    Record<(typeof jobColumns)[number], string | null> & { id: string }
  >;
  for (const job of jobRows) {
    const updates = jobColumns.flatMap((column) => {
      const value = job[column];
      if (value === null) return [];
      const next = replaceAll(value, forms);
      return next === value ? [] : [[column, next] as const];
    });
    if (updates.length === 0) continue;
    rows += database
      .query(
        `UPDATE jobs SET ${updates.map(([column]) => `${column} = ?`).join(', ')} WHERE id = ?`,
      )
      .run(...updates.map(([, value]) => value), job.id).changes;
    const spec = updates.find(([column]) => column === 'source_spec_json')?.[1];
    if (spec) {
      try {
        recordJobInputs(database, job.id, JSON.parse(spec) as GenerationTaskSpec, libraryDir);
      } catch {
        // A spec that does not parse still had its paths repointed; it links no inputs.
      }
    }
  }

  const attempts = database
    .query(
      `SELECT job_id, attempt, job_json FROM job_attempts WHERE rowid IN (SELECT value FROM json_each(?))`,
    )
    .all(candidates.attempts(plans)) as { job_id: string; attempt: number; job_json: string }[];
  const setAttempt = database.query(
    'UPDATE job_attempts SET job_json = ? WHERE job_id = ? AND attempt = ?',
  );
  for (const attempt of attempts) {
    const next = replaceAll(attempt.job_json, forms);
    if (next !== attempt.job_json)
      rows += setAttempt.run(next, attempt.job_id, attempt.attempt).changes;
  }
  return rows;
}

/**
 * Settings > Maintenance > Move inputs into the Input Store. Only the user starts it (Library
 * data rule). For each chunk: copy each legacy file into the store (durable, verified), then one
 * transaction repoints every row that names it and records the move, then the source file goes.
 * A crash at any step leaves each row naming a file that exists; running again finishes the work.
 */
export function moveLegacyInputs(
  libraryDir: string,
  libraryId: string,
  db?: Database,
): InputStoreMoveResult {
  const database = getDb(db);
  const result: InputStoreMoveResult = {
    moved: 0,
    rowsUpdated: 0,
    skipped: [],
    status: readInputStoreStatus(libraryDir),
  };
  const files = listLegacyFiles(libraryDir);
  if (!files.length) return result;
  const version = () =>
    (database.query('PRAGMA data_version').get() as { data_version: number }).data_version;
  let indexedAt = version();
  let candidates = indexLegacyRows(database);
  for (let start = 0; start < files.length; start += MOVE_CHUNK) {
    const plans: MovePlan[] = [];
    for (const file of files.slice(start, start + MOVE_CHUNK)) {
      try {
        const bytes = readFileSync(file.path);
        const extension = path.extname(file.path).slice(1).toLowerCase();
        const mimeType = MIME_BY_EXTENSION[extension]!;
        const sha256 = createHash('sha256').update(bytes).digest('hex');
        const toPath = inputStorePath(libraryDir, sha256, mimeType);
        placeManagedFile(toPath, bytes);
        plans.push({
          fromPath: file.path,
          relative: file.relative,
          toPath,
          sha256,
          mimeType,
          byteLength: bytes.length,
        });
      } catch (error) {
        result.skipped.push({
          file: file.relative,
          reason: error instanceof Error ? error.message : String(error),
        });
      }
    }
    if (plans.length === 0) continue;
    const timestamp = now();
    result.rowsUpdated += database
      .transaction(() => {
        // Another connection can commit between batches. Recheck after acquiring the
        // write lock so a newly added reference cannot be left pointing at a removed file.
        const current = version();
        if (current !== indexedAt) {
          candidates = indexLegacyRows(database);
          indexedAt = current;
        }
        const recordMove = database.query(
          `INSERT INTO input_store_moves (from_path, sha256, mime_type, moved_at) VALUES (?, ?, ?, ?)
         ON CONFLICT(from_path) DO UPDATE SET sha256 = excluded.sha256,
           mime_type = excluded.mime_type, moved_at = excluded.moved_at`,
        );
        for (const plan of plans) {
          const dimensions = database
            .query(
              'SELECT width, height FROM catalog_images WHERE file_path = ? AND width IS NOT NULL LIMIT 1',
            )
            .get(plan.fromPath) as { width: number; height: number } | null;
          upsertBlob(database, {
            sha256: plan.sha256,
            mimeType: plan.mimeType,
            byteLength: plan.byteLength,
            width: dimensions?.width ?? null,
            height: dimensions?.height ?? null,
            timestamp,
          });
          recordMove.run(plan.relative, plan.sha256, plan.mimeType, timestamp);
        }
        return rewriteRows(database, libraryDir, libraryId, plans, candidates);
      })
      .immediate();
    for (const plan of plans) {
      try {
        unlinkSync(plan.fromPath);
        result.moved += 1;
      } catch (error) {
        // The rows already name the store file; the next run removes this copy.
        result.skipped.push({
          file: plan.relative,
          reason: `Copied, but the old file could not be removed: ${error instanceof Error ? error.message : String(error)}`,
        });
      }
    }
  }
  result.status = readInputStoreStatus(libraryDir);
  return result;
}
