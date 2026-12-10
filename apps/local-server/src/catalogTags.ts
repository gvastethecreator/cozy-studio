import type { Database } from 'bun:sqlite';
import {
  pickTagColor,
  validateCatalogTags,
  type CatalogTag,
  type CatalogTagPatch,
} from '../../../packages/shared/src/catalogTags';
import { getDb } from './db/connection';

const catalogTagArraySql = `CASE WHEN json_valid(image.tags)
  THEN CASE WHEN json_type(image.tags) = 'array' THEN image.tags ELSE '[]' END
  ELSE '[]' END`;

/** The colors of a workspace's tags, the most recently created first (rowid follows inserts). */
function listWorkspaceTagColors(workspaceId: string, database: Database): (string | null)[] {
  return (
    database
      .query('SELECT color FROM catalog_tags WHERE workspace_id = ? ORDER BY rowid DESC')
      .all(workspaceId) as { color: string | null }[]
  ).map((row) => row.color);
}

// A tag that does not exist yet gets a palette color at creation; existing tags keep theirs.
export function recordCatalogTagUse(workspaceId: string, tags: string[], db?: Database) {
  const database = getDb(db);
  const timestamp = new Date().toISOString();
  let usedColors: (string | null)[] | null = null;
  for (const tag of tags) {
    const exists = database
      .query('SELECT 1 FROM catalog_tags WHERE workspace_id = ? AND name = ?')
      .get(workspaceId, tag);
    if (exists) {
      database
        .query('UPDATE catalog_tags SET last_used_at = ? WHERE workspace_id = ? AND name = ?')
        .run(timestamp, workspaceId, tag);
      continue;
    }
    usedColors ??= listWorkspaceTagColors(workspaceId, database);
    const color = pickTagColor(usedColors);
    usedColors.unshift(color);
    database
      .query(
        'INSERT INTO catalog_tags (workspace_id, name, color, last_used_at) VALUES (?, ?, ?, ?)',
      )
      .run(workspaceId, tag, color, timestamp);
  }
}

// Reads the workspace's image tags once. A per-tag subquery over catalog_images rescans every live
// image for each tag, which blocked the server for minutes on a large Library.
export function listCatalogTags(workspaceId: string, db?: Database): CatalogTag[] {
  return getDb(db)
    .query(`WITH image_tag AS MATERIALIZED (
      SELECT DISTINCT image.id AS image_id, tag_value.value AS name
      FROM catalog_images image, json_each(${catalogTagArraySql}) AS tag_value
      WHERE COALESCE(image.workspace_id, 'default') = ?1 AND image.is_deleted = 0
    )
    SELECT tag.name, tag.color, tag.last_used_at AS lastUsedAt,
      (SELECT COUNT(DISTINCT image_id) FROM image_tag WHERE image_tag.name = tag.name) AS imageCount
    FROM catalog_tags tag WHERE tag.workspace_id = ?1 ORDER BY tag.last_used_at DESC, tag.name ASC`)
    .all(workspaceId) as CatalogTag[];
}

/** Only the tag names of a workspace, most recently used first. Reads no image rows. */
export function listCatalogTagNames(workspaceId: string, db?: Database): string[] {
  return (
    getDb(db)
      .query(
        'SELECT name FROM catalog_tags WHERE workspace_id = ? ORDER BY last_used_at DESC, name ASC',
      )
      .all(workspaceId) as { name: string }[]
  ).map((row) => row.name);
}

export function listAllWorkspaceCatalogTags(db?: Database): CatalogTag[] {
  return getDb(db)
    .query(`WITH image_tag AS MATERIALIZED (
      SELECT DISTINCT image.id AS image_id, tag_value.value AS name
      FROM catalog_images image, json_each(${catalogTagArraySql}) AS tag_value
      WHERE image.is_deleted = 0
    )
    SELECT tag.name,
      MAX(tag.color) AS color,
      MAX(tag.last_used_at) AS lastUsedAt,
      (SELECT COUNT(DISTINCT image_id) FROM image_tag WHERE image_tag.name = tag.name) AS imageCount
    FROM catalog_tags tag
    GROUP BY tag.name
    ORDER BY MAX(tag.last_used_at) DESC, tag.name ASC`)
    .all() as CatalogTag[];
}

export function createCatalogTag(
  workspaceId: string,
  name: string,
  color: string | null,
  db?: Database,
): CatalogTag {
  const database = getDb(db);
  if (
    database
      .query('SELECT 1 FROM catalog_tags WHERE workspace_id = ? AND name = ?')
      .get(workspaceId, name)
  ) {
    throw new Error('A tag with that name already exists in this workspace.');
  }
  // No chosen color means a palette color that differs from the recent tags.
  const tagColor = color ?? pickTagColor(listWorkspaceTagColors(workspaceId, database));
  database
    .query('INSERT INTO catalog_tags (workspace_id, name, color) VALUES (?, ?, ?)')
    .run(workspaceId, name, tagColor);
  return { name, color: tagColor, imageCount: 0, lastUsedAt: null };
}

export function updateCatalogTag(
  workspaceId: string,
  name: string,
  patch: CatalogTagPatch,
  db?: Database,
) {
  const database = getDb(db);
  const current = listCatalogTags(workspaceId, database).find((tag) => tag.name === name);
  if (!current) return null;
  const nextName = patch.name ?? name;
  if (
    nextName !== name &&
    database
      .query('SELECT 1 FROM catalog_tags WHERE workspace_id = ? AND name = ?')
      .get(workspaceId, nextName)
  ) {
    throw new Error('A tag with that name already exists in this workspace.');
  }
  database.transaction(() => {
    if (nextName !== name) {
      const images = database
        .query(`SELECT image.id, image.tags FROM catalog_images image WHERE COALESCE(image.workspace_id, 'default') = ?
        AND EXISTS (SELECT 1 FROM json_each(${catalogTagArraySql}) WHERE value = ?)`)
        .all(workspaceId, name) as { id: string; tags: string }[];
      for (const image of images) {
        let currentTags: string[];
        try {
          currentTags = validateCatalogTags(JSON.parse(image.tags));
        } catch {
          // Preserve invalid legacy values rather than replacing their stored data.
          continue;
        }
        const tags = [...new Set(currentTags.map((tag) => (tag === name ? nextName : tag)))];
        database
          .query('UPDATE catalog_images SET tags = ? WHERE id = ?')
          .run(JSON.stringify(tags), image.id);
      }
    }
    database
      .query('UPDATE catalog_tags SET name = ?, color = ? WHERE workspace_id = ? AND name = ?')
      .run(nextName, patch.color === undefined ? current.color : patch.color, workspaceId, name);
  })();
  return {
    ...current,
    name: nextName,
    color: patch.color === undefined ? current.color : patch.color,
  };
}
