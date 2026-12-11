import { existsSync, rmdirSync } from 'node:fs';
import path from 'node:path';
import type { Database } from 'bun:sqlite';
import type { CatalogImage } from './catalog';
import { readCollectionFolderName, readCollectionFolderNames } from './catalogCollections';
import { getDb } from './db/connection';
import { freePath, isInside, type WorkspaceFolderLayout } from './workspaceFolders';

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
  image: CatalogImage,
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
    db,
  }: {
    layout: WorkspaceFolderLayout | null;
    getImage: (id: string) => CatalogImage | null;
    moveFile: (id: string, targetPath: string, operationId: string) => CatalogImage | null;
    createOperation: (workspaceId: string) => string;
    discardOperation: (operationId: string) => void;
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
function removeEmptyCollectionFolders(filePath: string, layout: WorkspaceFolderLayout) {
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
