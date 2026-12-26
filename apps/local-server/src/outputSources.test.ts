import { describe, expect, it, onTestFinished, vi } from 'vitest';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { CatalogImage, EditableStudioSettings } from '../../../packages/shared/src';
import { createDefaultEditableStudioSettings } from '../../../packages/shared/src';
import {
  DEFAULT_DUPLICATE_IMPORT_POLICY,
  type DuplicateImportPolicy,
} from '../../../packages/shared/src/studioSettings';
import { getCatalogImage, registerCatalogImage, softDeleteCatalogImage } from './catalog';
import { hashFileContentSync } from './contentIdentity';
import { authoringSharp } from './sharpAuthoringAdapter';
import { findCatalogDuplicates } from './storageMaintenance';
import { openTestDatabase } from './db/testDatabase';
import { resolveLibraryPathFromRoot } from './library';
import {
  detectExternalOutputSourceCandidates,
  EXTERNAL_OUTPUT_SOURCES_KEY,
  importExternalOutputSourceFiles,
  listExternalOutputSourceFiles,
  readExternalOutputSourceRegistry,
  registerExternalOutputSource,
  removeExternalOutputSource,
} from './outputSources';
import { embedMetadata } from './metadataEmbedder';
import type { StudioSettingsStorage } from './studioSettingsStore';

// Every store call here passes its own database; the Studio default must never open.
vi.mock('./db/connection', () => ({
  getDb: (db?: unknown) => {
    if (!db) throw new Error('A test opened the default Studio database.');
    return db;
  },
}));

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

function settings(patch: Partial<EditableStudioSettings> = {}): EditableStudioSettings {
  return {
    ...createDefaultEditableStudioSettings(),
    ...patch,
  };
}

const webp = Buffer.from('UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQmUa0qv+BiOh/AAA=', 'base64');
const pixels = (label: string) => Buffer.concat([webp, Buffer.from(label)]);

describe('outputSources', () => {
  it('detects preferred and env-provided output directories without registering them', () => {
    const libraryDir = path.resolve('tmp', 'output-source-library');
    const googleOutputDir = path.resolve('tmp', 'exports', 'google-nano-banana');
    const comfyOutputDir = path.resolve('tmp', 'ComfyUI', 'output');
    const falOutputDir = path.resolve('tmp', 'fal', 'results');
    const candidates = detectExternalOutputSourceCandidates({
      libraryDir,
      settings: settings({ preferredOutputPath: googleOutputDir }),
      env: {
        STUDIO_EXTERNAL_OUTPUT_SOURCES: [comfyOutputDir, falOutputDir].join(path.delimiter),
      },
      pathExists: (sourcePath) => sourcePath !== falOutputDir,
    });

    expect(candidates).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          path: googleOutputDir,
          providerId: 'google',
          status: 'detected',
        }),
        expect.objectContaining({
          path: comfyOutputDir,
          providerId: 'comfy',
          status: 'detected',
        }),
        expect.objectContaining({
          path: falOutputDir,
          providerId: 'fal',
          status: 'missing',
        }),
      ]),
    );
  });

  it('blocks Studio Library paths from becoming external output sources', () => {
    const libraryDir = path.resolve('tmp', 'output-source-library');
    const assetDir = resolveLibraryPathFromRoot(libraryDir, 'assets');
    const candidates = detectExternalOutputSourceCandidates({
      libraryDir,
      settings: settings({ preferredOutputPath: assetDir }),
      env: {},
      pathExists: () => true,
    });

    expect(candidates[0]).toMatchObject({
      path: assetDir,
      status: 'blocked',
      isInsideStudioLibrary: true,
    });
  });

  it('registers existing external output directories into a stable registry', () => {
    const storage = createMemoryStorage();
    const libraryDir = path.resolve('tmp', 'output-source-library');
    const comfyOutputDir = path.resolve('tmp', 'ComfyUI', 'output');
    const result = registerExternalOutputSource({
      storage,
      libraryDir,
      input: {
        label: 'Comfy final renders',
        path: comfyOutputDir,
        providerId: 'comfy',
      },
      now: '2026-05-25T00:00:00.000Z',
      pathExists: () => true,
    });

    expect(result).toMatchObject({
      ok: true,
      source: {
        label: 'Comfy final renders',
        path: comfyOutputDir,
        providerId: 'comfy',
        status: 'registered',
      },
    });
    expect(readExternalOutputSourceRegistry(storage).sources).toHaveLength(1);
    expect(storage.getSetting(EXTERNAL_OUTPUT_SOURCES_KEY)).toContain('Comfy final renders');
  });

  it('keeps colliding folder names separate and preserves an existing source identity', () => {
    const storage = createMemoryStorage();
    const libraryDir = path.resolve('tmp', 'output-source-library');
    const firstPath = path.resolve('tmp', 'output-a');
    const secondPath = path.resolve('tmp', 'output_a');
    const register = (sourcePath: string) =>
      registerExternalOutputSource({
        storage,
        libraryDir,
        input: { path: sourcePath },
        pathExists: () => true,
      });
    const first = register(firstPath);
    if (!first.ok) throw new Error(first.reason);
    const registry = readExternalOutputSourceRegistry(storage);
    registry.sources[0].id = 'existing-source-id';
    storage.setSetting(EXTERNAL_OUTPUT_SOURCES_KEY, JSON.stringify(registry), 'now');
    const second = register(secondPath);
    if (!second.ok) throw new Error(second.reason);
    expect(second.source.id).not.toBe('existing-source-id');
    expect(register(`${firstPath}${path.sep}`)).toMatchObject({
      ok: true,
      source: { id: 'existing-source-id', path: firstPath },
    });
    expect(readExternalOutputSourceRegistry(storage).sources).toHaveLength(2);
    const candidates = detectExternalOutputSourceCandidates({
      libraryDir,
      settings: settings({ preferredOutputPath: firstPath }),
      env: { STUDIO_EXTERNAL_OUTPUT_SOURCES: secondPath },
      pathExists: () => true,
    });
    expect(candidates.filter((item) => [firstPath, secondPath].includes(item.path))).toHaveLength(
      2,
    );
  });

  it('rejects registration for unmanaged missing paths and Studio Library paths', () => {
    const storage = createMemoryStorage();
    const libraryDir = path.resolve('tmp', 'library');

    expect(
      registerExternalOutputSource({
        storage,
        libraryDir,
        input: { path: 'relative/output' },
        pathExists: () => true,
      }),
    ).toEqual({ ok: false, reason: 'path_must_be_absolute' });

    expect(
      registerExternalOutputSource({
        storage,
        libraryDir,
        input: { path: path.resolve('tmp', 'missing', 'output') },
        pathExists: () => false,
      }),
    ).toEqual({ ok: false, reason: 'path_not_found' });

    expect(
      registerExternalOutputSource({
        storage,
        libraryDir,
        input: { path: path.join(libraryDir, 'assets') },
        pathExists: () => true,
      }),
    ).toEqual({ ok: false, reason: 'inside_studio_library' });
  });

  it('lists only the images of a registered source and forgets it without touching a file', async () => {
    const root = path.join(process.cwd(), 'tmp', `output-source-list-${Date.now()}`);
    const sourceDir = path.join(root, 'source');
    try {
      mkdirSync(sourceDir, { recursive: true });
      writeFileSync(path.join(sourceDir, 'one.png'), 'png');
      writeFileSync(path.join(sourceDir, 'notes.txt'), 'text');
      const storage = createMemoryStorage();
      const registration = registerExternalOutputSource({
        storage,
        libraryDir: path.join(root, 'library'),
        input: { path: sourceDir, providerId: 'comfy' },
        pathExists: () => true,
      });
      if (!registration.ok) throw new Error(registration.reason);

      const result = await listExternalOutputSourceFiles({
        storage,
        sourceId: registration.source.id,
      });

      expect(result).toMatchObject({
        ok: true,
        files: [
          {
            relativePath: 'one.png',
            fileName: 'one.png',
            mimeType: 'image/png',
          },
        ],
        hasMore: false,
      });

      writeFileSync(path.join(sourceDir, 'a-latest.png'), 'png');
      utimesSync(path.join(sourceDir, 'one.png'), 1, 1);
      expect(
        await listExternalOutputSourceFiles({
          storage,
          sourceId: registration.source.id,
          newestFirst: true,
          limit: 1,
        }),
      ).toMatchObject({ files: [{ fileName: 'a-latest.png' }], hasMore: true });

      // Removing the folder forgets it: its files stay, and adding it again gives the same source.
      const sourceId = registration.source.id;
      expect(removeExternalOutputSource({ storage, sourceId }).ok).toBe(true);
      expect(readExternalOutputSourceRegistry(storage).sources).toEqual([]);
      expect(readFileSync(path.join(sourceDir, 'one.png'), 'utf8')).toBe('png');
      expect(readFileSync(path.join(sourceDir, 'notes.txt'), 'utf8')).toBe('text');
      expect(removeExternalOutputSource({ storage, sourceId }).ok).toBe(false);
      expect(
        registerExternalOutputSource({
          storage,
          libraryDir: path.join(root, 'library'),
          input: { path: sourceDir },
        }),
      ).toMatchObject({ ok: true, source: { id: sourceId } });
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('reports registered sources that can no longer be read', async () => {
    const storage = createMemoryStorage();
    const registration = registerExternalOutputSource({
      storage,
      libraryDir: path.resolve('tmp', 'library'),
      input: { path: path.resolve('tmp', 'ComfyUI', 'output'), providerId: 'comfy' },
      pathExists: () => true,
    });
    if (!registration.ok) throw new Error(registration.reason);

    expect(
      await listExternalOutputSourceFiles({
        storage,
        sourceId: registration.source.id,
        readDir() {
          throw new Error('missing source');
        },
      }),
    ).toEqual({ ok: false, reason: 'source_unavailable' });
  });

  it('imports selected files by copying into the Studio Library and registering Catalog Entries', async () => {
    const root = mkdtempSync(path.join(tmpdir(), 'cozy-studio-output-import-'));
    const sourceDir = path.join(root, 'source');
    const libraryDir = path.join(root, 'library');
    const catalogImages: CatalogImage[] = [];
    try {
      mkdirSync(sourceDir, { recursive: true });
      writeFileSync(path.join(sourceDir, 'hero.webp'), webp);
      writeFileSync(path.join(sourceDir, 'cut.webp'), webp.subarray(0, 22));
      const storage = createMemoryStorage();
      const registration = registerExternalOutputSource({
        storage,
        libraryDir,
        input: { label: 'Comfy source', path: sourceDir, providerId: 'comfy' },
        pathExists: () => true,
      });
      if (!registration.ok) throw new Error(registration.reason);

      const result = await importExternalOutputSourceFiles({
        storage,
        sourceId: registration.source.id,
        libraryDir,
        input: {
          files: ['hero.webp', 'cut.webp', '../escape.png', 'ignored.txt'],
          workspaceId: 'workspace-1',
        },
        copyFile: copyFileSync,
        ensureThumbnailVariant: async (filePath) => `${filePath}.thumb.webp`,
        registerCatalogImage(input) {
          const image = {
            id: `catalog-${catalogImages.length + 1}`,
            libraryId: 'library-1',
            filePath: input.filePath,
            thumbnailPath: input.thumbnailPath ?? null,
            publicUrl: `/library/${path.basename(input.filePath)}`,
            thumbnailUrl: input.thumbnailPath
              ? `/library/${path.basename(input.thumbnailPath)}`
              : null,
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
          catalogImages.push(image);
          return image;
        },
      });

      expect(result).toMatchObject({
        ok: true,
        result: {
          sourceId: registration.source.id,
          imported: [
            {
              sourceFile: 'hero.webp',
              catalogId: 'catalog-1',
            },
          ],
          skipped: [
            { sourceFile: 'cut.webp', reason: expect.stringContaining('Could not read') },
            { sourceFile: '../escape.png', reason: 'path_outside_source' },
            { sourceFile: 'ignored.txt', reason: 'unsupported_file_type' },
          ],
        },
      });
      expect(catalogImages[0]).toMatchObject({
        workspaceId: 'workspace-1',
        mimeType: 'image/webp',
        thumbnailPath: expect.stringContaining('.thumb.webp'),
        tags: [],
        generationConfig: {
          importedFromExternalOutputSource: {
            sourceId: registration.source.id,
            relativePath: 'hero.webp',
          },
        },
      });
      expect(catalogImages[0].filePath).toContain(path.join('outputs', 'external'));

      // The source app reuses the file name; a re-import keeps the first Library file.
      writeFileSync(path.join(sourceDir, 'hero.webp'), pixels('new pixels'));
      const reimport = await importExternalOutputSourceFiles({
        storage,
        sourceId: registration.source.id,
        libraryDir,
        input: { files: ['hero.webp'] },
        ensureThumbnailVariant: async (filePath) => `${filePath}.thumb.webp`,
        registerCatalogImage(input) {
          const image = { ...catalogImages[0], id: 'catalog-2', filePath: input.filePath };
          catalogImages.push(image);
          return image;
        },
      });
      expect(reimport).toMatchObject({
        ok: true,
        result: { imported: [{ sourceFile: 'hero.webp', catalogId: 'catalog-2' }], skipped: [] },
      });
      expect(catalogImages[1].filePath).not.toBe(catalogImages[0].filePath);
      expect(readFileSync(catalogImages[0].filePath)).toEqual(webp);
      expect(readFileSync(catalogImages[1].filePath)).toEqual(pixels('new pixels'));
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('tracks source bytes across scans and applies duplicate policy to selected files', async () => {
    const root = mkdtempSync(path.join(tmpdir(), 'cozy-studio-output-import-identity-'));
    // Its own in-memory database: never the Studio default.
    const database = openTestDatabase();
    onTestFinished(() => rmSync(root, { recursive: true, force: true }));
    const sourceDir = path.join(root, 'source');
    const libraryDir = path.join(root, 'library');
    mkdirSync(path.join(sourceDir, 'again'), { recursive: true });
    writeFileSync(path.join(sourceDir, 'hero.webp'), pixels('same pixels'));
    writeFileSync(path.join(sourceDir, 'again', 'hero-copy.webp'), pixels('same pixels'));
    database
      .query(
        'INSERT INTO libraries (id, name, path, is_default, created_at, kind) VALUES (?, ?, ?, 1, ?, ?)',
      )
      .run('library-1', 'Library', libraryDir, '2026-12-01T00:00:00.000Z', 'library');
    const storage = createMemoryStorage();
    const registration = registerExternalOutputSource({
      storage,
      libraryDir,
      input: { label: 'Comfy source', path: sourceDir, providerId: 'comfy' },
      pathExists: () => true,
    });
    if (!registration.ok) throw new Error(registration.reason);
    const importFiles = (
      files: string[] | 'allNew',
      workspaceId: string,
      duplicatePolicy?: Partial<DuplicateImportPolicy>,
    ) =>
      importExternalOutputSourceFiles({
        storage,
        sourceId: registration.source.id,
        libraryDir,
        database,
        input: files === 'allNew' ? { importAllNew: true, workspaceId } : { files, workspaceId },
        duplicatePolicy: { ...DEFAULT_DUPLICATE_IMPORT_POLICY, ...duplicatePolicy },
        ensureThumbnailVariant: async (filePath) => `${filePath}.thumb.webp`,
        registerCatalogImage: (input) =>
          registerCatalogImage({ ...input, libraryId: 'library-1' }, database),
      });

    // The process stopped after copying, before the Catalog Entry was committed.
    let interruptedPath = '';
    await importExternalOutputSourceFiles({
      storage,
      sourceId: registration.source.id,
      libraryDir,
      database,
      input: { files: ['hero.webp'], workspaceId: 'default' },
      ensureThumbnailVariant: async (file) => file + '.thumb.webp',
      registerCatalogImage: ({ filePath }) => {
        interruptedPath = filePath;
        throw new Error('interrupted');
      },
    });
    const first = await importFiles(['hero.webp'], 'default');
    if (!first.ok) throw new Error(first.reason);
    expect(first.result.imported[0]!.filePath).toBe(interruptedPath);
    const keptId = first.result.imported[0]!.catalogId;
    expect(await importFiles(['hero.webp'], 'default')).toMatchObject({
      ok: true,
      result: { imported: [], skipped: [{ reason: 'already_imported' }] },
    });

    const again = await importFiles(['again/hero-copy.webp'], 'default');
    expect(again).toMatchObject({
      ok: true,
      result: {
        imported: [],
        skipped: [
          { sourceFile: 'again/hero-copy.webp', reason: 'already_in_library', duplicateOf: keptId },
        ],
        alreadyInLibraryCount: 1,
      },
    });
    expect(
      await listExternalOutputSourceFiles({
        storage,
        sourceId: registration.source.id,
        onlyNew: true,
        database,
      }),
    ).toMatchObject({ ok: true, files: [] });

    // An incremental scan leaves Trash alone. Selecting the same path restores the entry.
    softDeleteCatalogImage(keptId, database);
    expect(await importFiles('allNew', 'default')).toMatchObject({
      ok: true,
      result: { imported: [], skipped: [] },
    });
    expect(getCatalogImage(keptId, database)?.isDeleted).toBe(true);
    const restored = await importFiles(['hero.webp'], 'default');
    expect(restored).toMatchObject({
      ok: true,
      result: { imported: [{ catalogId: keptId, duplicateOf: keptId, duplicateIn: 'trash' }] },
    });
    expect(getCatalogImage(keptId, database)?.isDeleted).toBe(false);

    // Another workspace files its own entry and names the one it matches.
    expect(await importFiles('allNew', 'workspace-2')).toMatchObject({
      ok: true,
      result: { imported: [], skipped: [] },
    });
    const other = await importFiles(['hero.webp'], 'workspace-2');
    expect(other).toMatchObject({
      ok: true,
      result: {
        imported: [
          { duplicateOf: keptId, duplicateIn: 'other_workspace', duplicateWorkspaceId: 'default' },
        ],
      },
    });
    expect(
      database.query('SELECT COUNT(*) AS n FROM catalog_images WHERE is_deleted = 0').get(),
    ).toEqual({ n: 2 });

    // The Settings policy can leave out what another workspace holds, or copy a file anyway.
    expect(
      await importFiles(['hero.webp'], 'workspace-3', { otherWorkspace: 'skip' }),
    ).toMatchObject({
      ok: true,
      result: {
        imported: [],
        skipped: [
          { reason: 'already_in_library', duplicateOf: keptId, duplicateIn: 'other_workspace' },
        ],
      },
    });
    const copied = await importFiles(['hero.webp'], 'default', { sameWorkspace: 'import' });
    expect(copied).toMatchObject({
      ok: true,
      result: { imported: [{ duplicateOf: keptId, duplicateIn: 'workspace' }] },
    });
    if (copied.ok) expect(copied.result.imported[0]!.catalogId).not.toBe(keptId);
    expect(
      database.query('SELECT COUNT(*) AS n FROM catalog_images WHERE is_deleted = 0').get(),
    ).toEqual({ n: 3 });

    // A pre-v44 row has no source hash. A replacement of the same size is still new.
    database.run(
      "UPDATE external_import_index SET source_sha256 = NULL WHERE relative_path = 'hero.webp'",
    );
    writeFileSync(path.join(sourceDir, 'hero.webp'), pixels('more pixels'));
    const replacement = await importFiles('allNew', 'default');
    expect(replacement).toMatchObject({
      ok: true,
      result: { imported: [{ sourceFile: 'hero.webp' }], skipped: [] },
    });
    if (!replacement.ok) throw new Error(replacement.reason);
    const changed = replacement.result.imported[0]!;
    expect(readFileSync(changed.filePath)).toEqual(pixels('more pixels'));
    expect(readFileSync(first.result.imported[0]!.filePath)).toEqual(pixels('same pixels'));

    // Embedding metadata changes the Library hash, but the external file is still the same.
    writeFileSync(changed.filePath, 'more pixels with metadata');
    database
      .query('UPDATE catalog_images SET content_sha256 = ? WHERE id = ?')
      .run(hashFileContentSync(changed.filePath), changed.catalogId);
    expect(await importFiles('allNew', 'default', { sameWorkspace: 'import' })).toMatchObject({
      ok: true,
      result: { imported: [], skipped: [] },
    });

    // Putting the original bytes back at that path links the original entry.
    writeFileSync(path.join(sourceDir, 'hero.webp'), pixels('same pixels'));
    expect(await importFiles(['hero.webp'], 'default')).toMatchObject({
      ok: true,
      result: { imported: [], skipped: [{ reason: 'already_in_library', duplicateOf: keptId }] },
    });

    // A pre-hash Library can have more same-size candidates than one read batch.
    const last = 'candidate-33';
    writeFileSync(path.join(sourceDir, 'last.webp'), pixels(last));
    for (let n = 1; n <= 33; n++) {
      const id = `candidate-${String(n).padStart(2, '0')}`;
      const file = path.join(libraryDir, `${id}.webp`);
      writeFileSync(file, pixels(id));
      database
        .query(`INSERT INTO catalog_images
        (id, library_id, workspace_id, file_path, public_url, file_size_bytes, mime_type, created_at)
        VALUES (?, 'library-1', 'default', ?, '', ?, 'image/webp', ?)`)
        .run(id, file, pixels(id).length, id);
    }
    expect(await importFiles(['last.webp'], 'default')).toMatchObject({
      ok: true,
      result: { imported: [], skipped: [{ reason: 'already_in_library', duplicateOf: last }] },
    });
    expect(
      database
        .query(
          "SELECT COUNT(*) AS pending FROM catalog_images WHERE id LIKE 'candidate-%' AND content_sha256 IS NULL",
        )
        .get(),
    ).toEqual({ pending: 0 });

    // A row from before file sizes were stored is found by reading the size from disk.
    const legacy = 'legacy-no-size';
    const legacyFile = path.join(libraryDir, 'legacy.webp');
    writeFileSync(legacyFile, legacy);
    database
      .query(`INSERT INTO catalog_images
      (id, library_id, workspace_id, file_path, public_url, file_size_bytes, mime_type, created_at)
      VALUES (?, 'library-1', 'default', ?, '', NULL, 'image/webp', ?)`)
      .run(legacy, legacyFile, legacy);
    writeFileSync(path.join(sourceDir, 'legacy.webp'), legacy);
    expect(await importFiles(['legacy.webp'], 'default')).toMatchObject({
      ok: true,
      result: { imported: [], skipped: [{ reason: 'already_in_library', duplicateOf: legacy }] },
    });

    // A row without a size whose file is gone is marked unreadable once, not stat again.
    database
      .query(`INSERT INTO catalog_images
      (id, library_id, workspace_id, file_path, public_url, file_size_bytes, mime_type, created_at)
      VALUES ('legacy-gone', 'library-1', 'default', ?, '', NULL, 'image/webp', 'legacy-gone')`)
      .run(path.join(libraryDir, 'gone.webp'));
    writeFileSync(path.join(sourceDir, 'fresh.webp'), pixels('fresh bytes'));
    expect(await importFiles(['fresh.webp'], 'default')).toMatchObject({ ok: true });
    expect(
      database.query("SELECT content_sha256 FROM catalog_images WHERE id = 'legacy-gone'").get(),
    ).toEqual({ content_sha256: '' });

    // The ComfyUI output and Studio's metadata-bearing copy have different bytes. The import
    // keeps both without a warning, and the first review needs no further image decodes.
    const gradient = Buffer.from(Array.from({ length: 256 }, (_, index) => index));
    const provider = await authoringSharp(gradient, { raw: { width: 16, height: 16, channels: 1 } })
      .png()
      .toBuffer();
    const embedded = await authoringSharp(provider).withMetadata({ density: 144 }).png().toBuffer();
    writeFileSync(path.join(sourceDir, 'studio.png'), embedded);
    writeFileSync(path.join(sourceDir, 'provider.png'), provider);
    // A Studio recipe and no ComfyUI metadata.
    await embedMetadata(path.join(sourceDir, 'studio.png'), {
      prompt: 'a brass owl',
      negativePrompt: 'blur',
      model: 'example-model',
      seed: 7,
    });
    const variants = await importFiles(['studio.png', 'provider.png'], 'comfy-output');
    if (!variants.ok) throw new Error(variants.reason);
    expect(variants.result.imported.map((entry) => entry.duplicateOf)).toEqual([
      undefined,
      undefined,
    ]);
    const withRecipe = getCatalogImage(variants.result.imported[0]!.catalogId, database);
    expect(withRecipe).toMatchObject({
      prompt: 'a brass owl',
      negativePrompt: 'blur',
      width: 16,
      height: 16,
    });
    const review = await findCatalogDuplicates(database, { workspaceId: 'comfy-output' });
    expect(review).toMatchObject({ hashedNow: 0, pending: 0, exactGroups: [], skipped: 0 });
    expect(review.groups[0]?.images.map((image) => image.id).sort()).toEqual(
      variants.result.imported.map((entry) => entry.catalogId).sort(),
    );

    // A browser saved WebP bytes with a JPEG name. Only the Library copy changes its name.
    const original = path.join(sourceDir, 'download.jpg');
    const encoded = path.join(root, 'encoded.webp');
    writeFileSync(encoded, webp);
    await embedMetadata(encoded, { prompt: 'a copper kite' });
    const bytes = readFileSync(encoded);
    writeFileSync(original, bytes);
    writeFileSync(
      path.join(sourceDir, 'animation.png'),
      await authoringSharp(provider).gif().toBuffer(),
    );
    const renamed = await importFiles(['download.jpg', 'animation.png'], 'default');
    if (!renamed.ok) throw new Error(renamed.reason);
    expect(renamed.result.skipped).toEqual([
      { sourceFile: 'animation.png', reason: 'unsupported_file_type' },
    ]);
    const copy = renamed.result.imported[0]!;
    expect(copy.sourceFile).toBe('download.jpg');
    expect(path.extname(copy.filePath)).toBe('.webp');
    expect(getCatalogImage(copy.catalogId, database)).toMatchObject({
      mimeType: 'image/webp',
      prompt: 'a copper kite',
    });
    expect(readFileSync(original)).toEqual(bytes);
    expect(readFileSync(copy.filePath)).toEqual(bytes);
    expect(await importFiles(['download.jpg'], 'default')).toMatchObject({
      result: {
        imported: [],
        skipped: [{ sourceFile: 'download.jpg', reason: 'already_imported' }],
      },
    });

    const destination = path.dirname(variants.result.imported[0]!.filePath);
    const initial = readdirSync(destination);
    writeFileSync(path.join(sourceDir, 'concurrent.png'), provider);
    const pair = await Promise.all([
      importFiles(['provider.png'], 'concurrent'),
      importFiles(['concurrent.png'], 'concurrent'),
    ]);
    const entries = pair.flatMap((result) => (result.ok ? result.result.imported : []));
    expect(entries).toHaveLength(1);
    expect(pair.flatMap((result) => (result.ok ? result.result.skipped : []))).toEqual([
      expect.objectContaining({ reason: 'already_in_library', duplicateOf: entries[0]!.catalogId }),
    ]);
    expect(readdirSync(destination).sort()).toEqual(
      [...initial, path.basename(entries[0]!.filePath)].sort(),
    );
  });

  it('keeps same-name nested imports from overwriting each other', async () => {
    const root = mkdtempSync(path.join(tmpdir(), 'cozy-studio-output-import-collision-'));
    onTestFinished(() => rmSync(root, { recursive: true, force: true }));
    const sourceDir = path.join(root, 'source');
    const libraryDir = path.join(root, 'library');
    const catalogImages: CatalogImage[] = [];
    for (const folder of ['a', 'b']) {
      mkdirSync(path.join(sourceDir, folder), { recursive: true });
      writeFileSync(path.join(sourceDir, folder, 'hero.webp'), webp);
    }
    const copiedDestinations: string[] = [];
    const storage = createMemoryStorage();
    const registration = registerExternalOutputSource({
      storage,
      libraryDir,
      input: { label: 'Nested source', path: sourceDir, providerId: 'comfy' },
      pathExists: () => true,
    });
    if (!registration.ok) throw new Error(registration.reason);

    const result = await importExternalOutputSourceFiles({
      storage,
      sourceId: registration.source.id,
      libraryDir,
      input: {
        files: ['a/hero.webp', 'b/hero.webp'],
      },
      copyFile: ((_source, destination) => {
        copiedDestinations.push(String(destination));
      }) as typeof copyFileSync,
      ensureThumbnailVariant: async (filePath) => `${filePath}.thumb.webp`,
      registerCatalogImage(input) {
        const image = {
          id: `catalog-${catalogImages.length + 1}`,
          libraryId: 'library-1',
          filePath: input.filePath,
          thumbnailPath: input.thumbnailPath ?? null,
          publicUrl: `/library/${path.basename(input.filePath)}`,
          thumbnailUrl: input.thumbnailPath
            ? `/library/${path.basename(input.thumbnailPath)}`
            : null,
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
        catalogImages.push(image);
        return image;
      },
    });

    expect(result).toMatchObject({
      ok: true,
      result: {
        imported: [
          { sourceFile: 'a/hero.webp', catalogId: 'catalog-1' },
          { sourceFile: 'b/hero.webp', catalogId: 'catalog-2' },
        ],
        skipped: [],
      },
    });
    expect(catalogImages).toHaveLength(2);
    expect(catalogImages[0].filePath).not.toBe(catalogImages[1].filePath);
    expect(copiedDestinations).toEqual(catalogImages.map((image) => image.filePath));
    expect(path.basename(catalogImages[0].filePath)).toMatch(/^.+-hero-[a-f0-9]{8}\.webp$/);
    expect(path.basename(catalogImages[1].filePath)).toMatch(/^.+-hero-[a-f0-9]{8}\.webp$/);
  });
});
