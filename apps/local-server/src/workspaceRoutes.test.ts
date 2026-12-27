import { describe, expect, it, vi } from 'vitest';

import { openTestDatabase } from './db/testDatabase';
import {
  createWorkspaceInDb,
  deleteWorkspaceFromDb,
  getWorkspaceFromDb,
  listWorkspacesFromDb,
  reorderWorkspacesInDb,
  setWorkspaceAppearanceInDb,
  updateWorkspaceInDb,
} from './db/workspaces';
import { createWorkspaceRoutes, type WorkspaceRoutesDependencies } from './workspaceRoutes';

function createRouteHarness() {
  const createCatalogWorkspace: WorkspaceRoutesDependencies['createCatalogWorkspace'] = vi.fn(
    (input) => ({
      id: input.id ?? 'created-workspace',
      name: input.name,
      filter: input.filter ?? {},
      sortOrder: input.sortOrder ?? 'newest',
      styleScope: [],
      createdAt: '2026-08-08T00:00:00.000Z',
      updatedAt: '2026-08-08T00:00:00.000Z',
    }),
  );
  const routes = createWorkspaceRoutes({
    listCatalogWorkspaces: vi.fn(() => []),
    getCatalogWorkspace: vi.fn(() => null),
    createCatalogWorkspace,
    updateCatalogWorkspace: vi.fn(() => null),
    deleteCatalogWorkspace: vi.fn(() => false),
    trashWorkspaceImages: vi.fn(),
  });
  return { routes, createCatalogWorkspace };
}

describe('Workspace API shared boundary', () => {
  it('accepts the canonical StudioWorkspace input shape', async () => {
    const { routes, createCatalogWorkspace } = createRouteHarness();
    const response = await routes.request('/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'References',
        filter: { favorite: true },
        sortOrder: 'favorite',
      }),
    });

    expect(response.status).toBe(201);
    expect(createCatalogWorkspace).toHaveBeenCalledWith({
      id: undefined,
      name: 'References',
      filter: { favorite: true },
      sortOrder: 'favorite',
    });
  });

  it('rejects values outside the shared Workspace schema', async () => {
    const { routes, createCatalogWorkspace } = createRouteHarness();
    const response = await routes.request('/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Broken', sortOrder: 'manual' }),
    });

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({ code: 'invalid_request_body' });
    expect(createCatalogWorkspace).not.toHaveBeenCalled();
  });

  it('persists and validates workspace accent color and single-grapheme emoji', async () => {
    const db = openTestDatabase();
    createWorkspaceInDb(db, { id: 'ws-color', name: 'Palette', accent: 'teal', emoji: '🎨' });
    expect(getWorkspaceFromDb(db, 'ws-color')).toMatchObject({ accent: 'teal', emoji: '🎨' });

    const updated = updateWorkspaceInDb(db, 'ws-color', { accent: 'indigo', emoji: '🚀' });
    expect(updated).toMatchObject({ accent: 'indigo', emoji: '🚀' });

    const onWorkspaceChanged = vi.fn();
    const routes = createWorkspaceRoutes({
      onWorkspaceChanged,
      getCatalogWorkspace: (id) => getWorkspaceFromDb(db, id),
      updateCatalogWorkspace: (id, patch) => updateWorkspaceInDb(db, id, patch),
      trashWorkspaceImages: vi.fn(),
    });
    const badEmoji = await routes.request('/ws-color', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ emoji: 'not-an-emoji' }),
    });
    expect(badEmoji.status).toBe(400);
    expect(onWorkspaceChanged).not.toHaveBeenCalled();

    const cleared = await routes.request('/ws-color', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ accent: null, emoji: null }),
    });
    expect(cleared.status).toBe(200);
    const clearedWorkspace = await cleared.json();
    expect(clearedWorkspace).toMatchObject({ accent: null, emoji: null });
    expect(onWorkspaceChanged).toHaveBeenCalledWith({ workspace: clearedWorkspace });

    // Appearance saves the workspace and its tag colors together, or nothing.
    db.query(
      "INSERT INTO catalog_tags (workspace_id, name, color) VALUES ('ws-color', 'ink', NULL), ('ws-color', 'imported reference', NULL)",
    ).run();
    const appearanceRoutes = createWorkspaceRoutes({
      setWorkspaceAppearance: (id, appearance) => setWorkspaceAppearanceInDb(db, id, appearance),
      trashWorkspaceImages: vi.fn(),
    });
    const putAppearance = (body: unknown) =>
      appearanceRoutes.request('/ws-color/appearance', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
    const tagColor = () =>
      db
        .query("SELECT color FROM catalog_tags WHERE workspace_id = 'ws-color' AND name = 'ink'")
        .get();
    const unknown = await putAppearance({
      accent: 'rose',
      tagColors: [
        { name: 'ink', color: '#e56161' },
        { name: 'missing', color: '#e56161' },
      ],
    });
    expect(unknown.status).toBe(400);
    await expect(unknown.json()).resolves.toMatchObject({ unknownTags: ['missing'] });
    expect(getWorkspaceFromDb(db, 'ws-color')).toMatchObject({ accent: null });
    expect(tagColor()).toEqual({ color: null });

    const saved = await putAppearance({
      accent: 'rose',
      emoji: '🖋️',
      tagColors: [{ name: '#Ink', color: '#e56161' }],
    });
    expect(saved.status).toBe(200);
    await expect(saved.json()).resolves.toMatchObject({ accent: 'rose', emoji: '🖋️' });
    expect(tagColor()).toEqual({ color: '#e56161' });

    const spaced = await putAppearance({
      tagColors: [{ name: '#Imported Reference', color: '#3e8fe0' }],
    });
    await expect(spaced.json()).resolves.toMatchObject({
      tagColors: [{ name: 'imported reference', color: '#3e8fe0' }],
    });
    expect((await putAppearance({ tagColors: [{ name: '  ', color: null }] })).status).toBe(400);
  });
});

it('persists a complete workspace reorder after a busy response and rejects stale or duplicate lists', async () => {
  const db = openTestDatabase();
  createWorkspaceInDb(db, { id: 'a', name: 'A' });
  createWorkspaceInDb(db, { id: 'b', name: 'B' });
  const routes = createWorkspaceRoutes({
    trashWorkspaceImages: vi.fn(),
    reorderCatalogWorkspaces: vi
      .fn((ids: readonly string[]) => reorderWorkspacesInDb(db, ids))
      .mockImplementationOnce(() => {
        throw Object.assign(new Error('database is locked'), { code: 'SQLITE_BUSY' });
      }),
  });
  const reorder = () =>
    routes.request('/order', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids: ['b', 'default', 'a'] }),
    });
  const busy = await reorder();
  expect(busy.status).toBe(503);
  expect(busy.headers.get('Retry-After')).toBe('1');
  await expect(busy.json()).resolves.toEqual({
    error: 'Database is busy. Try reordering workspaces again.',
  });
  const response = await reorder();
  expect(response.status).toBe(200);
  expect((await response.json()).map((workspace: { id: string }) => workspace.id)).toEqual([
    'b',
    'default',
    'a',
  ]);
  expect(reorderWorkspacesInDb(db, ['a', 'a', 'default'])).toBeNull();
  createWorkspaceInDb(db, { id: 'c', name: 'C' });
  expect(reorderWorkspacesInDb(db, ['a', 'b', 'default'])).toBeNull();
  expect(listWorkspacesFromDb(db).map((w) => w.id)).toEqual(['b', 'default', 'a', 'c']);
});

describe('updateWorkspaceInDb', () => {
  it('stores a clean style scope, keeps it on other edits and clears it with []', () => {
    const database = openTestDatabase();
    createWorkspaceInDb(database, { id: 'ws-a', name: 'Project Atlas biomes' });
    updateWorkspaceInDb(database, 'ws-a', {
      styleScope: [
        { packId: 'fixture_ac', category: '1. Biomes' },
        { packId: 'fixture_ac', category: '1. Biomes' },
        { packId: 'fixture_ad', category: 'ignored', presetId: 'SPYH-001' },
        { packId: ' ' },
      ],
    });
    updateWorkspaceInDb(database, 'ws-a', { name: 'Biomas' });
    expect(getWorkspaceFromDb(database, 'ws-a')?.styleScope).toEqual([
      { packId: 'fixture_ac', category: '1. Biomes' },
      { packId: 'fixture_ad', presetId: 'SPYH-001' },
    ]);
    updateWorkspaceInDb(database, 'ws-a', { styleScope: [] });
    const row = database
      .query("SELECT style_scope_json FROM workspaces WHERE id = 'ws-a'")
      .get() as { style_scope_json: string | null };
    expect(row.style_scope_json).toBeNull();
  });
});

describe('deleteWorkspaceFromDb', () => {
  it('trashes the images first, then deletes the tags, collections and row of one workspace', async () => {
    const database = openTestDatabase();
    const at = '2026-11-02T00:00:00.000Z';
    database
      .query(
        "INSERT INTO libraries (id, name, path, is_default, created_at) VALUES ('lib', 'Data', '/data', 1, ?)",
      )
      .run(at);
    createWorkspaceInDb(database, { id: 'ws-a', name: 'A' });
    createWorkspaceInDb(database, { id: 'ws-b', name: 'B' });
    database
      .query(`INSERT INTO catalog_images (id, library_id, file_path, public_url, mime_type, workspace_id, created_at)
       VALUES ('image-a', 'lib', '/data/a.png', '/library/lib/a.png', 'image/png', 'ws-a', ?)`)
      .run(at);
    for (const workspaceId of ['ws-a', 'ws-b']) {
      database
        .query("INSERT INTO catalog_tags (workspace_id, name, color) VALUES (?, 'boss', '#fb7185')")
        .run(workspaceId);
      database
        .query(
          `INSERT INTO catalog_organize_history (id, workspace_id, source, changes_json, created_at) VALUES (?, ?, 'ui', '{}', ?)`,
        )
        .run(`organize-${workspaceId}`, workspaceId, at);
    }
    database
      .query(
        "INSERT INTO catalog_collections (id, workspace_id, name, created_at, updated_at) VALUES ('set-a', 'ws-a', 'Set', ?, ?)",
      )
      .run(at, at);
    database
      .query(
        "INSERT INTO catalog_collection_images (collection_id, image_id, added_at) VALUES ('set-a', 'image-a', ?)",
      )
      .run(at);
    const rows = (sql: string) => database.query(sql).all();
    const state = () => ({
      workspaces: rows('SELECT id FROM workspaces ORDER BY id'),
      tags: rows('SELECT workspace_id FROM catalog_tags ORDER BY workspace_id'),
      collections: rows('SELECT id FROM catalog_collections'),
      members: rows('SELECT image_id FROM catalog_collection_images'),
      history: rows('SELECT workspace_id FROM catalog_organize_history ORDER BY workspace_id'),
    });
    const kept = state();
    const trash = vi.fn(() => ({ failed: [] }));

    expect(await deleteWorkspaceFromDb(database, 'default', trash)).toMatchObject({ status: 400 });
    expect(await deleteWorkspaceFromDb(database, 'missing', trash)).toMatchObject({ status: 404 });
    database
      .query(
        "INSERT INTO jobs (id, workspace_id, kind, status, original_prompt, final_prompt_used, created_at, updated_at) VALUES ('job', 'ws-a', 'image_generate', 'running', 'test', 'test', ?, ?)",
      )
      .run(at, at);
    expect(await deleteWorkspaceFromDb(database, 'ws-a', trash)).toMatchObject({
      status: 409,
      code: 'workspace_has_jobs',
    });
    database.run("UPDATE jobs SET status = 'completed' WHERE id = 'job'");
    expect(trash).not.toHaveBeenCalled();

    const failed = [{ id: 'image-a', reason: 'operation_failed' as const }];
    expect(await deleteWorkspaceFromDb(database, 'ws-a', () => ({ failed }))).toMatchObject({
      ok: false,
      status: 500,
      failed,
    });
    expect(state()).toEqual(kept);

    // The trash ran, but a live image is still in the workspace.
    expect(await deleteWorkspaceFromDb(database, 'ws-a', trash)).toMatchObject({ status: 409 });
    expect(state()).toEqual(kept);

    trash.mockImplementation(() => {
      database.run("UPDATE catalog_images SET is_deleted = 1 WHERE workspace_id = 'ws-a'");
      return { failed: [] };
    });
    expect(await deleteWorkspaceFromDb(database, 'ws-a', trash)).toEqual({ ok: true });
    expect(trash).toHaveBeenLastCalledWith('ws-a');
    expect(state()).toEqual({
      workspaces: [{ id: 'default' }, { id: 'ws-b' }],
      tags: [{ workspace_id: 'ws-b' }],
      collections: [],
      members: [],
      history: [{ workspace_id: 'ws-b' }],
    });
    expect(rows('SELECT id, is_deleted FROM catalog_images')).toEqual([
      { id: 'image-a', is_deleted: 1 },
    ]);
  });
});
