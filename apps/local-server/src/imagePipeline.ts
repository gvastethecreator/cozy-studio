/**
 * Runtime Catalog Entry thumbnails and reference WebP. Authoring cover-fit,
 * flatten, raw pixels, and SVG raster stay on `sharpAuthoringAdapter.ts`.
 */
export interface ResizeWebpOptions {
  maxEdge: number;
  quality: number;
}

export interface EncodedWebp {
  bytes: Uint8Array;
  width: number | null;
  height: number | null;
}

/** First Bun release with `Bun.Image`; local-server refuses to start below it. */
export const MIN_BUN_VERSION = '1.3.14';

function getBunImage() {
  const Image = globalThis.Bun?.Image;
  if (typeof Image !== 'function') {
    throw new Error(
      `Bun.Image is required for Catalog Entry thumbnails and reference WebP conversion. Run local-server with Bun ${MIN_BUN_VERSION} or later.`,
    );
  }
  return Image;
}

// Bun.Image reads still WebP. Animated WebP stores its frames inside a VP8X
// container, so decode just the first frame for Studio's still-image inputs.
async function stillSource(source: string | Uint8Array) {
  if (typeof source === 'string' && !/\.webp$/i.test(source)) return source;
  const header =
    typeof source === 'string'
      ? await Bun.file(source).slice(0, 21).bytes()
      : source.subarray(0, 21);
  if (!((header[20] ?? 0) & 2) || Buffer.from(header).toString('latin1', 8, 16) !== 'WEBPVP8X')
    return source;
  const { authoringSharp } = await import('./sharpAuthoringAdapter');
  const bytes = typeof source === 'string' ? await Bun.file(source).bytes() : source;
  return authoringSharp(bytes).autoOrient().png().toBuffer();
}

export async function encodeResizedWebpFromPath(
  sourcePath: string,
  destinationPath: string,
  options: ResizeWebpOptions,
) {
  // Dry runs produce SVG. Bun.Image only decodes raster formats.
  if (/\.svg$/i.test(sourcePath)) {
    const { authoringSharp } = await import('./sharpAuthoringAdapter');
    const bytes = await Bun.file(sourcePath).bytes();
    await authoringSharp(bytes)
      .resize(options.maxEdge, options.maxEdge, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: options.quality })
      .toFile(destinationPath);
    return;
  }
  const Image = getBunImage();
  await new Image(await stillSource(sourcePath))
    .resize(options.maxEdge, options.maxEdge, {
      fit: 'inside',
      withoutEnlargement: true,
    })
    .webp({ quality: options.quality })
    .write(destinationPath);
}

/** Lossless PNG of the image, upright; for masks and control guides. */
export async function encodePngFromBytes(bytes: Uint8Array): Promise<EncodedWebp> {
  const Image = getBunImage();
  const image = new Image(await stillSource(bytes)).png();
  const encoded = await image.bytes();
  return { bytes: encoded, width: image.width ?? null, height: image.height ?? null };
}

export async function encodeResizedWebpFromBytes(
  bytes: Uint8Array,
  options: ResizeWebpOptions,
): Promise<EncodedWebp> {
  const Image = getBunImage();
  const image = new Image(await stillSource(bytes))
    .resize(options.maxEdge, options.maxEdge, {
      fit: 'inside',
      withoutEnlargement: true,
    })
    .webp({ quality: options.quality });
  const encoded = await image.bytes();
  return {
    bytes: encoded,
    width: image.width ?? null,
    height: image.height ?? null,
  };
}
