import { existsSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Database } from 'bun:sqlite';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CATALOG_PURGE_CONFIRMATION, type CatalogImage } from '../../../packages/shared/src';
import { moveCatalogImageFile, updateCatalogImageFileSize } from './catalog';
import { moveImageToWorkspace } from './workspaceFolders';
import { waitForCatalogColorAnalysis } from './catalogColors';
import { createCatalogRoutes } from './catalogRoutes';
import { createCatalogCommands, type CreateCatalogCommandsDependencies } from './catalogCommands';
import {
  createDefaultCatalogStore,
  type QueryCatalogFilters,
  type StudioCatalogStore,
} from './catalogStore';
import { recordCatalogTagUse } from './catalogTags';
import { addImageToNamedCollection } from './catalogCollections';
import { openTestDatabase } from './db/testDatabase';
import { createWorkspaceInDb } from './db/workspaces';
import { embedMetadata, extractMetadata } from './metadataEmbedder';
import { createContainingFolderOpener } from './openContainingFolder';
import { EventEmitter } from 'node:events';
import type { spawn as spawnFn, ChildProcess } from 'node:child_process';

const testDb = vi.hoisted(() => ({ current: undefined as Database | undefined }));
vi.mock('./db/connection', () => ({
  getDb: (db?: Database) => db ?? testDb.current,
  peekDefaultDb: () => testDb.current,
}));

let libraryDir: string;
beforeEach(() => {
  libraryDir = mkdtempSync(path.join(os.tmpdir(), 'studio-catalog-routes-'));
  testDb.current = openTestDatabase();
  const createdAt = '2026-05-26T00:00:00.000Z';
  testDb.current
    .query(
      'INSERT INTO libraries (id, name, path, is_default, created_at, kind) VALUES (?, ?, ?, 1, ?, ?)',
    )
    .run('library-1', 'Test library', libraryDir, createdAt, 'library');
  testDb.current
    .query(
      `INSERT INTO jobs (id, kind, status, original_prompt, final_prompt_used, created_at, updated_at)
       VALUES ('job-1', 'image_generate', 'completed', '', '', ?, ?)`,
    )
    .run(createdAt, createdAt);
});
afterEach(() => {
  testDb.current = undefined;
  rmSync(libraryDir, { recursive: true, force: true });
});

function catalogImage(overrides: Partial<CatalogImage> = {}): CatalogImage {
  return {
    id: overrides.id ?? 'image-1',
    libraryId: overrides.libraryId ?? 'library-1',
    // Inside the temp library: trash, restore and purge move or delete real files.
    filePath: overrides.filePath ?? path.join(libraryDir, 'outputs', 'image-1.png'),
    thumbnailPath: overrides.thumbnailPath ?? null,
    publicUrl: overrides.publicUrl ?? '/library/outputs/image-1.png',
    thumbnailUrl: overrides.thumbnailUrl ?? null,
    prompt: overrides.prompt ?? 'prompt',
    negativePrompt: overrides.negativePrompt ?? null,
    aspectRatio: overrides.aspectRatio ?? '1:1',
    imageSize: overrides.imageSize ?? '1024x1024',
    width: overrides.width ?? null,
    height: overrides.height ?? null,
    mimeType: overrides.mimeType ?? 'image/png',
    fileSizeBytes: overrides.fileSizeBytes ?? null,
    jobId: overrides.jobId ?? null,
    workspaceId: overrides.workspaceId ?? null,
    batchId: overrides.batchId ?? null,
    recipeId: overrides.recipeId ?? null,
    isFavorite: overrides.isFavorite ?? false,
    isDeleted: overrides.isDeleted ?? false,
    deletedAt: overrides.deletedAt ?? null,
    deletedFromPath: overrides.deletedFromPath ?? null,
    origin: overrides.origin ?? 'generated',
    tags: overrides.tags ?? [],
    generationConfig: overrides.generationConfig ?? null,
    createdAt: overrides.createdAt ?? '2026-05-26T00:00:00.000Z',
  };
}

/** Seeds rows as registerCatalogImage writes them, but keeps each fixture's id. */
async function createStore(
  images: CatalogImage[],
  onQuery?: (filters: QueryCatalogFilters | undefined) => void,
): Promise<StudioCatalogStore> {
  const insert = testDb.current!.query(`INSERT INTO catalog_images (
    id, library_id, file_path, thumbnail_path, public_url, thumbnail_url, prompt, negative_prompt,
    aspect_ratio, image_size, width, height, mime_type, file_size_bytes, job_id, workspace_id,
    batch_id, recipe_id, is_favorite, is_deleted, deleted_at, deleted_from_path, tags, origin,
    generation_config, created_at
  ) VALUES (${Array(26).fill('?').join(', ')})`);
  for (const image of images) {
    insert.run(
      image.id,
      image.libraryId,
      image.filePath,
      image.thumbnailPath,
      image.publicUrl,
      image.thumbnailUrl,
      image.prompt,
      image.negativePrompt,
      image.aspectRatio,
      image.imageSize,
      image.width,
      image.height,
      image.mimeType,
      image.fileSizeBytes,
      image.jobId,
      image.workspaceId,
      image.batchId,
      image.recipeId,
      image.isFavorite ? 1 : 0,
      image.isDeleted ? 1 : 0,
      image.deletedAt,
      image.deletedFromPath ?? null,
      JSON.stringify(image.tags),
      image.origin,
      image.generationConfig === null ? null : JSON.stringify(image.generationConfig),
      image.createdAt,
    );
    recordCatalogTagUse(image.workspaceId ?? 'default', image.tags);
  }
  const store = await createDefaultCatalogStore();
  if (!onQuery) return store;
  return {
    ...store,
    queryCatalog: (filters) => {
      onQuery(filters);
      return store.queryCatalog(filters);
    },
  };
}

function createRoutes(
  store: StudioCatalogStore,
  embed: typeof embedMetadata = async (filePath: string) => ({
    filePath,
    bytesWritten: 0,
    format: 'png' as const,
  }),
  openFolder?: (filePath: string) => Promise<void>,
  updateImage: CreateCatalogCommandsDependencies['updateCatalogImage'] = (id, patch) =>
    store.updateCatalogImage(id, patch),
) {
  return createCatalogRoutes({
    catalogStore: store,
    catalogCommands: createCatalogCommands({
      listCatalogImageIds: (...args) => store.listCatalogImageIds(...args),
      getCatalogImage: (id) => store.getCatalogImage(id),
      updateCatalogImage: updateImage,
      softDeleteCatalogImage: (...args) => store.softDeleteCatalogImage(...args),
      restoreCatalogImage: (...args) => store.restoreCatalogImage(...args),
      findRestoreDuplicate: (id) => store.findRestoreDuplicate(id),
      purgeCatalogImage: (...args) => store.purgeCatalogImage(...args),
      publishEvent: () => {},
    }),
    embedMetadata: embed,
    getJob: () => null,
    updateCatalogImageFileSize,
    openContainingFolder: openFolder,
  });
}

describe('catalog routes', () => {
  it('opens only a live registered image folder from an explicit local browser request', async () => {
    const filePath = path.join(libraryDir, 'image & data.png');
    writeFileSync(filePath, 'image');
    const store = await createStore([
      catalogImage({ id: 'local', filePath }),
      catalogImage({ id: 'missing', filePath: path.join(libraryDir, 'missing.png') }),
      catalogImage({ id: 'outside', filePath: path.join(libraryDir, '..', 'outside.png') }),
      catalogImage({ id: 'deleted', filePath, isDeleted: true }),
    ]);
    const openFolder = vi.fn(async (_filePath: string) => {});
    const routes = createRoutes(store, undefined, openFolder);
    const headers = { Origin: 'http://localhost', 'X-Requested-With': 'CozyStudio' };
    expect((await routes.request('/local/open-folder', { method: 'POST', headers })).status).toBe(
      200,
    );
    expect(openFolder).toHaveBeenCalledExactlyOnceWith(filePath);
    for (const requestHeaders of [
      undefined,
      { ...headers, Origin: 'https://studio.example' },
      { Origin: headers.Origin },
    ]) {
      expect(
        (await routes.request('/local/open-folder', { method: 'POST', headers: requestHeaders }))
          .status,
      ).toBe(403);
    }
    for (const id of ['missing', 'deleted', 'unknown']) {
      expect((await routes.request(`/${id}/open-folder`, { method: 'POST', headers })).status).toBe(
        404,
      );
    }
    expect((await routes.request('/outside/open-folder', { method: 'POST', headers })).status).toBe(
      400,
    );
    expect(openFolder).toHaveBeenCalledTimes(1);
    openFolder.mockRejectedValueOnce(new Error('Not installed'));
    expect((await routes.request('/local/open-folder', { method: 'POST', headers })).status).toBe(
      500,
    );
  });

  it('passes containing folders as one shell-free argument on each supported OS', async () => {
    for (const [platform, filePath, command, folderPath] of [
      ['win32', 'C:\\Studio & data\\image.png', 'explorer.exe', 'C:\\Studio & data'],
      ['darwin', '/Studio & data/image.png', 'open', '/Studio & data'],
      ['linux', '/Studio & data/image.png', 'xdg-open', '/Studio & data'],
    ] as const) {
      const spawn = vi.fn(() => {
        const child = new EventEmitter() as ChildProcess;
        child.unref = vi.fn();
        queueMicrotask(() => child.emit('spawn'));
        return child;
      });
      await createContainingFolderOpener({
        platform,
        spawnProcess: spawn as unknown as typeof spawnFn,
      })(filePath);
      expect(spawn).toHaveBeenCalledExactlyOnceWith(command, [folderPath], {
        detached: true,
        stdio: 'ignore',
        shell: false,
        windowsHide: true,
      });
    }
    const failedSpawn = vi.fn(() => {
      const child = new EventEmitter() as ChildProcess;
      queueMicrotask(() => child.emit('error', new Error('File manager unavailable')));
      return child;
    });
    await expect(
      createContainingFolderOpener({
        platform: 'linux',
        spawnProcess: failedSpawn as unknown as typeof spawnFn,
      })('/Studio/image.png'),
    ).rejects.toThrow('File manager unavailable');
  });

  it('evaluates smart rules live, narrows them with request filters and rejects manual membership', async () => {
    const other = createWorkspaceInDb(testDb.current!, { name: 'Other' });
    const pick = { list: 'user.demo:look/colors', value: 'Red, x=1 + 2' };
    const homonym = { ...pick, list: 'user.other:look/colors' };
    const config = {
      providerId: 'chatgpt',
      codexImageModel: 'image-model',
      executionModel: 'host-model',
      recipeParams: {
        presetId: 'ink',
        presetName: 'Ink',
        selectedStyles: [{ presetId: 'ink', presetName: 'Ink' }],
      },
    };
    const store = await createStore([
      catalogImage({
        id: 'alpha',
        workspaceId: 'default',
        prompt: 'Alpha castle',
        tags: ['boss'],
        isFavorite: true,
        generationConfig: { ...config, wildcardIndex: [pick] },
        createdAt: '2026-11-01T00:00:00.000Z',
      }),
      catalogImage({
        id: 'beta',
        workspaceId: 'default',
        prompt: 'Beta castle',
        isFavorite: true,
        generationConfig: { ...config, wildcardIndex: [homonym] },
        createdAt: '2026-11-02T00:00:00.000Z',
      }),
      catalogImage({
        id: 'job',
        workspaceId: 'default',
        prompt: 'Alpha castle',
        jobId: 'job-1',
        generationConfig: config,
        recipeId: 'character-lab',
      }),
      catalogImage({
        id: 'outside',
        workspaceId: other.id,
        generationConfig: {
          providerId: 'outside-only',
          wildcardIndex: [pick],
          recipeParams: { presetId: 'outside-style' },
        },
      }),
      catalogImage({
        id: 'archived',
        workspaceId: 'default',
        isDeleted: true,
        generationConfig: { providerId: 'archived-only' },
      }),
    ]);
    testDb
      .current!.query(
        "UPDATE jobs SET provider_id = 'codex', source_spec_json = ? WHERE id = 'job-1'",
      )
      .run(
        JSON.stringify({
          metadata: {
            wildcards: {
              picks: [
                {
                  list: 'user.demo:look/tones',
                  value: 'Blue, Red, x=1 + 2',
                  selections: [{ list: 'user.demo:look/tones', value: 'Blue' }, pick],
                },
                { list: 'user.demo:legacy', value: 'A, B' },
              ],
            },
          },
        }),
      );
    const routes = createRoutes(store);
    const wildcard = (value: string) =>
      '?workspace_id=default&sort=asc&wildcard=' + encodeURIComponent(value);
    const exact = wildcard(pick.list + '=' + pick.value);
    expect(await (await routes.request('/ids' + exact)).json()).toMatchObject({
      ids: ['job', 'alpha'],
      total: 2,
    });
    expect(await (await routes.request('/' + exact + '&limit=1&offset=1')).json()).toMatchObject({
      total: 2,
      images: [{ id: 'alpha' }],
    });
    expect(store.getCatalogImage('alpha')?.generationConfig).toEqual(config);
    expect(await (await routes.request('/ids' + wildcard('look/colors'))).json()).toMatchObject({
      total: 3,
    });
    expect(await (await routes.request('/ids' + wildcard('legacy=A'))).json()).toMatchObject({
      total: 0,
    });
    expect((await routes.request('/ids' + wildcard('=invalid'))).status).toBe(400);
    const send = (method: string, url: string, body: unknown) =>
      routes.request(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
    const rule = {
      q: 'castle',
      favorite: true,
      providerId: 'chatgpt',
      recipeId: 'default',
      stylePresetId: 'ink',
      createdFrom: '2026-11-01T00:00:00.000Z',
      createdTo: '2026-11-03T00:00:00.000Z',
    };
    const created = await send('POST', '/collections', {
      workspaceId: 'default',
      name: 'Live picks',
      rule,
    });
    expect(created.status).toBe(201);
    const smart = await created.json();
    expect(smart).toMatchObject({ kind: 'smart', rule, imageCount: 2 });
    const preview = (value: string) =>
      routes.request(`/?workspace_id=default&limit=1&rule=${encodeURIComponent(value)}`);
    expect((await (await preview(JSON.stringify(rule))).json()).total).toBe(2);
    expect((await preview('{"favourite":true}')).status).toBe(400);
    // Pagination must not remove candidates before ranking. A selection outside the
    // filtered workspace must never be usable as the reference image.
    const rankedFilters = { workspaceId: 'default', collectionId: smart.id, offset: 1, limit: 1 };
    const rank = vi.fn(async (_workspace: string, _query: unknown, ids: readonly string[]) => [
      'outside',
      ...ids.slice().sort(),
      'alpha',
    ]);
    expect(
      await store.queryRankedCatalog(rankedFilters, { text: 'castle' }, { rank }),
    ).toMatchObject({
      images: [
        {
          id: 'beta',
          detailLevel: 'summary',
          providerModel: 'image-model',
          generationConfig: null,
        },
      ],
      total: 2,
      hasMore: false,
    });
    expect([...rank.mock.calls[0][2]].sort()).toEqual(['alpha', 'beta']);
    await expect(
      store.queryRankedCatalog(rankedFilters, { imageId: 'outside' }, { rank }),
    ).rejects.toThrow();
    expect((await send('POST', '/ranked?workspace_id=default', { text: 'castle' })).status).toBe(
      409,
    );
    const page = async (query = '') =>
      (await routes.request(`/?workspace_id=default&collection_id=${smart.id}${query}`)).json();
    expect((await page('&q=Alpha')).images.map((image: CatalogImage) => image.id)).toEqual([
      'alpha',
    ]);
    expect((await page('&q=%23boss')).total).toBe(1);
    expect((await page('&q=absent')).total).toBe(0);
    expect(
      (await (await routes.request(`/?workspace_id=${other.id}&collection_id=${smart.id}`)).json())
        .total,
    ).toBe(0);
    const facets = await (await routes.request('/facets?workspace_id=default')).json();
    expect(facets).toEqual({
      providers: [
        { id: 'chatgpt', count: 2 },
        { id: 'codex', count: 1 },
      ],
      recipes: [
        { id: 'character-lab', count: 1 },
        { id: 'default', count: 2 },
      ],
      styles: [{ presetId: 'ink', name: 'Ink', count: 3 }],
    });
    expect((await routes.request('/facets')).status).toBe(400);
    expect(
      (await send('POST', '/collections/selection', { workspaceId: 'default', imageIds: ['beta'] }))
        .status,
    ).toBe(200);
    expect(
      await (
        await send('POST', '/collections/selection', { workspaceId: 'default', imageIds: ['beta'] })
      ).json(),
    ).toEqual([]);
    const snapshot = () =>
      testDb.current!.query('SELECT tags FROM catalog_images ORDER BY id').all();
    const before = snapshot();
    for (const action of ['addToCollection', 'removeFromCollection']) {
      expect(
        (
          await send('POST', '/commands/organize', {
            source: 'ui',
            workspaceId: 'default',
            imageIds: ['beta'],
            addTags: ['new'],
            [action]: smart.name,
          })
        ).status,
      ).toBe(400);
    }
    for (const patch of [{ addImageIds: ['beta'] }, { removeImageIds: ['beta'] }])
      expect((await send('PATCH', `/collections/${smart.id}`, patch)).status).toBe(400);
    expect(
      (
        await send('POST', '/collections', {
          workspaceId: 'default',
          name: 'Invalid members',
          rule,
          imageIds: ['beta'],
        })
      ).status,
    ).toBe(400);
    expect(snapshot()).toEqual(before);
    addImageToNamedCollection(testDb.current!, {
      imageId: 'beta',
      workspaceId: 'default',
      name: smart.name,
      timestamp: new Date().toISOString(),
    });
    expect(testDb.current!.query('SELECT * FROM catalog_collection_images').all()).toEqual([]);
    expect((await page('&unorganized=true')).images.map((image: CatalogImage) => image.id)).toEqual(
      ['beta'],
    );
    expect(await (await routes.request('/unorganized-counts')).json()).toEqual(
      [
        { workspaceId: 'default', count: 2 },
        { workspaceId: other.id, count: 1 },
      ].sort((a, b) => (a.workspaceId < b.workspaceId ? -1 : 1)),
    );
    await send('PATCH', '/beta', { isFavorite: false });
    expect((await page()).total).toBe(1);
    expect(
      (await (await routes.request('/collections?workspace_id=default')).json())[0].imageCount,
    ).toBe(1);
    const edited = await send('PATCH', `/collections/${smart.id}`, {
      rule: { favorite: false, providerId: 'chatgpt' },
      emoji: '⭐',
      name: 'Unpicked',
    });
    expect(await edited.json()).toMatchObject({
      kind: 'smart',
      name: 'Unpicked',
      emoji: '⭐',
      imageCount: 1,
    });
    const manual = await (
      await send('POST', '/collections', { workspaceId: 'default', name: 'Manual' })
    ).json();
    expect(
      (await send('PATCH', `/collections/${manual.id}`, { rule: { favorite: true } })).status,
    ).toBe(400);
    expect(
      (
        await send('PATCH', `/collections/${smart.id}`, {
          rule: { createdTo: '2026-11-02T00:00:00.000Z' },
        })
      ).status,
    ).toBe(200);
    expect((await page()).images.map((image: CatalogImage) => image.id).sort()).toEqual([
      'alpha',
      'job',
    ]);
    const realNow = Date.now;
    Date.now = () => Date.parse('2026-11-03T00:00:00.000Z');
    try {
      await send('PATCH', `/collections/${smart.id}`, { rule: { withinDays: 1 } });
      expect((await page()).images.map((image: CatalogImage) => image.id)).toEqual(['beta']);
      Date.now = () => Date.parse('2026-11-04T00:00:00.000Z');
      expect((await page()).total).toBe(0);
    } finally {
      Date.now = realNow;
    }
    testDb
      .current!.query('UPDATE catalog_images SET created_at = ? WHERE id = ?')
      .run('2026-11-01T00:00:00Z', 'beta');
    await send('PATCH', `/collections/${smart.id}`, {
      rule: { providerId: 'chatgpt', createdTo: '2026-11-01T00:00:00.001Z' },
    });
    expect((await page()).images.map((image: CatalogImage) => image.id).sort()).toEqual([
      'alpha',
      'beta',
    ]);
    await send('PATCH', `/collections/${smart.id}`, {
      rule: { providerId: 'chatgpt', createdFrom: '2026-11-01T00:00:00.001Z' },
    });
    expect((await page()).total).toBe(0);
    // Listing a color rule reads the missing palettes once and says so until they are known.
    await send('PATCH', `/collections/${smart.id}`, { rule: { color: 'blue' } });
    const listedSmart = async () =>
      (await (await routes.request('/collections?workspace_id=default')).json()).find(
        (item: { id: string }) => item.id === smart.id,
      );
    expect((await listedSmart()).colorPending).toBeGreaterThan(0);
    await waitForCatalogColorAnalysis();
    expect(await listedSmart()).not.toHaveProperty('colorPending');
    testDb
      .current!.query('UPDATE catalog_collections SET rule_json = ? WHERE id = ?')
      .run('{"unsupported":true}', smart.id);
    expect((await page()).total).toBe(0);
    expect((await routes.request(`/collections/${smart.id}`, { method: 'DELETE' })).status).toBe(
      200,
    );
    expect(store.queryCatalog({ workspaceId: 'default' }).total).toBe(3);
  });

  it('rejects malformed smart rules before creating a collection', async () => {
    const routes = createRoutes(await createStore([]));
    for (const rule of [
      {},
      null,
      [],
      { unknown: true },
      { q: 'x'.repeat(2001) },
      { q: Array.from({ length: 33 }, (_, i) => `#tag${i}`).join(' ') },
      { favorite: 'true' },
      { providerId: 42 },
      { withinDays: 0 },
      { withinDays: 1.5 },
      { createdFrom: 'yesterday' },
      { createdFrom: '2026-02-30T00:00:00.000Z' },
      { createdFrom: '2026-11-02T00:00:00Z', createdTo: '2026-11-01T00:00:00Z' },
    ]) {
      expect(
        (
          await routes.request('/collections', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ workspaceId: 'default', name: 'Invalid', rule }),
          })
        ).status,
      ).toBe(400);
    }
    expect(await (await routes.request('/collections?workspace_id=default')).json()).toEqual([]);
  });

  it('preserves converted image metadata and refreshes its Catalog file size', async () => {
    const directory = mkdtempSync(path.join(os.tmpdir(), 'studio-catalog-embed-'));
    try {
      const filePath = path.join(directory, 'converted.png');
      const original = await sharp({
        create: { width: 2, height: 2, channels: 3, background: '#765432' },
      })
        .png()
        .toBuffer();
      writeFileSync(filePath, original);
      const existingMetadata = {
        prompt: 'Exact embedded prompt',
        model: 'embedded-model',
        negativePrompt: 'Original exclusions',
        generatedAt: '2026-05-20T00:00:00.000Z',
        studioVersion: '0.0.0',
      };
      await embedMetadata(filePath, existingMetadata);
      const image = catalogImage({
        filePath,
        fileSizeBytes: original.length,
        jobId: null,
        generationConfig: {
          model: 'catalog-model',
          imageConversion: {
            originalPrompt: 'Compiled original prompt',
            originalModel: 'original-model',
          },
        },
      });
      const routes = createRoutes(await createStore([image]), embedMetadata);
      const response = await routes.request('/image-1/embed', { method: 'POST' });
      expect(response.status).toBe(200);
      await expect(extractMetadata(filePath)).resolves.toMatchObject({
        ...existingMetadata,
        libraryId: image.libraryId,
        catalogId: image.id,
      });
      const fileSizeBytes = statSync(filePath).size;
      await expect(response.json()).resolves.toMatchObject({ bytesWritten: fileSizeBytes });
      await expect((await routes.request('/image-1')).json()).resolves.toMatchObject({
        fileSizeBytes,
      });

      // A converted copy with stripped metadata can still recover its original provenance.
      writeFileSync(filePath, original);
      expect((await routes.request('/image-1/embed', { method: 'POST' })).status).toBe(200);
      await expect(extractMetadata(filePath)).resolves.toMatchObject({
        prompt: 'Compiled original prompt',
        model: 'original-model',
      });
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it('queries through an injected Catalog Store', async () => {
    const calls: QueryCatalogFilters[] = [];
    // Matches every filter below; unorganized means no tags, so q matches the prompt.
    const image = catalogImage({
      id: 'image-42',
      workspaceId: 'workspace-1',
      recipeId: 'styles',
      jobId: 'job-1',
      batchId: 'batch-1',
      isFavorite: true,
      prompt: 'studio still life',
      origin: 'imported',
      generationConfig: {
        importedFromExternalOutputSource: { sourceId: 'source-1', relativePath: 'lamp.png' },
      },
    });
    const routes = createRoutes(await createStore([image], (filters) => calls.push(filters ?? {})));

    const response = await routes.request(
      '/?workspace_id=workspace-1&recipe_id=styles&job_id=job-1&batch_id=batch-1&source_id=source-1&unorganized=true&favorite=true&deleted=false&q=studio&sort=asc&offset=5&limit=10',
    );

    // The one match counts in the total; offset 5 pages past it.
    await expect(response.json()).resolves.toEqual({
      images: [],
      total: 1,
      hasMore: false,
    });
    expect(calls).toEqual([
      {
        libraryId: null,
        workspaceId: 'workspace-1',
        recipeId: 'styles',
        jobId: 'job-1',
        batchId: 'batch-1',
        sourceId: 'source-1',
        unorganized: true,
        favorite: true,
        isDeleted: false,
        q: 'studio',
        sort: 'asc',
        offset: 5,
        limit: 10,
      },
    ]);
    await routes.request('/?recipe_id=default');
    expect(calls.at(-1)?.recipeId).toBeNull();
    await routes.request('/');
    expect(calls.at(-1)?.recipeId).toBeUndefined();
    const invalidSort = await routes.request('/?sort=invalid');
    expect(invalidSort.status).toBe(400);
    await expect(invalidSort.json()).resolves.toEqual({ error: 'Invalid catalog sort' });
  });

  it('updates and restores Catalog Entries with readable original references', async () => {
    const localPath = path.join(libraryDir, '.studio', 'inputs', 'old reference.webp');
    const outside = path.join(libraryDir, '..', 'elsewhere.jpg');
    const attachments = [
      { role: 'reference', localPath },
      { role: 'input', localPath: outside },
      { role: 'input', localPath, sourceUrl: '/library/kept.png' },
    ];
    const image = catalogImage({
      id: 'image-99',
      generationConfig: { attachments },
      isFavorite: false,
      tags: ['imported reference', 'kept'],
    });
    mkdirSync(path.dirname(image.filePath), { recursive: true });
    writeFileSync(image.filePath, 'image');
    const store = await createStore([image]);
    const routes = createRoutes(store);

    const patched = await routes.request('/image-99', {
      method: 'PATCH',
      body: JSON.stringify({ isFavorite: true }),
      headers: { 'Content-Type': 'application/json' },
    });
    const deleted = await routes.request('/image-99', { method: 'DELETE' });
    // A workspace delete removes its tag rows; the restored image brings its tags back.
    testDb.current!.run('DELETE FROM catalog_tags');
    const restored = await routes.request('/image-99/restore', { method: 'POST' });
    expect(store.listTags('default').map((tag) => tag.name)).toContain('kept');
    const missing = await routes.request('/missing');
    const detail = await (await routes.request('/image-99')).json();
    expect(detail.generationConfig.attachments).toEqual([
      { ...attachments[0], sourceUrl: '/library/library-1/.studio/inputs/old%20reference.webp' },
      attachments[1],
      attachments[2],
    ]);

    await expect(patched.json()).resolves.toMatchObject({
      id: 'image-99',
      isFavorite: true,
      tags: ['imported reference', 'kept'],
    });
    await expect(deleted.json()).resolves.toMatchObject({
      id: 'image-99',
      isDeleted: true,
    });
    await expect(restored.json()).resolves.toMatchObject({
      id: 'image-99',
      isDeleted: false,
    });
    expect(missing.status).toBe(404);
  });

  it('moves an image with its tags, out of its old collections, only to a known workspace', async () => {
    const store = await createStore([catalogImage({ workspaceId: 'default', tags: ['boss'] })]);
    store.updateTag('default', 'boss', { color: '#fb7185' });
    store.createCollection({ workspaceId: 'default', name: 'Bosses', imageIds: ['image-1'] });
    createWorkspaceInDb(testDb.current!, { id: 'ws-b', name: 'B' });
    const routes = createRoutes(store);
    const move = (workspaceId: string) =>
      routes.request('/image-1', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workspaceId }),
      });
    const members = () =>
      testDb.current!.query('SELECT image_id FROM catalog_collection_images').all();

    const unknown = await move('missing');
    expect(unknown.status).toBe(400);
    await expect(unknown.json()).resolves.toEqual({
      error: 'Unknown workspace.',
      errorText: { code: 'library.workspace' },
    });
    expect(store.getCatalogImage('image-1')?.workspaceId).toBe('default');
    expect(members()).toHaveLength(1);

    const moved = await move('ws-b');
    expect(moved.status).toBe(200);
    await expect(moved.json()).resolves.toMatchObject({ workspaceId: 'ws-b', tags: ['boss'] });
    expect(store.listTags('ws-b')).toEqual([
      expect.objectContaining({ name: 'boss', color: '#fb7185', imageCount: 1 }),
    ]);
    expect(members()).toEqual([]);
  });

  it('moves a selection file and row together, image by image, only to a known workspace', async () => {
    const inDefault = (name: string) => path.join(libraryDir, 'default', name);
    mkdirSync(path.join(libraryDir, 'default'));
    writeFileSync(inDefault('a.png'), 'a');
    writeFileSync(inDefault('locked.png'), 'b');
    const store = await createStore([
      catalogImage({ id: 'a', workspaceId: 'default', filePath: inDefault('a.png') }),
      catalogImage({ id: 'locked', workspaceId: 'default', filePath: inDefault('locked.png') }),
      catalogImage({ id: 'there', workspaceId: 'ws-b' }),
      catalogImage({ id: 'archived', workspaceId: 'default', isDeleted: true }),
    ]);
    createWorkspaceInDb(testDb.current!, { id: 'ws-b', name: 'B' });
    const layout = {
      libraryId: 'library-1',
      rootPath: libraryDir,
      slugs: new Map([
        ['default', 'default'],
        ['ws-b', 'b'],
      ]),
    };
    // The app's move path, with a row write that fails for one image.
    const routes = createRoutes(store, undefined, undefined, (id, patch, operationId) =>
      moveImageToWorkspace(
        id,
        { ...patch, workspaceId: patch.workspaceId ?? null },
        {
          layout,
          getImage: (imageId) => store.getCatalogImage(imageId),
          updateImage: (imageId, update, originalPath) => {
            if (imageId === 'locked') throw new Error('database is locked');
            return store.updateCatalogImage(
              imageId,
              update,
              operationId ? { operationId, originalPath } : undefined,
            );
          },
          moveFile: moveCatalogImageFile,
        },
      ),
    );
    const move = (body: unknown) =>
      routes.request('/commands/move', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

    const unknown = await move({ workspaceId: 'missing', imageIds: ['a'] });
    expect(unknown.status).toBe(404);
    await expect(unknown.json()).resolves.toMatchObject({ code: 'unknown_workspace' });
    const tooMany = await move({
      workspaceId: 'ws-b',
      imageIds: Array.from({ length: 101 }, (_, index) => `image-${index}`),
    });
    expect(tooMany.status).toBe(400);
    await expect(tooMany.json()).resolves.toEqual({
      error: 'Move 1 to 100 images per call.',
      errorText: { code: 'library.moves', params: { max: 100 } },
    });
    expect(store.getCatalogImage('a')).toMatchObject({
      workspaceId: 'default',
      filePath: inDefault('a.png'),
    });

    const moved = await move({
      workspaceId: 'ws-b',
      imageIds: ['a', 'locked', 'there', 'archived', 'ghost'],
    });
    expect(moved.status).toBe(200);
    const target = path.join(libraryDir, 'b', 'a.png');
    await expect(moved.json()).resolves.toEqual({
      workspaceId: 'ws-b',
      moved: [
        {
          id: 'a',
          filePath: target,
          fromWorkspaceId: 'default',
          operationId: expect.stringMatching(/^[a-f0-9-]{36}$/),
        },
      ],
      skipped: [
        { id: 'there', reason: 'already_in_workspace' },
        { id: 'archived', reason: 'archived' },
        { id: 'ghost', reason: 'not_found' },
      ],
      failed: [{ id: 'locked', error: 'database is locked' }],
      retryImageIds: ['locked'],
    });
    expect(store.getCatalogImage('a')).toMatchObject({ workspaceId: 'ws-b', filePath: target });
    expect(existsSync(target)).toBe(true);
    // The failed image is whole where it was: its row and its file still agree.
    expect(store.getCatalogImage('locked')).toMatchObject({
      workspaceId: 'default',
      filePath: inDefault('locked.png'),
    });
    expect(existsSync(inDefault('locked.png'))).toBe(true);
    expect(existsSync(path.join(libraryDir, 'b', 'locked.png'))).toBe(false);
  });

  it('rejects an organize call before any write, so a bad image mid-batch changes nothing', async () => {
    const image = (id: string, overrides: Partial<CatalogImage> = {}) =>
      catalogImage({ id, workspaceId: 'default', ...overrides });
    const store = await createStore([
      image('image-1', { tags: ['imported reference'] }),
      image('image-2'),
      image('full', { tags: Array.from({ length: 32 }, (_, index) => `tag-${index}`) }),
      image('foreign', { workspaceId: 'other' }),
      image('archived', { isDeleted: true }),
    ]);
    store.createCollection({ workspaceId: 'default', name: 'Bosses', imageIds: ['image-1'] });
    const routes = createRoutes(store);
    const rows = (sql: string) => testDb.current!.query(sql).all();
    const snapshot = () => [
      rows('SELECT id, tags, is_favorite FROM catalog_images ORDER BY id'),
      rows('SELECT * FROM catalog_collection_images ORDER BY image_id'),
      rows('SELECT * FROM catalog_collections ORDER BY id'),
      rows('SELECT * FROM catalog_tags ORDER BY workspace_id, name'),
      rows('SELECT * FROM catalog_organize_history ORDER BY rowid'),
    ];
    const before = snapshot();
    const send = (method: string, path: string, body: unknown) =>
      routes.request(path, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
    const both = { source: 'ui', workspaceId: 'default', imageIds: ['image-1', 'image-2'] };
    for (const [body, imageIds] of [
      [null],
      [{ workspaceId: 'default', imageIds: ['image-1'] }],
      [{ ...both, addTags: ['#Jefe'], removeTags: ['jefe'] }],
      [{ ...both, addToCollection: 'Best  Picks', removeFromCollection: 'best picks' }],
      [{ ...both, addTags: ['jefe'], source: 'other' }],
      [{ ...both, imageIds: Array.from({ length: 2001 }, (_, i) => `id-${i}`), addTags: ['x'] }],
      [{ ...both, addTags: Array.from({ length: 33 }, (_, i) => `tag-${i}`) }],
      [{ ...both, addTags: ['jefe'], removeFromCollection: 'Missing' }],
      // A collection id is not a name: it must not become a new collection.
      [{ ...both, addToCollection: 'collection-00000000-0000-4000-8000-000000000000' }],
      // Each image is checked before the first write, wherever it sits in the batch.
      [
        {
          ...both,
          imageIds: ['image-1', 'foreign', 'image-2'],
          addTags: ['jefe'],
          addToCollection: 'New',
        },
        ['foreign'],
      ],
      // `workspaces` is a route name, not an image.
      [
        { ...both, imageIds: ['image-1', 'archived', 'workspaces'], addTags: ['jefe'] },
        ['archived', 'workspaces'],
      ],
      [
        {
          ...both,
          imageIds: ['image-1', 'full', 'image-2'],
          addTags: ['jefe'],
          addToCollection: 'Bosses',
        },
        ['full'],
      ],
      [{ ...both, addTags: ['bad tag!'] }, ['image-1', 'image-2']],
    ] as const) {
      const response = await send('POST', '/commands/organize', body);
      expect(response.status).toBe(400);
      const payload = await response.json();
      expect(payload.error).toEqual(expect.any(String));
      expect(payload.imageIds).toEqual(imageIds);
    }
    // PATCH no longer changes tags, so every tag write goes through the command.
    for (const body of [
      { addTags: ['jefe'] },
      { tags: [] },
      { removeTags: ['imported reference'], isFavorite: true },
    ])
      expect((await send('PATCH', '/image-1', body)).status).toBe(400);
    expect(snapshot()).toEqual(before);
  });

  it('organizes images in one call and lists only the images it changed', async () => {
    const store = await createStore([
      catalogImage({ id: 'image-1', workspaceId: 'default', tags: ['imported reference'] }),
      catalogImage({ id: 'image-2', workspaceId: 'default', tags: ['jefe'] }),
    ]);
    const bosses = store.createCollection({
      workspaceId: 'default',
      name: 'Bosses',
      imageIds: ['image-1'],
    });
    const routes = createRoutes(store);
    const organize = async (body: object) => {
      const response = await routes.request('/commands/organize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ source: 'ui', workspaceId: 'default', ...body }),
      });
      expect(response.status).toBe(200);
      return response.json();
    };
    const tagsOf = (id: string) => store.getCatalogImage(id)?.tags;
    const [accent, jefe] = await Promise.all([
      organize({ imageIds: ['image-1'], addTags: ['#ACCIÓN', 'acción'] }),
      organize({ imageIds: ['image-1', 'image-2'], addTags: ['jefe'], addToCollection: 'bosses' }),
    ]);
    expect(accent.tags).toEqual({ added: { acción: ['image-1'] }, removed: {} });
    // image-2 had jefe and image-1 was a member, so an undo must leave both of those alone.
    expect(jefe).toEqual({
      operationId: expect.stringMatching(/^organize-/),
      workspaceId: 'default',
      imageCount: 2,
      tags: { added: { jefe: ['image-1'] }, removed: {} },
      collection: {
        id: bosses.id,
        name: 'Bosses',
        created: false,
        imageCount: 2,
        addedImageIds: ['image-2'],
      },
      removedFrom: null,
    });
    expect(tagsOf('image-1')).toEqual(['imported reference', 'acción', 'jefe']);
    expect(store.listTags('default').map(({ name }) => name)).toEqual(
      expect.arrayContaining(['acción', 'jefe']),
    );

    const moved = await organize({
      imageIds: ['image-1', 'image-2'],
      removeTags: ['acción'],
      removeFromCollection: 'BOSSES',
      addToCollection: 'Covers',
    });
    expect(moved).toMatchObject({
      tags: { added: {}, removed: { acción: ['image-1'] } },
      collection: {
        name: 'Covers',
        created: true,
        imageCount: 2,
        addedImageIds: ['image-1', 'image-2'],
      },
      removedFrom: { id: bosses.id, name: 'Bosses', removedImageIds: ['image-1', 'image-2'] },
    });
    expect(
      Object.fromEntries(
        store.listCollections('default').map(({ name, imageCount }) => [name, imageCount]),
      ),
    ).toEqual({ Covers: 2, Bosses: 0 });
    const history = async () =>
      (await routes.request('/commands/organize/history?workspace_id=default')).json();
    const undo = (operationId: string) =>
      routes.request(`/commands/organize/${operationId}/undo`, { method: 'POST' });
    const beforeNoop = await history();
    expect(await organize({ imageIds: ['image-1'], removeTags: ['acción'] })).toMatchObject({
      operationId: null,
      tags: { added: {}, removed: {} },
    });
    expect(await history()).toEqual(beforeNoop);
    expect(beforeNoop[0]).toMatchObject({
      operationId: moved.operationId,
      source: 'ui',
      undoneAt: null,
      counts: { collection: { name: 'Covers', added: 2 } },
    });
    const conflict = await undo(jefe.operationId);
    expect(conflict.status).toBe(409);
    expect(await conflict.json()).toMatchObject({
      code: 'newer_change',
      operationId: moved.operationId,
    });
    expect(await (await undo(moved.operationId)).json()).toMatchObject({
      alreadyUndone: false,
      skippedImageIds: [],
      imageCount: 2,
    });
    expect(
      Object.fromEntries(
        store.listCollections('default').map(({ name, imageCount }) => [name, imageCount]),
      ),
    ).toEqual({ Covers: 0, Bosses: 2 });
    expect(tagsOf('image-1')).toEqual(['imported reference', 'jefe', 'acción']);
    expect(await (await undo(moved.operationId)).json()).toMatchObject({
      alreadyUndone: true,
      imageCount: 0,
    });
    expect((await undo(jefe.operationId)).status).toBe(200);
    expect(tagsOf('image-1')).toEqual(['imported reference', 'acción']);
    expect(tagsOf('image-2')).toEqual(['jefe']);
    expect(
      testDb
        .current!.query('SELECT image_id FROM catalog_collection_images WHERE collection_id = ?')
        .all(bosses.id),
    ).toEqual([{ image_id: 'image-1' }]);
    expect((await history())[0].undoneAt).toEqual(expect.any(String));
    expect((await undo('missing')).status).toBe(404);
    expect((await undo(accent.operationId)).status).toBe(200);
    // A known tag with a space can be added back after it was removed.
    await organize({ imageIds: ['image-1'], removeTags: ['imported reference'] });
    await organize({ imageIds: ['image-1'], addTags: ['imported reference'] });
    expect(tagsOf('image-1')).toEqual(['imported reference']);

    const removed = await organize({ imageIds: ['image-1'], removeTags: ['imported reference'] });
    testDb
      .current!.query('UPDATE catalog_images SET tags = ? WHERE id = ?')
      .run(JSON.stringify(Array.from({ length: 32 }, (_, index) => `full-${index}`)), 'image-1');
    expect(await (await undo(removed.operationId)).json()).toMatchObject({
      skippedImageIds: ['image-1'],
      imageCount: 0,
    });
    expect(tagsOf('image-1')).toHaveLength(32);
    testDb.current!.query("UPDATE catalog_images SET tags = '[]' WHERE id = 'image-1'").run();
    const archivedAndMoved = await organize({
      imageIds: ['image-1', 'image-2'],
      addTags: ['temporary'],
    });
    testDb.current!.query("UPDATE catalog_images SET is_deleted = 1 WHERE id = 'image-1'").run();
    testDb
      .current!.query("UPDATE catalog_images SET workspace_id = 'elsewhere' WHERE id = 'image-2'")
      .run();
    expect(await (await undo(archivedAndMoved.operationId)).json()).toMatchObject({
      skippedImageIds: ['image-2'],
      tags: { removed: { temporary: ['image-1'] } },
    });
    expect(tagsOf('image-1')).toEqual([]);
    expect(tagsOf('image-2')).toEqual(['jefe', 'temporary']);
    testDb.current!.query("UPDATE catalog_images SET is_deleted = 0 WHERE id = 'image-1'").run();
    const renamed = await organize({ imageIds: ['image-1'], addTags: ['before'] });
    store.updateTag('default', 'before', { name: 'after' });
    expect(await (await undo(renamed.operationId)).json()).toMatchObject({ imageCount: 0 });
    expect(tagsOf('image-1')).toEqual(['after']);
    for (let index = 0; index < 99; index++) {
      await organize({
        imageIds: ['image-1'],
        ...(index % 2 ? { removeTags: ['cycle'] } : { addTags: ['cycle'] }),
      });
    }
    expect(await history()).toHaveLength(20);
    // Retention keeps 100 operations per workspace: after 99 newer ops, `renamed` is still retained.
    expect((await undo(renamed.operationId)).status).toBe(200);
    // One more operation evicts `renamed` beyond the 100-entry retention cap.
    await organize({ imageIds: ['image-1'], removeTags: ['cycle'] });
    expect((await undo(renamed.operationId)).status).toBe(404);
  });

  it('returns exact workspace summaries independent of catalog page budgets', async () => {
    const routes = createRoutes(
      await createStore([
        catalogImage({
          id: 'default-old',
          workspaceId: null,
          fileSizeBytes: 1024,
          createdAt: '2026-05-24T00:00:00.000Z',
        }),
        catalogImage({
          id: 'default-new',
          workspaceId: 'default',
          filePath: 'D:/library/outputs/default-new.png',
          thumbnailUrl: '/thumbs/default-new.webp',
          fileSizeBytes: 2048,
          createdAt: '2026-05-25T00:00:00.000Z',
        }),
        catalogImage({
          id: 'default-older',
          workspaceId: 'default',
          fileSizeBytes: 512,
          createdAt: '2026-05-22T00:00:00.000Z',
        }),
        catalogImage({
          id: 'default-oldest',
          workspaceId: 'default',
          fileSizeBytes: 512,
          createdAt: '2026-05-21T00:00:00.000Z',
        }),
        catalogImage({
          id: 'concept-a',
          workspaceId: 'concepts',
          filePath: 'D:/library/outputs/image-1.png',
          fileSizeBytes: null,
          createdAt: '2026-05-23T00:00:00.000Z',
        }),
        catalogImage({
          id: 'archived-default',
          workspaceId: 'default',
          isDeleted: true,
          fileSizeBytes: 99_999,
          createdAt: '2026-05-26T00:00:00.000Z',
        }),
      ]),
    );

    const response = await routes.request('/workspaces?deleted=false');

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual([
      {
        workspaceId: 'default',
        imageCount: 4,
        totalFileSizeBytes: 4096,
        knownFileSizeCount: 4,
        firstCreatedAt: '2026-05-21T00:00:00.000Z',
        latestCreatedAt: '2026-05-25T00:00:00.000Z',
        sampleFilePath: 'D:/library/outputs/default-new.png',
        recentImages: [
          expect.objectContaining({ id: 'default-new' }),
          expect.objectContaining({ id: 'default-old' }),
          expect.objectContaining({ id: 'default-older' }),
        ],
        lastImage: expect.objectContaining({
          id: 'default-new',
          generationConfig: null,
        }),
      },
      {
        workspaceId: 'concepts',
        imageCount: 1,
        totalFileSizeBytes: 0,
        knownFileSizeCount: 0,
        firstCreatedAt: '2026-05-23T00:00:00.000Z',
        latestCreatedAt: '2026-05-23T00:00:00.000Z',
        sampleFilePath: 'D:/library/outputs/image-1.png',
        recentImages: [expect.objectContaining({ id: 'concept-a' })],
        lastImage: expect.objectContaining({
          id: 'concept-a',
          generationConfig: null,
        }),
      },
    ]);
  });

  it('archives Catalog Entries by full-scope command filter', async () => {
    const routes = createRoutes(
      await createStore([
        catalogImage({ id: 'image-1', workspaceId: 'workspace-a' }),
        catalogImage({ id: 'image-2', workspaceId: 'workspace-a' }),
        catalogImage({ id: 'image-3', workspaceId: 'workspace-b' }),
      ]),
    );

    const response = await routes.request('/commands/archive', {
      method: 'POST',
      body: JSON.stringify({ workspaceId: 'workspace-a' }),
      headers: { 'Content-Type': 'application/json' },
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      ok: true,
      action: 'archive',
      matchedCount: 2,
      changedCount: 2,
      failed: [],
    });
  });

  it('rejects malformed batch filters without broadening their selection', async () => {
    const image = catalogImage({ id: 'trashed-image', isDeleted: true });
    const live = catalogImage({ id: 'live-image' });
    const store = await createStore([image, live]);
    const routes = createRoutes(store);
    for (const action of ['archive', 'restore', 'purge']) {
      for (const body of [
        '{',
        'null',
        '[]',
        '{}',
        '{"ids":42}',
        '{"ids":[]}',
        '{"ids":["trashed-image",42]}',
        '{"workspaceId":null}',
        '{"batchId":""}',
        '{"isDeleted":"true"}',
        '{"id":"trashed-image"}',
      ]) {
        const response = await routes.request(`/commands/${action}`, { method: 'POST', body });
        expect(response.status, `${action}: ${body}`).toBe(400);
        expect(store.getCatalogImage(image.id)?.isDeleted).toBe(true);
      }
    }
    for (const body of [
      '{"isDeleted":true}',
      '{"isDeleted":false}',
      '{"isDeleted":true,"confirm":"reset-studio"}',
    ]) {
      const response = await routes.request('/commands/purge', { method: 'POST', body });
      expect(response.status, `purge: ${body}`).toBe(400);
      expect(await response.json()).toMatchObject({ code: 'confirmation_required' });
      expect(store.getCatalogImage(image.id)?.isDeleted).toBe(true);
    }
    // The token alone is not a filter, and it does not excuse a malformed one.
    for (const body of ['{"confirm":"purge-trash"}', '{"ids":42,"confirm":"purge-trash"}']) {
      const response = await routes.request('/commands/purge', { method: 'POST', body });
      expect(response.status, `purge: ${body}`).toBe(400);
      expect(store.getCatalogImage(image.id)?.isDeleted).toBe(true);
    }
    const response = await routes.request('/commands/purge', {
      method: 'POST',
      body: JSON.stringify({ isDeleted: false, confirm: CATALOG_PURGE_CONFIRMATION }),
    });
    expect(response.status).toBe(200);
    expect(store.getCatalogImage(image.id)).toBeNull();
    expect(store.getCatalogImage(live.id)?.isDeleted).toBe(false);
  });

  it('creates a collection from workspace images and forwards it as a catalog filter', async () => {
    const calls: QueryCatalogFilters[] = [];
    const store = await createStore(
      [
        catalogImage({ id: 'image-1', workspaceId: 'default' }),
        catalogImage({ id: 'image-2', workspaceId: 'other' }),
      ],
      (filters) => calls.push(filters ?? {}),
    );
    const routes = createRoutes(store);
    expect((await routes.request('/suggestions')).status).toBe(400);
    const suggestions = await routes.request('/suggestions?workspace_id=default');
    expect(suggestions.status).toBe(200);
    await expect(suggestions.json()).resolves.toEqual({
      total: 1,
      scanned: 1,
      ungrouped: 1,
      moreGroups: 0,
      references: 0,
      groups: [],
    });
    const rejected = await routes.request('/collections', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ workspaceId: 'default', name: ' ', imageIds: ['image-1'] }),
    });
    expect(rejected.status).toBe(400);
    const created = await routes.request('/collections', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        workspaceId: 'default',
        name: 'Bosses',
        imageIds: ['image-1', 'image-2'],
      }),
    });
    expect(created.status).toBe(201);
    await expect(created.json()).resolves.toMatchObject({ name: 'Bosses', imageCount: 1 });
    await expect(
      (await routes.request('/suggestions?workspace_id=default')).json(),
    ).resolves.toEqual({
      total: 0,
      scanned: 0,
      ungrouped: 0,
      moreGroups: 0,
      references: 0,
      groups: [],
    });
    const listed = await routes.request('/collections?workspace_id=default');
    const collections = (await listed.json()) as Array<{ id: string }>;
    expect(collections).toHaveLength(1);
    const selection = await routes.request('/collections/selection', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ workspaceId: 'default', imageIds: ['image-1', 'image-2', 'image-1'] }),
    });
    expect(selection.status).toBe(200);
    await expect(selection.json()).resolves.toMatchObject([
      { id: collections[0].id, selectedImageCount: 1 },
    ]);
    const invalidSelection = await routes.request('/collections/selection', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ workspaceId: 'default', imageIds: [] }),
    });
    expect(invalidSelection.status).toBe(400);
    await routes.request(`/?collection_id=${collections[0].id}`);
    expect(calls.at(-1)?.collectionId).toBe(collections[0].id);
    const removed = await routes.request(`/collections/${collections[0].id}`, { method: 'DELETE' });
    expect(removed.status).toBe(200);
    const remaining = await routes.request('/collections?workspace_id=default');
    await expect(remaining.json()).resolves.toEqual([]);
  });

  it('validates organization appearance and renames tags within one workspace', async () => {
    const store = await createStore([
      catalogImage({ tags: ['boss'] }),
      catalogImage({ id: 'other', workspaceId: 'other', tags: ['boss'] }),
    ]);
    const routes = createRoutes(store);
    const patch = (body: unknown) =>
      routes.request('/tags/boss', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
    expect((await patch({ workspaceId: 'default', color: 'red' })).status).toBe(400);
    expect((await patch({ workspaceId: 'default', name: '#HERO', color: '#FB7185' })).status).toBe(
      200,
    );
    expect(store.getCatalogImage('image-1')?.tags).toEqual(['hero']);
    expect(store.getCatalogImage('other')?.tags).toEqual(['boss']);
    const tags = await routes.request('/tags?workspace_id=default');
    expect(await tags.json()).toEqual([
      expect.objectContaining({ name: 'hero', color: '#fb7185' }),
    ]);
    for (const [emoji, status] of [
      ['🎨', 201],
      ['📷✨', 400],
      ['text', 400],
    ] as const) {
      const response = await routes.request('/collections', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workspaceId: 'default', name: emoji, emoji }),
      });
      expect(response.status).toBe(status);
    }
  });

  it('supports scope, origin, keyset cursor, ids and all-workspace facets', async () => {
    const store = await createStore([
      catalogImage({
        id: 'gen-1',
        workspaceId: 'default',
        origin: 'generated',
        generationConfig: { providerId: 'chatgpt' },
        createdAt: '2026-05-03T00:00:00.000Z',
      }),
      catalogImage({
        id: 'imp-1',
        workspaceId: 'ws-2',
        origin: 'imported',
        generationConfig: { providerId: 'codex' },
        createdAt: '2026-05-02T00:00:00.000Z',
      }),
      catalogImage({
        id: 'in-1',
        workspaceId: 'ws-2',
        origin: 'input',
        createdAt: '2026-05-01T00:00:00.000Z',
      }),
      catalogImage({
        id: 'trash-1',
        workspaceId: 'ws-2',
        origin: 'generated',
        isDeleted: true,
        deletedAt: '2026-05-04T00:00:00.000Z',
        createdAt: '2026-04-30T00:00:00.000Z',
      }),
    ]);
    const routes = createRoutes(store);

    const allOutputs = await (await routes.request('/?scope=all&origin=outputs&limit=1')).json();
    expect(allOutputs.total).toBe(2);
    expect(allOutputs.images.map((i: CatalogImage) => i.id)).toEqual(['gen-1']);
    expect(allOutputs.nextCursor).toBeTruthy();

    const page2 = await (
      await routes.request(
        `/?scope=all&origin=outputs&limit=1&cursor=${encodeURIComponent(allOutputs.nextCursor)}`,
      )
    ).json();
    expect(page2.images.map((i: CatalogImage) => i.id)).toEqual(['imp-1']);
    expect(page2.hasMore).toBe(false);

    const trashPage = await (await routes.request('/?scope=trash')).json();
    expect(trashPage.images.map((i: CatalogImage) => i.id)).toEqual(['trash-1']);

    const idsRes = await (await routes.request('/ids?scope=all&origin=input')).json();
    expect(idsRes).toEqual({ ids: ['in-1'], total: 1, truncated: false });

    const allFacets = await (await routes.request('/facets?scope=all')).json();
    expect(allFacets.providers).toEqual([
      { id: 'chatgpt', count: 1 },
      { id: 'codex', count: 1 },
    ]);

    expect((await routes.request('/?scope=bad')).status).toBe(400);
    expect((await routes.request('/?origin=bad')).status).toBe(400);
    expect((await routes.request('/?cursor=not-valid')).status).toBe(400);
    expect((await routes.request('/?sort=prompt&cursor=abc')).status).toBe(400);
  });
});
