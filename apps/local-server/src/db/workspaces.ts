import type { Database } from 'bun:sqlite';
import { randomUUID } from 'node:crypto';

import {
  DEFAULT_WORKSPACE_ID,
  isDefaultWorkspaceId,
  normalizeWorkspaceAccent,
  normalizeWorkspaceEmoji,
  normalizeWorkspaceStyleScope,
} from '../../../../packages/shared/src/workspaceContracts';
import type {
  StudioWorkspace,
  StudioWorkspaceSortOrder,
  WorkspaceAccent,
  WorkspaceStyleRef,
} from '../../../../packages/shared/src/workspaceContracts';
import type { CatalogBatchCommandResult } from '../../../../packages/shared/src/types';
import { workspaceOutputSlug } from '../outputOrganization';
import { getDb } from './connection';

export type DeleteWorkspaceResult =
  | { ok: true }
  | {
      ok: false;
      status: 400 | 404 | 409 | 500;
      code?: 'workspace_has_jobs';
      error: string;
      failed?: CatalogBatchCommandResult['failed'];
    };

function now() {
  return new Date().toISOString();
}

function parseJson(value: string | null) {
  if (!value) return {};
  try {
    return JSON.parse(value);
  } catch {
    return {};
  }
}

function readStyleScope(value: unknown) {
  if (typeof value !== 'string' || !value) return [];
  try {
    return normalizeWorkspaceStyleScope(JSON.parse(value));
  } catch {
    return [];
  }
}

function writeStyleScope(scope: readonly WorkspaceStyleRef[]) {
  return scope.length > 0 ? JSON.stringify(scope) : null;
}

export function readRecentStyles(database: Database, id: string) {
  const row = database.query('SELECT recent_styles_json FROM workspaces WHERE id = ?').get(id) as {
    recent_styles_json: string | null;
  } | null;
  return row ? readStyleScope(row.recent_styles_json) : null;
}

/** Newest first. Only an explicit clear forgets unavailable presets before they age out. */
export function updateRecentStyles(
  database: Database,
  id: string,
  use: readonly WorkspaceStyleRef[] | 'clear',
) {
  return database.transaction(() => {
    const current = readRecentStyles(database, id);
    if (!current) return null;
    const next =
      use === 'clear' ? [] : normalizeWorkspaceStyleScope([...use, ...current]).slice(0, 20);
    database
      .query('UPDATE workspaces SET recent_styles_json = ? WHERE id = ?')
      .run(writeStyleScope(next), id);
    return next;
  })();
}

function readSortOrder(value: unknown): StudioWorkspaceSortOrder {
  return value === 'oldest' || value === 'favorite' ? value : 'newest';
}

function mapWorkspace(row: Record<string, unknown>): StudioWorkspace {
  return {
    id: String(row.id),
    name: typeof row.name === 'string' && row.name.trim() ? row.name : 'Outputs',
    filter: parseJson(typeof row.filter_json === 'string' ? row.filter_json : null),
    sortOrder: readSortOrder(row.sort_order),
    accent: normalizeWorkspaceAccent(row.accent),
    emoji: normalizeWorkspaceEmoji(row.emoji),
    styleScope: readStyleScope(row.style_scope_json),
    displayOrder: typeof row.display_order === 'number' ? row.display_order : undefined,
    ...(typeof row.folder_name === 'string' && row.folder_name && { folderName: row.folder_name }),
    ...(row.collection_folders === 1 && { collectionFolders: true }),
    createdAt: String(row.created_at),
    updatedAt: typeof row.updated_at === 'string' ? row.updated_at : String(row.created_at),
  };
}

export function getWorkspaceFromDb(database: Database, id: string) {
  const row = database.query('SELECT * FROM workspaces WHERE id = ?').get(id);
  return row ? mapWorkspace(row as Record<string, unknown>) : null;
}

export function ensureDefaultWorkspaceRow(database: Database) {
  const existing = getWorkspaceFromDb(database, DEFAULT_WORKSPACE_ID);
  const timestamp = now();
  if (existing) {
    database
      .query(
        `UPDATE workspaces
         SET name = COALESCE(NULLIF(name, ''), 'Outputs'),
             updated_at = COALESCE(updated_at, created_at, ?)
         WHERE id = ?`,
      )
      .run(timestamp, DEFAULT_WORKSPACE_ID);
    return getWorkspaceFromDb(database, DEFAULT_WORKSPACE_ID)!;
  }

  database
    .query(
      `INSERT INTO workspaces
       (id, name, filter_json, sort_order, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .run(DEFAULT_WORKSPACE_ID, 'Outputs', '{}', 'newest', timestamp, timestamp);
  return getWorkspaceFromDb(database, DEFAULT_WORKSPACE_ID)!;
}

export function listWorkspacesFromDb(database: Database) {
  ensureDefaultWorkspaceRow(database);
  return database
    .query('SELECT * FROM workspaces ORDER BY display_order ASC, created_at ASC, id ASC')
    .all()
    .map((row) => mapWorkspace(row as Record<string, unknown>));
}

export function createWorkspaceInDb(
  database: Database,
  input: {
    id?: string;
    name: string;
    filter?: Record<string, unknown>;
    sortOrder?: StudioWorkspaceSortOrder;
    accent?: WorkspaceAccent | null;
    emoji?: string | null;
  },
) {
  const timestamp = now();
  const workspace: StudioWorkspace = {
    id: input.id?.trim() || randomUUID(),
    name: input.name.trim() || 'Untitled Workspace',
    filter: input.filter ?? {},
    sortOrder: input.sortOrder ?? 'newest',
    accent: normalizeWorkspaceAccent(input.accent),
    emoji: normalizeWorkspaceEmoji(input.emoji),
    styleScope: [],
    displayOrder: (
      database
        .query('SELECT COALESCE(MAX(display_order), -1) + 1 AS next FROM workspaces')
        .get() as { next: number }
    ).next,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
  // The folder name is fixed now; only a rename that moves the files changes it.
  workspace.folderName = workspaceOutputSlug(
    workspace,
    (
      database.query('SELECT folder_name FROM workspaces WHERE folder_name IS NOT NULL').all() as {
        folder_name: string;
      }[]
    ).map((row) => row.folder_name),
  );
  database
    .query(
      `INSERT INTO workspaces
       (id, name, filter_json, sort_order, accent, emoji, created_at, updated_at, display_order, folder_name)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      workspace.id,
      workspace.name,
      JSON.stringify(workspace.filter),
      workspace.sortOrder,
      workspace.accent ?? null,
      workspace.emoji ?? null,
      workspace.createdAt,
      workspace.updatedAt,
      workspace.displayOrder!,
      workspace.folderName,
    );
  return workspace;
}

/** All positions are assigned together; a stale roster never partially reorders rows. */
export function reorderWorkspacesInDb(database: Database, ids: readonly string[]) {
  return database
    .transaction(() => {
      const current = listWorkspacesFromDb(database);
      const unique = new Set(ids);
      if (
        ids.length !== current.length ||
        unique.size !== ids.length ||
        current.some((workspace) => !unique.has(workspace.id))
      )
        return null;
      const update = database.query('UPDATE workspaces SET display_order = ? WHERE id = ?');
      ids.forEach((id, index) => update.run(index, id));
      return listWorkspacesFromDb(database);
    })
    .immediate();
}

export function updateWorkspaceInDb(
  database: Database,
  id: string,
  patch: {
    name?: string;
    filter?: Record<string, unknown>;
    sortOrder?: StudioWorkspaceSortOrder;
    accent?: WorkspaceAccent | null;
    emoji?: string | null;
    styleScope?: readonly WorkspaceStyleRef[];
    /** Set only by a rename that moved the Workspace Folder, or found it empty. */
    folderName?: string;
    /** Changes where new images go; existing files stay (ADR 0018). */
    collectionFolders?: boolean;
  },
) {
  const current = getWorkspaceFromDb(database, id);
  if (!current) return null;
  const accent =
    patch.accent === undefined ? (current.accent ?? null) : normalizeWorkspaceAccent(patch.accent);
  const emoji =
    patch.emoji === undefined ? (current.emoji ?? null) : normalizeWorkspaceEmoji(patch.emoji);
  database
    .query(
      `UPDATE workspaces
       SET name = ?, filter_json = ?, sort_order = ?, accent = ?, emoji = ?, style_scope_json = ?,
           folder_name = COALESCE(?, folder_name),
           collection_folders = COALESCE(?, collection_folders), updated_at = ?
       WHERE id = ?`,
    )
    .run(
      patch.name ?? current.name,
      JSON.stringify(patch.filter === undefined ? current.filter : patch.filter),
      patch.sortOrder ?? current.sortOrder,
      accent,
      emoji,
      writeStyleScope(
        patch.styleScope === undefined
          ? current.styleScope
          : normalizeWorkspaceStyleScope(patch.styleScope),
      ),
      patch.folderName ?? null,
      patch.collectionFolders === undefined ? null : patch.collectionFolders ? 1 : 0,
      now(),
      id,
    );
  return getWorkspaceFromDb(database, id);
}

export type SetWorkspaceAppearanceResult =
  | {
      ok: true;
      workspace: NonNullable<ReturnType<typeof getWorkspaceFromDb>>;
      /** The recolored tags, by their stored names. */
      tagColors: { name: string; color: string | null }[];
    }
  | { ok: false; error: 'unknown_workspace' }
  | { ok: false; error: 'unknown_tags'; unknownTags: string[] };

/**
 * Sets a workspace's accent and emoji and the colors of its tags in one transaction: every change
 * is saved, or none is. Tag names must already exist in the workspace: an exact name wins, else a
 * leading `#` and case are ignored.
 */
export function setWorkspaceAppearanceInDb(
  database: Database,
  id: string,
  appearance: {
    accent?: WorkspaceAccent | null;
    emoji?: string | null;
    tagColors?: readonly { name: string; color: string | null }[];
  },
): SetWorkspaceAppearanceResult {
  return database
    .transaction((): SetWorkspaceAppearanceResult => {
      const current = getWorkspaceFromDb(database, id);
      if (!current) return { ok: false, error: 'unknown_workspace' };
      const storedTags = (
        database.query('SELECT name FROM catalog_tags WHERE workspace_id = ?').all(id) as {
          name: string;
        }[]
      ).map((row) => row.name);
      const fold = (name: string) => name.trim().replace(/^#/, '').toLowerCase().normalize('NFC');
      const tagColors: { name: string; color: string | null }[] = [];
      const unknownTags: string[] = [];
      for (const { name, color } of appearance.tagColors ?? []) {
        const stored = storedTags.includes(name)
          ? name
          : storedTags.find((tag) => fold(tag) === fold(name));
        if (stored === undefined) unknownTags.push(name);
        else tagColors.push({ name: stored, color });
      }
      if (unknownTags.length) return { ok: false, error: 'unknown_tags', unknownTags };
      const workspace =
        appearance.accent !== undefined || appearance.emoji !== undefined
          ? updateWorkspaceInDb(database, id, {
              accent: appearance.accent,
              emoji: appearance.emoji,
            })
          : current;
      const setColor = database.query(
        'UPDATE catalog_tags SET color = ? WHERE workspace_id = ? AND name = ?',
      );
      for (const { name, color } of tagColors) setColor.run(color, id, name);
      return { ok: true, workspace: workspace ?? current, tagColors };
    })
    .immediate();
}

/**
 * Deletes a workspace with its Library: its live images move to the trash through
 * `trashImages`, then its tags, collections and row go in one transaction.
 */
export async function deleteWorkspaceFromDb(
  database: Database,
  id: string,
  trashImages: (
    workspaceId: string,
  ) =>
    | Pick<CatalogBatchCommandResult, 'failed'>
    | Promise<Pick<CatalogBatchCommandResult, 'failed'>>,
): Promise<DeleteWorkspaceResult> {
  if (isDefaultWorkspaceId(id)) {
    return { ok: false, status: 400, error: 'The default workspace cannot be deleted.' };
  }
  const existing = getWorkspaceFromDb(database, id);
  if (!existing) {
    return { ok: false, status: 404, error: 'Workspace not found' };
  }
  const hasActiveJob = () =>
    database
      .query(
        "SELECT 1 FROM jobs WHERE workspace_id = ? AND status IN ('queued', 'running', 'needs_review') LIMIT 1",
      )
      .get(id);
  const busy: DeleteWorkspaceResult = {
    ok: false,
    status: 409,
    error: 'Finish or resolve the jobs in this workspace before deleting it.',
    code: 'workspace_has_jobs',
  };
  if (hasActiveJob()) return busy;
  // File moves cannot join a SQLite transaction, so they run first. A failure keeps the workspace.
  const { failed } = await trashImages(id);
  // A generation may have started while the files moved.
  if (hasActiveJob()) return busy;
  if (failed.length > 0) {
    return {
      ok: false,
      status: 500,
      failed,
      error: `${failed.length} image(s) could not move to Trash. The workspace, its tags and its collections were kept. Try again.`,
    };
  }
  return database.transaction((): DeleteWorkspaceResult => {
    const live = database
      .query(
        'SELECT COUNT(*) AS count FROM catalog_images WHERE workspace_id = ? AND is_deleted = 0',
      )
      .get(id) as { count: number };
    if (live.count > 0) {
      return { ok: false, status: 409, error: 'New images arrived in this workspace. Try again.' };
    }
    database
      .query('UPDATE catalog_images SET deleted_workspace_name = ? WHERE workspace_id = ?')
      .run(existing.name, id);
    database.query('DELETE FROM catalog_tags WHERE workspace_id = ?').run(id);
    database.query('DELETE FROM catalog_organize_history WHERE workspace_id = ?').run(id);
    // Collection members cascade (FK ON DELETE CASCADE).
    database.query('DELETE FROM catalog_collections WHERE workspace_id = ?').run(id);
    database.query('DELETE FROM workspaces WHERE id = ?').run(id);
    return { ok: true };
  })();
}

export function ensureDefaultWorkspace(db?: Database) {
  const database = getDb(db);
  ensureDefaultWorkspaceRow(database);
  return getWorkspaceFromDb(database, DEFAULT_WORKSPACE_ID);
}

export function getWorkspace(id: string, db?: Database) {
  return getWorkspaceFromDb(getDb(db), id);
}

export function listWorkspaces(db?: Database) {
  return listWorkspacesFromDb(getDb(db));
}
