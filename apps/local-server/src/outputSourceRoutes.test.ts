import { describe, expect, it, vi } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  createDefaultEditableStudioSettings,
  type CatalogImage,
} from '../../../packages/shared/src';
import type { StudioSettingsStorage } from './studioSettingsStore';
import { createOutputSourceRoutes } from './outputSourceRoutes';
import { toPublicAssetUrl } from './library';

function createMemoryStorage(initial?: Record<string, string>): StudioSettingsStorage {
  const values = new Map(Object.entries(initial ?? {}));
  return {
    getSetting(key) {
      return values.get(key) ?? null;
    },
    setSetting(key, value) {
      values.set(key, value);
    },
  };
}

const webp = Buffer.from('UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQmUa0qv+BiOh/AAA=', 'base64');

describe('outputSourceRoutes', () => {
  it('registers, lists and previews output source files through the route seam', async () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'output-source-routes-'));
    const sourceDir = path.join(root, 'source');
    const libraryDir = path.join(root, 'library');

    try {
      mkdirSync(sourceDir, { recursive: true });
      mkdirSync(libraryDir, { recursive: true });
      writeFileSync(path.join(sourceDir, 'one.png'), 'png');
      writeFileSync(path.join(root, 'outside.png'), 'png');

      const storage = createMemoryStorage();
      const publishEvent = vi.fn();
      const encodeSourceThumbnail = vi.fn(async () => new Uint8Array([1, 2, 3]));

      const routes = createOutputSourceRoutes({
        settingsStorage: storage,
        readSettings: () => createDefaultEditableStudioSettings(),
        readDefaultLibrary: () => ({ id: 'library-1', path: libraryDir }),
        registerCatalogImage: () => {
          throw new Error('registerCatalogImage should not be called in this test');
        },
        ensureThumbnailVariant: async (filePath) => `${filePath}.thumb.webp`,
        encodeSourceThumbnail,
        publishEvent,
      });

      const createResponse = await routes.request('/', {
        method: 'POST',
        body: JSON.stringify({
          label: 'external source',
          path: sourceDir,
          providerId: 'comfy',
        }),
        headers: { 'Content-Type': 'application/json' },
      });

      expect(createResponse.status).toBe(201);
      const created = (await createResponse.json()) as { id: string };
      expect(created.id).toBeTruthy();

      const filesResponse = await routes.request(`/${created.id}/files?limit=10`);
      expect(filesResponse.status).toBe(200);
      const filesPayload = (await filesResponse.json()) as { files: Array<{ fileName: string }> };
      expect(filesPayload.files).toEqual([expect.objectContaining({ fileName: 'one.png' })]);

      const thumbnail = await routes.request(`/${created.id}/files/thumbnail?path=one.png`);
      expect(thumbnail.status).toBe(200);
      expect(thumbnail.headers.get('Content-Type')).toBe('image/webp');
      expect(new Uint8Array(await thumbnail.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
      expect(encodeSourceThumbnail).toHaveBeenCalledWith(path.join(sourceDir, 'one.png'), 160);
      const outside = await routes.request(
        `/${created.id}/files/thumbnail?path=${encodeURIComponent('../outside.png')}`,
      );
      expect(outside.status).toBe(400);
      expect((await routes.request('/missing/files/thumbnail?path=one.png')).status).toBe(404);
      expect(encodeSourceThumbnail).toHaveBeenCalledOnce();
      expect(publishEvent).toHaveBeenCalledWith(
        'output-source.registered',
        expect.objectContaining({ id: created.id }),
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('imports into the catalog default library and publishes imported and skipped files', async () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'output-source-routes-import-'));
    const sourceDir = path.join(root, 'source');
    const libraryDir = path.join(root, 'library');

    try {
      mkdirSync(sourceDir, { recursive: true });
      mkdirSync(libraryDir, { recursive: true });
      writeFileSync(path.join(sourceDir, 'hero.webp'), webp);
      writeFileSync(path.join(sourceDir, 'failed.webp'), webp);

      const storage = createMemoryStorage();
      const publishEvent = vi.fn();
      const registerCatalogImage = vi.fn((input: any) => {
        if (input.prompt.endsWith('failed.webp')) throw new Error('Catalog registration failed');
        const image = {
          id: 'catalog-1',
          libraryId: 'library-1',
          filePath: input.filePath,
          thumbnailPath: input.thumbnailPath ?? null,
          publicUrl: toPublicAssetUrl(input.filePath, {
            libraryId: input.libraryId,
            rootPath: libraryDir,
          }),
          thumbnailUrl: input.thumbnailPath ? '/library/fake.thumb.webp' : null,
          prompt: input.prompt ?? null,
          negativePrompt: null,
          aspectRatio: null,
          imageSize: null,
          width: null,
          height: null,
          mimeType: input.mimeType,
          fileSizeBytes: input.fileSizeBytes ?? null,
          jobId: null,
          workspaceId: input.workspaceId ?? null,
          batchId: null,
          recipeId: null,
          isFavorite: false,
          isDeleted: false,
          deletedAt: null,
          origin: 'imported' as const,
          tags: input.tags ?? [],
          generationConfig: input.generationConfig ?? null,
          createdAt: '2026-05-25T00:00:00.000Z',
        } satisfies CatalogImage;
        return image;
      });

      const routes = createOutputSourceRoutes({
        settingsStorage: storage,
        readSettings: () => createDefaultEditableStudioSettings(),
        readDefaultLibrary: () => ({ id: 'library-1', path: libraryDir }),
        registerCatalogImage,
        ensureThumbnailVariant: async (filePath) => `${filePath}.thumb.webp`,
        publishEvent,
      });

      const createResponse = await routes.request('/', {
        method: 'POST',
        body: JSON.stringify({
          label: 'external source',
          path: sourceDir,
          providerId: 'comfy',
        }),
        headers: { 'Content-Type': 'application/json' },
      });

      const created = (await createResponse.json()) as { id: string };

      const importResponse = await routes.request(`/${created.id}/import`, {
        method: 'POST',
        body: JSON.stringify({ files: ['hero.webp', 'failed.webp'], workspaceId: 'workspace-1' }),
        headers: { 'Content-Type': 'application/json' },
      });

      expect(importResponse.status).toBe(201);
      const payload = (await importResponse.json()) as {
        imported: Array<{
          sourceFile: string;
          catalogId: string;
          filePath: string;
          publicUrl: string;
        }>;
        skipped: Array<{ sourceFile: string; reason: string }>;
      };

      expect(payload.imported).toEqual([
        expect.objectContaining({ sourceFile: 'hero.webp', catalogId: 'catalog-1' }),
      ]);
      expect(path.dirname(payload.imported[0].filePath)).toBe(
        path.join(libraryDir, 'outputs', 'external', created.id),
      );
      expect(readFileSync(payload.imported[0].filePath)).toEqual(webp);
      expect(payload.imported[0].publicUrl).toContain(
        `/library/library-1/outputs/external/${created.id}/`,
      );
      expect(payload.skipped).toEqual([
        { sourceFile: 'failed.webp', reason: 'Catalog registration failed' },
      ]);
      expect(registerCatalogImage).toHaveBeenCalled();
      expect(registerCatalogImage).toHaveBeenCalledWith(
        expect.objectContaining({
          libraryId: 'library-1',
          thumbnailPath: expect.stringContaining('.thumb.webp'),
        }),
      );
      expect(publishEvent).toHaveBeenCalledWith(
        'output-source.imported',
        expect.objectContaining({
          imported: [expect.objectContaining({ sourceFile: 'hero.webp', catalogId: 'catalog-1' })],
          skipped: [{ sourceFile: 'failed.webp', reason: 'Catalog registration failed' }],
        }),
      );
      // Open Library windows refresh from catalog events.
      expect(publishEvent).toHaveBeenCalledWith('catalog.batch_changed', {
        action: 'import',
        changedCount: 1,
        scope: { kind: 'workspace', workspaceId: 'workspace-1' },
      });
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('accepts legacy string limit in import payload', async () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'output-source-routes-legacy-limit-'));
    const sourceDir = path.join(root, 'source');
    const libraryDir = path.join(root, 'library');

    try {
      mkdirSync(sourceDir, { recursive: true });
      mkdirSync(libraryDir, { recursive: true });
      writeFileSync(path.join(sourceDir, 'hero-a.webp'), webp);
      writeFileSync(path.join(sourceDir, 'hero-b.webp'), webp);

      const storage = createMemoryStorage();
      const publishEvent = vi.fn();
      const registerCatalogImage = vi.fn((input: any) => {
        const image = {
          id: `catalog-${registerCatalogImage.mock.calls.length + 1}`,
          libraryId: 'library-1',
          filePath: input.filePath,
          thumbnailPath: input.thumbnailPath ?? null,
          publicUrl: '/library/fake',
          thumbnailUrl: input.thumbnailPath ? '/library/fake.thumb.webp' : null,
          prompt: input.prompt ?? null,
          negativePrompt: null,
          aspectRatio: null,
          imageSize: null,
          width: null,
          height: null,
          mimeType: input.mimeType,
          fileSizeBytes: input.fileSizeBytes ?? null,
          jobId: null,
          workspaceId: input.workspaceId ?? null,
          batchId: null,
          recipeId: null,
          isFavorite: false,
          isDeleted: false,
          deletedAt: null,
          origin: 'imported' as const,
          tags: input.tags ?? [],
          generationConfig: input.generationConfig ?? null,
          createdAt: '2026-05-25T00:00:00.000Z',
        } satisfies CatalogImage;
        return image;
      });

      const routes = createOutputSourceRoutes({
        settingsStorage: storage,
        readSettings: () => createDefaultEditableStudioSettings(),
        readDefaultLibrary: () => ({ id: 'library-1', path: libraryDir }),
        registerCatalogImage,
        ensureThumbnailVariant: async (filePath) => `${filePath}.thumb.webp`,
        publishEvent,
      });

      const createResponse = await routes.request('/', {
        method: 'POST',
        body: JSON.stringify({
          label: 'external source',
          path: sourceDir,
          providerId: 'comfy',
        }),
        headers: { 'Content-Type': 'application/json' },
      });
      const created = (await createResponse.json()) as { id: string };

      const importResponse = await routes.request(`/${created.id}/import`, {
        method: 'POST',
        body: JSON.stringify({
          files: ['hero-a.webp', 'hero-b.webp'],
          limit: '1',
          workspaceId: 'workspace-legacy',
        }),
        headers: { 'Content-Type': 'application/json' },
      });

      expect(importResponse.status).toBe(201);
      const payload = (await importResponse.json()) as {
        imported: Array<{ sourceFile: string; catalogId: string }>;
      };

      expect(payload.imported).toHaveLength(1);
      expect(payload.imported[0]?.sourceFile).toBe('hero-a.webp');
      expect(registerCatalogImage).toHaveBeenCalledTimes(1);
      expect(publishEvent).toHaveBeenCalledWith(
        'output-source.imported',
        expect.objectContaining({
          imported: [expect.objectContaining({ sourceFile: 'hero-a.webp' })],
        }),
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('rejects malformed JSON and invalid payload shapes', async () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'output-source-routes-invalid-'));
    const sourceDir = path.join(root, 'source');
    const libraryDir = path.join(root, 'library');

    try {
      mkdirSync(sourceDir, { recursive: true });
      mkdirSync(libraryDir, { recursive: true });

      const storage = createMemoryStorage();
      const publishEvent = vi.fn();

      const routes = createOutputSourceRoutes({
        settingsStorage: storage,
        readSettings: () => createDefaultEditableStudioSettings(),
        readDefaultLibrary: () => ({ id: 'library-1', path: libraryDir }),
        registerCatalogImage: () => {
          throw new Error('registerCatalogImage should not be called in this test');
        },
        ensureThumbnailVariant: async (filePath) => `${filePath}.thumb.webp`,
        publishEvent,
      });

      const malformedRegister = await routes.request('/', {
        method: 'POST',
        body: '{"path":"x"',
        headers: { 'Content-Type': 'application/json' },
      });
      expect(malformedRegister.status).toBe(400);
      await expect(malformedRegister.json()).resolves.toMatchObject({ code: 'invalid_json' });

      const invalidRegister = await routes.request('/', {
        method: 'POST',
        body: JSON.stringify({ label: 'x', path: 123 }),
        headers: { 'Content-Type': 'application/json' },
      });
      expect(invalidRegister.status).toBe(400);
      await expect(invalidRegister.json()).resolves.toMatchObject({ code: 'invalid_request_body' });

      const createResponse = await routes.request('/', {
        method: 'POST',
        body: JSON.stringify({ label: 'ok', path: sourceDir, providerId: 'comfy' }),
        headers: { 'Content-Type': 'application/json' },
      });
      expect(createResponse.status).toBe(201);
      const created = (await createResponse.json()) as { id: string };

      const malformedImport = await routes.request(`/${created.id}/import`, {
        method: 'POST',
        body: '{"files":["a.png"]',
        headers: { 'Content-Type': 'application/json' },
      });
      expect(malformedImport.status).toBe(400);
      await expect(malformedImport.json()).resolves.toMatchObject({ code: 'invalid_json' });

      const invalidImport = await routes.request(`/${created.id}/import`, {
        method: 'POST',
        body: JSON.stringify({ files: 'hero.webp' }),
        headers: { 'Content-Type': 'application/json' },
      });
      expect(invalidImport.status).toBe(400);
      await expect(invalidImport.json()).resolves.toMatchObject({ code: 'invalid_request_body' });
      publishEvent.mockClear();
      for (const endpoint of ['/', `/${created.id}/import`]) {
        for (const body of ['null', '42']) {
          const response = await routes.request(endpoint, {
            method: 'POST',
            body,
            headers: { 'Content-Type': 'application/json' },
          });
          expect(response.status).toBe(400);
          await expect(response.json()).resolves.toMatchObject({ code: 'invalid_request_body' });
        }
      }
      expect(publishEvent).not.toHaveBeenCalled();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
