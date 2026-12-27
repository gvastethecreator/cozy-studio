import { catalogBatch } from './catalogBatch';
import path from 'node:path';
import type { Database } from 'bun:sqlite';
import type {
  CatalogMoveReference,
  CatalogMoveUndoResult,
} from '../../../packages/shared/src/catalogCollections';
import type { CatalogImage } from './catalog';
import { getDb } from './db/connection';
import { recordCatalogTagUse } from './catalogTags';

type Membership = { id: string; name: string; folder: string | null; added: string };
type Tag = { color: string | null; used: string | null };
interface Snapshot {
  source: string | null;
  destination: string;
  originalPath: string;
  movedPath: string;
  collections: Membership[];
  tags: { name: string; before: Tag | null; after: Tag }[];
}

// Called inside the catalog write. The workspace change invalidates any older undo first.
export function captureWorkspaceMove(
  db: Database,
  image: CatalogImage,
  destination: string,
  move: { operationId: string; originalPath: string },
) {
  const collections = db
    .query(`SELECT c.id,c.name,c.folder_name AS folder,m.added_at AS added
    FROM catalog_collection_images m JOIN catalog_collections c ON c.id=m.collection_id
    JOIN catalog_images i ON i.id=m.image_id WHERE i.id=? AND c.workspace_id=?
    ORDER BY c.id=i.folder_collection_id DESC,m.added_at,c.id`)
    .all(image.id, image.workspaceId ?? 'default') as Membership[];
  const readTag = (name: string) =>
    db
      .query('SELECT color,last_used_at AS used FROM catalog_tags WHERE workspace_id=? AND name=?')
      .get(destination, name) as Tag | null;
  const tags = image.tags.map((name) => ({ name, before: readTag(name) }));
  return () => {
    const snapshot: Snapshot = {
      source: image.workspaceId ?? null,
      destination,
      originalPath: move.originalPath,
      movedPath: image.filePath,
      collections,
      tags: tags.map((tag) => ({ ...tag, after: readTag(tag.name)! })),
    };
    db.query(
      'INSERT INTO catalog_workspace_moves(image_id,operation_id,snapshot) VALUES(?,?,?)',
    ).run(image.id, move.operationId, JSON.stringify(snapshot));
  };
}

export function previewWorkspaceMoves(ids: string[]) {
  return getDb()
    .query(`SELECT image_id AS id,operation_id AS operationId, COALESCE(json_extract(snapshot,'$.source'),'default') AS fromWorkspaceId
    FROM catalog_workspace_moves WHERE image_id IN (SELECT value FROM json_each(?)) ORDER BY rowid`)
    .all(JSON.stringify(ids));
}

// Never roll back a later tag edit or remove a tag still in use (including in Trash).
function restoreTags(db: Database, snapshot: Snapshot, image: CatalogImage) {
  const source = snapshot.source ?? 'default';
  const missing = image.tags.filter(
    (name) =>
      !db.query('SELECT 1 FROM catalog_tags WHERE workspace_id=? AND name=?').get(source, name),
  );
  for (const name of missing)
    db.query(
      `INSERT INTO catalog_tags(workspace_id,name,color) SELECT ?,name,color FROM catalog_tags WHERE workspace_id=? AND name=?`,
    ).run(source, snapshot.destination, name);
  if (missing.length) recordCatalogTagUse(source, missing, db);
  for (const { name, before, after } of snapshot.tags) {
    const match = [snapshot.destination, name, after.color, after.used] as const;
    if (before)
      db.query(
        'UPDATE catalog_tags SET last_used_at=? WHERE workspace_id=? AND name=? AND color IS ? AND last_used_at IS ?',
      ).run(before.used, ...match);
    else
      db.query(`DELETE FROM catalog_tags WHERE workspace_id=? AND name=? AND color IS ? AND last_used_at IS ?
      AND NOT EXISTS(SELECT 1 FROM catalog_images i,json_each(i.tags) t WHERE COALESCE(i.workspace_id,'default')=? AND t.value=?)`).run(
        ...match,
        snapshot.destination,
        name,
      );
  }
}

export async function undoWorkspaceMoves(
  moves: CatalogMoveReference[],
  {
    getCatalogImage,
    moveCatalogImageFile,
  }: Pick<typeof import('./catalog'), 'getCatalogImage' | 'moveCatalogImageFile'>,
) {
  const db = getDb();
  const result: CatalogMoveUndoResult = {
    restored: [],
    skipped: [],
    missingCollections: [],
    renamedCollections: [],
  };
  // Unwind shared tag updates in reverse order.
  for await (const { id, operationId } of catalogBatch('undo', [...moves].reverse())) {
    const skip = (reason: CatalogMoveUndoResult['skipped'][number]['reason']) =>
      result.skipped.push({ id, reason });
    const row = db
      .query('SELECT snapshot FROM catalog_workspace_moves WHERE image_id=? AND operation_id=?')
      .get(id, operationId) as { snapshot: string } | null;
    const image = getCatalogImage(id);
    if (!row || !image || image.isDeleted) {
      skip('changed');
      continue;
    }
    const saved = JSON.parse(row.snapshot) as Snapshot;
    const source = saved.source ?? 'default';
    if (source !== 'default' && !db.query('SELECT 1 FROM workspaces WHERE id=?').get(source)) {
      skip('missing_workspace');
      continue;
    }
    if (db.query('SELECT 1 FROM catalog_collection_images WHERE image_id=?').get(id)) {
      skip('new_collections');
      continue;
    }
    if (
      (image.workspaceId ?? 'default') !== saved.destination ||
      image.filePath !== saved.movedPath
    ) {
      skip('changed');
      continue;
    }
    const missing: string[] = [];
    const renamed: CatalogMoveUndoResult['renamedCollections'] = [];
    const members = saved.collections.flatMap((member) => {
      const current = db
        .query(
          'SELECT name,folder_name AS folder FROM catalog_collections WHERE id=? AND workspace_id=? AND rule_json IS NULL',
        )
        .get(member.id, source) as Pick<Membership, 'name' | 'folder'> | null;
      if (!current) {
        missing.push(member.name);
        return [];
      }
      if (current.name !== member.name) renamed.push({ from: member.name, to: current.name });
      return [{ ...member, ...current }];
    });
    const restore = () => {
      if (
        !db
          .query(`UPDATE catalog_images SET workspace_id=? WHERE id=? AND is_deleted=0
        AND EXISTS(SELECT 1 FROM catalog_workspace_moves WHERE image_id=? AND operation_id=?)
        AND NOT EXISTS(SELECT 1 FROM catalog_collection_images WHERE image_id=?)`)
          .run(saved.source, id, id, operationId, id).changes
      )
        throw new Error('The image changed.');
      for (const member of members)
        db.query(
          'INSERT INTO catalog_collection_images(collection_id,image_id,added_at) VALUES(?,?,?)',
        ).run(member.id, id, member.added);
      restoreTags(db, saved, image);
    };
    try {
      let target = saved.originalPath;
      const oldFolder = saved.collections[0]?.folder;
      if (oldFolder && target !== saved.movedPath) {
        const library = db.query('SELECT path FROM libraries WHERE id=?').get(image.libraryId) as {
          path: string;
        };
        const parts = path.relative(library.path, target).split(path.sep);
        // Only the level directly under the workspace belongs to a collection.
        if (parts.length > 2 && parts[1] === oldFolder) {
          const folder = members[0]?.folder;
          parts.splice(1, 1, ...(folder ? [folder] : []));
          target = path.join(library.path, ...parts);
        }
      }
      if (target === image.filePath) db.transaction(restore)();
      else if (!moveCatalogImageFile(id, target, { onRepoint: restore }))
        throw new Error('Image unavailable.');
      result.restored.push(id);
      result.missingCollections.push(...missing);
      result.renamedCollections.push(...renamed);
    } catch {
      skip('file_error');
    }
  }
  return result;
}
