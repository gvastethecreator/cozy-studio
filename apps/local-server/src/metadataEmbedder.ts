import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { inflateSync } from 'node:zlib';
import {
  COZY_RECIPE_KEY,
  COZY_RECIPE_XMP_NAMESPACE,
  cozyRecipeToImageRecipe,
  createCozyRecipe,
  emptyImageRecipe,
  formatA1111Parameters,
  parseA1111Parameters,
  parseCozyRecipe,
  type CozyRecipeInput,
  type CozyRecipeV1,
  type ImageRecipeMetadata,
} from '../../../packages/shared/src/cozyRecipe';
import {
  COMFY_INFLATE_LIMIT,
  COMFY_PROMPT_KEY,
  parseComfyPromptGraph,
} from './providers/comfy/comfyPngMetadata';
import { STUDIO_VERSION } from './studioVersion';

const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
/** Read only; new writes use the `cozy` record (ADR 0015). */
const LEGACY_KEY = 'codex_imagegen_params';
const LEGACY_XMP_NAMESPACE = 'http://codex.studio/ns/imagegen/1.0/';
const A1111_KEY = 'parameters';
const XMP_KEY = 'XML:com.adobe.xmp';
/** ComfyUI's editor graph; only stripped, never read. */
const COMFY_WORKFLOW_KEY = 'workflow';
const JPEG_SOI = Buffer.from([0xff, 0xd8]);
const JPEG_APP1 = 0xe1;
const EXIF_HEADER = Buffer.from('Exif\0\0', 'ascii');
const XMP_HEADER = Buffer.from('http://ns.adobe.com/xap/1.0/\0', 'ascii');
const UNICODE_DESIGNATOR = Buffer.from('UNICODE\0', 'ascii');
const ASCII_DESIGNATOR = Buffer.from('ASCII\0\0\0', 'ascii');
const TEXT_INFLATE_LIMIT = { maxOutputLength: 16 * 1024 * 1024 };
/** UTF-16 A1111 text must fit one JPEG APP1 segment next to the TIFF header. */
const MAX_EXIF_COMMENT_CHARS = 30_000;
const READ_KEYS = new Set([COZY_RECIPE_KEY, LEGACY_KEY, A1111_KEY, COMFY_PROMPT_KEY, XMP_KEY]);
const GENERATION_TEXT_KEYS = new Set([
  COZY_RECIPE_KEY,
  LEGACY_KEY,
  A1111_KEY,
  COMFY_PROMPT_KEY,
  COMFY_WORKFLOW_KEY,
]);
const OWN_XMP_PREFIXES = [
  { prefix: 'cozy', namespace: COZY_RECIPE_XMP_NAMESPACE },
  { prefix: 'codex', namespace: LEGACY_XMP_NAMESPACE },
];

export type { CozyRecipeInput, ImageRecipeMetadata };

export interface EmbedResult {
  filePath: string;
  bytesWritten: number;
  format: 'png' | 'jpeg' | 'webp';
}

class MetadataTooLargeError extends Error {}

function writeImage(filePath: string, contents: Buffer) {
  const temporary = `${filePath}.${randomUUID()}.tmp`;
  try {
    writeFileSync(temporary, contents, { flag: 'wx' });
    renameSync(temporary, filePath);
  } finally {
    rmSync(temporary, { force: true });
  }
}

function crc32(buffer: Buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let index = 0; index < 8; index += 1) {
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function createPngChunk(type: string, data: Buffer) {
  const typeBytes = Buffer.from(type, 'ascii');
  const chunk = Buffer.alloc(12 + data.length);
  chunk.writeUInt32BE(data.length, 0);
  typeBytes.copy(chunk, 4);
  data.copy(chunk, 8);
  chunk.writeUInt32BE(crc32(Buffer.concat([typeBytes, data])), 8 + data.length);
  return chunk;
}

function iTXtChunk(key: string, value: string) {
  return createPngChunk('iTXt', Buffer.from(`${key}\0\0\0\0\0${value}`, 'utf8'));
}

function escapeXml(value: string) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

function unescapeXml(value: string) {
  const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
  return value.replace(/&(amp|lt|gt|quot|apos);/g, (_, entity: string) => entities[entity] ?? '');
}

function xmpDescription(recipe: CozyRecipeV1) {
  return `<rdf:Description xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns:cozy="${COZY_RECIPE_XMP_NAMESPACE}" rdf:about=""><cozy:recipe>${escapeXml(JSON.stringify(recipe))}</cozy:recipe></rdf:Description>`;
}

/** Remove one namespace's flat properties; keep the surrounding packet and other namespaces. */
function stripXmpProperties(packet: string, prefix: string, namespace: string) {
  const declaration = `xmlns:${prefix}="${namespace}"`;
  if (!packet.includes(declaration)) return packet;
  const inherited = packet.match(/<rdf:RDF\b[^>]*>/)?.[0].includes(declaration);
  const property = new RegExp(`<${prefix}:\\w+>[^<]*</${prefix}:\\w+>`, 'g');
  return packet.replace(
    /(<rdf:Description\b[^>]*>)([\s\S]*?)(<\/rdf:Description>)/g,
    (whole, start: string, body: string, end: string) => {
      if (!start.includes(declaration) && !inherited) return whole;
      const remaining = body.replace(property, '');
      if (remaining === body) return whole;
      return remaining.trim() ? `${start}${remaining}${end}` : '';
    },
  );
}

function stripOwnXmp(packet: string) {
  return OWN_XMP_PREFIXES.reduce(
    (current, { prefix, namespace }) => stripXmpProperties(current, prefix, namespace),
    packet,
  );
}

function xmpPacket(recipe: CozyRecipeV1, existing?: string) {
  const description = xmpDescription(recipe);
  if (!existing) {
    return `<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">${description}</rdf:RDF></x:xmpmeta>`;
  }
  const packet = stripOwnXmp(existing);
  const closing = /<\/([\w.-]+):RDF\s*>/;
  if (!closing.test(packet)) throw new Error('Cannot preserve the existing XMP packet');
  return packet.replace(closing, (closingTag) => `${description}${closingTag}`);
}

/** A stripped packet that holds no description is dropped instead of kept empty. */
function strippedXmp(packet: string) {
  const stripped = stripOwnXmp(packet);
  return /<rdf:Description\b/.test(stripped) ? stripped : null;
}

function jpegMarker(marker: number, payload: Buffer) {
  if (payload.length + 2 > 0xffff)
    throw new MetadataTooLargeError('JPEG metadata payload is too large for an APP marker');
  const segment = Buffer.alloc(payload.length + 4);
  segment[0] = 0xff;
  segment[1] = marker;
  segment.writeUInt16BE(payload.length + 2, 2);
  payload.copy(segment, 4);
  return segment;
}

function utf16be(value: string) {
  const bytes = Buffer.from(value, 'utf16le');
  return bytes.swap16();
}

/** The minimal big-endian TIFF this module writes: IFD0 → Exif IFD → UserComment only. */
function buildExifPayload(recipe: CozyRecipeV1) {
  const comment = Buffer.concat([
    UNICODE_DESIGNATOR,
    utf16be(formatA1111Parameters(recipe).slice(0, MAX_EXIF_COMMENT_CHARS)),
  ]);
  const tiffLength = 8 + 2 + 12 + 4 + 2 + 12 + 4 + comment.length;
  const tiff = Buffer.alloc(tiffLength);
  tiff.write('MM', 0, 'ascii');
  tiff.writeUInt16BE(42, 2);
  tiff.writeUInt32BE(8, 4);

  const firstIfd = 8;
  const exifIfd = 8 + 2 + 12 + 4;
  const commentOffset = exifIfd + 2 + 12 + 4;

  tiff.writeUInt16BE(1, firstIfd);
  tiff.writeUInt16BE(0x8769, firstIfd + 2);
  tiff.writeUInt16BE(4, firstIfd + 4);
  tiff.writeUInt32BE(1, firstIfd + 6);
  tiff.writeUInt32BE(exifIfd, firstIfd + 10);
  tiff.writeUInt32BE(0, firstIfd + 14);

  tiff.writeUInt16BE(1, exifIfd);
  tiff.writeUInt16BE(0x9286, exifIfd + 2);
  tiff.writeUInt16BE(7, exifIfd + 4);
  tiff.writeUInt32BE(comment.length, exifIfd + 6);
  tiff.writeUInt32BE(commentOffset, exifIfd + 10);
  tiff.writeUInt32BE(0, exifIfd + 14);
  comment.copy(tiff, commentOffset);

  return Buffer.concat([EXIF_HEADER, tiff]);
}

/** Only the minimal packet this module writes (current or legacy), never a provider's EXIF. */
function isOwnExif(payload: Buffer) {
  if (payload.length < 58 || !payload.subarray(0, EXIF_HEADER.length).equals(EXIF_HEADER))
    return false;
  const tiff = payload.subarray(EXIF_HEADER.length);
  return (
    tiff.toString('ascii', 0, 2) === 'MM' &&
    tiff.readUInt16BE(2) === 42 &&
    tiff.readUInt32BE(4) === 8 &&
    tiff.readUInt16BE(8) === 1 &&
    tiff.readUInt16BE(10) === 0x8769 &&
    tiff.readUInt32BE(18) === 26 &&
    tiff.readUInt16BE(26) === 1 &&
    tiff.readUInt16BE(28) === 0x9286 &&
    tiff.readUInt32BE(36) === 44 &&
    tiff.length === 44 + tiff.readUInt32BE(32)
  );
}

interface PngChunk {
  type: string;
  data: Buffer;
  full: Buffer;
}

function readPngChunks(file: Buffer, strict: boolean): PngChunk[] {
  if (!file.subarray(0, 8).equals(PNG_SIGNATURE)) {
    if (strict) throw new Error('Invalid PNG signature');
    return [];
  }
  const chunks: PngChunk[] = [];
  let offset = 8;
  while (offset < file.length) {
    if (offset + 12 > file.length || offset + 12 + file.readUInt32BE(offset) > file.length) {
      if (strict) throw new Error('Truncated PNG chunk');
      break;
    }
    const length = file.readUInt32BE(offset);
    chunks.push({
      type: file.toString('ascii', offset + 4, offset + 8),
      data: file.subarray(offset + 8, offset + 8 + length),
      full: file.subarray(offset, offset + 12 + length),
    });
    offset += 12 + length;
  }
  return chunks;
}

function pngTextKey(type: string, data: Buffer) {
  if (type !== 'tEXt' && type !== 'zTXt' && type !== 'iTXt') return null;
  const separator = data.indexOf(0);
  return separator > 0 ? data.toString('latin1', 0, separator) : null;
}

function pngText(type: string, data: Buffer) {
  const key = pngTextKey(type, data);
  if (!key || !READ_KEYS.has(key)) return null;
  const separator = key.length;
  const limit = key === COMFY_PROMPT_KEY ? COMFY_INFLATE_LIMIT : TEXT_INFLATE_LIMIT;
  if (type === 'tEXt') return { key, text: data.toString('utf8', separator + 1) };
  if (type === 'zTXt') {
    if (data[separator + 1] !== 0) return null;
    return { key, text: inflateSync(data.subarray(separator + 2), limit).toString('utf8') };
  }
  if (data[separator + 1] > 1 || data[separator + 2] !== 0) return null;
  const languageEnd = data.indexOf(0, separator + 3);
  const translatedEnd = languageEnd < 0 ? -1 : data.indexOf(0, languageEnd + 1);
  if (translatedEnd < 0) return null;
  const text = data.subarray(translatedEnd + 1);
  return {
    key,
    text: (data[separator + 1] === 1 ? inflateSync(text, limit) : text).toString('utf8'),
  };
}

function embedPng(file: Buffer, recipe: CozyRecipeV1) {
  const output: Buffer[] = [PNG_SIGNATURE];
  let imageIndex: number | undefined;
  let hasEnd = false;
  for (const chunk of readPngChunks(file, true)) {
    if (chunk.type === 'IEND') hasEnd = true;
    if (chunk.type === 'IDAT') imageIndex ??= output.length;
    const key = pngTextKey(chunk.type, chunk.data);
    if (key === COZY_RECIPE_KEY || key === LEGACY_KEY || key === A1111_KEY) continue;
    if (key === XMP_KEY) {
      // Keep foreign XMP; drop the legacy properties this module wrote earlier.
      const packet = pngText(chunk.type, chunk.data)?.text;
      const kept = packet === undefined ? null : strippedXmp(packet);
      if (kept === packet) output.push(chunk.full);
      else if (kept) output.push(iTXtChunk(XMP_KEY, kept));
      continue;
    }
    output.push(chunk.full);
  }
  if (!hasEnd || imageIndex === undefined) throw new Error('PNG has no image data or IEND chunk');
  // Readers can inspect metadata without decoding IDAT, so put it before image data.
  output.splice(
    imageIndex,
    0,
    iTXtChunk(COZY_RECIPE_KEY, JSON.stringify(recipe)),
    iTXtChunk(A1111_KEY, formatA1111Parameters(recipe)),
  );
  return Buffer.concat(output);
}

interface JpegSegment {
  marker: number;
  payload: Buffer;
  full: Buffer;
}

function readJpegSegments(file: Buffer) {
  if (!file.subarray(0, 2).equals(JPEG_SOI)) throw new Error('Invalid JPEG signature');
  const segments: JpegSegment[] = [];
  let offset = 2;
  while (offset < file.length) {
    if (file[offset] !== 0xff) throw new Error('Invalid JPEG marker');
    const marker = file[offset + 1];
    if (marker === 0xda || marker === 0xd9) return { segments, imageData: file.subarray(offset) };
    if (offset + 4 > file.length) throw new Error('Truncated JPEG marker');
    const length = file.readUInt16BE(offset + 2);
    if (length < 2 || offset + 2 + length > file.length)
      throw new Error('Invalid JPEG marker length');
    segments.push({
      marker,
      payload: file.subarray(offset + 4, offset + 2 + length),
      full: file.subarray(offset, offset + 2 + length),
    });
    offset += 2 + length;
  }
  throw new Error('JPEG has no image data');
}

function isXmpPayload(payload: Buffer) {
  return payload.subarray(0, XMP_HEADER.length).equals(XMP_HEADER);
}

function xmpSegment(packet: string) {
  return jpegMarker(JPEG_APP1, Buffer.concat([XMP_HEADER, Buffer.from(packet, 'utf8')]));
}

function embedJpeg(file: Buffer, recipe: CozyRecipeV1) {
  const { segments, imageData } = readJpegSegments(file);
  const output: Buffer[] = [JPEG_SOI];
  let hasExif = false;
  let wroteXmp = false;
  for (const segment of segments) {
    if (segment.marker === JPEG_APP1 && isXmpPayload(segment.payload) && !wroteXmp) {
      output.push(
        xmpSegment(xmpPacket(recipe, segment.payload.subarray(XMP_HEADER.length).toString('utf8'))),
      );
      wroteXmp = true;
    } else if (segment.marker !== JPEG_APP1 || !isOwnExif(segment.payload)) {
      output.push(segment.full);
      if (
        segment.marker === JPEG_APP1 &&
        segment.payload.subarray(0, EXIF_HEADER.length).equals(EXIF_HEADER)
      )
        hasExif = true;
    }
  }
  if (!hasExif) output.push(jpegMarker(JPEG_APP1, buildExifPayload(recipe)));
  if (!wroteXmp) output.push(xmpSegment(xmpPacket(recipe)));
  output.push(imageData);
  return Buffer.concat(output);
}

function riffChunk(type: string, data: Buffer) {
  const pad = data.length % 2 === 1 ? 1 : 0;
  const chunk = Buffer.alloc(8 + data.length + pad);
  chunk.write(type, 0, 'ascii');
  chunk.writeUInt32LE(data.length, 4);
  data.copy(chunk, 8);
  return chunk;
}

function webpExtendedHeader(type: string, data: Buffer) {
  const header = Buffer.alloc(10);
  let width: number;
  let height: number;
  if (type === 'VP8L' && data.length >= 5 && data[0] === 0x2f) {
    const bits = data.readUInt32LE(1);
    width = (bits & 0x3fff) + 1;
    height = ((bits >>> 14) & 0x3fff) + 1;
    if ((bits >>> 28) & 1) header[0] |= 0x10;
  } else if (
    type === 'VP8 ' &&
    data.length >= 10 &&
    data.subarray(3, 6).equals(Buffer.from([0x9d, 0x01, 0x2a]))
  ) {
    width = data.readUInt16LE(6) & 0x3fff;
    height = data.readUInt16LE(8) & 0x3fff;
  } else {
    throw new Error('Invalid WebP image header');
  }
  if (!width || !height) throw new Error('Invalid WebP dimensions');
  header.writeUIntLE(width - 1, 4, 3);
  header.writeUIntLE(height - 1, 7, 3);
  return header;
}

interface RiffChunk {
  type: string;
  data: Buffer;
  full: Buffer;
}

function readWebpChunks(file: Buffer, strict: boolean): RiffChunk[] {
  if (
    file.subarray(0, 4).toString('ascii') !== 'RIFF' ||
    file.subarray(8, 12).toString('ascii') !== 'WEBP'
  ) {
    if (strict) throw new Error('Invalid WebP signature');
    return [];
  }
  if (strict && file.readUInt32LE(4) + 8 !== file.length)
    throw new Error('Invalid WebP RIFF length');
  const chunks: RiffChunk[] = [];
  let offset = 12;
  while (offset + 8 <= file.length) {
    const type = file.subarray(offset, offset + 4).toString('ascii');
    const length = file.readUInt32LE(offset + 4);
    const paddedLength = length + (length % 2);
    if (offset + 8 + paddedLength > file.length) {
      if (strict) throw new Error('Truncated WebP chunk');
      break;
    }
    chunks.push({
      type,
      data: file.subarray(offset + 8, offset + 8 + length),
      full: file.subarray(offset, offset + 8 + paddedLength),
    });
    offset += 8 + paddedLength;
  }
  if (strict && offset !== file.length) throw new Error('Invalid WebP chunks');
  return chunks;
}

/** Rebuild a WebP from chunks, with VP8X flags that match the EXIF and XMP chunks present. */
function writeWebp(chunks: RiffChunk[], extendedHeader: Buffer | undefined) {
  const body: Buffer[] = [Buffer.from('WEBP', 'ascii')];
  if (extendedHeader) {
    const header = Buffer.from(extendedHeader);
    header[0] &= ~0x0c;
    if (chunks.some((chunk) => chunk.type === 'EXIF')) header[0] |= 0x08;
    if (chunks.some((chunk) => chunk.type === 'XMP ')) header[0] |= 0x04;
    body.push(riffChunk('VP8X', header));
  }
  body.push(...chunks.map((chunk) => chunk.full));
  const content = Buffer.concat(body);
  const output = Buffer.alloc(8 + content.length);
  output.write('RIFF', 0, 'ascii');
  output.writeUInt32LE(content.length, 4);
  content.copy(output, 8);
  return output;
}

function chunkOf(type: string, data: Buffer): RiffChunk {
  return { type, data, full: riffChunk(type, data) };
}

function embedWebp(file: Buffer, recipe: CozyRecipeV1) {
  const chunks: RiffChunk[] = [];
  let extendedHeader: Buffer | undefined;
  let hasExif = false;
  let wroteXmp = false;
  for (const chunk of readWebpChunks(file, true)) {
    if (chunk.type === 'VP8X') {
      if (chunk.data.length !== 10) throw new Error('Invalid WebP VP8X header');
      extendedHeader = Buffer.from(chunk.data);
    } else if (chunk.type === 'XMP ' && !wroteXmp) {
      chunks.push(
        chunkOf('XMP ', Buffer.from(xmpPacket(recipe, chunk.data.toString('utf8')), 'utf8')),
      );
      wroteXmp = true;
    } else if (chunk.type !== 'EXIF' || !isOwnExif(chunk.data)) {
      chunks.push(chunk);
      if (chunk.type === 'EXIF') hasExif = true;
      if (!extendedHeader && (chunk.type === 'VP8 ' || chunk.type === 'VP8L')) {
        extendedHeader = webpExtendedHeader(chunk.type, chunk.data);
      }
    }
  }
  if (!extendedHeader) throw new Error('Invalid WebP chunks');
  if (!hasExif) chunks.push(chunkOf('EXIF', buildExifPayload(recipe)));
  if (!wroteXmp) chunks.push(chunkOf('XMP ', Buffer.from(xmpPacket(recipe), 'utf8')));
  return writeWebp(chunks, extendedHeader);
}

function imageFormat(extension: string): EmbedResult['format'] | null {
  const ext = extension.toLowerCase();
  if (ext === '.png') return 'png';
  if (ext === '.jpg' || ext === '.jpeg') return 'jpeg';
  if (ext === '.webp') return 'webp';
  return null;
}

const EMBEDDERS = { png: embedPng, jpeg: embedJpeg, webp: embedWebp };

/** Smaller records to try when a JPEG APP1 segment cannot hold the whole recipe. */
function recipeCandidates(recipe: CozyRecipeV1) {
  return [recipe, { ...recipe, controls: {} }, { ...recipe, controls: {}, providerPrompt: null }];
}

/** Embed a `cozy` v1 recipe and A1111 `parameters` text (ADR 0015). */
export async function embedMetadata(
  filePath: string,
  input: CozyRecipeInput,
): Promise<EmbedResult> {
  const format = imageFormat(path.extname(filePath));
  if (!format) throw new Error(`Unsupported image metadata format: ${path.extname(filePath)}`);
  const recipe = createCozyRecipe({
    ...input,
    studioVersion: input.studioVersion ?? STUDIO_VERSION,
  });
  const file = readFileSync(filePath);
  let lastError: unknown;
  for (const candidate of recipeCandidates(recipe)) {
    try {
      const output = EMBEDDERS[format](file, candidate);
      writeImage(filePath, output);
      return { filePath, bytesWritten: output.length, format };
    } catch (error) {
      if (!(error instanceof MetadataTooLargeError)) throw error;
      lastError = error;
    }
  }
  throw lastError;
}

/** Remove Studio's generation metadata and other tools' prompt chunks; keep pixels and profiles. */
export function stripGenerationMetadata(file: Buffer, extension: string): Buffer {
  const format = imageFormat(extension);
  if (format === 'png') {
    const output: Buffer[] = [PNG_SIGNATURE];
    for (const chunk of readPngChunks(file, true)) {
      const key = pngTextKey(chunk.type, chunk.data);
      if (key && GENERATION_TEXT_KEYS.has(key)) continue;
      if (key === XMP_KEY) {
        const packet = pngText(chunk.type, chunk.data)?.text;
        const kept = packet === undefined ? null : strippedXmp(packet);
        if (kept === packet) output.push(chunk.full);
        else if (kept) output.push(iTXtChunk(XMP_KEY, kept));
        continue;
      }
      output.push(chunk.full);
    }
    return Buffer.concat(output);
  }
  if (format === 'jpeg') {
    const { segments, imageData } = readJpegSegments(file);
    const output: Buffer[] = [JPEG_SOI];
    for (const segment of segments) {
      if (segment.marker === JPEG_APP1 && isOwnExif(segment.payload)) continue;
      if (segment.marker === JPEG_APP1 && isXmpPayload(segment.payload)) {
        const packet = segment.payload.subarray(XMP_HEADER.length).toString('utf8');
        const kept = strippedXmp(packet);
        if (kept === packet) output.push(segment.full);
        else if (kept) output.push(xmpSegment(kept));
        continue;
      }
      output.push(segment.full);
    }
    output.push(imageData);
    return Buffer.concat(output);
  }
  if (format === 'webp') {
    const chunks: RiffChunk[] = [];
    let extendedHeader: Buffer | undefined;
    for (const chunk of readWebpChunks(file, true)) {
      if (chunk.type === 'VP8X') extendedHeader = Buffer.from(chunk.data);
      else if (chunk.type === 'EXIF' && isOwnExif(chunk.data)) continue;
      else if (chunk.type === 'XMP ') {
        const packet = chunk.data.toString('utf8');
        const kept = strippedXmp(packet);
        if (kept === packet) chunks.push(chunk);
        else if (kept) chunks.push(chunkOf('XMP ', Buffer.from(kept, 'utf8')));
      } else chunks.push(chunk);
    }
    return writeWebp(chunks, extendedHeader);
  }
  throw new Error(`Unsupported image metadata format: ${extension}`);
}

/** The legacy flat record, which stored the compiled provider prompt. */
function parseLegacyRecord(value: Record<string, unknown>): ImageRecipeMetadata | null {
  const generatedAt = value.generated_at ?? value.generatedAt;
  const studioVersion = value.studio_version ?? value.studioVersion;
  if (
    typeof value.prompt !== 'string' ||
    typeof value.model !== 'string' ||
    typeof generatedAt !== 'string' ||
    typeof studioVersion !== 'string'
  )
    return null;
  const optional = (item: unknown) => (typeof item === 'string' && item ? item : null);
  return {
    ...emptyImageRecipe('codex_legacy'),
    prompt: value.prompt,
    providerPrompt: value.prompt,
    negativePrompt: optional(value.negative_prompt ?? value.negativePrompt),
    aspectRatio: optional(value.aspect_ratio ?? value.aspectRatio),
    imageSize: optional(value.image_size ?? value.imageSize),
    model: value.model,
    reportedImageModel: optional(value.reported_image_model ?? value.reportedImageModel),
    recipeId: optional(value.recipe),
    batchId: optional(value.batch_id ?? value.batchId),
    generatedAt,
    studioVersion,
    libraryId: optional(value.library_id ?? value.libraryId),
    catalogId: optional(value.catalog_id ?? value.catalogId),
  };
}

function parseJson(value: string): Record<string, unknown> | null {
  try {
    const parsed = JSON.parse(value) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function parseCozyText(value: string) {
  const recipe = parseCozyRecipe(parseJson(value));
  return recipe ? cozyRecipeToImageRecipe(recipe) : null;
}

function parseLegacyText(value: string) {
  const record = parseJson(value);
  return record ? parseLegacyRecord(record) : null;
}

function parseComfyText(value: string): ImageRecipeMetadata | null {
  const graph = parseComfyPromptGraph(value);
  if (!graph) return null;
  return {
    ...emptyImageRecipe('comfyui'),
    prompt: graph.prompt ?? '',
    providerPrompt: graph.prompt,
    negativePrompt: graph.negativePrompt,
    seed: graph.seed,
    model: graph.model,
  };
}

function parseXmpRecipes(packet: string, found: FoundRecipes) {
  if (packet.includes(`xmlns:cozy="${COZY_RECIPE_XMP_NAMESPACE}"`)) {
    const match = packet.match(/<cozy:recipe>([^<]*)<\/cozy:recipe>/);
    if (match) found.cozy ??= parseCozyText(unescapeXml(match[1]));
  }
  if (packet.includes(`xmlns:codex="${LEGACY_XMP_NAMESPACE}"`)) {
    const read = (key: string) => {
      const match = packet.match(new RegExp(`<codex:${key}>([^<]*)</codex:${key}>`));
      return match ? unescapeXml(match[1]) : null;
    };
    found.legacy ??= parseLegacyRecord({
      prompt: read('prompt'),
      model: read('model'),
      reportedImageModel: read('reportedImageModel'),
      generatedAt: read('generatedAt'),
      studioVersion: read('studioVersion'),
      negativePrompt: read('negativePrompt'),
      aspectRatio: read('aspectRatio'),
      imageSize: read('imageSize'),
      recipe: read('recipe'),
      batchId: read('batchId'),
      libraryId: read('libraryId'),
      catalogId: read('catalogId'),
    });
  }
}

/** Read EXIF UserComment (tag 0x9286 in the Exif IFD) from an `Exif\0\0` payload. */
function readExifUserComment(payload: Buffer): string | null {
  if (!payload.subarray(0, EXIF_HEADER.length).equals(EXIF_HEADER)) return null;
  const tiff = payload.subarray(EXIF_HEADER.length);
  if (tiff.length < 8) return null;
  const order = tiff.toString('ascii', 0, 2);
  if (order !== 'MM' && order !== 'II') return null;
  const big = order === 'MM';
  const u16 = (offset: number) => (big ? tiff.readUInt16BE(offset) : tiff.readUInt16LE(offset));
  const u32 = (offset: number) => (big ? tiff.readUInt32BE(offset) : tiff.readUInt32LE(offset));
  const findEntry = (ifd: number, tag: number) => {
    if (ifd + 2 > tiff.length) return null;
    const count = u16(ifd);
    for (let index = 0; index < count; index += 1) {
      const entry = ifd + 2 + index * 12;
      if (entry + 12 > tiff.length) return null;
      if (u16(entry) === tag) return entry;
    }
    return null;
  };
  const pointer = findEntry(u32(4), 0x8769);
  if (pointer === null) return null;
  const entry = findEntry(u32(pointer + 8), 0x9286);
  if (entry === null) return null;
  const length = u32(entry + 4);
  const start = length <= 4 ? entry + 8 : u32(entry + 8);
  if (length < 8 || start + length > tiff.length) return null;
  const designator = tiff.subarray(start, start + 8);
  const body = Buffer.from(tiff.subarray(start + 8, start + length));
  if (designator.equals(UNICODE_DESIGNATOR)) {
    if (body.length % 2) return null;
    return (big ? body.swap16() : body).toString('utf16le').replace(/\0+$/, '');
  }
  if (designator.equals(ASCII_DESIGNATOR) || designator.every((byte) => byte === 0))
    return body.toString('utf8').replace(/\0+$/, '');
  return null;
}

function parseExifRecipes(payload: Buffer, found: FoundRecipes) {
  const comment = readExifUserComment(payload);
  if (!comment) return;
  if (comment.trimStart().startsWith('{')) found.legacy ??= parseLegacyText(comment);
  else found.a1111 ??= parseA1111Parameters(comment);
}

interface FoundRecipes {
  cozy?: ImageRecipeMetadata | null;
  legacy?: ImageRecipeMetadata | null;
  a1111?: ImageRecipeMetadata | null;
  comfyui?: ImageRecipeMetadata | null;
}

function readPngRecipes(file: Buffer, found: FoundRecipes) {
  for (const chunk of readPngChunks(file, false)) {
    if (chunk.type === 'IDAT' || chunk.type === 'IEND') continue;
    let text: ReturnType<typeof pngText>;
    try {
      text = pngText(chunk.type, chunk.data);
    } catch {
      continue; // A corrupt or oversized compressed chunk reads as no record.
    }
    if (!text) continue;
    if (text.key === COZY_RECIPE_KEY) found.cozy ??= parseCozyText(text.text);
    else if (text.key === LEGACY_KEY) found.legacy ??= parseLegacyText(text.text);
    else if (text.key === A1111_KEY) found.a1111 ??= parseA1111Parameters(text.text);
    else if (text.key === COMFY_PROMPT_KEY) found.comfyui ??= parseComfyText(text.text);
    else if (text.key === XMP_KEY) parseXmpRecipes(text.text, found);
  }
}

function readJpegRecipes(file: Buffer, found: FoundRecipes) {
  if (!file.subarray(0, 2).equals(JPEG_SOI)) return;
  let offset = 2;
  while (offset + 4 <= file.length && file[offset] === 0xff) {
    const marker = file[offset + 1];
    if (marker === 0xda || marker === 0xd9) break;
    const length = file.readUInt16BE(offset + 2);
    if (length < 2 || offset + 2 + length > file.length) break;
    const payload = file.subarray(offset + 4, offset + 2 + length);
    if (marker === JPEG_APP1) {
      if (isXmpPayload(payload))
        parseXmpRecipes(payload.subarray(XMP_HEADER.length).toString('utf8'), found);
      else parseExifRecipes(payload, found);
    }
    offset += 2 + length;
  }
}

function readWebpRecipes(file: Buffer, found: FoundRecipes) {
  for (const chunk of readWebpChunks(file, false)) {
    if (chunk.type === 'EXIF') parseExifRecipes(chunk.data, found);
    else if (chunk.type === 'XMP ') parseXmpRecipes(chunk.data.toString('utf8'), found);
  }
}

export async function extractMetadata(filePath: string): Promise<ImageRecipeMetadata | null> {
  try {
    if (!existsSync(filePath)) return null;
    return extractImageMetadata(readFileSync(filePath), path.extname(filePath));
  } catch {
    return null;
  }
}

/** Detect the format from magic bytes, for dropped files without a trusted name. */
export function sniffImageExtension(file: Buffer): '.png' | '.jpg' | '.webp' | null {
  if (file.subarray(0, 8).equals(PNG_SIGNATURE)) return '.png';
  if (file.subarray(0, 2).equals(JPEG_SOI)) return '.jpg';
  if (
    file.subarray(0, 4).toString('ascii') === 'RIFF' &&
    file.subarray(8, 12).toString('ascii') === 'WEBP'
  )
    return '.webp';
  return null;
}

/** One reader for `cozy` v1, the legacy record, A1111 `parameters` and ComfyUI's `prompt`. */
export function extractImageMetadata(file: Buffer, extension: string): ImageRecipeMetadata | null {
  try {
    const found: FoundRecipes = {};
    const format = imageFormat(extension);
    if (format === 'png') readPngRecipes(file, found);
    else if (format === 'jpeg') readJpegRecipes(file, found);
    else if (format === 'webp') readWebpRecipes(file, found);
    else return null;
    return found.cozy ?? found.legacy ?? found.a1111 ?? found.comfyui ?? null;
  } catch {
    return null;
  }
}
