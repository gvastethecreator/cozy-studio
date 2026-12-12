import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import type { SqliteDatabase } from './storageAudit';
import type { ContentDuplicateKind } from '../../../packages/shared/src';

/**
 * Content Identity: the SHA-256 of a Catalog Entry's file, stored in `catalog_images.content_sha256`.
 * NULL means not hashed yet and '' means the file could not be read. Imports and Trash restores
 * check it per workspace (ADR 0006, ADR 0012) so the same bytes never become a second entry.
 */

/** Only queries: the Studio database and the storage maintenance script's handle both fit. */
type ContentDatabase = Pick<SqliteDatabase, 'query'>;

/** Old rows hashed on demand per check: candidates of the same byte size, never the whole Library. */
const LAZY_CANDIDATE_LIMIT = 32;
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
    return existsSync(filePath) ? sha256Hex(await readFile(filePath)) : '';
  } catch {
    return '';
  }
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
    fileSizeBytes,
    workspaceId,
    outputsOnly = false,
    excludeId = null,
  }: {
    /** One or more hashes of the same image (a reference's source bytes and its stored file). */
    sha256: string | string[];
    /** Sizes of those bytes, so old rows of the same size are hashed first. */
    fileSizeBytes: number | number[];
    workspaceId: string;
    outputsOnly?: boolean;
    excludeId?: string | null;
  },
): ContentDuplicate | null {
  const hashes = [...new Set([sha256].flat().filter(Boolean))];
  if (hashes.length === 0) return null;
  const sizes = [...new Set([fileSizeBytes].flat().filter((size) => size > 0))];
  const originClause = outputsOnly ? "AND origin <> 'input'" : '';
  if (sizes.length > 0) {
    const unhashed = database
      .query(
        `SELECT id, file_path FROM catalog_images
         WHERE content_sha256 IS NULL AND file_size_bytes IN (${sizes.map(() => '?').join(', ')})
           ${originClause}
         ORDER BY COALESCE(workspace_id, 'default') = ? DESC, is_deleted ASC, created_at ASC
         LIMIT ?`,
      )
      .all(...sizes, workspaceId, LAZY_CANDIDATE_LIMIT) as Array<{ id: string; file_path: string }>;
    for (const row of unhashed)
      setContentSha256(database, row.id, hashFileContentSync(row.file_path));
  }
  const row = database
    .query(
      `SELECT id, COALESCE(workspace_id, 'default') AS workspace_id, is_deleted
       FROM catalog_images
       WHERE content_sha256 IN (${hashes.map(() => '?').join(', ')}) ${originClause}
         AND id <> ?
         AND (COALESCE(workspace_id, 'default') = ? OR is_deleted = 0)
       ORDER BY COALESCE(workspace_id, 'default') = ? DESC, is_deleted ASC, created_at ASC, id ASC
       LIMIT 1`,
    )
    .get(...hashes, excludeId ?? '', workspaceId, workspaceId) as {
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
  const rows = database
    .query(
      `SELECT id, file_path FROM catalog_images WHERE ${scope} AND content_sha256 IS NULL
       ORDER BY is_deleted ASC, created_at DESC, id ASC LIMIT ?`,
    )
    .all(workspaceId, Math.min(CONTENT_BACKFILL_LIMIT, Math.max(1, Math.floor(limit)))) as Array<{
    id: string;
    file_path: string;
  }>;
  for (const row of rows) setContentSha256(database, row.id, await hashFileContent(row.file_path));
  const { pending } = database
    .query(
      `SELECT COUNT(*) AS pending FROM catalog_images WHERE ${scope} AND content_sha256 IS NULL`,
    )
    .get(workspaceId) as { pending: number };
  return { hashedNow: rows.length, pending };
}
