import { catalogBatch } from './catalogBatch';
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, readFileSync, type BigIntStats } from 'node:fs';
import { stat } from 'node:fs/promises';
import type { SqliteDatabase } from './storageAudit';
import type { ContentDuplicateKind } from '../../../packages/shared/src';

/**
 * Content Identity: the SHA-256 of a Catalog Entry's file, stored in `catalog_images.content_sha256`.
 * NULL means not hashed yet and '' means the file could not be read. Imports and Trash restores
 * check it per workspace (ADR 0006, ADR 0012) so the same bytes never become a second entry.
 */

/** Only queries: the Studio database and the storage maintenance script's handle both fit. */
type ContentDatabase = Pick<SqliteDatabase, 'query'>;

/** Bound each read, not the number of older entries eligible for a duplicate check. */
const CANDIDATE_BATCH = 32;
/** Rows one backfill step hashes, like the dHash scan. */
export const CONTENT_BACKFILL_LIMIT = 50;

export function sha256Hex(bytes: Uint8Array) {
  return createHash('sha256').update(bytes).digest('hex');
}

/** The file's SHA-256, or '' when it is missing or unreadable. */
export function hashFileContentSync(filePath: string) {
  try {
    return existsSync(filePath) ? sha256Hex(readFileSync(filePath)) : '';
  } catch {
    return '';
  }
}

export async function hashFileContent(filePath: string) {
  try {
    const hash = createHash('sha256');
    for await (const chunk of createReadStream(filePath)) hash.update(chunk);
    return hash.digest('hex');
  } catch {
    return '';
  }
}

interface ContentCandidate {
  id: string;
  file_path: string;
  file_size_bytes: number | null;
}

export function sameFileVersion(before: BigIntStats | null, after: BigIntStats | null) {
  return (
    before?.dev === after?.dev &&
    before?.ino === after?.ino &&
    before?.size === after?.size &&
    before?.mtimeNs === after?.mtimeNs &&
    before?.ctimeNs === after?.ctimeNs
  );
}

async function hashCandidate(database: ContentDatabase, row: ContentCandidate) {
  const snapshot = () => stat(row.file_path, { bigint: true }).catch(() => null);
  const before = await snapshot();
  const hash = before?.isFile() ? await hashFileContent(row.file_path) : '';
  const after = await snapshot();
  if (!sameFileVersion(before, after))
    throw new Error('A Library image changed during the duplicate check. Try again.');
  database
    .query(`UPDATE catalog_images SET content_sha256 = ?
    WHERE id = ? AND file_path = ? AND file_size_bytes IS ? AND content_sha256 IS NULL`)
    .run(hash, row.id, row.file_path, row.file_size_bytes);
}

// Read only the narrow size index before fetching long prompts and settings. A
// sparse match would otherwise scan the entire table in one synchronous step.
function candidateSizes(condition: string, scan: string) {
  return scan
    ? `rowid IN (SELECT rowid FROM catalog_images INDEXED BY idx_catalog_deleted_workspace_created_cover WHERE ${condition})`
    : condition;
}

/**
 * Older rows may have no file size, so the same-size lookup below would never see them. Read the
 * size from disk once and keep it; a missing file is marked unreadable.
 */
async function fillUnknownFileSizes(
  database: ContentDatabase,
  { outputsOnly, liveOnly }: { outputsOnly: boolean; liveOnly: boolean },
  scan: '' | 'NOT INDEXED',
) {
  const scope = `content_sha256 IS NULL AND ${candidateSizes('file_size_bytes IS NULL', scan)}
    ${outputsOnly ? "AND origin <> 'input'" : ''} ${liveOnly ? 'AND is_deleted = 0' : ''}`;
  const pending = database.query(
    `SELECT rowid, id, file_path FROM catalog_images ${scan} WHERE rowid > ? AND ${scope} ORDER BY rowid LIMIT ?`,
  );
  let cursor = 0;
  for (;;) {
    const rows = pending.all(cursor, CANDIDATE_BATCH) as {
      rowid: number;
      id: string;
      file_path: string;
    }[];
    if (!rows.length) return;
    for (const row of rows) {
      const info = await stat(row.file_path).catch(() => null);
      if (info?.isFile())
        database
          .query(
            'UPDATE catalog_images SET file_size_bytes = ? WHERE id = ? AND file_path = ? AND file_size_bytes IS NULL',
          )
          .run(info.size, row.id, row.file_path);
      // A missing file is recorded as unreadable ('') so later imports do not stat it again;
      // a review with retrySkipped gives it another try.
      else
        database
          .query(
            `UPDATE catalog_images SET content_sha256 = ''
             WHERE id = ? AND file_path = ? AND file_size_bytes IS NULL AND content_sha256 IS NULL`,
          )
          .run(row.id, row.file_path);
    }
    cursor = rows[rows.length - 1]!.rowid;
  }
}

/**
 * Finish same-size candidates before the synchronous duplicate decision. No transaction spans
 * file I/O. The final lookup sees entries that arrived while these older rows were being read.
 */
export async function prepareContentHashes(
  database: ContentDatabase,
  fileSizes: number[],
  { outputsOnly = false, liveOnly = false } = {},
) {
  const sizes = [...new Set(fileSizes.filter((size) => size > 0))];
  if (
    !sizes.length ||
    !database.query('SELECT 1 FROM catalog_images WHERE content_sha256 IS NULL LIMIT 1').get()
  )
    return;
  // A few missing hashes are cheap to find by hash. In an older Library that index
  // visits almost every full row per import and sorts them again for each page.
  const manyPending = database
    .query('SELECT 1 FROM catalog_images WHERE content_sha256 IS NULL LIMIT 1 OFFSET 1024')
    .get();
  if (manyPending && sizes.length <= 500) {
    // Reject unrelated sizes from the existing narrow index. Unknown sizes must
    // still go through the disk check. Never reuse this answer across imports.
    const candidate = database
      .query(`SELECT 1 FROM catalog_images INDEXED BY idx_catalog_deleted_workspace_created_cover
      WHERE (file_size_bytes IS NULL OR file_size_bytes IN (${sizes.map(() => '?').join(', ')}))
      AND content_sha256 IS NULL
      ${outputsOnly ? "AND origin <> 'input'" : ''} ${liveOnly ? 'AND is_deleted = 0' : ''} LIMIT 1`)
      .get(...sizes);
    if (!candidate) return;
  }
  const scan = manyPending ? 'NOT INDEXED' : '';
  const { last } = database.query('SELECT max(rowid) AS last FROM catalog_images').get() as {
    last: number;
  };
  await fillUnknownFileSizes(database, { outputsOnly, liveOnly }, scan);
  for (let start = 0; start < sizes.length; start += 500) {
    const batch = sizes.slice(start, start + 500);
    const scope = `content_sha256 IS NULL AND ${candidateSizes(`file_size_bytes IN (${batch.map(() => '?').join(', ')})`, scan)}
        ${outputsOnly ? "AND origin <> 'input'" : ''}
        ${liveOnly ? 'AND is_deleted = 0' : ''}`;
    const pending =
      database.query(`SELECT rowid, id, file_path, file_size_bytes FROM catalog_images ${scan}
      WHERE rowid > ? AND rowid <= ? AND ${scope} ORDER BY rowid LIMIT ?`);
    let cursor = 0;
    while (cursor < last) {
      const rows = pending.all(cursor, last, ...batch, CANDIDATE_BATCH) as (ContentCandidate & {
        rowid: number;
      })[];
      if (!rows.length) break;
      for (const row of rows) await hashCandidate(database, row);
      cursor = rows[rows.length - 1]!.rowid;
    }
    if (
      cursor &&
      database.query(`SELECT 1 FROM catalog_images ${scan} WHERE ${scope} LIMIT 1`).get(...batch)
    )
      throw new Error('The Library changed during the duplicate check. Try again.');
  }
}

/** Hash the selected Trash entries and their possible live matches before the restore command. */
export async function prepareRestoreHashes(database: ContentDatabase, ids: string[]) {
  const sizes = new Set<number>();
  for (let start = 0; start < ids.length; start += CANDIDATE_BATCH) {
    const batch = ids.slice(start, start + CANDIDATE_BATCH);
    const rows = database
      .query(`SELECT id, file_path, file_size_bytes, content_sha256 FROM catalog_images
      WHERE is_deleted = 1 AND id IN (${batch.map(() => '?').join(', ')})`)
      .all(...batch) as (ContentCandidate & { content_sha256: string | null })[];
    for (const row of rows) {
      if (row.content_sha256 === null) await hashCandidate(database, row);
      if (row.file_size_bytes) sizes.add(row.file_size_bytes);
    }
  }
  await prepareContentHashes(database, [...sizes], { liveOnly: true });
}

export interface ContentDuplicate {
  kind: ContentDuplicateKind;
  /** The Catalog Entry that already holds these bytes. */
  id: string;
  workspaceId: string;
}

/**
 * Finds the Catalog Entry that already holds these bytes, in this order: a live entry of the
 * workspace, an archived (Trash) entry of the workspace, a live entry of another workspace.
 * `outputsOnly` ignores Input entries (Create references), so an output import never links to one.
 */
export function findContentDuplicate(
  database: ContentDatabase,
  {
    sha256,
    workspaceId,
    outputsOnly = false,
    excludeId = null,
    modelSha256,
  }: {
    /** One or more hashes of the same image (a reference's source bytes and its stored file). */
    sha256: string | string[];
    workspaceId: string;
    outputsOnly?: boolean;
    excludeId?: string | null;
    /** When set, only an entry with this Model Attachment (null: none) counts (ADR 0023). */
    modelSha256?: string | null;
  },
): ContentDuplicate | null {
  const hashes = [...new Set([sha256].flat().filter(Boolean))];
  if (hashes.length === 0) return null;
  const originClause = outputsOnly ? "AND origin <> 'input'" : '';
  const modelClause =
    modelSha256 === undefined
      ? ''
      : `AND COALESCE((SELECT attachment.sha256 FROM catalog_attachments attachment
          WHERE attachment.catalog_id = catalog_images.id AND attachment.kind = 'model'), '') = ?`;
  const row = database
    .query(
      `SELECT id, COALESCE(workspace_id, 'default') AS workspace_id, is_deleted
       FROM catalog_images
       WHERE content_sha256 IN (${hashes.map(() => '?').join(', ')}) ${originClause} ${modelClause}
         AND id <> ?
         AND (COALESCE(workspace_id, 'default') = ? OR is_deleted = 0)
       ORDER BY COALESCE(workspace_id, 'default') = ? DESC, is_deleted ASC, created_at ASC, id ASC
       LIMIT 1`,
    )
    .get(
      ...hashes,
      ...(modelSha256 === undefined ? [] : [modelSha256 ?? '']),
      excludeId ?? '',
      workspaceId,
      workspaceId,
    ) as {
    id: string;
    workspace_id: string;
    is_deleted: number;
  } | null;
  if (!row) return null;
  const kind: ContentDuplicateKind =
    row.workspace_id !== workspaceId ? 'other_workspace' : row.is_deleted ? 'trash' : 'workspace';
  return { kind, id: row.id, workspaceId: row.workspace_id };
}

function setContentSha256(database: ContentDatabase, id: string, sha256: string) {
  database
    .query('UPDATE catalog_images SET content_sha256 = ? WHERE id = ? AND content_sha256 IS NULL')
    .run(sha256, id);
}

/** The entry's Content Identity, hashing its file now when an older row has none. */
export function readContentSha256(database: ContentDatabase, id: string) {
  const row = database
    .query('SELECT content_sha256, file_path FROM catalog_images WHERE id = ?')
    .get(id) as { content_sha256: string | null; file_path: string } | null;
  if (!row) return '';
  if (row.content_sha256 !== null) return row.content_sha256;
  const sha256 = hashFileContentSync(row.file_path);
  setContentSha256(database, id, sha256);
  return sha256;
}

/**
 * One bounded backfill step for one workspace: hashes up to `limit` rows that have no Content
 * Identity yet, live entries first. Never runs at startup; the duplicate scan calls it.
 */
export async function backfillContentHashes(
  database: ContentDatabase,
  { workspaceId, limit = CONTENT_BACKFILL_LIMIT }: { workspaceId: string; limit?: number },
) {
  const scope = "COALESCE(workspace_id, 'default') = ?";
  const many = database
    .query(
      `SELECT 1 FROM catalog_images WHERE ${scope} AND content_sha256 IS NULL LIMIT 1 OFFSET 1024`,
    )
    .get(workspaceId);
  const rows = database
    .query(
      `SELECT id, file_path, file_size_bytes FROM catalog_images ${many ? 'INDEXED BY idx_catalog_workspace_key_deleted_created_desc' : ''} WHERE ${scope} AND content_sha256 IS NULL
       ORDER BY is_deleted ASC, created_at DESC, id ASC LIMIT ?`,
    )
    .all(
      workspaceId,
      Math.min(CONTENT_BACKFILL_LIMIT, Math.max(1, Math.floor(limit))),
    ) as ContentCandidate[];
  let hashedNow = 0;
  for await (const row of catalogBatch('hash', rows)) {
    try {
      await hashCandidate(database, row);
      hashedNow += 1;
    } catch {
      // A file that changed while it was read stays pending; it must not stop the whole scan.
    }
  }
  const { pending } = database
    .query(
      `SELECT COUNT(*) AS pending FROM catalog_images WHERE ${scope} AND content_sha256 IS NULL`,
    )
    .get(workspaceId) as { pending: number };
  return { hashedNow, pending };
}
