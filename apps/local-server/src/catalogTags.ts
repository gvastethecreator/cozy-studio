import { serverText, withServerText } from '../../../packages/shared/src/serverMessages';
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

// Reads the image tags once and counts them in one GROUP BY. A per-tag subquery (over
// catalog_images, or over the materialized rows) rescans every image for each tag, which blocked the
// server for a minute or more on a large Library.
export function listCatalogTags(workspaceId: string, db?: Database): CatalogTag[] {
  return getDb(db)
    .query(`WITH tag_count AS MATERIALIZED (
      SELECT tag_value.value AS name, COUNT(DISTINCT image.id) AS images
      FROM catalog_images image, json_each(${catalogTagArraySql}) AS tag_value
      WHERE COALESCE(image.workspace_id, 'default') = ?1 AND image.is_deleted = 0
      GROUP BY tag_value.value
    )
    SELECT tag.name, tag.color, tag.last_used_at AS lastUsedAt,
      COALESCE(tag_count.images, 0) AS imageCount
    FROM catalog_tags tag LEFT JOIN tag_count ON tag_count.name = tag.name
    WHERE tag.workspace_id = ?1 ORDER BY tag.last_used_at DESC, tag.name ASC`)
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
    .query(`WITH tag_count AS MATERIALIZED (
      SELECT tag_value.value AS name, COUNT(DISTINCT image.id) AS images
      FROM catalog_images image, json_each(${catalogTagArraySql}) AS tag_value
      WHERE image.is_deleted = 0
      GROUP BY tag_value.value
    )
    SELECT tag.name,
      MAX(tag.color) AS color,
      MAX(tag.last_used_at) AS lastUsedAt,
      COALESCE(MAX(tag_count.images), 0) AS imageCount
    FROM catalog_tags tag LEFT JOIN tag_count ON tag_count.name = tag.name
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
    throw withServerText(
      new Error('A tag with that name already exists in this workspace.'),
      serverText('library.tagExists'),
    );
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
    throw withServerText(
      new Error('A tag with that name already exists in this workspace.'),
      serverText('library.tagExists'),
    );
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
