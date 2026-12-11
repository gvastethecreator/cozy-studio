import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Database } from 'bun:sqlite';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getCatalogImage, moveCatalogImageFile } from './catalog';
import {
  beginFileMove,
  createFileMoveOperation,
  recoverCatalogFileMoves,
  undoFileMoveOperation,
} from './catalogFileMoves';
import { openTestDatabase } from './db/testDatabase';
import { createWorkspaceInDb, listWorkspacesFromDb, updateWorkspaceInDb } from './db/workspaces';
import { renameWorkspaceWithFolder, workspaceFolderTarget } from './workspaceFolders';
import { workspaceOutputSlugMap } from './outputOrganization';

const testDb = vi.hoisted(() => ({ current: undefined as Database | undefined }));
vi.mock('./db/connection', () => ({ getDb: (db?: Database) => db ?? testDb.current }));

let root: string;
beforeEach(() => {
  root = mkdtempSync(path.join(os.tmpdir(), 'studio-file-moves-'));
  testDb.current = openTestDatabase();
  testDb.current
    .query(
      `INSERT INTO libraries (id, name, path, is_default, created_at, kind)
       VALUES ('out', 'Output', ?, 0, '2026-12-10T00:00:00.000Z', 'output')`,
    )
    .run(root);
});
afterEach(() => {
  testDb.current = undefined;
  rmSync(root, { recursive: true, force: true });
});

function seedImage(id: string, relativePath: string, workspaceId = 'default') {
  const filePath = path.join(root, relativePath);
  mkdirSync(path.dirname(filePath), { recursive: true });
  writeFileSync(filePath, id);
  testDb
    .current!.query(
      `INSERT INTO catalog_images (id, library_id, file_path, public_url, mime_type, workspace_id, created_at)
       VALUES (?, 'out', ?, '/library/out/x.png', 'image/png', ?, '2026-12-10T00:00:00.000Z')`,
    )
    .run(id, filePath, workspaceId);
  return filePath;
}

const moveState = () =>
  (
    testDb.current!.query('SELECT state FROM catalog_file_moves ORDER BY id').all() as {
      state: string;
    }[]
  ).map((row) => row.state);

describe('File Move Log', () => {
  it('puts back a file whose move a crash left without its catalog commit', () => {
    const from = seedImage('a', 'a.png');
    const to = path.join(root, 'default', 'a.png');
    // The state a stop leaves after the rename and before the rows commit.
    beginFileMove({ imageId: 'a', fromPath: from, toPath: to });
    mkdirSync(path.dirname(to));
    renameSync(from, to);

    expect(recoverCatalogFileMoves()).toEqual({ rolledBack: 1, unresolved: [] });
    expect(readFileSync(from, 'utf8')).toBe('a');
    expect(existsSync(to)).toBe(false);
    expect(getCatalogImage('a')?.filePath).toBe(from);
    expect(moveState()).toEqual(['rolled_back']);
  });

  it('undoes a bulk move and leaves an image that moved again where it is', () => {
    const a = seedImage('a', 'a.png');
    const b = seedImage('b', 'b.png');
    const operationId = createFileMoveOperation('workspace-folders', null);
    moveCatalogImageFile('a', path.join(root, 'default', 'a.png'), { operationId });
    moveCatalogImageFile('b', path.join(root, 'default', 'b.png'), { operationId });
    moveCatalogImageFile('b', path.join(root, 'elsewhere', 'b.png'));
    expect(moveState()).toEqual(['done', 'done', 'done']);

    const undo = undoFileMoveOperation(operationId, {
      moveFile: (id, targetPath, undoId) =>
        moveCatalogImageFile(id, targetPath, { operationId: undoId }),
    });
    expect(undo).toMatchObject({ movedCount: 1, skipped: [{ id: 'b', reason: 'moved_since' }] });
    expect(getCatalogImage('a')?.filePath).toBe(a);
    expect(readFileSync(a, 'utf8')).toBe('a');
    expect(getCatalogImage('b')?.filePath).not.toBe(b);
    expect(undoFileMoveOperation(operationId, { moveFile: () => null })).toEqual({
      error: 'already_undone',
    });
  });

  it('moves a renamed workspace folder, so Move images never nests the old one', () => {
    const database = testDb.current!;
    createWorkspaceInDb(database, { id: 'ws', name: 'Old name' });
    const before = seedImage('a', path.join('Old-name', '2026-12-10', 'a.png'), 'ws');
    const layout = () => ({
      libraryId: 'out',
      rootPath: root,
      slugs: workspaceOutputSlugMap(listWorkspacesFromDb(database)),
    });
    const rename = (name: string, failOn?: string) =>
      renameWorkspaceWithFolder(
        'ws',
        { name },
        {
          layout: layout(),
          outputRoot: root,
          listWorkspaces: () => listWorkspacesFromDb(database),
          listLiveImages: () => [getCatalogImage('a')!],
          updateWorkspace: (id, patch) => updateWorkspaceInDb(database, id, patch),
          moveFile: (id, targetPath, operationId) => {
            if (failOn && targetPath.includes(failOn)) throw new Error('EBUSY');
            return moveCatalogImageFile(id, targetPath, { operationId });
          },
          createOperation: (id) => createFileMoveOperation('workspace-rename', id),
          discardOperation: () => {},
        },
      );

    // A file that cannot move keeps the name and the folder.
    expect(rename('Locked', 'Locked')).toMatchObject({ failed: [{ id: 'a' }] });
    expect(listWorkspacesFromDb(database).find((w) => w.id === 'ws')).toMatchObject({
      name: 'Old name',
      folderName: 'Old-name',
    });

    expect(rename('New name')).toMatchObject({ name: 'New name', folderName: 'New-name' });
    const moved = path.join(root, 'New-name', '2026-12-10', 'a.png');
    expect(getCatalogImage('a')?.filePath).toBe(moved);
    expect(readFileSync(moved, 'utf8')).toBe('a');
    expect(existsSync(path.dirname(before))).toBe(false);
    expect(workspaceFolderTarget(getCatalogImage('a')!, layout())).toBeNull();
  });
});
