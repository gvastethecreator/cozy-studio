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
    expect(() => library.saveWorkspace(stale)).toThrow(/cambi|versión/i);
  });

  it('reopens the same file and rejects stale versions without losing edits or reviving a tombstone', async () => {
    const library = await tempLibrary();
    const reported = project('shared', [
      session('session-1', {
        technicalAnalysis: 'informe guardado',
        isAnalyzed: true,
        results: [{ id: 'result-1' }],
        updatedAt: 50,
      }),
    ]);
    library.saveWorkspace(reported);
    library.close();
    const reopened = openLibrary(library.filePath);
    openLibraries.push(reopened);
    expect(reopened.readWorkspace('shared')).toMatchObject({ name: 'Local' });
    expect(
      (reopened.readWorkspace('shared')!.sessions as { technicalAnalysis: string }[])[0]
        .technicalAnalysis,
    ).toBe('informe guardado');

    const other = openLibrary(library.filePath);
    openLibraries.push(other);
    other.saveWorkspace(project('shared', [session('session-1', { updatedAt: 1 })]));
    expect(
      (reopened.readWorkspace('shared')!.sessions as { technicalAnalysis: string }[])[0]
        .technicalAnalysis,
    ).toBe('informe guardado');

    const current = reopened.readWorkspace('shared')!;
    reopened.saveWorkspace({
      ...current,
      sessions: [],
      deletedSessionIds: ['session-1'],
      updatedAt: 80,
    });
    expect(() =>
      other.saveWorkspace(
        project('shared', [
          session('session-1', {
            technicalAnalysis: 'informe guardado',
            isAnalyzed: true,
            results: [{ id: 'result-1' }],
            updatedAt: 90,
          }),
        ]),
      ),
    ).toThrow(/cambió/);
    expect(() => other.saveWorkspace({ ...current, name: 'Stale edit' })).toThrow(/cambió/);
    const stored = reopened.readWorkspace('shared');
    expect(stored?.sessions).toEqual([]);
    expect(stored?.deletedSessionIds).toEqual(['session-1']);
    expect(stored?.revivedSessionIds).toBeUndefined();
    expect(stored?.name).toBe('Local');
    expect(reopened.status().libraryId).toBe(other.status().libraryId);
  });

  it('rejects secrets, oversized images and missing deletes without rewriting the library', async () => {
    const library = await tempLibrary();
    library.saveSettings({ analysisProviderId: 'codex' });
    const revision = library.revision();
    expect(() =>
      library.saveSettings({ analysisProviderId: 'codex', apiKey: 'sk-test-secret' }),
    ).toThrow(/claves|tokens/);
    expect(library.readSettings()).toEqual({ analysisProviderId: 'codex' });
    expect(library.revision()).toBe(revision);
    const bytes = Buffer.from(PNG, 'base64');
    bytes.writeUInt32BE(2561, 16);
    expect(() =>
      library.saveWorkspace(
        project('wide', [
          session('session-1', {
            media: {
              name: 'wide.png',
              data: bytes.toString('base64'),
              mimeType: 'image/png',
              type: 'IMAGE',
              previewUrl: 'data:image/png;base64,xx',
            },
          }),
        ]),
      ),
    ).toThrow(/2560/);
    expect(library.readWorkspace('wide')).toBeNull();
    library.deleteWorkspace('missing');
    library.clearTrash();
    expect(library.revision()).toBe(revision);
  });

  it('rolls back a trash move if deletion fails and restores the original session atomically', async () => {
    const library = await tempLibrary();
    library.saveWorkspace(project());
    const direct = new DatabaseSync(library.filePath);
    try {
      direct.exec(
        "CREATE TRIGGER fail_delete BEFORE DELETE ON documents WHEN old.kind = 'workspace' BEGIN SELECT RAISE(ABORT, 'injected failure'); END",
      );
      const revision = library.revision();
      expect(() => library.trashWorkspace('workspace-1', 1)).toThrow('injected failure');
      expect(library.listTrash()).toEqual([]);
      expect(library.readWorkspace('workspace-1')).not.toBeNull();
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

  it('writes a tombstone when an analyzed session is deleted and rejects a stale copy', async () => {
    const library = await tempLibrary();
    const reported = session('reported', {
      isAnalyzed: true,
      technicalAnalysis: 'informe',
      analysisProvenance: { analyzedAt: 40 },
      results: [{ id: 'prompt-1' }],
    });
    const original = library.saveWorkspace(project('project', [reported]));
    const deleted = library.trashSession('project', 'reported', Number(original.version));
    expect(deleted.sessions).toEqual([]);
    expect(deleted.deletedSessionIds).toEqual(['reported']);
    expect(() => library.saveWorkspace(original)).toThrow(/cambió/);
    const restored = library.restoreTrash('reported');
    expect(restored.sessions).toEqual([reported]);
    expect(restored.deletedSessionIds).toBeUndefined();
    expect(restored.revivedSessionIds).toBeUndefined();
  });

  it('keeps the tombstone when a restored analyzed session is deleted again', async () => {
    const library = await tempLibrary();
    const reported = session('reported', {
      isAnalyzed: true,
      technicalAnalysis: 'informe',
      results: [{ id: 'prompt-1' }],
    });
    const original = library.saveWorkspace(project('project', [reported]));
    library.trashSession('project', 'reported', Number(original.version));
    const restored = library.restoreTrash('reported');
    const deleted = library.trashSession('project', 'reported', Number(restored.version));
    expect(deleted.sessions).toEqual([]);
    expect(deleted.deletedSessionIds).toEqual(['reported']);
    expect(deleted.revivedSessionIds).toBeUndefined();
    expect(() => library.saveWorkspace(restored)).toThrow(/cambió/);
    expect(library.readWorkspace('project')!.sessions).toEqual([]);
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

    const reopened = openLibrary(filePath);
    openLibraries.push(reopened);
    expect(reopened.revision()).toBe(8);
    expect(
      (await readdir(directory)).filter((name) => name.startsWith('library.sqlite.bak-')),
    ).toHaveLength(1);
  });
});
