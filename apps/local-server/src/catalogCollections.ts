import { ORGANIZE_HISTORY_LIMIT } from '../../../packages/shared/src/catalogCollections';
import { serverText, withServerText } from '../../../packages/shared/src/serverMessages';
import { randomUUID } from 'node:crypto';
import type { Database } from 'bun:sqlite';

import {
  CatalogOrganizeError,
  CatalogOrganizeConflict,
  parseCatalogSmartRule,
  refuseCatalogCollectionIdAsName,
  type CatalogSmartRule,
  type CatalogCollection,
  type CatalogCollectionPatch,
  type CatalogCollectionSelection,
  type CatalogOrganizeInput,
  type CatalogOrganizeResult,
  type CatalogOrganizeHistoryEntry,
  type CatalogOrganizeUndoResult,
} from '../../../packages/shared/src/catalogCollections';
import { applyCatalogTagChanges } from '../../../packages/shared/src/catalogTags';
import { collectionFolderName } from '../../../packages/shared/src/outputLayout';
import { recordCatalogTagUse } from './catalogTags';
import { getDb } from './db/connection';

function now() {
  return new Date().toISOString();
}

function isUniqueConstraint(error: unknown) {
  const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : '';
  const message = error instanceof Error ? error.message : '';
  return code.includes('SQLITE_CONSTRAINT') || /unique/i.test(message);
}

// CROSS JOIN keeps the members as the outer loop. With a plain JOIN the planner walked every
// live image through the is_deleted index for each collection: 808 collections took 8.7 s and
// blocked the server; from the members it is about 100 ms.
const COLLECTION_SELECT = `
  id, workspace_id, name, emoji, last_used_at, created_at, updated_at, rule_json,
  (
    SELECT COUNT(*)
    FROM catalog_collection_images AS member
    CROSS JOIN catalog_images AS image ON image.id = member.image_id
    WHERE member.collection_id = catalog_collections.id AND image.is_deleted = 0
      AND COALESCE(image.workspace_id, 'default') = catalog_collections.workspace_id
  ) AS image_count
`;

function mapCollection(row: {
  id: string;
  workspace_id: string;
  name: string;
  emoji: string | null;
  last_used_at: string | null;
  created_at: string;
  updated_at: string;
  image_count: number;
  rule_json: string | null;
}): CatalogCollection {
  let rule: CatalogSmartRule | null = null;
  if (row.rule_json !== null) {
    try {
      rule = parseCatalogSmartRule(JSON.parse(row.rule_json));
    } catch {
      /* Invalid stored rules stay smart and match no images. */
    }
  }
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    name: row.name,
    kind: row.rule_json === null ? 'manual' : 'smart',
    rule,
    emoji: row.emoji,
    lastUsedAt: row.last_used_at,
    imageCount: row.image_count,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function insertMembers(
  database: Database,
  collectionId: string,
  workspaceId: string,
  imageIds: string[],
  timestamp: string,
) {
  if (!imageIds.length) return;
  const placeholders = imageIds.map(() => '?').join(', ');
  const matched = database
    .query(
      `SELECT COUNT(*) AS count FROM catalog_images
       WHERE id IN (${placeholders}) AND is_deleted = 0
         AND COALESCE(workspace_id, 'default') = ?`,
    )
    .get(...imageIds, workspaceId) as { count: number } | null;
  if (!matched?.count)
    throw withServerText(
      new Error('None of those images are in this workspace.'),
      serverText('library.empty'),
    );
  database
    .query(
      `INSERT OR IGNORE INTO catalog_collection_images (collection_id, image_id, added_at)
       SELECT ?, id, ? FROM catalog_images
       WHERE id IN (${placeholders}) AND is_deleted = 0
         AND COALESCE(workspace_id, 'default') = ?`,
    )
    .run(collectionId, timestamp, ...imageIds, workspaceId);
}

export function listCatalogCollections(workspaceId: string, db?: Database) {
  return (
    getDb(db)
      .query(
        `SELECT ${COLLECTION_SELECT} FROM catalog_collections
         WHERE workspace_id = ? ORDER BY last_used_at DESC, name COLLATE NOCASE ASC, id ASC`,
      )
      .all(workspaceId) as Array<Parameters<typeof mapCollection>[0]>
  ).map(mapCollection);
}

export function getCatalogCollection(id: string, db?: Database) {
  const row = getDb(db)
    .query(`SELECT ${COLLECTION_SELECT} FROM catalog_collections WHERE id = ?`)
    .get(id) as Parameters<typeof mapCollection>[0] | null;
  return row ? mapCollection(row) : null;
}

export function listCatalogCollectionSelection(
  workspaceId: string,
  imageIds: string[],
  db?: Database,
): CatalogCollectionSelection[] {
  const database = getDb(db);
  const selected = database
    .query(
      `SELECT member.collection_id, COUNT(*) AS count,
       SUM(image.folder_collection_id = member.collection_id) AS folder_count
     FROM catalog_collection_images AS member
     JOIN catalog_images AS image ON image.id = member.image_id
     JOIN catalog_collections AS collection ON collection.id = member.collection_id
     WHERE collection.workspace_id = ? AND COALESCE(image.workspace_id, 'default') = ?
       AND image.is_deleted = 0 AND image.id IN (${imageIds.map(() => '?').join(', ')})
     GROUP BY member.collection_id`,
    )
    .all(workspaceId, workspaceId, ...imageIds) as {
    collection_id: string;
    count: number;
    folder_count: number;
  }[];
  const counts = new Map(selected.map((row) => [row.collection_id, row]));
  const collectionFolders = Boolean(
    database
      .query('SELECT 1 FROM workspaces WHERE id = ? AND collection_folders = 1')
      .get(workspaceId),
  );
  return listCatalogCollections(workspaceId, database)
    .filter((collection) => collection.kind === 'manual')
    .map((collection) => ({
      ...collection,
      selectedImageCount: counts.get(collection.id)?.count ?? 0,
      ...(collectionFolders && { folderImageCount: counts.get(collection.id)?.folder_count ?? 0 }),
    }));
}

export function createCatalogCollection(
  input: {
    workspaceId: string;
    name: string;
    emoji?: string | null;
    imageIds: string[];
    rule?: CatalogSmartRule;
  },
  db?: Database,
) {
  const database = getDb(db);
  const rule = input.rule === undefined ? null : parseCatalogSmartRule(input.rule);
  if (rule && input.imageIds.length)
    throw withServerText(
      new Error('Smart collections update automatically. Edit the rules instead.'),
      serverText('library.smart'),
    );
  const id = `collection-${randomUUID()}`;
  const timestamp = now();
  try {
    database
      .query(
        `INSERT INTO catalog_collections (id, workspace_id, name, emoji, last_used_at, created_at, updated_at, rule_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.workspaceId,
        input.name,
        input.emoji ?? null,
        input.imageIds.length ? timestamp : null,
        timestamp,
        timestamp,
        rule ? JSON.stringify(rule) : null,
      );
  } catch (error) {
    if (isUniqueConstraint(error)) {
      throw withServerText(
        new Error('A collection with that name already exists in this workspace.'),
        serverText('library.collectionExists'),
      );
    }
    throw error;
  }
  try {
    insertMembers(database, id, input.workspaceId, input.imageIds, timestamp);
  } catch (error) {
    database.query('DELETE FROM catalog_collections WHERE id = ?').run(id);
    throw error;
  }
  const created = getCatalogCollection(id, database);
  if (!created)
    throw withServerText(
      new Error('Could not create the collection.'),
      serverText('library.create'),
    );
  return created;
}

/**
 * The folder of a manual collection inside its Workspace Folder (ADR 0018). An existing collection
 * stores its folder name the first time a file needs it, and keeps it until a move changes it. For
 * a name with no collection yet, the folder that the collection will store when a save creates it.
 * Null for a smart collection, which has no folder.
 */
export function readCollectionFolderName(
  database: Database,
  workspaceId: string,
  name: string,
): string | null {
  const collection = database
    .query(
      `SELECT id, folder_name, rule_json FROM catalog_collections
       WHERE workspace_id = ? AND name = ? COLLATE NOCASE`,
    )
    .get(workspaceId, name) as {
    id: string;
    folder_name: string | null;
    rule_json: string | null;
  } | null;
  if (collection?.rule_json) return null;
  if (collection?.folder_name) return collection.folder_name;
  const taken = (
    database
      .query(
        'SELECT folder_name FROM catalog_collections WHERE workspace_id = ? AND folder_name IS NOT NULL',
      )
      .all(workspaceId) as { folder_name: string }[]
  ).map((row) => row.folder_name);
  const folder = collectionFolderName(name, taken);
  if (collection)
    database
      .query('UPDATE catalog_collections SET folder_name = ? WHERE id = ? AND folder_name IS NULL')
      .run(folder, collection.id);
  return folder;
}

/** Stored collection folder names per workspace id, lower case. */
export function readCollectionFolderNames(database: Database) {
  const rows = database
    .query(
      'SELECT workspace_id, folder_name FROM catalog_collections WHERE folder_name IS NOT NULL',
    )
    .all() as { workspace_id: string; folder_name: string }[];
  const folders = new Map<string, Set<string>>();
  for (const row of rows) {
    const names = folders.get(row.workspace_id) ?? new Set<string>();
    names.add(row.folder_name.toLowerCase());
    folders.set(row.workspace_id, names);
  }
  return folders;
}

/**
 * Finds or creates a collection by name in the image's workspace and adds the image. It never
 * throws for a missing collection or workspace, because it runs after the asset file has moved.
 * `folderName` is the collection folder the job wrote the file to; a new collection keeps it.
 */
export function addImageToNamedCollection(
  database: Database,
  input: {
    imageId: string;
    workspaceId: string;
    name: string;
    timestamp: string;
    folderName?: string | null;
  },
) {
  const { imageId, workspaceId, name, timestamp } = input;
  const folderName = input.folderName ?? null;
  // The unique (workspace_id, name NOCASE) index makes this a race-free find-or-create. Without a
  // workspace row (deleted mid-batch) no collection is created.
  database
    .query(
      `INSERT OR IGNORE INTO catalog_collections (id, workspace_id, name, emoji, last_used_at, created_at, updated_at, folder_name)
       SELECT ?, ?, ?, NULL, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM workspaces WHERE id = ?)`,
    )
    .run(
      `collection-${randomUUID()}`,
      workspaceId,
      name,
      timestamp,
      timestamp,
      timestamp,
      folderName,
      workspaceId,
    );
  if (folderName)
    database
      .query(
        `UPDATE catalog_collections SET folder_name = ?
         WHERE workspace_id = ? AND name = ? COLLATE NOCASE AND rule_json IS NULL AND folder_name IS NULL`,
      )
      .run(folderName, workspaceId, name);
  database
    .query(
      `INSERT OR IGNORE INTO catalog_collection_images (collection_id, image_id, added_at)
       SELECT id, ?, ? FROM catalog_collections WHERE workspace_id = ? AND name = ? COLLATE NOCASE AND rule_json IS NULL`,
    )
    .run(imageId, timestamp, workspaceId, name);
  database
    .query(
      `UPDATE catalog_collections SET last_used_at = ?, updated_at = ?
       WHERE workspace_id = ? AND name = ? COLLATE NOCASE AND rule_json IS NULL`,
    )
    .run(timestamp, timestamp, workspaceId, name);
}

export function updateCatalogCollection(id: string, patch: CatalogCollectionPatch, db?: Database) {
  const database = getDb(db);
  return database.transaction(() => {
    const current = getCatalogCollection(id, database);
    if (!current) return null;
    if (
      current.kind === 'smart' &&
      (patch.addImageIds !== undefined || patch.removeImageIds !== undefined)
    ) {
      throw withServerText(
        new Error('Smart collections update automatically. Edit the rules instead.'),
        serverText('library.smart'),
      );
    }
    if (patch.rule !== undefined && current.kind !== 'smart')
      throw withServerText(
        new Error('Manual collections cannot have smart rules.'),
        serverText('library.manual'),
      );
    const rule = patch.rule === undefined ? undefined : parseCatalogSmartRule(patch.rule);
    const timestamp = now();
    if (rule)
      database
        .query('UPDATE catalog_collections SET rule_json = ?, updated_at = ? WHERE id = ?')
        .run(JSON.stringify(rule), timestamp, id);
    if (patch.emoji !== undefined) {
      database
        .query('UPDATE catalog_collections SET emoji = ?, updated_at = ? WHERE id = ?')
        .run(patch.emoji, timestamp, id);
    }
    if (patch.name !== undefined && patch.name !== current.name) {
      try {
        const renamed = database
          .query('UPDATE catalog_collections SET name = ?, updated_at = ? WHERE id = ?')
          .run(patch.name, timestamp, id);
        if (renamed.changes !== 1) return null;
      } catch (error) {
        if (isUniqueConstraint(error)) {
          throw withServerText(
            new Error('A collection with that name already exists in this workspace.'),
            serverText('library.collectionExists'),
          );
        }
        throw error;
      }
    }
    if (patch.addImageIds) {
      insertMembers(database, id, current.workspaceId, patch.addImageIds, timestamp);
      database
        .query('UPDATE catalog_collections SET last_used_at = ? WHERE id = ?')
        .run(timestamp, id);
    }
    if (patch.removeImageIds?.length) {
      const placeholders = patch.removeImageIds.map(() => '?').join(', ');
      database
        .query(
          `DELETE FROM catalog_collection_images WHERE collection_id = ? AND image_id IN (${placeholders})`,
        )
        .run(id, ...patch.removeImageIds);
    }
    if (patch.addImageIds || patch.removeImageIds) {
      database
        .query('UPDATE catalog_collections SET updated_at = ? WHERE id = ?')
        .run(timestamp, id);
    }
    return getCatalogCollection(id, database);
  })();
}

export function deleteCatalogCollection(id: string, db?: Database) {
  // bun:sqlite counts the member rows the cascade and the triggers change, too.
  return getDb(db).query('DELETE FROM catalog_collections WHERE id = ?').run(id).changes > 0;
}

function parseTags(value: string | null): string[] {
  try {
    const tags: unknown = JSON.parse(value ?? '[]');
    return Array.isArray(tags) ? tags.filter((tag) => typeof tag === 'string') : [];
  } catch {
    return [];
  }
}

/**
 * Applies one organize call in one transaction. Every image and change is checked before the
 * first write, so a rejected call changes nothing. It never deletes, archives or moves images.
 * It calls no helper that opens its own transaction: the Vitest database cannot nest them.
 */
export function organizeCatalogImages(
  input: CatalogOrganizeInput,
  db?: Database,
): CatalogOrganizeResult {
  const database = getDb(db);
  const { workspaceId, imageIds, addTags, removeTags, addToCollection, removeFromCollection } =
    input;
  const placeholders = imageIds.map(() => '?').join(', ');
  return database.transaction(() => {
    const rows = database
      .query(
        `SELECT id, workspace_id, is_deleted, tags FROM catalog_images WHERE id IN (${placeholders})`,
      )
      .all(...imageIds) as {
      id: string;
      workspace_id: string | null;
      is_deleted: number;
      tags: string | null;
    }[];
    const byId = new Map(rows.map((row) => [row.id, row]));
    const outside = imageIds.filter((id) => {
      const row = byId.get(id);
      return !row || row.is_deleted || (row.workspace_id ?? 'default') !== workspaceId;
    });
    if (outside.length)
      throw withServerText(
        new CatalogOrganizeError(
          'Every image must be live and in workspaceId. Nothing changed.',
          outside,
        ),
        serverText('library.live'),
      );

    // Per tag, the images that gain or lose it, so an undo touches only those images.
    const added: Record<string, string[]> = {};
    const removed: Record<string, string[]> = {};
    const retagged = new Map<string, string[]>();
    if (addTags || removeTags) {
      const known = (
        database.query('SELECT name FROM catalog_tags WHERE workspace_id = ?').all(workspaceId) as {
          name: string;
        }[]
      ).map(({ name }) => name);
      const record = (
        byTag: Record<string, string[]>,
        from: string[],
        to: string[],
        id: string,
      ) => {
        const toSet = new Set(to);
        from.filter((tag) => !toSet.has(tag)).forEach((tag) => (byTag[tag] ??= []).push(id));
      };
      const rejected: string[] = [];
      let tagError = '';
      for (const id of imageIds) {
        const current = parseTags(byId.get(id)!.tags);
        try {
          const tags = applyCatalogTagChanges(current, { addTags, removeTags }, known);
          if (tags.join('\n') === current.join('\n')) continue;
          retagged.set(id, tags);
          record(added, tags, current, id);
          record(removed, current, tags, id);
        } catch (error) {
          rejected.push(id);
          tagError = error instanceof Error ? error.message : 'Invalid tags.';
        }
      }
      if (rejected.length) throw new CatalogOrganizeError(`${tagError} Nothing changed.`, rejected);
    }

    // SQLite NOCASE folds ASCII only, so compare in JS to match "Ácido" with "ácido".
    const fold = (value: string) => value.normalize('NFC').toLocaleLowerCase();
    const workspaceCollections = database
      .query('SELECT id, name, rule_json FROM catalog_collections WHERE workspace_id = ?')
      .all(workspaceId) as Array<{ id: string; name: string; rule_json: string | null }>;
    const byName = (name: string) =>
      workspaceCollections.find((collection) => fold(collection.name) === fold(name)) ?? null;
    const target = addToCollection ? byName(addToCollection) : null;
    const removeFrom = removeFromCollection ? byName(removeFromCollection) : null;
    if ((target && target.rule_json !== null) || (removeFrom && removeFrom.rule_json !== null)) {
      throw withServerText(
        new CatalogOrganizeError('Smart collections update automatically. Edit the rules instead.'),
        serverText('library.smart'),
      );
    }
    if (addToCollection && !target) {
      try {
        refuseCatalogCollectionIdAsName(addToCollection);
      } catch (error) {
        throw new CatalogOrganizeError(`${(error as Error).message} Nothing changed.`);
      }
    }
    if (removeFromCollection && !removeFrom)
      throw withServerText(
        new CatalogOrganizeError(
          'removeFromCollection is not a collection in this workspace. Nothing changed.',
        ),
        serverText('library.remove'),
      );
    const membersOf = (collectionId: string) =>
      new Set(
        (
          database
            .query(
              `SELECT image_id FROM catalog_collection_images
               WHERE collection_id = ? AND image_id IN (${placeholders})`,
            )
            .all(collectionId, ...imageIds) as { image_id: string }[]
        ).map(({ image_id }) => image_id),
      );
    const alreadyIn = target ? membersOf(target.id) : new Set<string>();
    const wasIn = removeFrom ? membersOf(removeFrom.id) : new Set<string>();
    // An undo puts back the Folder Collection of the images that leave it (ADR 0018).
    const folderImageIds = removeFrom
      ? (
          database
            .query(
              `SELECT id FROM catalog_images WHERE folder_collection_id = ? AND id IN (${placeholders})`,
            )
            .all(removeFrom.id, ...imageIds) as { id: string }[]
        ).map(({ id }) => id)
      : [];

    // Every check passed; the writes follow.
    const timestamp = now();
    const setTags = database.query('UPDATE catalog_images SET tags = ? WHERE id = ?');
    for (const [id, tags] of retagged) setTags.run(JSON.stringify(tags), id);
    recordCatalogTagUse(workspaceId, Object.keys(added), database);

    let collection: CatalogOrganizeResult['collection'] = null;
    if (addToCollection) {
      const addedImageIds = imageIds.filter((id) => !alreadyIn.has(id));
      let id = target?.id;
      if (id) {
        const insert = database.query(
          'INSERT INTO catalog_collection_images (collection_id, image_id, added_at) VALUES (?, ?, ?)',
        );
        for (const imageId of addedImageIds) insert.run(id, imageId, timestamp);
        database
          .query(
            `UPDATE catalog_collections SET last_used_at = ?,
             updated_at = CASE WHEN ? THEN ? ELSE updated_at END WHERE id = ?`,
          )
          .run(timestamp, addedImageIds.length ? 1 : 0, timestamp, id);
      } else {
        id = createCatalogCollection({ workspaceId, name: addToCollection, imageIds }, database).id;
      }
      const saved = getCatalogCollection(id, database)!;
      collection = {
        id: saved.id,
        name: saved.name,
        created: !target,
        imageCount: saved.imageCount,
        addedImageIds,
      };
    }
    if (removeFrom && wasIn.size) {
      const ids = [...wasIn];
      database
        .query(
          `DELETE FROM catalog_collection_images
           WHERE collection_id = ? AND image_id IN (${ids.map(() => '?').join(', ')})`,
        )
        .run(removeFrom.id, ...ids);
      database
        .query('UPDATE catalog_collections SET updated_at = ? WHERE id = ?')
        .run(timestamp, removeFrom.id);
    }
    const result: CatalogOrganizeResult = {
      operationId: null,
      workspaceId,
      imageCount: imageIds.length,
      tags: { added, removed },
      collection,
      removedFrom: removeFrom
        ? {
            id: removeFrom.id,
            name: removeFrom.name,
            removedImageIds: imageIds.filter((id) => wasIn.has(id)),
          }
        : null,
    };
    if (changedOrganizeImageIds(result).length) {
      result.operationId = `organize-${randomUUID()}`;
      database
        .query(`INSERT INTO catalog_organize_history
        (id, workspace_id, source, changes_json, created_at) VALUES (?, ?, ?, ?, ?)`)
        .run(
          result.operationId,
          workspaceId,
          input.source,
          JSON.stringify(folderImageIds.length ? { ...result, folderImageIds } : result),
          timestamp,
        );
      database
        .query(`DELETE FROM catalog_organize_history WHERE workspace_id = ? AND rowid NOT IN
        (SELECT rowid FROM catalog_organize_history WHERE workspace_id = ? ORDER BY rowid DESC LIMIT ${ORGANIZE_HISTORY_LIMIT})`)
        .run(workspaceId, workspaceId);
    }
    return result;
  })();
}

/** Images whose collections an organize change or its undo changed. */
export function collectionChangedImageIds(result: CatalogOrganizeResult) {
  return [
    ...new Set([
      ...(result.collection?.addedImageIds ?? []),
      ...(result.removedFrom?.removedImageIds ?? []),
    ]),
  ];
}

function changedOrganizeImageIds(result: CatalogOrganizeResult) {
  return [
    ...new Set([
      ...Object.values(result.tags.added).flat(),
      ...Object.values(result.tags.removed).flat(),
      ...(result.collection?.addedImageIds ?? []),
      ...(result.removedFrom?.removedImageIds ?? []),
    ]),
  ];
}

interface OrganizeHistoryRow {
  id: string;
  workspace_id: string;
  source: CatalogOrganizeHistoryEntry['source'];
  changes_json: string;
  created_at: string;
  undone_at: string | null;
}

export function listCatalogOrganizeHistory(
  workspaceId: string,
  limit = 5,
  db?: Database,
): CatalogOrganizeHistoryEntry[] {
  const rows = getDb(db)
    .query(`SELECT * FROM catalog_organize_history
    WHERE workspace_id = ? ORDER BY rowid DESC LIMIT ?`)
    .all(workspaceId, Math.max(1, Math.min(50, limit))) as OrganizeHistoryRow[];
  const counts = (tags: Record<string, string[]>) =>
    Object.fromEntries(Object.entries(tags).map(([tag, ids]) => [tag, ids.length]));
  return rows.map((row) => {
    const changes = JSON.parse(row.changes_json) as CatalogOrganizeResult;
    return {
      operationId: row.id,
      source: row.source,
      createdAt: row.created_at,
      undoneAt: row.undone_at,
      counts: {
        tagsAdded: counts(changes.tags.added),
        tagsRemoved: counts(changes.tags.removed),
        collection: changes.collection
          ? { name: changes.collection.name, added: changes.collection.addedImageIds.length }
          : null,
        removedFrom: changes.removedFrom
          ? { name: changes.removedFrom.name, removed: changes.removedFrom.removedImageIds.length }
          : null,
      },
    };
  });
}

export function undoCatalogOrganize(
  operationId: string,
  db?: Database,
): CatalogOrganizeUndoResult | null {
  const database = getDb(db);
  return database.transaction(() => {
    const row = database
      .query('SELECT * FROM catalog_organize_history WHERE id = ?')
      .get(operationId) as OrganizeHistoryRow | null;
    if (!row) return null;
    const result: CatalogOrganizeUndoResult = {
      operationId,
      workspaceId: row.workspace_id,
      imageCount: 0,
      tags: { added: {}, removed: {} },
      collection: null,
      removedFrom: null,
      alreadyUndone: Boolean(row.undone_at),
      skippedImageIds: [],
    };
    if (result.alreadyUndone) return result;
    const newest = database
      .query(`SELECT id FROM catalog_organize_history
      WHERE workspace_id = ? AND undone_at IS NULL ORDER BY rowid DESC LIMIT 1`)
      .get(row.workspace_id) as { id: string };
    if (newest.id !== operationId) throw new CatalogOrganizeConflict(newest.id);
    const changes = JSON.parse(row.changes_json) as CatalogOrganizeResult;
    const ids = changedOrganizeImageIds(changes);
    const images = database
      .query(`SELECT id, tags FROM catalog_images
      WHERE COALESCE(workspace_id, 'default') = ? AND id IN (${ids.map(() => '?').join(', ')})`)
      .all(row.workspace_id, ...ids) as { id: string; tags: string | null }[];
    const byId = new Map(images.map((image) => [image.id, parseTags(image.tags)]));
    const skipped = new Set(ids.filter((id) => !byId.has(id)));
    const knownTags = new Set(
      (
        database
          .query('SELECT name FROM catalog_tags WHERE workspace_id = ?')
          .all(row.workspace_id) as { name: string }[]
      ).map(({ name }) => name),
    );
    const setTags = database.query('UPDATE catalog_images SET tags = ? WHERE id = ?');
    const addedByTag = Object.entries(changes.tags.added).map(
      ([tag, imageIds]) => [tag, new Set(imageIds)] as const,
    );
    const removedByTag = Object.entries(changes.tags.removed).map(
      ([tag, imageIds]) => [tag, new Set(imageIds)] as const,
    );
    for (const [id, previous] of byId) {
      const tagSet = new Set(previous);
      for (const [tag, imageIdSet] of addedByTag) {
        if (!knownTags.has(tag) || !imageIdSet.has(id) || !tagSet.has(tag)) continue;
        tagSet.delete(tag);
        (result.tags.removed[tag] ??= []).push(id);
      }
      for (const [tag, imageIdSet] of removedByTag) {
        if (!knownTags.has(tag) || !imageIdSet.has(id) || tagSet.has(tag)) continue;
        if (tagSet.size >= 32) {
          skipped.add(id);
          continue;
        }
        tagSet.add(tag);
        (result.tags.added[tag] ??= []).push(id);
      }
      const tags = [...tagSet];
      if (tags.join('\n') !== previous.join('\n')) setTags.run(JSON.stringify(tags), id);
    }
    const timestamp = now();
    const collectionExists = (id: string) =>
      Boolean(
        database
          .query('SELECT id FROM catalog_collections WHERE id = ? AND workspace_id = ?')
          .get(id, row.workspace_id),
      );
    if (changes.collection && collectionExists(changes.collection.id)) {
      const { id, name, addedImageIds } = changes.collection;
      const remove = database.query(
        'DELETE FROM catalog_collection_images WHERE collection_id = ? AND image_id = ?',
      );
      const removedImageIds = addedImageIds.filter(
        (imageId) => byId.has(imageId) && remove.run(id, imageId).changes > 0,
      );
      result.removedFrom = { id, name, removedImageIds };
      if (removedImageIds.length)
        database
          .query('UPDATE catalog_collections SET updated_at = ? WHERE id = ?')
          .run(timestamp, id);
    }
    if (changes.removedFrom && collectionExists(changes.removedFrom.id)) {
      const { id, name, removedImageIds } = changes.removedFrom;
      const insert = database.query(
        'INSERT OR IGNORE INTO catalog_collection_images (collection_id, image_id, added_at) VALUES (?, ?, ?)',
      );
      const addedImageIds = removedImageIds.filter(
        (imageId) => byId.has(imageId) && insert.run(id, imageId, timestamp).changes > 0,
      );
      const restoreFolder = database.query(
        'UPDATE catalog_images SET folder_collection_id = ? WHERE id = ?',
      );
      const folderImageIds = new Set(
        (changes as CatalogOrganizeResult & { folderImageIds?: string[] }).folderImageIds ?? [],
      );
      for (const imageId of addedImageIds)
        if (folderImageIds.has(imageId)) restoreFolder.run(id, imageId);
      if (addedImageIds.length)
        database
          .query('UPDATE catalog_collections SET updated_at = ?, last_used_at = ? WHERE id = ?')
          .run(timestamp, timestamp, id);
      result.collection = {
        id,
        name,
        created: false,
        addedImageIds,
        imageCount: getCatalogCollection(id, database)!.imageCount,
      };
    }
    result.imageCount = changedOrganizeImageIds(result).length;
    result.skippedImageIds = [...skipped];
    database
      .query('UPDATE catalog_organize_history SET undone_at = ? WHERE id = ?')
      .run(timestamp, operationId);
    return result;
  })();
}
