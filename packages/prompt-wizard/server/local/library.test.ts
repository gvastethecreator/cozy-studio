import { createHash } from 'node:crypto';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LIBRARY_SCHEMA_VERSION, openLibrary, type LocalLibrary } from './library';

// Vitest runs on Node: back the bun:sqlite calls of the library with node:sqlite.
vi.mock('bun:sqlite', async () => ({ Database: (await import('node:sqlite')).DatabaseSync }));

const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jf1kAAAAASUVORK5CYII=';
const PNG_ID = createHash('sha256').update(Buffer.from(PNG, 'base64')).digest('hex');
const openLibraries: LocalLibrary[] = [];
const directories: string[] = [];

async function tempDirectory() {
  const directory = await mkdtemp(path.join(tmpdir(), 'pw-library-'));
  directories.push(directory);
  return directory;
}

async function tempLibrary() {
  const library = openLibrary(path.join(await tempDirectory(), 'library.sqlite'));
  openLibraries.push(library);
  return library;
}

function session(id = 'session-1', extra: Record<string, unknown> = {}) {
  return {
    id,
    name: 'Sesión',
    timestamp: 10,
    mode: 'ANALYZER',
    results: [],
    batches: [],
    version: 1,
    isAnalyzed: false,
    createdAt: 10,
    updatedAt: 10,
    technicalAnalysis: null,
    ...extra,
  };
}

function project(id = 'workspace-1', sessions = [session()], extra: Record<string, unknown> = {}) {
  return {
    id,
    name: 'Local',
    description: '',
    color: '#222222',
    version: 1,
    createdAt: 1,
    updatedAt: 1,
    sessions,
    ...extra,
  };
}

/** A project row and its sessions through the v4 operations. */
function seed(library: LocalLibrary, id = 'workspace-1', sessions = [session()]) {
  library.saveWorkspace(project(id, []));
  for (const item of [...sessions].reverse()) library.saveSession(id, item);
  return library.readWorkspace(id)!;
}

afterEach(async () => {
  for (const library of openLibraries.splice(0)) library.close();
  await Promise.all(
    directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

describe('local library', () => {
  it('normalizes a stored Gemini provider id and keeps the project', async () => {
    const library = await tempLibrary();
    library.saveWorkspace(project('kept'));
    library.saveSettings({ analysisProviderId: 'gemini', enableHighFidelity: true });
    expect(library.readSettings()).toMatchObject({ analysisProviderId: 'claude-code' });
    expect(library.readWorkspace('kept')?.name).toBe('Local');
  });

  it('rolls back a bad backup import and keeps settings on a documents-only import', async () => {
    const library = await tempLibrary();
    library.saveSettings({ analysisProviderId: 'codex', enableHighFidelity: true });
    library.saveWorkspace(project('kept'));
    const beforeImport = library.revision();
    expect(() =>
      library.importBackup({
        schemaVersion: 3,
        workspaces: [project('replacement')],
        trash: [
          { id: 'trash-ok', type: 'SESSION', deletedAt: 1, data: { id: 'session-1' } },
          { id: 'broken' },
        ],
        preferences: { analysisProviderId: 'claude-code' },
      }),
    ).toThrow();
    expect(library.revision()).toBe(beforeImport);
    expect(library.readWorkspace('kept')?.name).toBe('Local');
    expect(library.readWorkspace('replacement')).toBeNull();
    expect(library.readSettings()).toMatchObject({ analysisProviderId: 'codex' });
    const stale = library.readWorkspace('kept')!;
    library.importBackup({ workspaces: [project('kept')], trash: [] });
    expect(library.readSettings()).toMatchObject({ analysisProviderId: 'codex' });
    expect(() => library.saveWorkspace(stale)).toThrow(/changed in another/i);
  });

  it('saves one session at a time, rejects stale versions and patches receipts in one write', async () => {
    const library = await tempLibrary();
    seed(library, 'shared', [session('session-1', { results: [{ id: 'result-1' }] })]);
    const other = openLibrary(library.filePath);
    openLibraries.push(other);

    const first = library.readSession('shared', 'session-1');
    const saved = library.saveSession('shared', { ...first, technicalAnalysis: 'informe' });
    expect(saved.version).toBe(2);
    // A writer still holding version 1 does not overwrite the report.
    expect(() => other.saveSession('shared', { ...first, name: 'Stale edit' })).toThrow(
      /changed in another/,
    );
    expect(other.readSession('shared', 'session-1').technicalAnalysis).toBe('informe');

    const receipt = (requestId: string, status: string) => ({ requestId, status, jobIds: [] });
    const revision = library.revision();
    const patched = library.patchSession('shared', 'session-1', {
      set: { isLocalOnly: true },
      receipts: [
        { resultId: 'result-1', receipt: receipt('a', 'queued') },
        { resultId: 'result-1', receipt: receipt('b', 'queued') },
        { resultId: 'gone', receipt: receipt('c', 'queued') },
      ],
    });
    expect(library.revision()).toBe(revision + 1);
    expect(patched).toMatchObject({ version: 3, missing: ['gone'] });
    library.patchSession('shared', 'session-1', {
      version: 3,
      set: { name: 'Retrato', isLocalOnly: null },
      receipts: [{ resultId: 'result-1', receipt: receipt('a', 'completed') }],
    });
    const stored = library.readSession('shared', 'session-1') as {
      name: string;
      version: number;
      results: { cozyGenerations: { requestId: string; status: string }[] }[];
    };
    expect(stored.name).toBe('Retrato');
    expect(stored.version).toBe(4);
    expect('isLocalOnly' in stored).toBe(false);
    expect(stored.results[0]!.cozyGenerations).toEqual([
      receipt('a', 'completed'),
      receipt('b', 'queued'),
    ]);
    expect(() => library.patchSession('shared', 'session-1', { version: 3, set: {} })).toThrow(
      /changed in another/,
    );
    expect(() => library.patchSession('shared', 'session-1', { set: { id: 'x' } })).toThrow(/id/);
    // A metadata save does not touch the sessions.
    const workspace = library.readWorkspace('shared')!;
    library.saveWorkspace({ ...workspace, name: 'Renamed', sessions: [] });
    expect(library.readWorkspace('shared')!.sessions).toHaveLength(1);
  });

  it('keeps only the catalog id of a session image, never its bytes', async () => {
    const library = await tempLibrary();
    seed(library);
    const media = {
      name: 'a.webp',
      mimeType: 'image/webp',
      type: 'IMAGE',
      catalogImageId: 'cat-1',
    };
    const current = library.readSession('workspace-1', 'session-1');
    expect(() =>
      library.saveSession('workspace-1', { ...current, media: { ...media, data: PNG } }),
    ).toThrow(/Cozy's library/);
    // A kept-bytes id must already be in the library: only a v3 migration writes one.
    expect(() =>
      library.saveSession('workspace-1', {
        ...current,
        media: { name: 'a.png', mimeType: 'image/png', type: 'IMAGE', imageId: PNG_ID },
      }),
    ).toThrow(/not in the library/);
    expect(() =>
      library.saveSession('workspace-1', {
        ...current,
        media: { name: 'a.png', mimeType: 'image/png', type: 'IMAGE' },
      }),
    ).toThrow(/valid id/);
    library.saveSession('workspace-1', {
      ...current,
      media: { ...media, previewUrl: 'http://x/images/cat-1' },
    });
    expect(library.readSession('workspace-1', 'session-1').media).toEqual(media);
  });

  it('rejects secrets and missing deletes without rewriting the library', async () => {
    const library = await tempLibrary();
    library.saveSettings({ analysisProviderId: 'codex' });
    const revision = library.revision();
    expect(() =>
      library.saveSettings({ analysisProviderId: 'codex', apiKey: 'sk-test-secret' }),
    ).toThrow(/claves|tokens/);
    expect(library.readSettings()).toEqual({ analysisProviderId: 'codex' });
    expect(library.revision()).toBe(revision);
    library.deleteWorkspace('missing');
    library.clearTrash();
    expect(library.revision()).toBe(revision);
  });

  it('rolls back a trash move if deletion fails and restores the original session atomically', async () => {
    const library = await tempLibrary();
    seed(library);
    const direct = new DatabaseSync(library.filePath);
    try {
      direct.exec(
        "CREATE TRIGGER fail_delete BEFORE DELETE ON documents WHEN old.kind = 'workspace' BEGIN SELECT RAISE(ABORT, 'injected failure'); END",
      );
      const revision = library.revision();
      expect(() => library.trashWorkspace('workspace-1', 1)).toThrow('injected failure');
      expect(library.listTrash()).toEqual([]);
      expect(library.readWorkspace('workspace-1')!.sessions).toEqual([session()]);
      expect(library.revision()).toBe(revision);
      direct.exec('DROP TRIGGER fail_delete');
    } finally {
      direct.close();
    }
    const trashed = library.trashSession('workspace-1', 'session-1', 1);
    expect(trashed.sessions).toEqual([]);
    expect(library.listTrash()).toHaveLength(1);
    const restored = library.restoreTrash('session-1');
    expect(restored.sessions).toEqual([session()]);
    expect(library.listTrash()).toEqual([]);
    library.trashWorkspace('workspace-1', Number(restored.version));
    expect(library.listWorkspaces()).toEqual([]);
    expect(library.restoreTrash('workspace-1').sessions).toEqual([session()]);
  });

  it('keeps a tombstone for a trashed session until it is restored', async () => {
    const library = await tempLibrary();
    const reported = session('reported', {
      isAnalyzed: true,
      technicalAnalysis: 'informe',
      results: [{ id: 'prompt-1' }],
    });
    const original = seed(library, 'project', [reported]);
    const deleted = library.trashSession('project', 'reported', Number(original.version));
    expect(deleted.sessions).toEqual([]);
    expect(deleted.deletedSessionIds).toEqual(['reported']);
    // A tab still showing the session cannot write it back.
    expect(() => library.saveSession('project', reported)).toThrow(/moved to the trash/);
    const restored = library.restoreTrash('reported');
    expect(restored.sessions).toEqual([reported]);
    expect(restored.deletedSessionIds).toBeUndefined();
    library.trashSession('project', 'reported', Number(restored.version));
    expect(() => library.saveSession('project', reported)).toThrow(/moved to the trash/);
    expect(library.readWorkspace('project')!.sessions).toEqual([]);
  });

  it('moves a v3 library to v5 after a readable backup: one row per session, each image once, archives on the shelf', async () => {
    const directory = await tempDirectory();
    const filePath = path.join(directory, 'library.sqlite');
    const inline = {
      name: 'retrato.png',
      data: PNG,
      mimeType: 'image/png',
      type: 'IMAGE',
      previewUrl: `data:image/png;base64,${PNG}`,
    };
    const archived = {
      id: 'p1',
      kind: 'prompt',
      title: 'Portrait',
      text: 'A portrait in warm window light',
      tags: ['portrait'],
      format: 'natural',
      createdAt: 5,
      source: { resultId: 'r1' },
    };
    const legacy = new DatabaseSync(filePath);
    legacy.exec(`
      CREATE TABLE documents (kind TEXT NOT NULL, id TEXT NOT NULL, body TEXT NOT NULL, PRIMARY KEY (kind, id));
      CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    `);
    const put = legacy.prepare('INSERT INTO documents (kind, id, body) VALUES (?, ?, ?)');
    put.run(
      'workspace',
      'inbox',
      JSON.stringify(
        project(
          'inbox',
          [
            session('a', { media: inline, visualAnalysis: { palette: [], keywords: ['x'] } }),
            session('b', {
              media: { ...inline, catalogImageId: 'cat-1' },
              version: 4,
              promptArchive: [archived],
            }),
          ],
          { name: 'Sin proyecto', version: 5, revivedSessionIds: ['a'] },
        ),
      ),
    );
    put.run(
      'trash',
      'c',
      JSON.stringify({
        id: 'c',
        type: 'SESSION',
        deletedAt: 1,
        workspaceId: 'inbox',
        data: session('c', { media: inline }),
      }),
    );
    const setMeta = legacy.prepare('INSERT INTO meta (key, value) VALUES (?, ?)');
    setMeta.run('libraryId', 'library-1');
    setMeta.run('revision', '7');
    setMeta.run('schemaVersion', '3');
    legacy.close();

    const library = openLibrary(filePath);
    openLibraries.push(library);

    const backups = (await readdir(directory)).filter((name) =>
      name.startsWith('library.sqlite.bak-'),
    );
    expect(backups).toHaveLength(1);
    // The copy reads back as the v3 library it was.
    const copy = new DatabaseSync(path.join(directory, backups[0]!), { readOnly: true });
    try {
      expect(copy.prepare("SELECT value FROM meta WHERE key = 'schemaVersion'").get()).toEqual({
        value: '3',
      });
      const body = copy.prepare("SELECT body FROM documents WHERE id = 'inbox'").get() as {
        body: string;
      };
      expect(JSON.parse(body.body).sessions).toHaveLength(2);
      expect(body.body).toContain(PNG);
    } finally {
      copy.close();
    }

    expect(library.revision()).toBe(8);
    const workspace = library.readWorkspace('inbox')!;
    expect(workspace).toMatchObject({ inbox: true, version: 6 });
    expect(workspace.revivedSessionIds).toBeUndefined();
    const media = { name: 'retrato.png', mimeType: 'image/png', type: 'IMAGE', imageId: PNG_ID };
    expect(workspace.sessions).toEqual([
      {
        ...session('a', { visualAnalysis: { palette: [] } }),
        media: { ...media, width: 1, height: 1 },
      },
      {
        ...session('b', { version: 4, promptArchive: [archived] }),
        media: { ...media, width: 1, height: 1, catalogImageId: 'cat-1' },
      },
    ]);
    // v5: the archive is copied to the shelf; the session keeps its own.
    expect(library.shelf.listPrompts()).toEqual([
      expect.objectContaining({
        id: 'archive:b:p1',
        workspaceId: 'inbox',
        text: archived.text,
        tags: ['portrait'],
        source: { kind: 'session', id: 'b' },
        createdAt: 5,
      }),
    ]);
    expect((library.listTrash()[0]!.data as { media: unknown }).media).toEqual({
      ...media,
      width: 1,
      height: 1,
    });
    expect(JSON.stringify(library.listWorkspaces())).not.toContain(PNG);
    library.close();

    const direct = new DatabaseSync(filePath, { readOnly: true });
    try {
      expect(direct.prepare('SELECT COUNT(*) AS n FROM images').get()).toEqual({ n: 1 });
      expect(direct.prepare('SELECT COUNT(*) AS n FROM sessions').get()).toEqual({ n: 2 });
      expect(direct.prepare("SELECT value FROM meta WHERE key = 'schemaVersion'").get()).toEqual({
        value: String(LIBRARY_SCHEMA_VERSION),
      });
    } finally {
      direct.close();
    }

    const reopened = openLibrary(filePath);
    openLibraries.push(reopened);
    expect(reopened.revision()).toBe(8);
    expect(
      (await readdir(directory)).filter((name) => name.startsWith('library.sqlite.bak-')),
    ).toHaveLength(1);
    // A backup carries the image once, the chats and the shelf, and restores them.
    const chat = reopened.shelf.createChat({ workspaceId: 'inbox', title: 'Ideas' });
    reopened.shelf.appendTurns(chat.id, [{ role: 'user', text: 'Three prompts, please' }]);
    const backup = reopened.exportBackup();
    expect(backup.images.map((image) => image.id)).toEqual([PNG_ID]);
    reopened.importBackup(backup);
    expect(reopened.readWorkspace('inbox')!.sessions).toHaveLength(2);
    expect(reopened.readImage(PNG_ID)).not.toBeNull();
    expect(reopened.shelf.readChat(chat.id).turns.map((turn) => turn.text)).toEqual([
      'Three prompts, please',
    ]);
    expect(reopened.shelf.listPrompts().map((prompt) => prompt.id)).toEqual(['archive:b:p1']);
    // Kept bytes go when no session or trash item uses them any more.
    for (const id of ['a', 'b'])
      reopened.trashSession('inbox', id, reopened.readWorkspace('inbox')!.version as number);
    reopened.clearTrash();
    expect(reopened.readImage(PNG_ID)).toBeNull();
  });

  it('cleans a version 1 library once, after a readable backup copy', async () => {
    const directory = await tempDirectory();
    const filePath = path.join(directory, 'library.sqlite');
    const receipt = {
      requestId: 'batch-1',
      catalogImageIds: ['image-1'],
      localCopies: [{ catalogImageId: 'image-1', sha256: 'a'.repeat(64) }],
    };
    const kept = session('extractor', {
      mode: 'EXTRACTOR',
      labChat: [{ id: 'm1', role: 'user', text: 'hola', timestamp: 1 }],
      inspectorState: {
        preset: 'Video General',
        formats: ['Video Director (Runway/Kling)', 'Video'],
        motionIntensity: 'high',
      },
      spatialData: [{ label: 'Papel', box_2d: [0, 0, 10, 10] }],
      results: [
        { id: 'prompt-1', cozyGenerations: [receipt] },
        {
          id: 'prompt-2',
          origin: { format: 'Video Director (Runway/Kling)' },
          contentVideo: 'Dolly in + the paper lifts',
        },
      ],
    });
    const archived = {
      id: 'p1',
      kind: 'prompt',
      title: 'Portrait',
      text: 'A portrait in warm window light',
      tags: ['portrait'],
      format: 'natural',
      createdAt: 5,
      source: { resultId: 'r1' },
    };
    const legacy = new DatabaseSync(filePath);
    legacy.exec(`
      CREATE TABLE documents (kind TEXT NOT NULL, id TEXT NOT NULL, body TEXT NOT NULL, PRIMARY KEY (kind, id));
      CREATE TABLE cozy_assets (sha256 TEXT PRIMARY KEY, byte_length INTEGER NOT NULL, mime_type TEXT NOT NULL, bytes BLOB NOT NULL, provenance TEXT NOT NULL);
      CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    `);
    const put = legacy.prepare('INSERT INTO documents (kind, id, body) VALUES (?, ?, ?)');
    put.run(
      'workspace',
      'workspace-1',
      JSON.stringify(
        project('workspace-1', [
          kept,
          session('video', { mode: 'VIDEO_ANALYSIS' }),
          session('lab', { mode: 'LABORATORY' }),
        ]),
      ),
    );
    put.run(
      'trash',
      'old-video',
      JSON.stringify({
        id: 'old-video',
        type: 'SESSION',
        deletedAt: 1,
        workspaceId: 'workspace-1',
        data: session('old-video', { mode: 'VIDEO_ANALYSIS' }),
      }),
    );
    const setMeta = legacy.prepare('INSERT INTO meta (key, value) VALUES (?, ?)');
    setMeta.run('libraryId', 'library-1');
    setMeta.run('revision', '7');
    setMeta.run(`migration:browser-${'a'.repeat(64)}`, '2026-01-01T00:00:00.000Z');
    setMeta.run(
      'preferences',
      JSON.stringify({
        analysisProviderId: 'grok',
        enableHighFidelity: true,
        cloudConfig: { isEnabled: false, apiKey: '' },
        defaultThemeIndex: 2,
        cozyBaseUrl: 'http://127.0.0.1:17223',
        credits: 50,
      }),
    );
    legacy
      .prepare('INSERT INTO cozy_assets VALUES (?, 3, ?, ?, ?)')
      .run('b'.repeat(64), 'image/png', Buffer.from([1, 2, 3]), '{}');
    legacy.close();

    const library = openLibrary(filePath);
    openLibraries.push(library);

    const backups = (await readdir(directory)).filter((name) =>
      name.startsWith('library.sqlite.bak-'),
    );
    expect(backups).toHaveLength(1);
    const copy = new DatabaseSync(path.join(directory, backups[0]!), { readOnly: true });
    try {
      expect(copy.prepare('SELECT COUNT(*) AS n FROM documents').get()).toEqual({ n: 2 });
      expect(copy.prepare('SELECT COUNT(*) AS n FROM cozy_assets').get()).toEqual({ n: 1 });
    } finally {
      copy.close();
    }

    expect(library.revision()).toBe(8);
    const workspace = library.readWorkspace('workspace-1')!;
    expect(workspace.version).toBe(2);
    expect(workspace.deletedSessionIds).toEqual(['video', 'lab']);
    expect(workspace.sessions).toEqual([
      {
        ...session('extractor'),
        mode: 'ANALYZER',
        inspectorState: {
          preset: 'General Analysis',
          formats: ['Video'],
          video: { generatorId: 'veo-3.1' },
        },
        results: [
          {
            id: 'prompt-1',
            cozyGenerations: [{ requestId: 'batch-1', catalogImageIds: ['image-1'] }],
          },
          {
            id: 'prompt-2',
            origin: { format: 'Video' },
            legacyVideoText: 'Dolly in + the paper lifts',
          },
        ],
      },
    ]);
    expect(library.listTrash()).toEqual([]);
    expect(library.readSettings()).toEqual({
      analysisProviderId: 'claude-code',
      enableHighFidelity: true,
    });
    expect(library.status()).toMatchObject({ libraryId: 'library-1', workspaceCount: 1 });
    library.close();

    const direct = new DatabaseSync(filePath, { readOnly: true });
    try {
      expect(
        direct.prepare("SELECT name FROM sqlite_master WHERE name = 'cozy_assets'").get(),
      ).toBeUndefined();
      expect(direct.prepare("SELECT value FROM meta WHERE key = 'schemaVersion'").get()).toEqual({
        value: String(LIBRARY_SCHEMA_VERSION),
      });
      expect(
        direct.prepare("SELECT COUNT(*) AS n FROM meta WHERE key LIKE 'migration:%'").get(),
      ).toEqual({ n: 0 });
    } finally {
      direct.close();
    }
  });
});
