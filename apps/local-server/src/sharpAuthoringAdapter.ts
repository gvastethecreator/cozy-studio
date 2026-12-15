/**
 * Sharp for authoring, conversion and reference import. Catalog Entry thumbnails and generation reference WebP use
 * `imagePipeline.ts` / Bun.Image. Do not import this module from that hot path.
 */
import { readFile } from 'node:fs/promises';
import sharp, { type Metadata, type OutputInfo, type OverlayOptions } from 'sharp';

export { sharp as authoringSharp };
export type { Metadata, OutputInfo, OverlayOptions };

/** Pixel size as shown, so EXIF rotation counts; null when this is not a readable image. */
export async function readImageSize(source: string | Buffer) {
  try {
    // Read the file first: libvips may keep a handle on a path, which blocks a later rewrite.
    const bytes = typeof source === 'string' ? await readFile(source) : source;
    const { width, height, orientation = 1 } = await sharp(bytes).metadata();
    if (!width || !height) return null;
    return orientation >= 5 ? { width: height, height: width } : { width, height };
  } catch {
    return null;
  }
}

export async function writePngFromSvg(svg: string, destinationPath: string) {
  await sharp(Buffer.from(svg)).png().toFile(destinationPath);
}
