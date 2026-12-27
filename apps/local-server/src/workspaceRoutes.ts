import { Hono, type Context } from 'hono';
import { Exit, Schema } from 'effect';

import {
  CreateStudioWorkspaceRequestSchema,
  UpdateStudioWorkspaceRequestSchema,
  ReorderStudioWorkspacesRequestSchema,
} from '../../../packages/shared/src/studioApiSchemas';
import type {
  CatalogBatchCommandResult,
  WorkspaceChangedEventPayload,
} from '../../../packages/shared/src/types';
import { validateCatalogTags, validateTagColor } from '../../../packages/shared/src/catalogTags';
import {
  normalizeWorkspaceStyleScope,
  normalizeWorkspaceAccent,
  validateWorkspaceEmoji,
  type WorkspaceAccent,
  type WorkspaceStyleRef,
} from '../../../packages/shared/src/workspaceContracts';

import {
  createWorkspaceInDb,
  deleteWorkspaceFromDb,
  getWorkspaceFromDb,
  listWorkspacesFromDb,
  readRecentStyles,
  updateRecentStyles,
  reorderWorkspacesInDb,
  setWorkspaceAppearanceInDb,
  updateWorkspaceInDb,
  type DeleteWorkspaceResult,
  type SetWorkspaceAppearanceResult,
} from './db/workspaces';
import { getDb } from './db/connection';
import { serializeCatalogFileMoves } from './catalogFileMoves';
import type { WorkspaceFolderRenameRefusal } from './workspaceFolders';

function listCatalogWorkspaces() {
  return listWorkspacesFromDb(getDb());
}

function getCatalogWorkspace(id: string) {
  return getWorkspaceFromDb(getDb(), id);
}

function createCatalogWorkspace(input: {
  id?: string;
  name: string;
  filter?: Record<string, unknown>;
  sortOrder?: 'newest' | 'oldest' | 'favorite';
  accent?: WorkspaceAccent | null;
  emoji?: string | null;
}) {
  return createWorkspaceInDb(getDb(), input);
}

export interface WorkspaceRoutePatch {
  name?: string;
  filter?: Record<string, unknown>;
  sortOrder?: 'newest' | 'oldest' | 'favorite';
  accent?: WorkspaceAccent | null;
  emoji?: string | null;
  styleScope?: readonly WorkspaceStyleRef[];
  collectionFolders?: boolean;
}

function updateCatalogWorkspace(
  id: string,
  patch: WorkspaceRoutePatch,
): ReturnType<typeof updateWorkspaceInDb> | WorkspaceFolderRenameRefusal {
  return updateWorkspaceInDb(getDb(), id, patch);
}

export interface WorkspaceRoutesDependencies {
  onWorkspaceChanged: (change: WorkspaceChangedEventPayload) => void;
  listCatalogWorkspaces: typeof listCatalogWorkspaces;
  getCatalogWorkspace: typeof getCatalogWorkspace;
  createCatalogWorkspace: typeof createCatalogWorkspace;
  updateCatalogWorkspace: typeof updateCatalogWorkspace;
  deleteCatalogWorkspace: (
    id: string,
  ) => DeleteWorkspaceResult | boolean | Promise<DeleteWorkspaceResult>;
  /** Moves the workspace's live images to the Trash through the soft-delete path. */
  trashWorkspaceImages: (
    workspaceId: string,
  ) => CatalogBatchCommandResult | Promise<CatalogBatchCommandResult>;
  reorderCatalogWorkspaces: (ids: readonly string[]) => ReturnType<typeof reorderWorkspacesInDb>;
  setWorkspaceAppearance: (
    id: string,
    appearance: Parameters<typeof setWorkspaceAppearanceInDb>[2],
  ) => SetWorkspaceAppearanceResult;
}

function requireAccent(value: unknown) {
  const accent = normalizeWorkspaceAccent(value);
  if (!accent) throw new Error('Choose one of the workspace accent colors.');
  return accent;
}

/** Up to 100 `{name, color}` items; any tag name the Library stores, colors `#rrggbb` or null. */
function parseTagColors(value: unknown) {
  if (!Array.isArray(value) || value.length < 1 || value.length > 100)
    throw new Error('tagColors needs 1 to 100 items.');
  return value.map((item) => {
    const { name, color } = (item ?? {}) as { name?: unknown; color?: unknown };
    if (typeof name !== 'string') throw new Error('Each tag color needs a name.');
    return { name: validateCatalogTags([name])[0], color: validateTagColor(color) };
  });
}

function normalizeWorkspaceBoundaryAliases(body: unknown) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return body;
  const record = body as Record<string, unknown>;
  return {
    ...record,
    filter: record.filter ?? record.filterJson ?? record.filter_json,
    sortOrder: record.sortOrder ?? record.sort_order,
  };
}

function invalidWorkspaceBody(c: Context) {
  return c.json(
    {
      error: 'Invalid request body',
      code: 'invalid_request_body',
      reason: 'Request payload does not match the shared Workspace boundary schema.',
    },
    400,
  );
}

export function createWorkspaceRoutes(
  dependencies: Partial<WorkspaceRoutesDependencies> &
    Pick<WorkspaceRoutesDependencies, 'trashWorkspaceImages'>,
) {
  const {
    listCatalogWorkspaces: listWorkspaces = listCatalogWorkspaces,
    getCatalogWorkspace: readWorkspace = getCatalogWorkspace,
    createCatalogWorkspace: createWorkspace = createCatalogWorkspace,
    updateCatalogWorkspace: updateWorkspace = updateCatalogWorkspace,
    trashWorkspaceImages,
    reorderCatalogWorkspaces = (ids) => reorderWorkspacesInDb(getDb(), ids),
    setWorkspaceAppearance: setAppearance = (id, appearance) =>
      setWorkspaceAppearanceInDb(getDb(), id, appearance),
    deleteCatalogWorkspace: deleteWorkspace = (id: string) =>
      deleteWorkspaceFromDb(getDb(), id, trashWorkspaceImages),
  } = dependencies;
  const routes = new Hono();
  routes.get('/', (c) => c.json(listWorkspaces()));
  routes.put('/order', async (c) => {
    const decoded = Schema.decodeUnknownExit(ReorderStudioWorkspacesRequestSchema)(
      await c.req.json().catch(() => null),
    );
    if (Exit.isFailure(decoded)) return invalidWorkspaceBody(c);
    try {
      const ordered = reorderCatalogWorkspaces(decoded.value.ids);
      return ordered
        ? c.json(ordered)
        : c.json({ error: 'Workspace list changed. Refresh and try again.' }, 409);
    } catch (error) {
      const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : '';
      if (code === 'SQLITE_BUSY' || code.startsWith('SQLITE_BUSY_')) {
        return c.json({ error: 'Database is busy. Try reordering workspaces again.' }, 503, {
          'Retry-After': '1',
        });
      }
      throw error;
    }
  });
  routes.post('/', async (c) => {
    const rawBody = await c.req.json().catch(() => null);
    const decoded = Schema.decodeUnknownExit(CreateStudioWorkspaceRequestSchema)(
      normalizeWorkspaceBoundaryAliases(rawBody),
    );
    if (Exit.isFailure(decoded)) return invalidWorkspaceBody(c);
    const body = decoded.value;
    let emoji: string | null | undefined;
    try {
      emoji = body.emoji === undefined ? undefined : validateWorkspaceEmoji(body.emoji);
    } catch {
      return invalidWorkspaceBody(c);
    }
    const requestedId = typeof body.id === 'string' ? body.id.trim() : '';
    const existingWorkspace = requestedId ? readWorkspace(requestedId) : null;
    if (existingWorkspace) {
      return c.json(existingWorkspace, 200);
    }
    const workspace = createWorkspace({
      id: requestedId || undefined,
      name: body.name?.trim() || 'Untitled Workspace',
      filter: body.filter ?? {},
      sortOrder: body.sortOrder ?? 'newest',
      accent: body.accent,
      emoji,
    });
    dependencies.onWorkspaceChanged?.({ workspace });
    return c.json(workspace, 201);
  });
  routes.get('/:id/recent-styles', (c) => {
    const styles = readRecentStyles(getDb(), c.req.param('id'));
    return styles ? c.json({ styles }) : c.json({ error: 'Workspace not found' }, 404);
  });
  routes.post('/:id/recent-styles', async (c) => {
    const input = await c.req.json().catch(() => null);
    const refs = normalizeWorkspaceStyleScope(input);
    if (
      !Array.isArray(input) ||
      !refs.length ||
      input.length > 20 ||
      refs.length !== input.length ||
      refs.some((ref) => !ref.presetId || ref.packId.length > 200 || ref.presetId.length > 200)
    )
      return invalidWorkspaceBody(c);
    const styles = updateRecentStyles(getDb(), c.req.param('id'), refs);
    return styles ? c.json({ styles }) : c.json({ error: 'Workspace not found' }, 404);
  });
  routes.delete('/:id/recent-styles', (c) => {
    const styles = updateRecentStyles(getDb(), c.req.param('id'), 'clear');
    return styles ? c.json({ styles }) : c.json({ error: 'Workspace not found' }, 404);
  });

  routes.get('/:id', (c) => {
    const workspace = readWorkspace(c.req.param('id'));
    return workspace ? c.json(workspace) : c.json({ error: 'Workspace not found' }, 404);
  });
  routes.patch('/:id', async (c) => {
    const rawBody = await c.req.json().catch(() => null);
    const decoded = Schema.decodeUnknownExit(UpdateStudioWorkspaceRequestSchema)(
      normalizeWorkspaceBoundaryAliases(rawBody),
    );
    if (Exit.isFailure(decoded)) return invalidWorkspaceBody(c);
    const body = decoded.value;
    let emoji: string | null | undefined;
    try {
      emoji = body.emoji === undefined ? undefined : validateWorkspaceEmoji(body.emoji);
    } catch {
      return invalidWorkspaceBody(c);
    }
    const id = c.req.param('id');
    const update = () =>
      updateWorkspace(id, {
        name: body.name,
        filter: body.filter,
        sortOrder: body.sortOrder,
        accent: body.accent,
        emoji,
        styleScope: body.styleScope,
        collectionFolders: body.collectionFolders,
      });
    const workspace =
      body.name === undefined && body.collectionFolders === undefined
        ? update()
        : await serializeCatalogFileMoves(id, update);
    // A rename whose folder could not move changed nothing.
    if (workspace && 'error' in workspace) return c.json(workspace, 409);
    if (workspace) dependencies.onWorkspaceChanged?.({ workspace });
    return workspace ? c.json(workspace) : c.json({ error: 'Workspace not found' }, 404);
  });
  // Accent, emoji and tag colors together, in one transaction (studio_set_appearance).
  routes.put('/:id/appearance', async (c) => {
    const body = await c.req.json().catch(() => null);
    if (!body || typeof body !== 'object' || Array.isArray(body)) return invalidWorkspaceBody(c);
    const record = body as Record<string, unknown>;
    let appearance: Parameters<typeof setAppearance>[1];
    try {
      appearance = {
        ...(record.accent !== undefined && {
          accent: record.accent === null ? null : requireAccent(record.accent),
        }),
        ...(record.emoji !== undefined && { emoji: validateWorkspaceEmoji(record.emoji) }),
        ...(record.tagColors !== undefined && { tagColors: parseTagColors(record.tagColors) }),
      };
    } catch (error) {
      return c.json({ error: error instanceof Error ? error.message : 'Invalid appearance.' }, 400);
    }
    const result = setAppearance(c.req.param('id'), appearance);
    if (result.ok) return c.json({ ...result.workspace, tagColors: result.tagColors });
    if (result.error === 'unknown_workspace') return c.json({ error: 'Workspace not found' }, 404);
    return c.json(
      {
        error: 'Unknown tags in this workspace. Nothing changed.',
        unknownTags: result.unknownTags,
      },
      400,
    );
  });
  routes.delete('/:id', async (c) => {
    const result = await serializeCatalogFileMoves(null, () => deleteWorkspace(c.req.param('id')));
    if (result === true || (result && typeof result === 'object' && result.ok)) {
      dependencies.onWorkspaceChanged?.({ deletedId: c.req.param('id') });
      return c.json({ ok: true });
    }
    if (result && typeof result === 'object') {
      const { error, code, failed } = result;
      return c.json({ error, code, ...(failed && { failed }) }, result.status);
    }
    return c.json({ error: 'Workspace not found' }, 404);
  });
  return routes;
}
