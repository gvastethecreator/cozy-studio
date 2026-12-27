import { mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Database } from 'bun:sqlite';
import sharp from 'sharp';
import { describe, expect, it } from 'bun:test';
import { migrateDatabase } from './db/migrations';
import { ensureThumbnailVariant } from './libraryAssetVariants';
import { processReferences } from './referenceManager';

const ONE_BY_ONE_PNG = Uint8Array.from(
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64',
  ),
);

function readImageMetadata(bytes: Uint8Array) {
  return new Bun.Image(bytes).metadata();
}

function isWebpPayload(bytes: Uint8Array) {
  const ascii = (start: number, end: number) =>
    Buffer.from(bytes.subarray(start, end)).toString('ascii');
  return bytes.length >= 12 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP';
}

describe('Bun.Image hot path', () => {
  it('creates WebP thumbnails for raster images and dry runs', async () => {
    const libraryDir = mkdtempSync(path.join(os.tmpdir(), 'studio-bun-thumbs-'));
    try {
      const sourceFilePath = path.join(libraryDir, 'outputs', 'sample.png');
      mkdirSync(path.dirname(sourceFilePath), { recursive: true });
      const largePng = await new Bun.Image(ONE_BY_ONE_PNG)
        .resize(640, 480, { fit: 'fill' })
        .png()
        .bytes();
      writeFileSync(sourceFilePath, largePng);

      const thumbnailPath = await ensureThumbnailVariant(sourceFilePath, {
        libraryDir,
        maxEdge: 256,
      });
      const encoded = readFileSync(thumbnailPath);
      const metadata = await readImageMetadata(encoded);

      expect(thumbnailPath).toContain(`${path.sep}.studio${path.sep}thumbnails${path.sep}`);
      expect(isWebpPayload(encoded)).toBe(true);
      expect(metadata.format).toBe('webp');
      expect(metadata.width ?? 0).toBeLessThanOrEqual(256);
      expect(metadata.height ?? 0).toBeLessThanOrEqual(256);

      const svg = path.join(libraryDir, 'outputs', 'example.svg');
      writeFileSync(svg, '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480"/>');
      const preview = await ensureThumbnailVariant(svg, { libraryDir, maxEdge: 256 });
      expect(await readImageMetadata(readFileSync(preview))).toMatchObject({
        format: 'webp',
        width: 256,
        height: 192,
      });
    } finally {
      rmSync(libraryDir, { recursive: true, force: true });
    }
  });

  it('persists a reference webp once per content and a lossless mask with Bun.Image', async () => {
    const libraryDir = mkdtempSync(path.join(os.tmpdir(), 'studio-bun-refs-'));
    const database = new Database(':memory:');
    try {
      migrateDatabase(database);
      const send = (name: string, role?: 'mask') =>
        processReferences(
          'Reference handoff.',
          [
            {
              name,
              dataUrl: `data:image/png;base64,${Buffer.from(ONE_BY_ONE_PNG).toString('base64')}`,
              strength: 0.7,
              role,
            },
          ],
          libraryDir,
          { database },
        );
      const result = await send('Hero Source.PNG');
      const repeated = await send('Hero Source copy.PNG');

      const reference = result.persistedRefs[0];
      expect(reference?.mimeType).toBe('image/webp');
      expect(reference?.name).toBe('Hero Source.PNG');
      expect(reference?.path.replaceAll('\\', '/')).toMatch(
        /\.studio\/inputs\/[0-9a-f]{64}\.webp$/,
      );
      expect(repeated.persistedRefs[0]?.path).toBe(reference?.path);
      expect(repeated.persistedRefs[0]?.name).toBe('Hero Source copy.PNG');
      expect(readdirSync(path.dirname(reference!.path))).toEqual([path.basename(reference!.path)]);
      const encoded = readFileSync(reference!.path);
      const metadata = await readImageMetadata(encoded);
      expect(isWebpPayload(encoded)).toBe(true);
      expect(metadata.format).toBe('webp');
      expect(metadata.width).toBe(1);
      expect(metadata.height).toBe(1);

      // The same bytes as a mask: a second, lossless PNG in the store with the same pixels.
      const mask = (await send('mask.png', 'mask')).persistedRefs[0]!;
      expect(mask.mimeType).toBe('image/png');
      expect(mask.path).not.toBe(reference?.path);
      const decode = (bytes: Uint8Array) => sharp(bytes).ensureAlpha().raw().toBuffer();
      expect((await readImageMetadata(readFileSync(mask.path))).format).toBe('png');
      expect(await decode(readFileSync(mask.path))).toEqual(await decode(ONE_BY_ONE_PNG));
      expect(readdirSync(path.dirname(mask.path)).toSorted()).toEqual(
        [path.basename(reference!.path), path.basename(mask.path)].toSorted(),
      );
    } finally {
      database.close();
      rmSync(libraryDir, { recursive: true, force: true });
    }
  });
});
