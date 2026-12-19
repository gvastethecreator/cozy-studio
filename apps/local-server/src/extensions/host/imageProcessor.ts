import path from 'node:path';
import {
  extensionImageRequest,
  type ExtensionImageFile,
  type ExtensionImagePixels,
  type ExtensionImageRequest,
  type ExtensionImageSource,
} from '../../../../../packages/shared/src/extensionApi/images';
import { encodeGif, quantizeVisibleRgba, type GifRgbaFrame } from '../../animationGifEncoder';
import { sha256Hex } from '../../contentIdentity';
import { sniffImageExtension } from '../../metadataEmbedder';
import { authoringSharp, type OverlayOptions } from '../../sharpAuthoringAdapter';
import type { ExtensionCatalogBackend } from './catalogBackend';
import { MAX_IMAGE_BYTES, readImageFile, saveImageFile } from './imageFiles';
import { ExtensionHostError } from './supervisor';

const MAX_PIXELS = 16 * 1024 * 1024;
const MAX_TRANSFER = 4 * 1024 * 1024;
const MAX_LAYER_PIXELS = 2 * MAX_PIXELS;
// Bound all decoded frames together. The encoder also holds indices and compressed data.
const MAX_GIF_PIXELS = 8 * 1024 * 1024;

type Access = {
  dataDir: string;
  permissions: readonly string[];
  isEnabled: () => boolean;
  outputScope?: (file: string, sha256: string) => string | null | undefined;
  onOutput?: (image: ExtensionImageFile, sha256: string, workspaceId: string | null) => void;
};
type Catalog = Pick<ExtensionCatalogBackend, 'imageSource'>;
type Size = { width: number; height: number };
type Pixels = Size & { rgba: Buffer };
type Region = Size & { left: number; top: number };

function invalid(message: string): never {
  throw new ExtensionHostError('invalid_arguments', message, 400);
}

function checkArea({ width, height }: Size, remaining = MAX_PIXELS) {
  if (width > 8192 || height > 8192 || width * height > Math.min(remaining, MAX_PIXELS))
    invalid('Image operation exceeds the pixel limit.');
}

function checkRegion(image: Size, region: Region) {
  if (region.left + region.width > image.width || region.top + region.height > image.height)
    invalid('The requested region extends outside the image.');
}

function image({ rgba, width, height }: Pixels) {
  return authoringSharp(rgba, { raw: { width, height, channels: 4 } });
}

function trimBounds({ width, height, rgba }: Pixels) {
  let left = width,
    top = height,
    right = -1,
    bottom = -1;
  for (let i = 3; i < rgba.length; i += 4) {
    if (!rgba[i]) continue;
    const p = i >>> 2;
    const x = p % width,
      y = Math.floor(p / width);
    if (x < left) left = x;
    if (x > right) right = x;
    if (y < top) top = y;
    bottom = y;
  }
  if (right < 0) invalid('Cannot trim a completely transparent image.');
  return { left, top, width: right - left + 1, height: bottom - top + 1 };
}

// Crop at the canvas edge before passing an overlay to sharp. Negative offsets allow a scrolling
// layer to repeat across a seam; accepting a layer never gives sharp a file path.
function overlay(canvas: Size, layer: Pixels, left: number, top: number): OverlayOptions | null {
  const x = Math.max(0, -left),
    y = Math.max(0, -top);
  const width = Math.min(layer.width, canvas.width - left) - x;
  const height = Math.min(layer.height, canvas.height - top) - y;
  if (width <= 0 || height <= 0) return null;
  let input = layer.rgba;
  if (width !== layer.width || height !== layer.height) {
    input = Buffer.alloc(width * height * 4);
    for (let row = 0; row < height; row++) {
      const start = ((y + row) * layer.width + x) * 4;
      layer.rgba.copy(input, row * width * 4, start, start + width * 4);
    }
  }
  return { input, raw: { width, height, channels: 4 }, left: left + x, top: top + y };
}

async function run(catalog: Catalog, access: Access, request: ExtensionImageRequest) {
  const { dataDir, permissions, isEnabled } = access;
  const checkGrant = () => {
    if (!isEnabled())
      throw new ExtensionHostError('extension_disabled', 'Image processing stopped.', 409);
  };
  let workspace: string | null = null;
  let canCapture = true;
  function includeWorkspace(workspaceId: string) {
    workspace ??= workspaceId;
    if (workspace !== workspaceId) invalid('Use images from one workspace per operation.');
  }
  let remainingBytes = MAX_IMAGE_BYTES * 4;
  let remainingPixels = 'frames' in request ? MAX_GIF_PIXELS : MAX_LAYER_PIXELS;

  async function decode(source: ExtensionImageSource | ExtensionImagePixels): Promise<Pixels> {
    checkGrant();
    if ('rgba' in source) {
      checkArea(source, MAX_TRANSFER);
      if (source.rgba.byteLength !== source.width * source.height * 4)
        invalid('Wrong RGBA length.');
      return { ...source, rgba: Buffer.from(source.rgba) };
    }
    return (await load(source)).pixels;
  }

  async function readSource(source: ExtensionImageSource) {
    let root = dataDir;
    let file: string;
    if ('imageId' in source) {
      if (!permissions.includes('catalog.read'))
        throw new ExtensionHostError(
          'permission_denied',
          'A catalog image needs catalog.read.',
          403,
        );
      includeWorkspace(source.workspaceId);
      const record = catalog.imageSource(source.imageId, source.workspaceId);
      if (!record) invalid('No live image in that workspace.');
      root = record.root;
      file = path.relative(root, record.filePath).split(path.sep).join('/');
    } else {
      file = source.file;
    }
    const bytes = await readImageFile(root, file, remainingBytes);
    if ('imageId' in source) {
      const live = catalog.imageSource(source.imageId, source.workspaceId);
      if (live?.root !== root || live.filePath !== path.join(root, file))
        invalid('The catalog image changed while reading.');
    } else if (access.onOutput) {
      const scope = access.outputScope?.(file, sha256Hex(bytes));
      if (scope === undefined) canCapture = false;
      else if (scope !== null) includeWorkspace(scope);
    }
    return bytes;
  }

  async function load(source: ExtensionImageSource | { bytes: Uint8Array }) {
    const bytes =
      'bytes' in source
        ? Buffer.from(source.bytes.buffer, source.bytes.byteOffset, source.bytes.byteLength)
        : await readSource(source);
    if (!bytes.byteLength || bytes.byteLength > Math.min(MAX_IMAGE_BYTES, remainingBytes))
      invalid('Image exceeds the byte limit.');
    remainingBytes -= bytes.byteLength;
    if (!sniffImageExtension(bytes)) invalid('Use a static PNG, JPEG or WebP.');
    const decoder = authoringSharp(bytes, { limitInputPixels: MAX_PIXELS });
    const meta = await decoder.metadata();
    const format = meta.format;
    if ((meta.pages ?? 1) !== 1 || (format !== 'png' && format !== 'jpeg' && format !== 'webp'))
      invalid('Use a static PNG, JPEG or WebP.');
    checkArea(meta, remainingPixels);
    remainingPixels -= meta.width * meta.height;
    checkGrant();
    const { data: rgba, info } = await decoder
      .autoOrient()
      .toColourspace('srgb')
      .ensureAlpha()
      .raw({ depth: 'uchar' })
      .toBuffer({ resolveWithObject: true });
    if (info.channels !== 4 || rgba.length !== info.width * info.height * 4)
      invalid('Invalid RGBA image.');
    return { pixels: { width: info.width, height: info.height, rgba }, bytes, format } as const;
  }

  if (request.op === 'analysisCopy') {
    checkGrant();
    const { pixels } = await load(request.source);
    const { data, info } = await image(pixels)
      .resize(request.maxEdge, request.maxEdge, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 85, alphaQuality: 100 })
      .toBuffer({ resolveWithObject: true });
    return {
      mimeType: 'image/webp' as const,
      width: info.width,
      height: info.height,
      bytes: new Uint8Array(data),
    };
  }

  if (request.op === 'copy') {
    checkGrant();
    const { pixels, bytes, format } = await load(request.source);
    // An original is evidence for this run. Only a new processed output can enter capture review.
    const copy = await saveImageFile(
      dataDir,
      bytes,
      pixels.width,
      pixels.height,
      format,
      checkGrant,
    );
    return { ...copy, sha256: sha256Hex(bytes) };
  }

  async function save(
    bytes: Buffer,
    width: number,
    height: number,
    format: 'png' | 'webp' | 'gif',
  ) {
    const output = await saveImageFile(dataDir, bytes, width, height, format, checkGrant);
    checkGrant();
    if (canCapture) access.onOutput?.(output, sha256Hex(bytes), workspace);
    return output;
  }

  async function write(
    pipeline: ReturnType<typeof authoringSharp>,
    format: 'png' | 'webp' = 'png',
  ) {
    checkGrant();
    const encoder = format === 'png' ? pipeline.png() : pipeline.webp({ lossless: true });
    const { data, info } = await encoder.toBuffer({ resolveWithObject: true });
    return save(data, info.width, info.height, format);
  }

  if ('frames' in request) {
    const frames: GifRgbaFrame[] = [];
    let width = 0,
      height = 0;
    for (const frame of request.frames) {
      const pixels = await decode(frame.source);
      if (!frames.length) {
        width = pixels.width;
        height = pixels.height;
        checkArea({ width, height }, Math.floor(MAX_GIF_PIXELS / request.frames.length));
      }
      if (pixels.width !== width || pixels.height !== height)
        invalid('GIF frames must have equal dimensions.');
      frames.push({ rgba: pixels.rgba, delayCentiseconds: frame.delayCentiseconds });
    }
    checkGrant();
    const data = encodeGif({
      width,
      height,
      frames,
      loop: request.loop,
      transparent: request.transparent,
      matteColor: request.matteColor,
    });
    return save(data, width, height, 'gif');
  }
  if (request.op === 'composite') {
    const grid = 'sources' in request;
    const canvas = grid
      ? {
          width: request.columns * request.cellWidth,
          height: Math.ceil(request.sources.length / request.columns) * request.cellHeight,
        }
      : { width: request.width, height: request.height };
    checkArea(canvas);
    const layers: OverlayOptions[] = [];
    const items = grid ? request.sources : request.layers;
    for (const [i, item] of items.entries()) {
      const pixels = await decode('source' in item ? item.source : item);
      if (grid && (pixels.width > request.cellWidth || pixels.height > request.cellHeight))
        invalid('Resize images to fit their grid cells first.');
      const left = grid
        ? (i % request.columns) * request.cellWidth +
          Math.floor((request.cellWidth - pixels.width) / 2)
        : request.layers[i]!.left;
      const top = grid
        ? Math.floor(i / request.columns) * request.cellHeight +
          Math.floor((request.cellHeight - pixels.height) / 2)
        : request.layers[i]!.top;
      const layer = overlay(canvas, pixels, left, top);
      if (layer) layers.push(layer);
    }
    const base = authoringSharp({ create: { ...canvas, channels: 4, background: '#00000000' } });
    return write(layers.length ? base.composite(layers) : base);
  }
  if (request.op === 'resize') checkArea(request);
  if (request.op === 'readRgba' && request.region) checkArea(request.region, MAX_TRANSFER);
  const pixels = await decode(request.source);
  switch (request.op) {
    case 'readRgba': {
      const region = request.region ?? {
        left: 0,
        top: 0,
        width: pixels.width,
        height: pixels.height,
      };
      checkArea(region, MAX_TRANSFER);
      checkRegion(pixels, region);
      const data = request.region
        ? await image(pixels).extract(region).raw().toBuffer()
        : pixels.rgba;
      return { width: region.width, height: region.height, rgba: new Uint8Array(data) };
    }
    case 'encode':
      return write(image(pixels), request.format);
    case 'crop':
      checkRegion(pixels, request.region);
      return write(image(pixels).extract(request.region));
    case 'resize':
      return write(
        image(pixels).resize(request.width, request.height, {
          fit: 'fill',
          kernel: request.kernel === 'nearest' ? 'nearest' : 'lanczos3',
        }),
      );
    case 'trim': {
      const bounds = trimBounds(pixels);
      return { ...(await write(image(pixels).extract(bounds))), bounds };
    }
    case 'quantize': {
      const palette = quantizeVisibleRgba(pixels.rgba, request.colors);
      return { ...(await write(image(pixels))), palette };
    }
    case 'chromaKey': {
      const { rgba } = pixels;
      const rgb = Number.parseInt(request.color.slice(1), 16);
      for (let i = 0; i < rgba.length; i += 4) {
        const distance =
          (rgba[i]! - (rgb >> 16)) ** 2 +
          (rgba[i + 1]! - ((rgb >> 8) & 255)) ** 2 +
          (rgba[i + 2]! - (rgb & 255)) ** 2;
        if (distance <= request.tolerance ** 2) rgba[i + 3] = 0;
      }
      return write(image(pixels));
    }
  }
}

/** Bound concurrent decodes host-wide. No queued work keeps an unvalidated IPC payload alive. */
export function createExtensionImageProcessor(catalog: Catalog) {
  let busy = false;
  return async (access: Access, input: unknown) => {
    if (!access.permissions.includes('images.process') || !access.permissions.includes('storage'))
      throw new ExtensionHostError(
        'permission_denied',
        'Image processing needs images.process and storage.',
        403,
      );
    if (busy)
      throw new ExtensionHostError(
        'extension_unavailable',
        'Image processor is busy. Retry after the current operation.',
        503,
      );
    busy = true;
    try {
      if (input && typeof input === 'object') {
        // Reject oversized arrays before a schema parser walks every item and creates error details.
        for (const [key, max] of [
          ['layers', 64],
          ['sources', 256],
          ['frames', 120],
        ] as const) {
          const items = (input as Record<string, unknown>)[key];
          if (Array.isArray(items) && items.length > max) invalid('Too many layers or frames.');
        }
      }
      const parsed = extensionImageRequest.safeParse(input);
      if (!parsed.success) invalid('Invalid image operation, source, dimensions or item count.');
      const result = await run(catalog, access, parsed.data);
      if (!access.isEnabled())
        throw new ExtensionHostError('extension_disabled', 'Image processing stopped.', 409);
      return result;
    } catch (error) {
      if (error instanceof ExtensionHostError) throw error;
      // Native decoder and filesystem errors may contain private paths.
      invalid('Could not process this image. Check its format, size and location.');
    } finally {
      busy = false;
    }
  };
}
