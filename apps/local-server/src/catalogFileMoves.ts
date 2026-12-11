import { createHash, randomUUID } from 'node:crypto';
import { constants, copyFileSync, existsSync, readFileSync, renameSync, unlinkSync } from 'node:fs';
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
  | 'undo';

export interface FileMoveUndoResult {
  operationId: string;
  movedCount: number;
  skipped: { id: string; reason: 'gone' | 'trashed' | 'moved_since' | 'path_taken' | 'failed' }[];
}

export interface FileMoveRecoveryResult {
  rolledBack: number;
  /** Moves whose files Studio could not put back; both paths stay for the user to check. */
  unresolved: { imageId: string; fromPath: string; toPath: string }[];
}

function now() {
  return new Date().toISOString();
}

function sameFileBytes(left: string, right: string) {
  const hash = (filePath: string) =>
    createHash('sha256').update(readFileSync(filePath)).digest('hex');
  return hash(left) === hash(right);
}

/** Renames on one volume. Across volumes it copies, compares SHA-256 and only then deletes. */
export function moveFileOnDisk(fromPath: string, toPath: string) {
  try {
    renameSync(fromPath, toPath);
    return;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EXDEV') throw error;
  }
  copyFileSync(fromPath, toPath, constants.COPYFILE_EXCL);
  if (!sameFileBytes(fromPath, toPath)) {
    unlinkSync(toPath);
    throw new Error('The copied file did not match the original. Nothing moved.');
  }
  unlinkSync(fromPath);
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

/** Drops an operation that moved nothing, so the log keeps only real work. */
export function discardEmptyFileMoveOperation(id: string, db?: Database) {
  getDb(db)
    .query(
      `DELETE FROM catalog_file_move_operations WHERE id = ?
       AND NOT EXISTS (SELECT 1 FROM catalog_file_moves WHERE operation_id = ? AND state = 'done')`,
    )
    .run(id, id);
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
      if (atTo && !atFrom) renameSync(move.to_path, move.from_path);
      else if (atTo && atFrom) {
        // A cross-volume copy that stopped before the source was deleted.
        if (!sameFileBytes(move.from_path, move.to_path)) throw new Error('Two different files.');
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
export function undoFileMoveOperation(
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
): FileMoveUndoResult | { error: 'unknown_operation' | 'already_undone' | 'not_undoable' } {
  const database = getDb(db);
  const operation = database
    .query('SELECT kind, workspace_id, undone_at FROM catalog_file_move_operations WHERE id = ?')
    .get(operationId) as {
    kind: string;
    workspace_id: string | null;
    undone_at: string | null;
  } | null;
  if (!operation) return { error: 'unknown_operation' };
  if (operation.undone_at) return { error: 'already_undone' };
  // A rename is undone by renaming again, which also restores the folder name. Moves that follow an
  // organize are undone with that organize change.
  if (operation.kind !== 'workspace-folders' && operation.kind !== 'collection-folders-apply')
    return { error: 'not_undoable' };
  const moves = database
    .query(
      `SELECT move.image_id, move.from_path, move.to_path, image.file_path, image.is_deleted
       FROM catalog_file_moves AS move
       LEFT JOIN catalog_images AS image ON image.id = move.image_id
       WHERE move.operation_id = ? AND move.state = 'done' ORDER BY move.id DESC`,
    )
    .all(operationId) as {
    image_id: string;
    from_path: string;
    to_path: string;
    file_path: string | null;
    is_deleted: number | null;
  }[];
  const undoId = createFileMoveOperation('undo', operation.workspace_id, database);
  const result: FileMoveUndoResult = { operationId: undoId, movedCount: 0, skipped: [] };
  for (const move of moves) {
    const skip = (reason: FileMoveUndoResult['skipped'][number]['reason']) =>
      result.skipped.push({ id: move.image_id, reason });
    if (move.file_path === null) skip('gone');
    else if (move.is_deleted) skip('trashed');
    else if (move.file_path !== move.to_path) skip('moved_since');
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
  }
  database
    .query('UPDATE catalog_file_move_operations SET undone_at = ? WHERE id = ?')
    .run(now(), operationId);
  discardEmptyFileMoveOperation(undoId, database);
  return result;
}
