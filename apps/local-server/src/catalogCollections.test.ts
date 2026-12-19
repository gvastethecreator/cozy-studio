import { DatabaseSync } from 'node:sqlite';
import type { Database } from 'bun:sqlite';
import { describe, expect, it, vi } from 'vitest';

import {
  createCatalogTag,
  listCatalogTags,
  recordCatalogTagUse,
  updateCatalogTag,
} from './catalogTags';
import { countUnorganizedCatalogImages, listSuggestionImages, queryCatalog } from './catalog';
import {
  groupUnorganizedImages,
  suggestCatalogOrganization,
  suggestReferenceOrganization,
} from './catalogOrganize';
import { groupVisually } from './semantic/visualGroups';
import {
  createCatalogCollection,
  deleteCatalogCollection,
  listCatalogCollections,
  listCatalogCollectionSelection,
  updateCatalogCollection,
} from './catalogCollections';

const testDb = vi.hoisted(() => ({ current: undefined as Database | undefined }));
vi.mock('./db/connection', () => ({ getDb: (db?: Database) => db ?? testDb.current }));

function openTestDatabase() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys = ON');
  const database = {
    query: (sql: string) => sqlite.prepare(sql),
    transaction: (work: () => unknown) => () => {
      sqlite.exec('BEGIN');
      try {
        const result = work();
        sqlite.exec('COMMIT');
        return result;
      } catch (error) {
        sqlite.exec('ROLLBACK');
        throw error;
      }
    },
  } as unknown as Database;
  testDb.current = database;
  sqlite.exec(`
    CREATE TABLE catalog_tags (workspace_id TEXT, name TEXT, color TEXT, last_used_at TEXT, PRIMARY KEY(workspace_id, name));
    CREATE TABLE jobs (id TEXT, provider_id TEXT);
    CREATE TABLE catalog_images (
      id TEXT PRIMARY KEY, library_id TEXT, file_path TEXT, thumbnail_path TEXT,
      public_url TEXT, thumbnail_url TEXT, prompt TEXT, negative_prompt TEXT,
      aspect_ratio TEXT, image_size TEXT, width INTEGER, height INTEGER, mime_type TEXT,
      file_size_bytes INTEGER, job_id TEXT, workspace_id TEXT, batch_id TEXT, recipe_id TEXT,
      is_favorite INTEGER, is_deleted INTEGER, deleted_at TEXT, deleted_from_path TEXT,
      deleted_workspace_name TEXT,
      tags TEXT, created_at TEXT, generation_config TEXT, origin TEXT DEFAULT 'generated',
      folder_collection_id TEXT, title TEXT
    );
    CREATE TABLE catalog_attachments (
      catalog_id TEXT NOT NULL REFERENCES catalog_images(id) ON DELETE CASCADE,
      kind TEXT NOT NULL, sha256 TEXT NOT NULL, PRIMARY KEY (catalog_id, kind)
    );
    CREATE TABLE workspaces (id TEXT PRIMARY KEY, collection_folders INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE catalog_collections (
      id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, name TEXT NOT NULL,
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL, emoji TEXT, last_used_at TEXT, rule_json TEXT,
      folder_name TEXT
    );
    CREATE UNIQUE INDEX idx_catalog_collections_workspace_name
      ON catalog_collections(workspace_id, name COLLATE NOCASE);
    CREATE TABLE catalog_collection_images (
      collection_id TEXT NOT NULL REFERENCES catalog_collections(id) ON DELETE CASCADE,
      image_id TEXT NOT NULL REFERENCES catalog_images(id) ON DELETE CASCADE,
      added_at TEXT NOT NULL,
      PRIMARY KEY (collection_id, image_id)
    );
  `);
  const insert = sqlite.prepare(
    `INSERT INTO catalog_images (id, workspace_id, prompt, is_favorite, is_deleted, tags, created_at)
     VALUES (?, ?, ?, 0, 0, ?, ?)`,
  );
  insert.run('kept', 'default', 'Alpha boss', '["boss"]', '2026-02-01');
  insert.run('extra', 'default', 'Beta', '[]', '2026-03-01');
  insert.run('other', 'other', 'Alpha', '["boss"]', '2026-01-01');
  return { sqlite, database };
}

describe('catalog collections', () => {
  it('groups unorganized images by style, workflow and prompt words without smart targets', () => {
    const image = (id: string, prompt: string | null, recipeParams?: Record<string, unknown>) => ({
      id,
      prompt,
      recipeId: 'styles',
      generationConfig: recipeParams ? { recipeParams } : null,
      thumbnailUrl: `/library/thumbs/${id}.webp`,
    });
    const images = [
      image('water-1', 'common castle', {
        selectedStyles: [{ presetName: 'Watercolor', enabled: true }],
      }),
      image('water-2', 'common castle', { presetName: 'Watercolor' }),
      image('pixel-1', 'common robot', { presetName: 'Pixel Art' }),
      image('pixel-2', 'common robot', { presetName: 'Pixel Art' }),
      image('prompt-1', 'common BOSQUE para una imagen'),
      image('prompt-2', 'common bosque'),
      image('import', null, {
        presetName: 'Watercolor',
        selectedStyles: [{ presetName: 'Watercolor', enabled: false }],
      }),
    ];
    const grouped = groupUnorganizedImages(images, {
      tagNames: ['CASTLE'],
      collections: [{ name: 'WATERCOLOR', kind: 'manual' }],
    });
    expect(grouped).toEqual({
      total: 7,
      scanned: 7,
      ungrouped: 1,
      moreGroups: 0,
      references: 0,
      groups: [
        {
          reason: 'Style: Watercolor',
          kind: 'style',
          detail: 'Watercolor',
          collection: 'WATERCOLOR',
          tags: ['watercolor', 'common', 'CASTLE'],
          imageIds: ['water-1', 'water-2'],
          previewUrls: ['/library/thumbs/water-1.webp', '/library/thumbs/water-2.webp'],
        },
        {
          reason: 'Style: Pixel Art',
          kind: 'style',
          detail: 'Pixel Art',
          collection: 'Pixel Art',
          tags: ['pixel-art', 'common', 'robot'],
          imageIds: ['pixel-1', 'pixel-2'],
          previewUrls: ['/library/thumbs/pixel-1.webp', '/library/thumbs/pixel-2.webp'],
        },
        {
          reason: 'Prompt: bosque',
          kind: 'word',
          detail: 'bosque',
          collection: 'Bosque',
          tags: ['bosque', 'common'],
          imageIds: ['prompt-1', 'prompt-2'],
          previewUrls: ['/library/thumbs/prompt-1.webp', '/library/thumbs/prompt-2.webp'],
        },
      ],
    });
    const workflow = groupUnorganizedImages(
      images.slice(4).map((item) => ({ ...item, recipeId: 'character-lab' })),
      { tagNames: [], collections: [] },
    );
    expect(workflow.groups[0]).toMatchObject({
      reason: 'Workflow: character-lab',
      collection: 'character-lab',
      imageIds: ['prompt-1', 'prompt-2'],
    });
    expect(workflow.ungrouped).toBe(1);
    expect(
      groupUnorganizedImages(
        images.slice(0, 2).map((item) => ({ ...item, prompt: null })),
        {
          tagNames: [],
          collections: [{ name: 'watercolor', kind: 'smart' }],
        },
      ),
    ).toMatchObject({ groups: [], ungrouped: 2 });

    // One long opening and four subjects: each subject is one group, named after the opening.
    const opening =
      'a weathered concept sheet of a lone wanderer in a dusty orange coat, front and side views, soft studio light, ';
    const subjects = ['crystal golem', 'paper kite', 'tin robot', 'moss deer'];
    const sheets = Array.from({ length: 24 }, (_, index) =>
      image(`sheet-${index}`, `${opening}${subjects[index % 4]}, scene ${index}`),
    );
    const byStart = groupUnorganizedImages(sheets, { tagNames: [], collections: [] });
    expect(byStart.groups.map((group) => group.collection).sort()).toEqual([
      'Crystal golem',
      'Moss deer',
      'Paper kite',
      'Tin robot',
    ]);
    expect(byStart.groups.every((group) => group.reason.startsWith('Prompt start: '))).toBe(true);
    expect(byStart.groups.every((group) => group.tags.length === 0)).toBe(true);
    expect(byStart.groups.flatMap((group) => group.imageIds).sort()).toEqual(
      sheets.map((sheet) => sheet.id).sort(),
    );
    expect(byStart).toMatchObject({ ungrouped: 0, moreGroups: 0 });
  });

  it('groups imported references by the first word of their file name, never outputs', async () => {
    const { sqlite } = openTestDatabase();
    try {
      const insert = sqlite.prepare(
        `INSERT INTO catalog_images (id, workspace_id, prompt, is_favorite, is_deleted, tags, created_at, origin, public_url)
         VALUES (?, 'default', ?, 0, 0, '[]', '2026-04-01', ?, ?)`,
      );
      const refs = [
        'cat_1.png',
        'Cat-22.webp',
        'cat-9f8e7d6c5b4a.jpg',
        '4f9a8b7c6d5e.png',
        '0042.png',
        'lone_3.png',
      ];
      refs.forEach((name, index) => insert.run(`ref-${index}`, name, 'input', `/library/${name}`));
      insert.run('out-cat', 'cat_5.png', 'generated', '/library/out');
      const groups = await suggestReferenceOrganization('default');
      expect(groups).toMatchObject({ total: 6, references: 6, ungrouped: 3, moreGroups: 0 });
      expect(groups.groups).toHaveLength(1);
      expect(groups.groups[0]).toMatchObject({
        reason: 'File name: Cat',
        collection: 'Cat',
        tags: [],
      });
      expect([...groups.groups[0].imageIds].sort()).toEqual(['ref-0', 'ref-1', 'ref-2']);
      expect(groups.groups[0].previewUrls).toHaveLength(3);
      expect(suggestCatalogOrganization('default').references).toBe(6);
      // Look-alikes without a usable word get a number that no collection has yet.
      createCatalogCollection({ workspaceId: 'default', name: 'References 1', imageIds: [] });
      insert.run('ref-6', '0043.png', 'input', '/library/0043.png');
      const looked = await suggestReferenceOrganization('default', async (_, ids) => ({
        state: 'ready',
        groups: [ids.filter((id) => ['ref-3', 'ref-4', 'ref-6'].includes(id))],
        pending: 0,
      }));
      expect(looked.groups[1]).toMatchObject({
        reason: 'Looks alike: References 2',
        collection: 'References 2',
      });
    } finally {
      sqlite.close();
    }
  });

  it('groups look-alike vectors and leaves a lone one out', () => {
    // Two directions with a little noise, and one vector that matches neither.
    const direction = [3, 200, 500, 700];
    const rows = [0, 0, 0, 1, 1, 1, 1, 2, 0, 1];
    const vectors = new Float32Array(rows.length * 768);
    rows.forEach((kind, row) => {
      const at = direction[kind];
      vectors.fill(0.01 * ((row % 3) - 1), row * 768, row * 768 + 768);
      vectors[row * 768 + at] = 1;
      vectors[row * 768 + direction[3]] += kind === 2 ? 1 : 0;
    });
    const groups = groupVisually(vectors, rows.length);
    expect(groups).toEqual([
      [3, 4, 5, 6, 9],
      [0, 1, 2, 8],
    ]);
  });

  it('renames valid tags without rewriting malformed legacy tag data', () => {
    const { sqlite, database } = openTestDatabase();
    try {
      const legacy = ['not-json', '{"label":"boss"}', '["boss",42]'];
      for (const [index, tags] of legacy.entries()) {
        sqlite
          .prepare(
            'INSERT INTO catalog_images (id, workspace_id, is_deleted, tags) VALUES (?, ?, 0, ?)',
          )
          .run(`invalid-${index}`, 'default', tags);
      }
      createCatalogTag('default', 'boss', null, database);
      expect(() => listCatalogTags('default', database)).not.toThrow();
      expect(updateCatalogTag('default', 'boss', { name: 'hero' }, database)).toMatchObject({
        name: 'hero',
      });
      expect(sqlite.prepare('SELECT tags FROM catalog_images WHERE id = ?').get('kept')).toEqual({
        tags: '["hero"]',
      });
      for (const [index, tags] of legacy.entries()) {
        expect(
          sqlite.prepare('SELECT tags FROM catalog_images WHERE id = ?').get(`invalid-${index}`),
        ).toEqual({ tags });
      }
    } finally {
      sqlite.close();
    }
  });

  it('preserves appearance, recency and workspace membership when renaming organization entries', () => {
    const { sqlite, database } = openTestDatabase();
    createCatalogTag('default', 'boss', '#818cf8', database);
    recordCatalogTagUse('default', ['boss'], database);
    createCatalogTag('default', 'later', null, database);
    const renamed = updateCatalogTag(
      'default',
      'boss',
      { name: 'hero', color: '#fb7185' },
      database,
    );
    expect(renamed).toMatchObject({
      name: 'hero',
      color: '#fb7185',
      imageCount: 1,
      lastUsedAt: expect.any(String),
    });
    expect(listCatalogTags('default', database).map((tag) => tag.name)).toEqual(['hero', 'later']);
    expect(sqlite.prepare('SELECT tags FROM catalog_images WHERE id = ?').get('kept')).toEqual({
      tags: '["hero"]',
    });
    expect(sqlite.prepare('SELECT tags FROM catalog_images WHERE id = ?').get('other')).toEqual({
      tags: '["boss"]',
    });
    expect(() => updateCatalogTag('default', 'hero', { name: 'later' }, database)).toThrow(
      /already exists/,
    );
    const album = createCatalogCollection(
      { workspaceId: 'default', name: 'Empty', emoji: '🎨', imageIds: [] },
      database,
    );
    expect(album).toMatchObject({ emoji: '🎨', imageCount: 0, lastUsedAt: null });
    const updated = updateCatalogCollection(
      album.id,
      { name: 'Heroes', emoji: '✨', addImageIds: ['kept'] },
      database,
    );
    expect(updated).toMatchObject({
      name: 'Heroes',
      emoji: '✨',
      imageCount: 1,
      lastUsedAt: expect.any(String),
    });
    expect(() =>
      updateCatalogCollection(
        album.id,
        { name: 'Wrong', emoji: '📁', addImageIds: ['other'] },
        database,
      ),
    ).toThrow();
    expect(listCatalogCollections('default', database)[0]).toEqual(updated);
    sqlite.close();
  });

  it('keeps a workspace album and filters the catalog to its live images', () => {
    const { sqlite, database } = openTestDatabase();
    const created = createCatalogCollection(
      { workspaceId: 'default', name: 'Bosses', imageIds: ['kept', 'other', 'missing'] },
      database,
    );
    expect(created.imageCount).toBe(1);
    expect(listCatalogCollectionSelection('default', ['kept', 'extra', 'other'], database)).toEqual(
      [{ ...created, selectedImageCount: 1 }],
    );
    expect(
      listCatalogCollectionSelection('default', ['extra'], database)[0]?.selectedImageCount,
    ).toBe(0);
    expect(listCatalogCollectionSelection('other', ['kept'], database)).toEqual([]);
    expect(
      queryCatalog({ workspaceId: 'default', collectionId: created.id }, database).images.map(
        (image) => image.id,
      ),
    ).toEqual(['kept']);
    expect(
      queryCatalog({ workspaceId: 'default', collectionId: created.id, q: '#boss' }, database)
        .total,
    ).toBe(1);
    expect(
      queryCatalog({ workspaceId: 'default', unorganized: true }, database).images.map(
        (image) => image.id,
      ),
    ).toEqual(['extra']);
    // An old import carries only tags that Studio wrote; a tag of the user's own organizes it.
    const importTags = ['external-output-source', 'comfy', 'source-10f7cfebc1249816bb4d1c65'];
    const unorganized = (tags: string[]) => {
      sqlite
        .prepare("UPDATE catalog_images SET origin = 'imported', tags = ? WHERE id = 'extra'")
        .run(JSON.stringify(tags));
      return [
        queryCatalog({ workspaceId: 'default', unorganized: true }, database).total,
        countUnorganizedCatalogImages(database),
      ];
    };
    expect(unorganized(importTags)).toEqual([1, [{ workspaceId: 'default', count: 1 }]]);
    expect(unorganized([...importTags, 'props'])).toEqual([0, []]);
    expect(unorganized([...importTags.slice(0, 2), 'source-notes'])).toEqual([0, []]);
    // Suggest also reads tagged images that are in no collection.
    sqlite.prepare('UPDATE catalog_images SET tags = ? WHERE id = ?').run('["boss"]', 'extra');
    expect(queryCatalog({ workspaceId: 'default', unorganized: true }, database).images).toEqual(
      [],
    );
    expect(listSuggestionImages('default', 10, 'outputs', database)).toMatchObject({
      total: 1,
      images: [{ id: 'extra', prompt: 'Beta' }],
    });
    sqlite.prepare('UPDATE catalog_images SET tags = ? WHERE id = ?').run('[]', 'extra');

    expect(() =>
      createCatalogCollection(
        { workspaceId: 'default', name: 'bosses', imageIds: ['extra'] },
        database,
      ),
    ).toThrow(/already exists/);
    sqlite.prepare('UPDATE catalog_images SET workspace_id = ? WHERE id = ?').run('other', 'kept');
    expect(listCatalogCollections('default', database)[0]?.imageCount).toBe(0);
    expect(queryCatalog({ workspaceId: 'other', collectionId: created.id }, database).total).toBe(
      0,
    );
    expect(queryCatalog({ collectionId: created.id }, database).total).toBe(0);
    sqlite
      .prepare('UPDATE catalog_images SET workspace_id = ? WHERE id = ?')
      .run('default', 'kept');
    expect(listCatalogCollections('default', database)[0]?.imageCount).toBe(1);
    sqlite.prepare('UPDATE catalog_images SET is_deleted = 1 WHERE id = ?').run('kept');
    expect(listCatalogCollections('default', database)[0]?.imageCount).toBe(0);
    expect(
      listCatalogCollectionSelection('default', ['kept', 'other'], database)[0]?.selectedImageCount,
    ).toBe(0);
    expect(queryCatalog({ workspaceId: 'default', collectionId: created.id }, database).total).toBe(
      0,
    );

    const added = updateCatalogCollection(created.id, { addImageIds: ['extra'] }, database);
    expect(added?.imageCount).toBe(1);
    expect(queryCatalog({ workspaceId: 'default', unorganized: true }, database).total).toBe(0);
    expect(deleteCatalogCollection(created.id, database)).toBe(true);
    expect(
      sqlite.prepare('SELECT COUNT(*) AS count FROM catalog_collection_images').get() as {
        count: number;
      },
    ).toEqual({ count: 0 });
    expect(queryCatalog({ workspaceId: 'default' }, database).total).toBe(1);
  });
});
