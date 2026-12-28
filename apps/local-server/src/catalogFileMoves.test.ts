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

import {
  collectionFolderName,
  formatOutputRelativePath,
} from '../../../packages/shared/src/outputLayout';
import { createExtensionCatalogBackend } from './extensions/host/catalogBackend';
import {
  getCatalogImage,
  listLiveFolderImages,
  moveCatalogImageFile,
  restoreCatalogImage,
  softDeleteCatalogImage,
  updateCatalogImage,
} from './catalog';
import {
  addImageToNamedCollection,
  collectionChangedImageIds,
  deleteCatalogCollection,
  organizeCatalogImages,
  readCollectionFolderName,
  readCollectionFolderNames,
  undoCatalogOrganize,
  updateCatalogCollection,
} from './catalogCollections';
import {
  applyCollectionFolderMoves,
  planCollectionFolderMoves,
  readCollectionFolderMembers,
  removeEmptyCollectionFolders,
  renameCollectionWithFolder,
  setFolderCollection,
  syncCollectionFolderFiles,
} from './collectionFolders';
import {
  beginFileMove,
  beginFilePurge,
  createFileMoveOperation,
  discardEmptyFileMoveOperation,
  recoverCatalogFileMoves,
  undoFileMoveOperation,
} from './catalogFileMoves';
import { applyCatalogRename, previewCatalogRename, undoCatalogRename } from './catalogRename';
import { undoWorkspaceMoves } from './workspaceMoveUndo';
import { openTestDatabase } from './db/testDatabase';
import { createWorkspaceInDb, listWorkspacesFromDb, updateWorkspaceInDb } from './db/workspaces';
import {
  applyWorkspaceFolders,
  renameWorkspaceWithFolder,
  workspaceFolderTarget,
} from './workspaceFolders';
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

  it('undoes a bulk move and leaves an image that moved again where it is', async () => {
    const a = seedImage('a', 'a.png');
    const b = seedImage('b', 'b.png');
    const operationId = createFileMoveOperation('workspace-folders', null);
    moveCatalogImageFile('a', path.join(root, 'default', 'a.png'), { operationId });
    moveCatalogImageFile('b', path.join(root, 'default', 'b.png'), { operationId });
    moveCatalogImageFile('b', path.join(root, 'elsewhere', 'b.png'));
    expect(moveState()).toEqual(['done', 'done', 'done']);

    const undo = await undoFileMoveOperation(operationId, {
      moveFile: (id, targetPath, undoId) =>
        moveCatalogImageFile(id, targetPath, { operationId: undoId }),
    });
    expect(undo).toMatchObject({ movedCount: 1, skipped: [{ id: 'b', reason: 'moved_since' }] });
    expect(getCatalogImage('a')?.filePath).toBe(a);
    expect(readFileSync(a, 'utf8')).toBe('a');
    expect(getCatalogImage('b')?.filePath).not.toBe(b);
    await expect(undoFileMoveOperation(operationId, { moveFile: () => null })).resolves.toEqual({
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

  it('files an image in its Folder Collection and repoints every path a move leaves behind', async () => {
    const database = testDb.current!;
    createWorkspaceInDb(database, { id: 'ws', name: 'Heroes' });
    createWorkspaceInDb(database, { id: 'other', name: 'Villains' });
    expect(collectionFolderName('a'.repeat(59) + '🦊')).toBe('a'.repeat(59));
    expect(collectionFolderName('Characters/Heroes', ['characters-heroes'])).toBe(
      'Characters-Heroes-2',
    );

    // A generation filed into a new collection captures its folder and keeps it on the collection.
    const folder = readCollectionFolderName(database, 'ws', 'Characters/Heroes')!;
    const relative = formatOutputRelativePath(
      { subfolderTokens: ['workspace', 'date'], fileNameTemplate: '{jobId}' },
      {
        jobId: 'job',
        workspaceSlug: 'Heroes',
        collectionFolder: folder,
        providerId: null,
        model: null,
        recipeId: null,
        extension: 'png',
        createdAt: new Date('2026-12-10T12:00:00Z'),
      },
    );
    expect(relative.split(/[\\/]/)).toEqual([
      'Heroes',
      'Characters-Heroes',
      '2026-12-10',
      'job.png',
    ]);
    const filePath = seedImage('a', relative, 'ws');
    const add = (name: string) =>
      addImageToNamedCollection(database, {
        imageId: 'a',
        workspaceId: 'ws',
        name,
        timestamp: '2026-12-10T00:00:00.000Z',
        ...(name === 'Characters/Heroes' && { folderName: folder }),
      });
    const folderCollection = () =>
      (
        database
          .query(
            `SELECT collection.name FROM catalog_images AS image
             LEFT JOIN catalog_collections AS collection ON collection.id = image.folder_collection_id
             WHERE image.id = 'a'`,
          )
          .get() as { name: string | null }
      ).name;
    add('Characters/Heroes');
    add('Sketches');
    expect(folderCollection()).toBe('Characters/Heroes');
    expect(readCollectionFolderName(database, 'ws', 'characters/heroes')).toBe(folder);
    database
      .query(
        `DELETE FROM catalog_collection_images WHERE image_id = 'a'
         AND collection_id = (SELECT id FROM catalog_collections WHERE name = 'Characters/Heroes')`,
      )
      .run();
    expect(folderCollection()).toBe('Sketches');

    // A later job that used the file as a source, and a second output of the image's job.
    database
      .query(
        `INSERT INTO jobs (id, kind, status, original_prompt, final_prompt_used, source_spec_json, created_at, updated_at)
         VALUES ('edit', 'image', 'failed', 'p', 'p', ?, '2026-12-11T00:00:00.000Z', '2026-12-11T00:00:00.000Z')`,
      )
      .run(JSON.stringify({ assets: [{ localPath: filePath }] }));
    database.run(`INSERT INTO jobs (id, kind, status, original_prompt, final_prompt_used, created_at, updated_at)
      VALUES ('job', 'image', 'completed', 'p', 'p', '2026-12-10T00:00:00.000Z', '2026-12-10T00:00:00.000Z')`);
    database.run(`UPDATE catalog_images SET job_id = 'job' WHERE id = 'a'`);
    for (const id of ['asset-1', 'asset-2'])
      database
        .query(
          `INSERT INTO assets (id, job_id, file_path, public_url, prompt, mime_type, created_at)
           VALUES (?, 'job', ?, '/x', 'p', 'image/png', '2026-12-10T00:00:00.000Z')`,
        )
        .run(id, id === 'asset-1' ? filePath : path.join(root, 'b.png'));

    // A move to another workspace drops the old collection folder and the old collections.
    const operationId = crypto.randomUUID();

    const layout = {
      libraryId: 'out',
      rootPath: root,
      slugs: workspaceOutputSlugMap(listWorkspacesFromDb(database)),
      collectionFolders: readCollectionFolderNames(database),
    };
    const target = workspaceFolderTarget(
      { ...getCatalogImage('a')!, workspaceId: 'other' },
      layout,
    )!;
    expect(path.relative(root, target).split(/[\\/]/)).toEqual([
      'Villains',
      '2026-12-10',
      'job.png',
    ]);
    expect(
      workspaceFolderTarget({ ...getCatalogImage('a')!, workspaceId: 'ws' }, layout),
    ).toBeNull();
    moveCatalogImageFile('a', target);
    updateCatalogImage('a', { workspaceId: 'other' }, { operationId, originalPath: filePath });
    expect(folderCollection()).toBeNull();
    const spec = database.query(`SELECT source_spec_json FROM jobs WHERE id = 'edit'`).get() as {
      source_spec_json: string;
    };
    expect(JSON.parse(spec.source_spec_json).assets[0].localPath).toBe(target);
    expect(database.query(`SELECT id, file_path FROM assets ORDER BY id`).all()).toEqual([
      { id: 'asset-1', file_path: target },
      { id: 'asset-2', file_path: path.join(root, 'b.png') },
    ]);
    database.run("UPDATE catalog_collections SET name='Studies' WHERE name='Sketches'");
    const ref = { id: 'a', operationId };
    expect(
      await undoWorkspaceMoves([ref], { getCatalogImage, moveCatalogImageFile }),
    ).toMatchObject({
      restored: ['a'],
      renamedCollections: [{ from: 'Sketches', to: 'Studies' }],
    });
    expect(folderCollection()).toBe('Studies');
    expect(getCatalogImage('a')).toMatchObject({ workspaceId: 'ws', filePath });
    expect(existsSync(filePath)).toBe(true);
    expect(
      (await undoWorkspaceMoves([ref], { getCatalogImage, moveCatalogImageFile })).skipped,
    ).toEqual([{ id: 'a', reason: 'changed' }]);
  });

  it('moves a file with its Folder Collection when organizing, on undo and with Use as folder', () => {
    const database = testDb.current!;
    createWorkspaceInDb(database, { id: 'ws', name: 'Heroes' });
    updateWorkspaceInDb(database, 'ws', { collectionFolders: true });
    seedImage('a', path.join('Heroes', '2026-12-10', 'a.png'), 'ws');
    const layout = {
      libraryId: 'out',
      rootPath: root,
      slugs: workspaceOutputSlugMap(listWorkspacesFromDb(database)),
    };
    const sync = (ids: string[]) =>
      syncCollectionFolderFiles(ids, {
        layout,
        getImage: getCatalogImage,
        moveFile: (id, targetPath, operationId) =>
          moveCatalogImageFile(id, targetPath, { operationId }),
        createOperation: (id) => createFileMoveOperation('collection-folders', id),
        discardOperation: () => {},
      });
    const organize = (change: { addToCollection?: string; removeFromCollection?: string }) => {
      const result = organizeCatalogImages({
        source: 'ui',
        workspaceId: 'ws',
        imageIds: ['a'],
        ...change,
      });
      sync(collectionChangedImageIds(result));
      return result.operationId!;
    };
    const where = () => path.relative(root, getCatalogImage('a')!.filePath).split(/[\\/]/);

    organize({ addToCollection: 'Characters/Heroes' });
    expect(where()).toEqual(['Heroes', 'Characters-Heroes', '2026-12-10', 'a.png']);
    const catalog = createExtensionCatalogBackend({ getCatalogImage });
    expect(catalog.source('a')).toEqual({
      catalogImageId: 'a',
      prompt: getCatalogImage('a')!.prompt || null,
      recipeId: null,
      aspectRatio: null,
      styleNames: [],
    });
    expect(catalog.source('missing')).toBeNull();
    const earlier = organize({ addToCollection: 'Sketches' });
    expect(where()).toEqual(['Heroes', 'Characters-Heroes', '2026-12-10', 'a.png']);

    // Leaving the folder's collection moves the file to the next one; the undo moves it back.
    const removal = organize({ removeFromCollection: 'Characters/Heroes' });
    expect(where()).toEqual(['Heroes', 'Sketches', '2026-12-10', 'a.png']);
    expect(existsSync(path.join(root, 'Heroes', 'Characters-Heroes'))).toBe(false);
    expect(catalog.checkUndo([earlier, 'missing'])).toEqual({
      blockingOperationId: removal,
      missingOperationIds: ['missing'],
    });
    sync(collectionChangedImageIds(undoCatalogOrganize(removal)!));
    expect(catalog.checkUndo([earlier]).blockingOperationId).toBeNull();
    expect(where()).toEqual(['Heroes', 'Characters-Heroes', '2026-12-10', 'a.png']);

    // Use as folder: only a manual collection the image is in.
    const sketches = (
      database.query(`SELECT id FROM catalog_collections WHERE name = 'Sketches'`).get() as {
        id: string;
      }
    ).id;
    expect(setFolderCollection('a', 'missing')).toBe(false);
    expect(setFolderCollection('a', sketches)).toBe(true);
    expect(sync(['a'])).toEqual({ movedCount: 1, failed: [] });
    expect(where()).toEqual(['Heroes', 'Sketches', '2026-12-10', 'a.png']);
    expect(readFileSync(getCatalogImage('a')!.filePath, 'utf8')).toBe('a');
  });

  it('moves existing images into their collection folders after a preview, and undoes it', async () => {
    const database = testDb.current!;
    createWorkspaceInDb(database, { id: 'ws', name: 'Heroes' });
    seedImage('a', path.join('Heroes', '2026-12-10', 'a.png'), 'ws');
    seedImage('b', path.join('Heroes', 'Sketches', '2026-12-10', 'b.png'), 'ws');
    seedImage('c', path.join('2026-12-10', 'c.png'), 'ws');
    for (const [id, collection] of [
      ['a', 'Sketches'],
      ['b', 'Sketches'],
      ['b', 'Studies'],
      ['c', 'Sketches'],
    ] as const)
      organizeCatalogImages({
        source: 'ui',
        workspaceId: 'ws',
        imageIds: [id],
        addToCollection: collection,
      });
    // Two collections a queued job left on one folder: b's file belongs to the newer one.
    database.query(`UPDATE catalog_collections SET folder_name = 'Sketches'`).run();
    setFolderCollection(
      'b',
      (
        database.query(`SELECT id FROM catalog_collections WHERE name = 'Studies'`).get() as {
          id: string;
        }
      ).id,
    );
    const layout = {
      libraryId: 'out',
      rootPath: root,
      slugs: workspaceOutputSlugMap(listWorkspacesFromDb(database)),
    };
    const studiesFolder = () =>
      (
        database
          .query(`SELECT folder_name FROM catalog_collections WHERE name = 'Studies'`)
          .get() as {
          folder_name: string;
        }
      ).folder_name;
    expect(planCollectionFolderMoves('ws', { layout }).ready).toBe(false);
    updateWorkspaceInDb(database, 'ws', { collectionFolders: true });

    expect(planCollectionFolderMoves('ws', { layout })).toMatchObject({
      ready: true,
      outsideCount: 1,
      moves: [
        { imageId: 'a', to: 'Heroes/Sketches/2026-12-10/a.png' },
        { imageId: 'b', to: 'Heroes/Studies/2026-12-10/b.png' },
      ],
    });
    expect(studiesFolder()).toBe('Sketches');
    const moveFile = (id: string, targetPath: string, operationId: string) =>
      moveCatalogImageFile(id, targetPath, { operationId });
    const result = await applyCollectionFolderMoves('ws', {
      readLayout: () => layout,
      moveFile,
      createOperation: (id) => createFileMoveOperation('collection-folders-apply', id),
      discardOperation: () => {},
    });
    expect(result).toMatchObject({ movedCount: 2, failed: [] });
    expect(studiesFolder()).toBe('Studies');
    expect(planCollectionFolderMoves('ws', { layout }).moves).toEqual([]);

    const undo = await undoFileMoveOperation(result!.operationId!, {
      moveFile,
      afterMove: (vacated) => removeEmptyCollectionFolders(vacated, layout),
    });
    expect(undo).toMatchObject({ movedCount: 2 });
    expect(readFileSync(path.join(root, 'Heroes', '2026-12-10', 'a.png'), 'utf8')).toBe('a');
    expect(existsSync(path.join(root, 'Heroes', 'Studies'))).toBe(false);
    expect(existsSync(path.join(root, 'Heroes', 'Sketches', '2026-12-10', 'b.png'))).toBe(true);
  });

  it('serializes folder moves and undo while a workspace move is between batches', async () => {
    const layout = {
      libraryId: 'out',
      rootPath: root,
      slugs: new Map([['default', 'default']]),
    };
    const batch = (prefix: string) =>
      Array.from({ length: 200 }, (_, index) => {
        seedImage(`${prefix}-${index}`, `${prefix}-${index}.png`);
        return getCatalogImage(`${prefix}-${index}`)!;
      });
    const firstImages = batch('first');
    const secondImages = batch('second');
    const calls: string[] = [];
    const moveFile = (id: string) => {
      calls.push(id);
      return null;
    };

    // Exercise the 100-file yield even when the disk would hit the 32 ms yield first.
    const clock = vi.spyOn(performance, 'now').mockReturnValue(performance.now());
    const first = applyWorkspaceFolders(() => ({ layout, images: firstImages }), moveFile);
    try {
      await new Promise((resolve) => setImmediate(resolve));
    } finally {
      clock.mockRestore();
    }
    expect(calls).toHaveLength(100);
    const second = applyWorkspaceFolders(() => ({ layout, images: secondImages }), moveFile);
    expect(calls).toHaveLength(100);

    seedImage('undo', 'undo.png');
    const operationId = createFileMoveOperation('workspace-folders', null);
    moveCatalogImageFile('undo', path.join(root, 'default', 'undo.png'), { operationId });
    let undoSettled = false;
    const undoOutcome = Promise.resolve(
      undoFileMoveOperation(operationId, {
        moveFile: (id, targetPath, undoId) =>
          moveCatalogImageFile(id, targetPath, { operationId: undoId }),
      }),
    ).then((result) => {
      undoSettled = true;
      return result;
    });
    await new Promise((resolve) => setImmediate(resolve));
    expect(undoSettled).toBe(false);

    await Promise.all([first, second]);
    await expect(undoOutcome).resolves.toMatchObject({ movedCount: 1, skipped: [] });
    expect(calls.filter((id) => id.startsWith('first-'))).toHaveLength(200);
    expect(calls.filter((id) => id.startsWith('second-'))).toHaveLength(200);
  });

  it('a queued workspace move reads fresh paths when its turn starts', async () => {
    const readLayout = () => ({
      libraryId: 'out',
      rootPath: root,
      slugs: new Map([['default', 'default']]),
    });
    // 200 fillers keep the first move between batches while the second request arrives.
    for (let index = 0; index < 200; index += 1)
      seedImage(`filler-${index}`, `filler-${index}.png`);
    const realMove = (operationId: string) => (id: string, targetPath: string) =>
      moveCatalogImageFile(id, targetPath, { operationId });
    const readWork = () => ({ layout: readLayout(), images: listLiveFolderImages() });

    const firstOperation = createFileMoveOperation('workspace-folders', null);
    const first = applyWorkspaceFolders(readWork, realMove(firstOperation));
    // The batch yielded before its last file. Its old rename preview must expire after the move.
    const id = listLiveFolderImages().at(-1)!.id;
    const input = { imageIds: [id], names: { [id]: 'renamed' } };
    const rename = applyCatalogRename(input, previewCatalogRename(input).planToken);
    // Five more images "arrive" while the first move is between batches, like fresh generations.
    for (let index = 0; index < 5; index += 1) seedImage(`late-${index}`, `late-${index}.png`);
    const secondOperation = createFileMoveOperation('workspace-folders', null);
    const second = applyWorkspaceFolders(readWork, realMove(secondOperation));

    const [firstResult, secondResult, renameResult] = await Promise.all([first, second, rename]);
    discardEmptyFileMoveOperation(firstOperation);
    discardEmptyFileMoveOperation(secondOperation);
    expect(firstResult).toMatchObject({ movedCount: 200, failed: [] });
    expect(renameResult).toMatchObject({
      error: 'plan_stale',
      preview: previewCatalogRename(input),
    });
    expect(readFileSync(path.join(root, 'default', `${id}.png`), 'utf8')).toBe(id);
    // The second run only moves the five images the first never saw; the fillers are already in
    // place, so a stale read would report false failures here instead.
    expect(secondResult).toMatchObject({ movedCount: 5, failed: [] });
    expect(readFileSync(path.join(root, 'default', 'late-0.png'), 'utf8')).toBe('late-0');
  });

  it('renames images from a template with titles, and one undo puts both back', async () => {
    const database = testDb.current!;
    createWorkspaceInDb(database, { id: 'ws', name: 'Forest Trip' });
    seedImage('a', 'a.png', 'ws');
    seedImage('b', 'b.png', 'ws');
    seedImage('c', 'Forest.png', 'ws');
    writeFileSync(path.join(root, 'forest-trip-002.png'), 'not in the Library');
    database.run(`UPDATE catalog_images SET origin = 'input' WHERE id = 'c'`);
    const template = {
      pattern: '{workspace}-{counter}',
      case: 'lower' as const,
      separator: '-' as const,
      counterStart: 1,
      counterPad: 3,
    };
    const input = { imageIds: ['a', 'b', 'c'], template };
    const preview = previewCatalogRename(input);
    // A name taken on disk (any case) gets -2; inputs keep the name they arrived with.
    expect(preview.rows).toMatchObject([
      { imageId: 'a', to: 'forest-trip-001.png', title: 'forest-trip-001', status: 'rename' },
      { imageId: 'b', to: 'forest-trip-002-2.png', suffixed: true },
      { imageId: 'c', status: 'skipped', reason: 'input' },
    ]);

    writeFileSync(path.join(root, 'forest-trip-001.png'), 'arrived after the preview');
    await expect(applyCatalogRename(input, preview.planToken)).resolves.toMatchObject({
      error: 'plan_stale',
    });
    rmSync(path.join(root, 'forest-trip-001.png'));

    const applied = async (
      renameInput: typeof input | { imageIds: string[]; names: Record<string, string> },
      token?: string,
    ) => {
      const outcome = await applyCatalogRename(
        renameInput,
        token ?? previewCatalogRename(renameInput).planToken,
      );
      if ('error' in outcome) throw new Error(outcome.error);
      return outcome;
    };
    const result = await applied(input, preview.planToken);
    expect(result).toMatchObject({ renamedCount: 2, skipped: [{ imageId: 'c' }], failed: [] });
    expect(readFileSync(path.join(root, 'forest-trip-001.png'), 'utf8')).toBe('a');
    expect(getCatalogImage('b')).toMatchObject({
      filePath: path.join(root, 'forest-trip-002-2.png'),
      title: 'forest-trip-002',
    });

    // A case-only rename passes through a free name, so it works where names ignore case.
    database.run(`UPDATE catalog_images SET origin = 'generated' WHERE id = 'c'`);
    const upper = { imageIds: ['c'], names: { c: 'FOREST: dusk?' } };
    const shout = await applied(upper);
    expect(getCatalogImage('c')).toMatchObject({
      filePath: path.join(root, 'FOREST- dusk.png'),
      title: 'FOREST: dusk?',
    });
    const lower = { imageIds: ['c'], names: { c: 'forest- dusk' } };
    const caseOnly = await applied(lower);
    expect(caseOnly).toMatchObject({ renamedCount: 1, failed: [] });
    expect(path.basename(getCatalogImage('c')!.filePath)).toBe('forest- dusk.png');

    // Two file moves: through the free name and back.
    await expect(undoCatalogRename(caseOnly.operationId!)).resolves.toEqual({
      movedCount: 2,
      titleCount: 1,
      skipped: [],
    });
    await expect(undoCatalogRename(shout.operationId!)).resolves.toMatchObject({
      movedCount: 1,
      titleCount: 1,
    });
    await expect(undoCatalogRename(result.operationId!)).resolves.toMatchObject({
      movedCount: 2,
      titleCount: 2,
    });
    expect(getCatalogImage('a')).toMatchObject({ filePath: path.join(root, 'a.png') });
    expect(getCatalogImage('a')?.title).toBeUndefined();
    expect(readFileSync(path.join(root, 'Forest.png'), 'utf8')).toBe('c');
    await expect(undoCatalogRename(result.operationId!)).resolves.toEqual({
      error: 'already_undone',
    });
  });

  it('moves the folder when a collection is renamed or deleted', () => {
    const database = testDb.current!;
    createWorkspaceInDb(database, { id: 'ws', name: 'Heroes' });
    updateWorkspaceInDb(database, 'ws', { collectionFolders: true });
    seedImage('a', path.join('Heroes', '2026-12-10', 'a.png'), 'ws');
    seedImage('b', path.join('Heroes', '2026-12-10', 'b.png'), 'ws');
    const layout = {
      libraryId: 'out',
      rootPath: root,
      slugs: workspaceOutputSlugMap(listWorkspacesFromDb(database)),
    };
    const moves = {
      layout,
      getImage: getCatalogImage,
      moveFile: (id: string, targetPath: string, operationId: string) =>
        moveCatalogImageFile(id, targetPath, { operationId }),
      createOperation: (id: string) => createFileMoveOperation('collection-folders', id),
      discardOperation: () => {},
    };
    for (const [ids, collection] of [
      [['a', 'b'], 'Sketches'],
      [['a'], 'Studies'],
    ] as const)
      syncCollectionFolderFiles(
        collectionChangedImageIds(
          organizeCatalogImages({
            source: 'ui',
            workspaceId: 'ws',
            imageIds: [...ids],
            addToCollection: collection,
          }),
        ),
        moves,
      );
    const where = (id: string) => path.relative(root, getCatalogImage(id)!.filePath).split(/[\\/]/);
    expect(where('b')).toEqual(['Heroes', 'Sketches', '2026-12-10', 'b.png']);
    const sketches = (
      database.query(`SELECT id FROM catalog_collections WHERE name = 'Sketches'`).get() as {
        id: string;
      }
    ).id;
    const rename = (failOn?: string) =>
      renameCollectionWithFolder(sketches, 'Drafts', {
        ...moves,
        rename: () => updateCatalogCollection(sketches, { name: 'Drafts' }),
        moveFile: (id, targetPath, operationId) => {
          if (id === failOn) throw new Error('locked');
          return moveCatalogImageFile(id, targetPath, { operationId });
        },
        createOperation: (id) => createFileMoveOperation('collection-rename', id),
      });

    const folder = path.join(root, 'Heroes', 'Sketches');
    const outside = path.join(root, 'moved-outside-studio');
    renameSync(folder, outside);
    expect(rename()).toMatchObject({ errorText: { code: 'library.imageFileMissing' } });
    expect(readCollectionFolderMembers(sketches)).toMatchObject({ folder: 'Sketches' });
    renameSync(outside, folder);

    // One file cannot move: the moved ones go back and the collection keeps its name.
    expect(rename('b')).toMatchObject({ failed: [{ id: 'b', message: 'locked' }] });
    expect(where('a')).toEqual(['Heroes', 'Sketches', '2026-12-10', 'a.png']);
    expect(existsSync(path.join(root, 'Heroes', 'Drafts'))).toBe(false);
    expect(readCollectionFolderMembers(sketches)).toMatchObject({ folder: 'Sketches' });

    expect(rename()).toMatchObject({ name: 'Drafts' });
    expect(where('a')).toEqual(['Heroes', 'Drafts', '2026-12-10', 'a.png']);
    expect(where('b')).toEqual(['Heroes', 'Drafts', '2026-12-10', 'b.png']);
    expect(existsSync(path.join(root, 'Heroes', 'Sketches'))).toBe(false);

    // A delete sends each file to its next collection, or to the workspace folder.
    const former = readCollectionFolderMembers(sketches)!;
    expect(former).toMatchObject({ folder: 'Drafts', imageIds: ['a', 'b'] });
    deleteCatalogCollection(sketches);
    expect(syncCollectionFolderFiles(former.imageIds, { ...moves, formerFolder: former })).toEqual({
      movedCount: 2,
      failed: [],
    });
    expect(where('a')).toEqual(['Heroes', 'Studies', '2026-12-10', 'a.png']);
    expect(where('b')).toEqual(['Heroes', '2026-12-10', 'b.png']);
    expect(existsSync(path.join(root, 'Heroes', 'Drafts'))).toBe(false);
  });

  it('keeps one good file and a matching row when archive or restore stops at any step', () => {
    const database = testDb.current!;
    const libRoot = path.join(root, 'lib');
    mkdirSync(libRoot, { recursive: true });
    database
      .query(
        `INSERT INTO libraries (id, name, path, is_default, created_at, kind)
         VALUES ('default', 'Default', ?, 1, '2026-12-10T00:00:00.000Z', 'library')`,
      )
      .run(libRoot);
    const livePath = path.join(libRoot, 'assets', 'a.png');
    mkdirSync(path.dirname(livePath), { recursive: true });
    writeFileSync(livePath, 'img-a');
    database
      .query(
        `INSERT INTO catalog_images (id, library_id, file_path, public_url, mime_type, workspace_id, created_at)
         VALUES ('a', 'default', ?, '/library/default/assets/a.png', 'image/png', 'default', '2026-12-10T00:00:00.000Z')`,
      )
      .run(livePath);

    const trashPath = path.join(libRoot, '.studio', '.trash', 'assets', 'a-a.png');
    mkdirSync(path.dirname(trashPath), { recursive: true });

    // Never overwrite an existing file in Trash.
    expect(getCatalogImage('a')).toMatchObject({ filePath: livePath, libraryId: 'default' });
    writeFileSync(trashPath, 'existing-trash');
    expect(() => softDeleteCatalogImage('a')).toThrow('already exists');
    expect(readFileSync(livePath, 'utf8')).toBe('img-a');
    expect(readFileSync(trashPath, 'utf8')).toBe('existing-trash');
    expect(getCatalogImage('a')).toMatchObject({ filePath: livePath, isDeleted: false });
    rmSync(trashPath);

    // Crash after copy (both files exist) during archive: startup recovery removes the copy.
    beginFileMove({ imageId: 'a', fromPath: livePath, toPath: trashPath });
    writeFileSync(trashPath, 'img-a');
    expect(recoverCatalogFileMoves()).toEqual({ rolledBack: 1, unresolved: [] });
    expect(existsSync(trashPath)).toBe(false);
    expect(readFileSync(livePath, 'utf8')).toBe('img-a');
    expect(getCatalogImage('a')).toMatchObject({ filePath: livePath, isDeleted: false });

    // Crash mid-copy (the first bytes at trashPath): startup recovery removes the partial copy.
    beginFileMove({ imageId: 'a', fromPath: livePath, toPath: trashPath });
    writeFileSync(trashPath, 'img-');
    expect(recoverCatalogFileMoves()).toEqual({ rolledBack: 1, unresolved: [] });
    expect(existsSync(trashPath)).toBe(false);
    expect(readFileSync(livePath, 'utf8')).toBe('img-a');
    expect(getCatalogImage('a')).toMatchObject({ filePath: livePath, isDeleted: false });

    // Another file at trashPath is never removed.
    beginFileMove({ imageId: 'a', fromPath: livePath, toPath: trashPath });
    writeFileSync(trashPath, 'other');
    expect(recoverCatalogFileMoves().unresolved).toHaveLength(1);
    expect(readFileSync(trashPath, 'utf8')).toBe('other');
    rmSync(trashPath);

    // Crash after unlink/rename (only trashPath exists) during archive: startup recovery puts it back.
    beginFileMove({ imageId: 'a', fromPath: livePath, toPath: trashPath });
    renameSync(livePath, trashPath);
    expect(recoverCatalogFileMoves()).toEqual({ rolledBack: 1, unresolved: [] });
    expect(existsSync(trashPath)).toBe(false);
    expect(readFileSync(livePath, 'utf8')).toBe('img-a');
    expect(getCatalogImage('a')).toMatchObject({ filePath: livePath, isDeleted: false });

    // DB error during archive rolls back the file move.
    database.run(`
      CREATE TRIGGER fail_archive BEFORE UPDATE ON catalog_images
      BEGIN SELECT RAISE(ABORT, 'simulated_busy'); END;
    `);
    expect(() => softDeleteCatalogImage('a')).toThrow('simulated_busy');
    database.run('DROP TRIGGER fail_archive;');
    expect(existsSync(trashPath)).toBe(false);
    expect(readFileSync(livePath, 'utf8')).toBe('img-a');
    expect(getCatalogImage('a')).toMatchObject({ filePath: livePath, isDeleted: false });

    // Normal archive succeeds.
    const archived = softDeleteCatalogImage('a');
    expect(archived).toMatchObject({ filePath: trashPath, isDeleted: true });
    expect(existsSync(livePath)).toBe(false);
    expect(readFileSync(trashPath, 'utf8')).toBe('img-a');

    // Crash after copy during restore: startup recovery removes the copy.
    beginFileMove({ imageId: 'a', fromPath: trashPath, toPath: livePath });
    writeFileSync(livePath, 'img-a');
    expect(recoverCatalogFileMoves()).toEqual({ rolledBack: 1, unresolved: [] });
    expect(existsSync(livePath)).toBe(false);
    expect(readFileSync(trashPath, 'utf8')).toBe('img-a');
    expect(getCatalogImage('a')).toMatchObject({ filePath: trashPath, isDeleted: true });

    // Crash after unlink/rename during restore: startup recovery puts it back in Trash.
    beginFileMove({ imageId: 'a', fromPath: trashPath, toPath: livePath });
    renameSync(trashPath, livePath);
    expect(recoverCatalogFileMoves()).toEqual({ rolledBack: 1, unresolved: [] });
    expect(existsSync(livePath)).toBe(false);
    expect(readFileSync(trashPath, 'utf8')).toBe('img-a');
    expect(getCatalogImage('a')).toMatchObject({ filePath: trashPath, isDeleted: true });

    // DB error during restore rolls back the file to Trash.
    database.run(`
      CREATE TRIGGER fail_restore BEFORE UPDATE ON catalog_images
      BEGIN SELECT RAISE(ABORT, 'simulated_busy'); END;
    `);
    expect(() => restoreCatalogImage('a')).toThrow('simulated_busy');
    database.run('DROP TRIGGER fail_restore;');
    expect(existsSync(livePath)).toBe(false);
    expect(readFileSync(trashPath, 'utf8')).toBe('img-a');
    expect(getCatalogImage('a')).toMatchObject({ filePath: trashPath, isDeleted: true });

    // Normal restore succeeds.
    const restored = restoreCatalogImage('a');
    expect(restored).toMatchObject({ filePath: livePath, isDeleted: false });
    expect(existsSync(trashPath)).toBe(false);
    expect(readFileSync(livePath, 'utf8')).toBe('img-a');

    softDeleteCatalogImage('a');
    beginFilePurge('a', trashPath, database);
    recoverCatalogFileMoves();
    expect(readFileSync(trashPath, 'utf8')).toBe('img-a');
    beginFilePurge('a', trashPath, database);
    rmSync(trashPath);
    expect(() => restoreCatalogImage('a')).toThrow('no longer available');
    recoverCatalogFileMoves();
    expect(getCatalogImage('a')).toBeNull();
  });
});
