import type { Database } from 'bun:sqlite';
import { readFile } from 'node:fs/promises';
import { authoringSharp } from './sharpAuthoringAdapter';

type Decoder = ReturnType<typeof authoringSharp>;

/** The same 256-bit fingerprint at save time and when reviewing older Catalog Entries. */
export async function computeImageDHash(source: string | Buffer | Decoder): Promise<string> {
  // Giving libvips a path can keep its file handle cached and block moves to Trash on Windows.
  const input = typeof source === 'string' ? await readFile(source) : source;
  const decoder = Buffer.isBuffer(input) ? authoringSharp(input) : input;
  const pixels = await decoder
    .autoOrient()
    .flatten({ background: '#ffffff' })
    .greyscale()
    .resize(17, 16, { fit: 'fill' })
    .raw()
    .toBuffer();
  let hash = '';
  for (let y = 0; y < 16; y += 1) {
    for (let x = 0; x < 16; x += 4) {
      let nibble = 0;
      for (let bit = 0; bit < 4; bit += 1) {
        const offset = y * 17 + x + bit;
        nibble = (nibble << 1) | Number(pixels[offset]! < pixels[offset + 1]!);
      }
      hash += nibble.toString(16);
    }
  }
  return hash;
}

/** Reuse a known digest of the same bytes. A failed decode leaves the review free to retry. */
export async function prepareImageDHash(
  source: string | Buffer,
  db?: Database,
  sha256?: string | null,
) {
  if (db && sha256) {
    const known = db
      .query(
        'SELECT dhash FROM catalog_images WHERE content_sha256 = ? AND length(dhash) = 64 LIMIT 1',
      )
      .get(sha256) as { dhash: string } | null;
    if (known) return known.dhash;
  }
  return computeImageDHash(source).catch(() => null);
}
