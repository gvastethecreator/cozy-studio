import {
  serverText,
  withServerText,
  type ServerText,
} from '../../../packages/shared/src/serverMessages';
import { existsSync, rmdirSync } from 'node:fs';
import path from 'node:path';
import type { Database } from 'bun:sqlite';
import type { CatalogImage } from './catalog';
import { collectionFolderName } from '../../../packages/shared/src/outputLayout';
import { readCollectionFolderName, readCollectionFolderNames } from './catalogCollections';
import { getDb } from './db/connection';
import { freePath, isInside, type WorkspaceFolderLayout } from './workspaceFolders';
import { serializeCatalogFileMoves } from './catalogFileMoves';

/**
 * Collection folders (ADR 0018): in a workspace that turns them on, an Output Folder file lives in
 * `<workspace folder>/<Folder Collection folder>/<rest>`, or in `<workspace folder>/<rest>` when the
 * image has no Folder Collection. A file follows its Folder Collection when organizing changes it.
 */

export interface CollectionFolderSyncResult {
  movedCount: number;
  failed: { id: string; message: string }[];
}

/**
 * Where an image's file belongs inside its own Workspace Folder, given the folder of its Folder
 * Collection (null for the workspace folder itself). A first subfolder named after a collection
 * folder of the workspace is replaced. Null when the file stays: outside its Workspace Folder, or
 * already there.
 */
export function collectionFolderTarget(
  image: Pick<CatalogImage, 'isDeleted' | 'libraryId' | 'filePath' | 'workspaceId'>,
  layout: WorkspaceFolderLayout,
  folder: string | null,
) {
  if (image.isDeleted || image.libraryId !== layout.libraryId) return null;
  const relative = path.relative(layout.rootPath, image.filePath);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) return null;
  const parts = relative.split(/[\\/]/);
  const workspaceId = image.workspaceId ?? 'default';
  const slug = layout.slugs.get(workspaceId);
  if (!slug || parts.length < 2 || parts[0]!.toLowerCase() !== slug.toLowerCase()) return null;
  let rest = parts.slice(1);
  if (rest.length > 1 && layout.collectionFolders?.get(workspaceId)?.has(rest[0]!.toLowerCase()))
    rest = rest.slice(1);
  const target = path.join(layout.rootPath, parts[0]!, ...(folder ? [folder] : []), ...rest);
  if (target.toLowerCase() === image.filePath.toLowerCase()) return null;
  return freePath(target);
}

/**
 * Moves the files of `imageIds` to the folder of their Folder Collection, as one File Move Log
 * operation. Only live Output Folder images in a workspace with collection folders move. A file that
 * cannot move stays where it is and is reported; its collections do not change.
 */
export function syncCollectionFolderFiles(
  imageIds: readonly string[],
  {
    layout,
    getImage,
    moveFile,
    createOperation,
    discardOperation,
    formerFolder,
    db,
  }: {
    layout: WorkspaceFolderLayout | null;
    getImage: (id: string) => CatalogImage | null;
    moveFile: (id: string, targetPath: string, operationId: string) => CatalogImage | null;
    createOperation: (workspaceId: string) => string;
    discardOperation: (operationId: string) => void;
    /** The folder of a collection deleted just before, so its files are found inside it. */
    formerFolder?: CollectionFolderMembers;
    db?: Database;
  },
): CollectionFolderSyncResult {
  const result: CollectionFolderSyncResult = { movedCount: 0, failed: [] };
  const ids = [...new Set(imageIds)];
  if (!layout || !ids.length) return result;
  const database = getDb(db);
  const rows = database
    .query(
      `SELECT image.id, COALESCE(image.workspace_id, 'default') AS workspace_id,
         collection.name AS collection_name
       FROM catalog_images AS image
       JOIN workspaces ON workspaces.id = COALESCE(image.workspace_id, 'default')
         AND workspaces.collection_folders = 1
       LEFT JOIN catalog_collections AS collection ON collection.id = image.folder_collection_id
       WHERE image.is_deleted = 0 AND image.id IN (${ids.map(() => '?').join(', ')})`,
    )
    .all(...ids) as { id: string; workspace_id: string; collection_name: string | null }[];
  if (!rows.length) return result;
  // Folder names are stored first, so the layout knows every folder these files may leave.
  const folders = new Map(
    rows.map((row) => [
      row.id,
      row.collection_name
        ? readCollectionFolderName(database, row.workspace_id, row.collection_name)
        : null,
    ]),
  );
  const current = { ...layout, collectionFolders: readCollectionFolderNames(database) };
  if (formerFolder?.folder) {
    const names = current.collectionFolders.get(formerFolder.workspaceId) ?? new Set<string>();
    names.add(formerFolder.folder.toLowerCase());
    current.collectionFolders.set(formerFolder.workspaceId, names);
  }
  const operations = new Map<string, string>();
  for (const row of rows) {
    const image = getImage(row.id);
    if (!image || !existsSync(image.filePath)) continue;
    const target = collectionFolderTarget(image, current, folders.get(row.id) ?? null);
    if (!target) continue;
    let operationId = operations.get(row.workspace_id);
    if (!operationId) {
      operationId = createOperation(row.workspace_id);
      operations.set(row.workspace_id, operationId);
    }
    try {
      moveFile(row.id, target, operationId);
      result.movedCount += 1;
      removeEmptyCollectionFolders(image.filePath, current);
    } catch (error) {
      // The move made the target folders first; a failed move leaves none of them behind.
      removeEmptyCollectionFolders(target, current);
      result.failed.push({
        id: row.id,
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }
  for (const operationId of operations.values()) discardOperation(operationId);
  return result;
}

/** Removes the empty folders that held `filePath`, up to its Workspace Folder, which stays. */
export function removeEmptyCollectionFolders(filePath: string, layout: WorkspaceFolderLayout) {
  const relative = path.relative(layout.rootPath, filePath).split(/[\\/]/);
  const workspaceFolder = path.join(layout.rootPath, relative[0]!);
  for (let dir = path.dirname(filePath); isInside(workspaceFolder, dir); dir = path.dirname(dir)) {
    try {
      rmdirSync(dir);
    } catch {
      break;
    }
  }
}

/**
 * Makes one of an image's manual collections its Folder Collection ("Use as folder"). Returns
 * false when the image is not live or is not in that manual collection of its own workspace.
 */
export function setFolderCollection(imageId: string, collectionId: string, db?: Database) {
  const updated = getDb(db)
    .query(
      `UPDATE catalog_images SET folder_collection_id = ?
       WHERE id = ? AND is_deleted = 0 AND EXISTS (
         SELECT 1 FROM catalog_collection_images AS member
         JOIN catalog_collections AS collection ON collection.id = member.collection_id
         WHERE member.image_id = catalog_images.id AND member.collection_id = ?
           AND collection.rule_json IS NULL
           AND collection.workspace_id = COALESCE(catalog_images.workspace_id, 'default'))`,
    )
    .run(collectionId, imageId, collectionId);
  return updated.changes > 0;
}

/** One planned move of "Move images to collection folders", with paths inside the Output Folder. */
export interface CollectionFolderPlannedMove {
  imageId: string;
  from: string;
  to: string;
  collection: string | null;
}

export interface CollectionFolderPlan {
  workspaceId: string;
  /** False while the workspace has collection folders off or the folder layout does not apply. */
  ready: boolean;
  moves: CollectionFolderPlannedMove[];
  /** Live Output Folder images of the workspace outside its Workspace Folder; "Move images" first. */
  outsideCount: number;
  /** Images whose file is missing on disk. */
  missingCount: number;
}

/**
 * The folder of each manual collection of a workspace, deriving the missing ones in creation order
 * against the stored ones. With `store`, the derived names are saved, so a preview and the move
 * that follows it name the same folders.
 */
function workspaceCollectionFolders(database: Database, workspaceId: string, store: boolean) {
  const rows = database
    .query(
      `SELECT id, name, folder_name FROM catalog_collections
       WHERE workspace_id = ? AND rule_json IS NULL ORDER BY created_at, id`,
    )
    .all(workspaceId) as { id: string; name: string; folder_name: string | null }[];
  const taken = rows.flatMap((row) => (row.folder_name ? [row.folder_name] : []));
  const save = database.query('UPDATE catalog_collections SET folder_name = ? WHERE id = ?');
  const kept = new Set<string>();
  const folders = new Map<string, { name: string; folder: string }>();
  for (const row of rows) {
    let folder = row.folder_name;
    // A folder that an older collection already holds (two jobs queued at once) gets a new name.
    if (!folder || kept.has(folder.toLowerCase())) {
      folder = collectionFolderName(row.name, taken);
      taken.push(folder);
      if (store) save.run(folder, row.id);
    }
    kept.add(folder.toLowerCase());
    folders.set(row.id, { name: row.name, folder });
  }
  return folders;
}

/**
 * Plans "Move images to collection folders" for one workspace (ADR 0018): every live Output Folder
 * image inside its Workspace Folder whose file is not in the folder of its Folder Collection, or
 * that sits in a collection folder with no Folder Collection. Reads only, unless `store` saves the
 * derived folder names for the move that follows.
 */
export function planCollectionFolderMoves(
  workspaceId: string,
  {
    layout,
    db,
    store = false,
  }: { layout: WorkspaceFolderLayout | null; db?: Database; store?: boolean },
): CollectionFolderPlan {
  const database = getDb(db);
  const plan: CollectionFolderPlan = {
    workspaceId,
    ready: false,
    moves: [],
    outsideCount: 0,
    missingCount: 0,
  };
  const enabled = database
    .query('SELECT 1 FROM workspaces WHERE id = ? AND collection_folders = 1')
    .get(workspaceId);
  const slug = layout?.slugs.get(workspaceId);
  if (!layout || !enabled || !slug) return plan;
  plan.ready = true;
  const folders = workspaceCollectionFolders(database, workspaceId, store);
  const known = new Set([
    ...(layout.collectionFolders?.get(workspaceId) ?? []),
    ...[...folders.values()].map(({ folder }) => folder.toLowerCase()),
  ]);
  const current = {
    ...layout,
    collectionFolders: new Map([...(layout.collectionFolders ?? []), [workspaceId, known]]),
  };
  const images = database
    .query(
      `SELECT id, library_id, file_path, folder_collection_id FROM catalog_images
       WHERE COALESCE(workspace_id, 'default') = ? AND is_deleted = 0 AND library_id = ?
       ORDER BY created_at, id`,
    )
    .all(workspaceId, layout.libraryId) as {
    id: string;
    library_id: string;
    file_path: string;
    folder_collection_id: string | null;
  }[];
  const workspaceFolder = path.join(layout.rootPath, slug);
  const inOutputFolder = (filePath: string) => isInside(layout.rootPath, filePath);
  const relative = (filePath: string) =>
    path.relative(layout.rootPath, filePath).replaceAll('\\', '/');
  for (const image of images) {
    if (!inOutputFolder(image.file_path)) continue;
    if (!isInside(workspaceFolder, image.file_path)) {
      plan.outsideCount += 1;
      continue;
    }
    const collection = image.folder_collection_id
      ? (folders.get(image.folder_collection_id) ?? null)
      : null;
    const target = collectionFolderTarget(
      { isDeleted: false, libraryId: image.library_id, filePath: image.file_path, workspaceId },
      current,
      collection?.folder ?? null,
    );
    if (!target) continue;
    if (!existsSync(image.file_path)) {
      plan.missingCount += 1;
      continue;
    }
    plan.moves.push({
      imageId: image.id,
      from: relative(image.file_path),
      to: relative(target),
      collection: collection?.name ?? null,
    });
  }
  return plan;
}

export interface CollectionFolderApplyResult extends CollectionFolderSyncResult {
  matchedCount: number;
  /** The File Move Log operation to undo; null when nothing moved. */
  operationId: string | null;
}

/**
 * Moves every file of the plan as one undoable File Move Log operation, yielding between chunks. The
 * plan is computed again here, so a confirmation never moves a stale list.
 */
async function applyCollectionFolderMovesUnlocked(
  workspaceId: string,
  {
    layout,
    moveFile,
    createOperation,
    discardOperation,
    db,
  }: {
    layout: WorkspaceFolderLayout | null;
    moveFile: (id: string, targetPath: string, operationId: string) => CatalogImage | null;
    createOperation: (workspaceId: string) => string;
    discardOperation: (operationId: string) => void;
    db?: Database;
  },
): Promise<CollectionFolderApplyResult | null> {
  const plan = planCollectionFolderMoves(workspaceId, { layout, db, store: true });
  if (!plan.ready || !layout) return null;
  const result: CollectionFolderApplyResult = {
    matchedCount: plan.moves.length,
    movedCount: 0,
    failed: [],
    operationId: null,
  };
  if (!plan.moves.length) return result;
  const current = { ...layout, collectionFolders: readCollectionFolderNames(getDb(db)) };
  const operationId = createOperation(workspaceId);
  for (const [index, move] of plan.moves.entries()) {
    if (index % 200 === 199) await new Promise((resolve) => setImmediate(resolve));
    const from = path.join(layout.rootPath, move.from);
    // A file that another move took in the meantime gets the next free name.
    const target = freePath(path.join(layout.rootPath, move.to));
    try {
      moveFile(move.imageId, target, operationId);
      result.movedCount += 1;
      removeEmptyCollectionFolders(from, current);
    } catch (error) {
      removeEmptyCollectionFolders(target, current);
      result.failed.push({
        id: move.imageId,
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }
  discardOperation(operationId);
  result.operationId = result.movedCount ? operationId : null;
  return result;
}

/**
 * Applies one workspace's collection-folder moves behind the file-move queue. `readLayout` runs
 * when the turn starts, so the plan never uses folder names from before the wait.
 */
export function applyCollectionFolderMoves(
  workspaceId: string,
  options: {
    readLayout: () => WorkspaceFolderLayout | null;
    moveFile: (id: string, targetPath: string, operationId: string) => CatalogImage | null;
    createOperation: (workspaceId: string) => string;
    discardOperation: (operationId: string) => void;
    db?: Database;
  },
): Promise<CollectionFolderApplyResult | null> {
  return serializeCatalogFileMoves(workspaceId, () => {
    const { readLayout, ...rest } = options;
    return applyCollectionFolderMovesUnlocked(workspaceId, { ...rest, layout: readLayout() });
  });
}

// Only the owning workspace is stable while waiting. Read members, names and paths in the turn.
export function collectionMoveScope(collectionId: string) {
  return (
    getDb()
      .query<{ workspace_id: string }, [string]>(
        'SELECT workspace_id FROM catalog_collections WHERE id = ?',
      )
      .get(collectionId)?.workspace_id ?? null
  );
}

export function organizeUndoScope(operationId: string) {
  return (
    getDb()
      .query<{ workspace_id: string }, [string]>(
        'SELECT workspace_id FROM catalog_organize_history WHERE id = ?',
      )
      .get(operationId)?.workspace_id ?? null
  );
}

/** A manual collection's workspace, stored folder and members, read before it is deleted. */
export interface CollectionFolderMembers {
  workspaceId: string;
  folder: string | null;
  imageIds: string[];
}

export function readCollectionFolderMembers(
  collectionId: string,
  db?: Database,
): CollectionFolderMembers | null {
  const database = getDb(db);
  const collection = database
    .query(
      'SELECT workspace_id, folder_name FROM catalog_collections WHERE id = ? AND rule_json IS NULL',
    )
    .get(collectionId) as { workspace_id: string; folder_name: string | null } | null;
  if (!collection) return null;
  const members = database
    .query('SELECT image_id FROM catalog_collection_images WHERE collection_id = ?')
    .all(collectionId) as { image_id: string }[];
  return {
    workspaceId: collection.workspace_id,
    folder: collection.folder_name,
    imageIds: members.map((member) => member.image_id),
  };
}

export interface CollectionFolderRenameRefusal {
  error: string;
  errorText?: ServerText;
  failed: { id: string; message: string }[];
}

/**
 * Renames a manual collection and moves its folder (ADR 0018). While its workspace has collection
 * folders on, the files of its Folder Collection images move from the old folder to the new one as
 * one `collection-rename` operation, before `rename` saves the name. If one file cannot move, the
 * moved ones go back and the collection keeps its name. While the setting is off, the stored folder
 * name is cleared, so the next file that needs it gets the new name. A case-only change keeps the
 * folder, because Windows folders ignore case.
 */
export function renameCollectionWithFolder<Renamed>(
  collectionId: string,
  name: string,
  {
    layout,
    rename,
    moveFile,
    createOperation,
    discardOperation,
    db,
  }: {
    layout: WorkspaceFolderLayout | null;
    rename: () => Renamed | null;
    moveFile: (id: string, targetPath: string, operationId: string) => unknown;
    createOperation: (workspaceId: string) => string;
    discardOperation: (operationId: string) => void;
    db?: Database;
  },
): Renamed | null | CollectionFolderRenameRefusal {
  const database = getDb(db);
  const collection = database
    .query(
      `SELECT collection.workspace_id, collection.folder_name, workspaces.collection_folders
       FROM catalog_collections AS collection
       LEFT JOIN workspaces ON workspaces.id = collection.workspace_id
       WHERE collection.id = ? AND collection.rule_json IS NULL`,
    )
    .get(collectionId) as {
    workspace_id: string;
    folder_name: string | null;
    collection_folders: number | null;
  } | null;
  if (!collection?.folder_name) return rename();
  const oldFolder = collection.folder_name;
  const saveFolder = (folder: string | null) =>
    database
      .query('UPDATE catalog_collections SET folder_name = ? WHERE id = ?')
      .run(folder, collectionId);
  const slug = layout?.slugs.get(collection.workspace_id);
  if (!layout || !slug || collection.collection_folders !== 1) {
    const renamed = rename();
    if (renamed) saveFolder(null);
    return renamed;
  }
  const taken = (
    database
      .query(
        `SELECT folder_name FROM catalog_collections
         WHERE workspace_id = ? AND id <> ? AND folder_name IS NOT NULL`,
      )
      .all(collection.workspace_id, collectionId) as { folder_name: string }[]
  ).map((row) => row.folder_name);
  const newFolder = collectionFolderName(name, taken);
  if (newFolder.toLowerCase() === oldFolder.toLowerCase()) return rename();
  // A taken name fails before any file moves.
  const clash = database
    .query(
      `SELECT 1 FROM catalog_collections
       WHERE workspace_id = ? AND name = ? COLLATE NOCASE AND id <> ?`,
    )
    .get(collection.workspace_id, name, collectionId);
  if (clash)
    throw withServerText(
      new Error('A collection with that name already exists in this workspace.'),
      serverText('library.collectionExists'),
    );

  const oldDir = path.join(layout.rootPath, slug, oldFolder);
  const newDir = path.join(layout.rootPath, slug, newFolder);
  const images = database
    .query(
      `SELECT id, file_path FROM catalog_images
       WHERE folder_collection_id = ? AND is_deleted = 0 AND library_id = ?`,
    )
    .all(collectionId, layout.libraryId) as { id: string; file_path: string }[];
  // Keep the recorded folder name until every file can follow it. Otherwise
  // restoring a missing folder makes the next move nest it under the new name.
  const missing = images.find(
    (image) => isInside(oldDir, image.file_path) && !existsSync(image.file_path),
  );
  if (missing) {
    const error =
      'An image file is missing. Restore it to its original folder before renaming the collection.';
    return {
      error,
      errorText: serverText('library.imageFileMissing'),
      failed: [{ id: missing.id, message: error }],
    };
  }
  const operationId = createOperation(collection.workspace_id);
  const moved: { id: string; from: string; to: string }[] = [];
  const putBack = () => {
    const failed: CollectionFolderRenameRefusal['failed'] = [];
    for (const move of [...moved].reverse()) {
      try {
        moveFile(move.id, move.from, operationId);
      } catch (error) {
        failed.push({
          id: move.id,
          message: error instanceof Error ? error.message : String(error),
        });
      }
      removeEmptyCollectionFolders(move.to, layout);
    }
    return failed;
  };
  for (const image of images) {
    if (!isInside(oldDir, image.file_path)) continue;
    const target = freePath(path.join(newDir, path.relative(oldDir, image.file_path)));
    try {
      moveFile(image.id, target, operationId);
      moved.push({ id: image.id, from: image.file_path, to: target });
    } catch (error) {
      removeEmptyCollectionFolders(target, layout);
      return {
        errorText: serverText('maintenance.collectionFolder'),
        error:
          'A file could not move to the new collection folder, so the collection keeps its name. Close the program that uses it and try again.',
        failed: [
          { id: image.id, message: error instanceof Error ? error.message : String(error) },
          ...putBack(),
        ],
      };
    }
  }
  let renamed: Renamed | null;
  try {
    renamed = rename();
  } catch (error) {
    putBack();
    throw error;
  }
  if (!renamed) {
    putBack();
    return null;
  }
  saveFolder(newFolder);
  discardOperation(operationId);
  for (const move of moved) removeEmptyCollectionFolders(move.from, layout);
  return renamed;
}
