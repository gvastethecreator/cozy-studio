import { catalogBatch } from './catalogBatch';
import { serverText, withServerText } from '../../../packages/shared/src/serverMessages';
import { dirname, resolve } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import {
  constants,
  copyFileSync,
  existsSync,
  readFileSync,
  renameSync,
  lstatSync,
  unlinkSync,
} from 'node:fs';
import type { Database } from 'bun:sqlite';
import { getDb } from './db/connection';

/**
 * The File Move Log (ADR 0018). Each Catalog Entry file move writes a `pending` row before the
 * file moves; the catalog rows and the `done` mark commit together. Startup puts back every file
 * whose move never committed, so a row always names the real file.
 */

export type FileMoveOperationKind =
  | 'workspace-folders'
  | 'workspace-rename'
  | 'collection-folders'
  | 'collection-folders-apply'
  | 'collection-rename'
  | 'rename'
  | 'undo';

export interface FileMoveUndoResult {
  operationId: string;
  movedCount: number;
  skipped: { id: string; reason: 'gone' | 'trashed' | 'moved_since' | 'path_taken' | 'failed' }[];
  /** A rename's titles put back; a title changed since keeps its new value. */
  titleCount?: number;
}

export interface FileMoveRecoveryResult {
  rolledBack: number;
  /** Moves whose files Studio could not put back; both paths stay for the user to check. */
  unresolved: { imageId: string; fromPath: string; toPath: string }[];
}

type FileMoveScope = string;

const fileMoveRunning = new Set<FileMoveScope>();
const fileMoveWaiting: { scope: FileMoveScope; start: () => void }[] = [];

function fileMoveScopesConflict(left: FileMoveScope, right: FileMoveScope) {
  return left === right || left === '@all' || right === '@all';
}

function pumpFileMoveQueue() {
  // FIFO also protects a waiting Library-wide move from starvation; independent workspaces may
  // run together only when they are first in line.
  while (fileMoveWaiting.length) {
    const waiter = fileMoveWaiting[0]!;
    if ([...fileMoveRunning].some((scope) => fileMoveScopesConflict(scope, waiter.scope))) break;
    fileMoveWaiting.shift();
    fileMoveRunning.add(waiter.scope);
    waiter.start();
  }
}

/**
 * Runs overlapping file moves one at a time. `null` is the Library-wide scope: it overlaps every
 * workspace, while operations in different workspaces can still run together.
 */
export function serializeCatalogFileMoves<T>(
  workspaceId: string | null,
  work: () => T | Promise<T>,
): Promise<T> {
  const scope = workspaceId ?? '@all';
  return new Promise<T>((resolve, reject) => {
    fileMoveWaiting.push({
      scope,
      start: () => {
        void (async () => {
          try {
            resolve(await work());
          } catch (error) {
            reject(error);
          } finally {
            fileMoveRunning.delete(scope);
            pumpFileMoveQueue();
          }
        })();
      },
    });
    pumpFileMoveQueue();
  });
}

/** Image ids can span workspaces, or change workspace behind a pending cross-workspace move. */
export function serializeImageFileMoves<T>(
  imageIds: readonly string[],
  db: Database,
  work: () => T | Promise<T>,
) {
  if (
    !imageIds.length ||
    fileMoveRunning.has('@all') ||
    fileMoveWaiting.some(({ scope }) => scope === '@all')
  )
    return serializeCatalogFileMoves(null, work);
  const scopes = db
    .query<{ id: string }, string[]>(
      `SELECT DISTINCT COALESCE(workspace_id, 'default') AS id FROM catalog_images
       WHERE id IN (${imageIds.map(() => '?').join(', ')}) LIMIT 2`,
    )
    .all(...imageIds);
  return serializeCatalogFileMoves(scopes.length === 1 ? scopes[0]!.id : null, work);
}

function now() {
  return new Date().toISOString();
}

function sameFileBytes(left: string, right: string) {
  const hash = (filePath: string) =>
    createHash('sha256').update(readFileSync(filePath)).digest('hex');
  return hash(left) === hash(right);
}

/** True when `copy` holds the first bytes of `source`: a whole or a stopped copy of it. */
function isCopyPrefix(source: string, copy: string) {
  const copied = readFileSync(copy);
  const original = readFileSync(source);
  return copied.length <= original.length && original.subarray(0, copied.length).equals(copied);
}

export function fileMoveFailure(error: unknown) {
  const code = (error as NodeJS.ErrnoException)?.code;
  if (code === 'EBUSY') return 'Close the file in the other program and try again.';
  if (code === 'EPERM' || code === 'EACCES')
    return 'Close the file if it is open and check write access to both folders.';
  return error instanceof Error ? error.message : String(error);
}

/** Renames on one volume. Across volumes it copies, compares SHA-256 and only then deletes. */
export function moveFileOnDisk(fromPath: string, toPath: string) {
  if (existsSync(toPath))
    throw withServerText(
      new Error('A file already exists at the target path.'),
      serverText('library.exists'),
    );
  try {
    renameSync(fromPath, toPath);
    return;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EXDEV') throw error;
  }
  try {
    copyFileSync(fromPath, toPath, constants.COPYFILE_EXCL);
  } catch (error) {
    try {
      unlinkSync(toPath);
    } catch {
      // Best-effort cleanup of a partial copy.
    }
    throw error;
  }
  if (!sameFileBytes(fromPath, toPath)) {
    unlinkSync(toPath);
    throw withServerText(
      new Error('The copied file did not match the original. Nothing moved.'),
      serverText('library.copy'),
    );
  }
  try {
    unlinkSync(fromPath);
  } catch (error) {
    try {
      unlinkSync(toPath);
    } catch {
      // Best-effort cleanup of the newly created copy.
    }
    throw error;
  }
}

export function createFileMoveOperation(
  kind: FileMoveOperationKind,
  workspaceId: string | null,
  db?: Database,
) {
  const id = `file-moves-${randomUUID()}`;
  getDb(db)
    .query(
      'INSERT INTO catalog_file_move_operations (id, kind, workspace_id, created_at) VALUES (?, ?, ?, ?)',
    )
    .run(id, kind, workspaceId, now());
  return id;
}

/** Drops an operation that moved nothing and renamed no title, so the log keeps only real work. */
export function discardEmptyFileMoveOperation(id: string, db?: Database) {
  getDb(db)
    .query(
      `DELETE FROM catalog_file_move_operations WHERE id = ?
       AND NOT EXISTS (SELECT 1 FROM catalog_file_moves WHERE operation_id = ? AND state = 'done')
       AND NOT EXISTS (SELECT 1 FROM catalog_title_changes WHERE operation_id = ?)`,
    )
    .run(id, id, id);
}

/** Sets an image's title and logs the change under a rename operation, in one unit. */
export function recordTitleChange(
  input: { operationId: string; imageId: string; fromTitle: string | null; toTitle: string | null },
  db?: Database,
) {
  const database = getDb(db);
  database.transaction(() => {
    database
      .query('UPDATE catalog_images SET title = ? WHERE id = ?')
      .run(input.toTitle, input.imageId);
    database
      .query(
        `INSERT INTO catalog_title_changes (operation_id, image_id, from_title, to_title, created_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(input.operationId, input.imageId, input.fromTitle, input.toTitle, now());
  })();
}

// Called inside the same transaction on a normal purge and on recovery after unlink.
export function deletePurgedEntry(db: Database, id: string, file: string) {
  const row = db
    .query<
      {
        job_id: string | null;
        root: string;
        deleted_from_path: string | null;
        source: string | null;
        relative: string | null;
      },
      [string, string]
    >(`SELECT job_id, libraries.path AS root, deleted_from_path,
    CASE WHEN json_valid(generation_config) THEN json_extract(generation_config, '$.importedFromExternalOutputSource.sourceId') END AS source,
    CASE WHEN json_valid(generation_config) THEN json_extract(generation_config, '$.importedFromExternalOutputSource.relativePath') END AS relative
    FROM catalog_images JOIN libraries ON libraries.id = library_id
    WHERE catalog_images.id = ? AND is_deleted = 1 AND file_path = ?`)
    .get(id, file);
  if (!row) return;
  if (row.source && row.relative)
    db.query(
      'DELETE FROM external_import_index WHERE source_id = ? AND relative_path = ? AND catalog_image_id = ?',
    ).run(row.source, row.relative, id);
  // Job assets still name the original file while it is in Trash. A job can have several outputs.
  if (row.job_id && row.deleted_from_path)
    db.query('DELETE FROM assets WHERE job_id = ? AND file_path = ?').run(
      row.job_id,
      resolve(row.root, row.deleted_from_path),
    );
  db.query('DELETE FROM catalog_images WHERE id = ?').run(id);
}

/** A purge has no destination. Record intent before unlinking the last copy. */
export function beginFilePurge(imageId: string, filePath: string, db: Database) {
  return Number(
    db
      .query(`INSERT INTO catalog_file_moves (image_id, from_path, to_path, state, created_at)
    VALUES (?, ?, '', 'purging', ?)`)
      .run(imageId, filePath, now()).lastInsertRowid,
  );
}

export function beginFileMove(
  input: { imageId: string; fromPath: string; toPath: string; operationId?: string | null },
  db?: Database,
) {
  const result = getDb(db)
    .query(
      `INSERT INTO catalog_file_moves (operation_id, image_id, from_path, to_path, state, created_at)
       VALUES (?, ?, ?, ?, 'pending', ?)`,
    )
    .run(input.operationId ?? null, input.imageId, input.fromPath, input.toPath, now());
  return Number(result.lastInsertRowid);
}

/** Runs inside the transaction that repoints the catalog rows. */
export function finishFileMove(
  moveId: number,
  state: 'done' | 'rolled_back' | 'failed',
  db?: Database,
) {
  getDb(db)
    .query('UPDATE catalog_file_moves SET state = ?, finished_at = ? WHERE id = ?')
    .run(state, now(), moveId);
}

/**
 * Startup repair. A `pending` move never committed, so the catalog row still names `from_path`:
 * a file found only at `to_path` goes back, and a finished cross-volume copy is removed when its
 * bytes match. Studio never deletes the only copy of a file.
 */
export function recoverCatalogFileMoves(db?: Database): FileMoveRecoveryResult {
  const database = getDb(db);
  // Never unlink anything on recovery. Finish only an authorized purge whose file
  // is already gone and whose Trash directory is still accessible.
  const purges = database
    .query("SELECT id, image_id, from_path FROM catalog_file_moves WHERE state = 'purging'")
    .all() as {
    id: number;
    image_id: string;
    from_path: string;
  }[];
  for (const purge of purges) {
    try {
      const present = lstatSync(purge.from_path, { throwIfNoEntry: false });
      if (!present && !lstatSync(dirname(purge.from_path)).isDirectory()) continue;
      database.transaction(() => {
        if (!present) deletePurgedEntry(database, purge.image_id, purge.from_path);
        finishFileMove(purge.id, present ? 'rolled_back' : 'done', database);
      })();
    } catch {
      // An offline drive or inaccessible directory is not evidence of deletion.
    }
  }
  const pending = database
    .query(
      `SELECT move.id, move.image_id, move.from_path, move.to_path, image.file_path
       FROM catalog_file_moves AS move
       LEFT JOIN catalog_images AS image ON image.id = move.image_id
       WHERE move.state = 'pending' ORDER BY move.id DESC`,
    )
    .all() as {
    id: number;
    image_id: string;
    from_path: string;
    to_path: string;
    file_path: string | null;
  }[];
  const result: FileMoveRecoveryResult = { rolledBack: 0, unresolved: [] };
  for (const move of pending) {
    if (move.file_path === move.to_path) {
      // The rows did commit; only the mark is missing.
      finishFileMove(move.id, 'done', database);
      continue;
    }
    const unresolved = () => {
      finishFileMove(move.id, 'failed', database);
      result.unresolved.push({
        imageId: move.image_id,
        fromPath: move.from_path,
        toPath: move.to_path,
      });
    };
    // Another change named a third path; Studio leaves both files alone.
    if (move.file_path !== move.from_path) {
      unresolved();
      continue;
    }
    const atFrom = existsSync(move.from_path);
    const atTo = existsSync(move.to_path);
    try {
      if (atTo && !atFrom) moveFileOnDisk(move.to_path, move.from_path);
      else if (atTo && atFrom) {
        // A cross-volume copy that stopped before the source was deleted (complete or partial).
        // Any other file at the target is not Studio's to remove.
        if (!isCopyPrefix(move.from_path, move.to_path)) throw new Error('Two different files.');
        unlinkSync(move.to_path);
      } else if (!atFrom) throw new Error('The file is missing.');
      finishFileMove(move.id, 'rolled_back', database);
      result.rolledBack += 1;
    } catch {
      unresolved();
    }
  }
  return result;
}

/**
 * Moves each file of an operation back, newest move first. An image that moved again, went to the
 * Trash, or whose old path is taken stays where it is and is reported.
 */
export async function undoFileMoveOperation(
  operationId: string,
  {
    moveFile,
    afterMove,
    db,
  }: {
    moveFile: (id: string, targetPath: string, operationId: string) => unknown;
    /** Runs with the path a file left, such as to remove the folder it emptied. */
    afterMove?: (vacatedPath: string) => void;
    db?: Database;
  },
): Promise<
  FileMoveUndoResult | { error: 'unknown_operation' | 'already_undone' | 'not_undoable' }
> {
  const database = getDb(db);
  const readOperation = () =>
    database
      .query('SELECT kind, workspace_id, undone_at FROM catalog_file_move_operations WHERE id = ?')
      .get(operationId) as {
      kind: string;
      workspace_id: string | null;
      undone_at: string | null;
    } | null;
  const firstRead = readOperation();
  if (!firstRead) return { error: 'unknown_operation' };
  return serializeCatalogFileMoves(firstRead.workspace_id, async () => {
    const operation = readOperation();
    if (!operation) return { error: 'unknown_operation' } as const;
    if (operation.undone_at) return { error: 'already_undone' } as const;
    // A workspace or collection rename is undone by renaming again, which also restores the folder
    // name. Moves that follow an organize are undone with that organize change. An image rename
    // puts back its file names and titles.
    if (!['workspace-folders', 'collection-folders-apply', 'rename'].includes(operation.kind))
      return { error: 'not_undoable' } as const;
    const moves = database
      .query(
        `SELECT image_id, from_path, to_path FROM catalog_file_moves
         WHERE operation_id = ? AND state = 'done' ORDER BY id DESC`,
      )
      .all(operationId) as { image_id: string; from_path: string; to_path: string }[];
    const readImage = database.query(
      'SELECT file_path, is_deleted FROM catalog_images WHERE id = ?',
    );
    const undoId = createFileMoveOperation('undo', operation.workspace_id, database);
    const result: FileMoveUndoResult = { operationId: undoId, movedCount: 0, skipped: [] };
    // Rename logs are consecutive per image, including the two moves for a
    // case-only change. Restore the matching title before yielding that image.
    const undoMove = (move: (typeof moves)[number]) => {
      const skip = (reason: FileMoveUndoResult['skipped'][number]['reason']) =>
        result.skipped.push({ id: move.image_id, reason });
      // Read after each move: one image can move twice in an operation, such as a case-only rename.
      const image = readImage.get(move.image_id) as {
        file_path: string;
        is_deleted: number;
      } | null;
      if (!image) skip('gone');
      else if (image.is_deleted) skip('trashed');
      else if (image.file_path !== move.to_path) skip('moved_since');
      else if (existsSync(move.from_path)) skip('path_taken');
      else {
        try {
          moveFile(move.image_id, move.from_path, undoId);
          result.movedCount += 1;
          afterMove?.(move.to_path);
        } catch {
          skip('failed');
        }
      }
    };
    if (operation.kind === 'rename') {
      const changes = database
        .query<{ image_id: string; from_title: string | null; to_title: string | null }, [string]>(
          'SELECT image_id, from_title, to_title FROM catalog_title_changes WHERE operation_id = ? ORDER BY id DESC',
        )
        .all(operationId);
      function byImage<T extends { image_id: string }>(rows: T[]) {
        const groups = new Map<string, T[]>();
        for (const row of rows) {
          const group = groups.get(row.image_id);
          if (group) group.push(row);
          else groups.set(row.image_id, [row]);
        }
        return groups;
      }
      const titles = byImage(changes);
      const files = byImage(moves);
      const ids = new Set([...files.keys(), ...titles.keys()]);
      const restore = database.query(
        'UPDATE catalog_images SET title = ? WHERE id = ? AND title IS ?',
      );
      result.titleCount = 0;
      for await (const id of catalogBatch('undo', [...ids])) {
        for (const move of files.get(id) ?? []) undoMove(move);
        for (const change of titles.get(id) ?? [])
          result.titleCount += restore.run(change.from_title, id, change.to_title).changes;
      }
    } else {
      for await (const move of catalogBatch('undo', moves)) undoMove(move);
    }
    database
      .query('UPDATE catalog_file_move_operations SET undone_at = ? WHERE id = ?')
      .run(now(), operationId);
    discardEmptyFileMoveOperation(undoId, database);
    return result;
  });
}
