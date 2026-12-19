import { z } from 'zod';

// API 1.11.0. Validate the whole message before loading any pixels. File names are relative to the
// calling extension's data directory. A catalog id always names a live image in the given workspace.
const id = z.string().min(1).max(256);
const file = z.strictObject({ file: z.string().min(1).max(512) });
const catalog = z.strictObject({ imageId: id, workspaceId: id });
const source = z.union([file, catalog]);
const edge = z.int().min(1).max(8192);
const size = { width: edge, height: edge };
const offset = z.int().min(-8192).max(8192);
const region = z.strictObject({ left: offset.nonnegative(), top: offset.nonnegative(), ...size });
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const frame = z.strictObject({ source, delayCentiseconds: z.int().min(1).max(65535) });
const layer = z.strictObject({ source, left: offset, top: offset });
const raw = z.strictObject({ ...size, rgba: z.instanceof(Uint8Array) });

export const extensionImageRequest = z.union([
  z.strictObject({
    op: z.literal('analysisCopy'),
    source: z.union([source, z.strictObject({ bytes: z.instanceof(Uint8Array) })]),
    maxEdge: z.int().min(64).max(2048),
  }),
  z.strictObject({ op: z.literal('copy'), source: catalog }),
  z.strictObject({ op: z.literal('crop'), source, region }),
  z.strictObject({
    op: z.literal('resize'),
    source,
    ...size,
    kernel: z.enum(['nearest', 'lanczos']),
  }),
  z.strictObject({ op: z.literal('trim'), source }),
  // Layers are applied back to front and clipped to the canvas. A grid centers each image in its cell.
  z.strictObject({ op: z.literal('composite'), ...size, layers: z.array(layer).min(1).max(64) }),
  z.strictObject({
    op: z.literal('composite'),
    columns: z.int().min(1).max(64),
    cellWidth: edge,
    cellHeight: edge,
    sources: z.array(source).min(1).max(256),
  }),
  z.strictObject({ op: z.literal('chromaKey'), source, color, tolerance: z.int().min(0).max(255) }),
  z.strictObject({ op: z.literal('quantize'), source, colors: z.int().min(2).max(256) }),
  z.strictObject({ op: z.literal('readRgba'), source, region: region.optional() }),
  z.strictObject({
    op: z.literal('encode'),
    source: z.union([source, raw]),
    format: z.enum(['png', 'webp']),
  }),
  z.strictObject({
    op: z.literal('encode'),
    format: z.literal('gif'),
    frames: z.array(frame).min(1).max(120),
    loop: z.boolean(),
    transparent: z.boolean().optional(),
    matteColor: color.optional(),
  }),
]);

export type ExtensionImageSource = z.infer<typeof source>;
export type ExtensionImageRequest = z.infer<typeof extensionImageRequest>;
export type ExtensionImagePixels = z.infer<typeof raw>;

export interface ExtensionImageFile {
  /** A new file in the extension's data folder, never an absolute path. */
  file: string;
  width: number;
  height: number;
  mimeType: 'image/png' | 'image/webp' | 'image/gif';
  bytes: number;
}

export interface ExtensionImageCopy extends Omit<ExtensionImageFile, 'mimeType'> {
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp';
  sha256: string;
}

export type ExtensionImageResult<T extends ExtensionImageRequest> = T extends { op: 'copy' }
  ? ExtensionImageCopy
  : T extends { op: 'analysisCopy' }
    ? { width: number; height: number; bytes: Uint8Array; mimeType: 'image/webp' }
    : T extends { op: 'readRgba' }
      ? ExtensionImagePixels
      : T extends { op: 'trim' }
        ? ExtensionImageFile & { bounds: z.infer<typeof region> }
        : T extends { op: 'quantize' }
          ? ExtensionImageFile & { palette: string[] }
          : ExtensionImageFile;

export interface ExtensionImagesApi {
  /** Requires images.process and storage, plus catalog.read for any catalog source.
   * Inputs are static PNG, JPEG or WebP. Transforms emit PNG. RGBA is interleaved, 8 bits/channel.
   * API 1.30 analysisCopy fits a static source or encoded bytes inside maxEdge (64–2048)
   * without enlargement. Returns WebP bytes in memory, never a file or capturable output.
   * API 1.15 copy preserves catalog bytes and metadata. The copy cannot be captured as output.
   * The host accepts at most 16 Mi pixels per image, 4 Mi pixels per RGBA transfer and
   * 32 MiB per file. GIFs share 8 Mi pixels across up to 120 frames (4 Mi before API 1.14).
   */
  process<T extends ExtensionImageRequest>(input: T): Promise<ExtensionImageResult<T>>;
}
