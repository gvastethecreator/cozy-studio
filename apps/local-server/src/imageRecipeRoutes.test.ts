import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  COZY_RECIPE_INSPECT_MAX_BYTES,
  type ImageRecipeInspection,
} from '../../../packages/shared/src/cozyRecipe';
import type { CatalogImage } from '../../../packages/shared/src/types';
import { createImageRecipeRoutes } from './imageRecipeRoutes';
import { embedMetadata, extractImageMetadata } from './metadataEmbedder';

function makeCatalogImage(
  overrides: Partial<CatalogImage> & { id: string; filePath: string },
): CatalogImage {
  return {
    id: overrides.id,
    libraryId: overrides.libraryId ?? 'library-1',
    filePath: overrides.filePath,
    thumbnailPath: null,
    publicUrl: `/library/${path.basename(overrides.filePath)}`,
    thumbnailUrl: null,
    prompt: 'fixture',
    negativePrompt: null,
    aspectRatio: '1:1',
    imageSize: '1K',
    width: 12,
    height: 12,
    mimeType: 'image/png',
    fileSizeBytes: overrides.fileSizeBytes ?? null,
    jobId: null,
    workspaceId: overrides.workspaceId ?? 'ws-a',
    batchId: null,
    recipeId: null,
    isFavorite: false,
    isDeleted: overrides.isDeleted ?? false,
    deletedAt: null,
    deletedFromPath: null,
    origin: 'generated',
    tags: [],
    generationConfig: null,
    createdAt: '2026-12-09T00:00:00.000Z',
  };
}

describe('imageRecipeRoutes', () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(path.join(os.tmpdir(), 'studio-image-recipe-routes-'));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('inspects dropped bytes and catalog entries, preferring the active workspace on reference hash ties', async () => {
    const refPathA = path.join(dir, 'ref-a.png');
    const refPathB = path.join(dir, 'ref-b.png');
    const outputPath = path.join(dir, 'output.png');

    await sharp({ create: { width: 8, height: 8, channels: 3, background: '#224466' } })
      .png()
      .toFile(refPathA);
    const refBytes = readFileSync(refPathA);
    // Same content in two workspaces to verify workspace tie-breaking.
    await sharp({ create: { width: 8, height: 8, channels: 3, background: '#224466' } })
      .png()
      .toFile(refPathB);
    const refHash = createHash('sha256').update(refBytes).digest('hex');

    await sharp({ create: { width: 12, height: 12, channels: 3, background: '#886644' } })
      .png()
      .toFile(outputPath);
    await embedMetadata(outputPath, {
      prompt: 'A quiet lighthouse at dusk',
      negativePrompt: 'blurry',
      model: 'fixture-model',
      recipeId: 'example.fixture-workflow/sketch',
      workflow: null,
      aspectRatio: '16:9',
      imageSize: '2K',
      styles: [
        {
          presetId: 'fixture-preset',
          packId: 'example.pack-a',
          packVersion: '1.0.0',
          presetName: 'Fixture Style',
          strength: 0.8,
          enabled: true,
          avoidRulesMode: 'merge',
          fieldControls: null,
        },
      ],
      references: [
        { role: 'input', sha256: refHash, bytes: refBytes.length },
        { role: 'reference', sha256: '0'.repeat(64), bytes: 123 },
      ],
    });

    const refImageA = makeCatalogImage({
      id: 'ref-a',
      filePath: refPathA,
      fileSizeBytes: refBytes.length,
      workspaceId: 'ws-a',
    });
    const refImageB = makeCatalogImage({
      id: 'ref-b',
      filePath: refPathB,
      fileSizeBytes: refBytes.length,
      workspaceId: 'ws-b',
    });
    const outputImage = makeCatalogImage({
      id: 'out-1',
      filePath: outputPath,
      workspaceId: 'ws-b',
    });

    const catalog = new Map<string, CatalogImage>([
      [refImageA.id, refImageA],
      [refImageB.id, refImageB],
      [outputImage.id, outputImage],
    ]);

    const routes = createImageRecipeRoutes({
      getCatalogImage: (id) => catalog.get(id) ?? null,
      listCatalogImagesBySize: (bytes) =>
        bytes === refBytes.length
          ? [{ ...refImageB, id: 'missing', sourceExists: false }, refImageA, refImageB]
          : [],
    });

    const droppedBytes = readFileSync(outputPath);
    const inspectRes = await routes.request('/recipe/inspect?workspace_id=ws-b', {
      method: 'POST',
      headers: { 'Content-Type': 'image/png' },
      body: droppedBytes,
    });
    expect(inspectRes.status).toBe(200);
    const inspected = (await inspectRes.json()) as ImageRecipeInspection;
    expect(inspected.recipe).toMatchObject({
      source: 'cozy',
      prompt: 'A quiet lighthouse at dusk',
      negativePrompt: 'blurry',
      recipeId: 'example.fixture-workflow/sketch',
      workflow: null,
      aspectRatio: '16:9',
      imageSize: '2K',
    });
    expect(inspected.recipe?.styles[0]).toMatchObject({
      packId: 'example.pack-a',
      presetId: 'fixture-preset',
    });
    expect(inspected.references).toHaveLength(2);
    expect(inspected.references[0]?.catalogImage?.id).toBe('ref-b');
    expect(inspected.references[1]?.catalogImage).toBeNull();

    const catalogRes = await routes.request('/out-1/recipe');
    expect(catalogRes.status).toBe(200);
    const fromCatalog = (await catalogRes.json()) as ImageRecipeInspection;
    expect(fromCatalog.recipe).toEqual(inspected.recipe);
    expect(fromCatalog.references[0]?.catalogImage?.id).toBe('ref-b');

    // A reviewed edit binds to its source even when an identical picture is available.
    catalog.set('out-1', {
      ...outputImage,
      jobId: 'job',
      recipeId: inspected.recipe!.recipeId,
      generationConfig: { attachments: [{ role: 'input', sourceCatalogId: refImageB.id }] },
    });
    catalog.set(refImageB.id, { ...refImageB, isDeleted: true });
    const blocked = (await (await routes.request('/out-1/recipe')).json()) as ImageRecipeInspection;
    expect(blocked.references[0]?.catalogImage).toBeNull();
    catalog.set(refImageB.id, refImageB);
    const restored = (await (
      await routes.request('/out-1/recipe')
    ).json()) as ImageRecipeInspection;
    expect(restored.references[0]?.catalogImage?.id).toBe(refImageB.id);

    // Older Library rows without a workspace belong to Default.
    catalog.set(refImageB.id, { ...refImageB, workspaceId: null });
    const inspectIn = async (id: string) =>
      (await (
        await routes.request('/out-1/recipe?workspace_id=' + id)
      ).json()) as ImageRecipeInspection;
    expect((await inspectIn('default')).references[0]?.catalogImage?.id).toBe(refImageB.id);
    expect((await inspectIn('ws-b')).references[0]?.catalogImage).toBeNull();

    catalog.set('out-1', { ...outputImage, isDeleted: true });
    const trashed = await routes.request('/out-1/recipe');
    expect(trashed.status).toBe(404);
    expect(await trashed.json()).toMatchObject({
      error: expect.stringContaining('Restore'),
      errorText: { code: 'library.imageTrashed' },
    });
    catalog.set('out-1', { ...outputImage, isDeleted: true, sourceExists: false });
    expect(await (await routes.request('/out-1/recipe')).json()).toMatchObject({
      errorText: { code: 'library.trashFileMissing' },
    });
    catalog.set('out-1', { ...outputImage, filePath: path.join(dir, 'absent.png') });
    const missing = await routes.request('/out-1/recipe');
    expect(missing.status).toBe(404);
    expect(await missing.json()).toMatchObject({
      error: expect.stringContaining('original folder'),
      errorText: { code: 'library.imageFileMissing' },
    });

    const badType = await routes.request('/recipe/inspect', {
      method: 'POST',
      body: Buffer.from('not an image'),
    });
    expect(badType.status).toBe(400);

    const tooLarge = await routes.request('/recipe/inspect', {
      method: 'POST',
      headers: { 'Content-Length': String(COZY_RECIPE_INSPECT_MAX_BYTES + 1) },
      body: Buffer.from('x'),
    });
    expect(tooLarge.status).toBe(413);
  });

  it('strips generation metadata on original download when stripMetadata=true without changing pixels', async () => {
    const filePath = path.join(dir, 'privacy.png');
    await sharp({ create: { width: 10, height: 10, channels: 3, background: '#557799' } })
      .png()
      .toFile(filePath);
    const expectedPixels = await sharp(readFileSync(filePath)).raw().toBuffer();
    await embedMetadata(filePath, {
      prompt: 'Private prompt that should be stripped',
      model: 'fixture-model',
    });

    const image = makeCatalogImage({ id: 'priv-1', filePath });
    const routes = createImageRecipeRoutes({
      getCatalogImage: (id) => (id === image.id ? image : null),
      listCatalogImagesBySize: () => [],
    });

    const originalRes = await routes.request('/priv-1/original');
    expect(originalRes.status).toBe(200);
    const originalBuf = Buffer.from(await originalRes.arrayBuffer());
    expect(extractImageMetadata(originalBuf, '.png')?.prompt).toBe(
      'Private prompt that should be stripped',
    );

    const strippedRes = await routes.request('/priv-1/original?stripMetadata=true');
    expect(strippedRes.status).toBe(200);
    expect(strippedRes.headers.get('Content-Disposition')).toContain('privacy.png');
    const strippedBuf = Buffer.from(await strippedRes.arrayBuffer());
    expect(extractImageMetadata(strippedBuf, '.png')).toBeNull();
    expect(await sharp(strippedBuf).raw().toBuffer()).toEqual(expectedPixels);
  });
});
