import { LibraryError } from './errors';

export const MAX_IMAGE_EDGE = 2560;
export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

const PNG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

export function decodeBase64(value: string, maxBytes = MAX_IMAGE_BYTES, minBytes = 8): Buffer {
  if (
    typeof value !== 'string' ||
    value.length < 4 ||
    value.length % 4 !== 0 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(value)
  ) {
    throw new LibraryError('invalid', 'La imagen debe ir en base64, sin espacios ni rutas.');
  }
  const expected =
    (value.length / 4) * 3 - (value.endsWith('==') ? 2 : value.endsWith('=') ? 1 : 0);
  if (expected > maxBytes)
    throw new LibraryError('too_large', 'La imagen supera el tamaño permitido.');
  const bytes = Buffer.from(value, 'base64');
  if (bytes.length !== expected || bytes.length < minBytes) {
    throw new LibraryError('invalid', 'La codificación de la imagen no es válida.');
  }
  return bytes;
}

export function assertImageSignature(bytes: Buffer, mimeType: string): void {
  const ok =
    mimeType === 'image/png'
      ? bytes.subarray(0, 8).equals(PNG)
      : mimeType === 'image/jpeg'
        ? bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
        : mimeType === 'image/gif'
          ? bytes.subarray(0, 6).toString('ascii') === 'GIF87a' ||
            bytes.subarray(0, 6).toString('ascii') === 'GIF89a'
          : mimeType === 'image/webp' &&
            bytes.subarray(0, 4).toString('ascii') === 'RIFF' &&
            bytes.subarray(8, 12).toString('ascii') === 'WEBP';
  if (!ok) throw new LibraryError('invalid', 'El contenido de la imagen no coincide con su tipo.');
}

export function imageSize(bytes: Buffer, mimeType: string): { width: number; height: number } {
  assertImageSignature(bytes, mimeType);
  if (mimeType === 'image/png') {
    if (bytes.length < 24 || bytes.subarray(12, 16).toString('ascii') !== 'IHDR') {
      throw new LibraryError('invalid', 'El PNG no tiene un encabezado válido.');
    }
    return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
  }
  if (mimeType === 'image/gif') {
    return { width: bytes.readUInt16LE(6), height: bytes.readUInt16LE(8) };
  }
  if (mimeType === 'image/jpeg') return jpegSize(bytes);
  return webpSize(bytes);
}

export function assertImageEdge(
  bytes: Buffer,
  mimeType: string,
  maxEdge = MAX_IMAGE_EDGE,
): { width: number; height: number } {
  const size = imageSize(bytes, mimeType);
  if (size.width < 1 || size.height < 1 || size.width > maxEdge || size.height > maxEdge) {
    throw new LibraryError('invalid', `La imagen debe medir entre 1 y ${maxEdge} px por lado.`);
  }
  return size;
}

function jpegSize(bytes: Buffer): { width: number; height: number } {
  let offset = 2;
  while (offset + 9 < bytes.length) {
    if (bytes[offset] !== 0xff) throw new LibraryError('invalid', 'El JPEG está malformado.');
    const marker = bytes[offset + 1];
    if (marker === 0xd8 || marker === 0xd9) {
      offset += 2;
      continue;
    }
    const length = bytes.readUInt16BE(offset + 2);
    if (length < 2 || offset + 2 + length > bytes.length)
      throw new LibraryError('invalid', 'El JPEG está malformado.');
    const startOfFrame = marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);
    if (startOfFrame) {
      return { height: bytes.readUInt16BE(offset + 5), width: bytes.readUInt16BE(offset + 7) };
    }
    offset += 2 + length;
  }
  throw new LibraryError('invalid', 'El JPEG no declara su tamaño.');
}

function webpSize(bytes: Buffer): { width: number; height: number } {
  if (bytes.length < 30) throw new LibraryError('invalid', 'El WebP está malformado.');
  const chunk = bytes.subarray(12, 16).toString('ascii');
  if (chunk === 'VP8X') {
    return { width: 1 + bytes.readUIntLE(24, 3), height: 1 + bytes.readUIntLE(27, 3) };
  }
  if (chunk === 'VP8 ') {
    const start = bytes.indexOf(Buffer.from([0x9d, 0x01, 0x2a]), 20);
    if (start < 0 || start + 7 > bytes.length)
      throw new LibraryError('invalid', 'El WebP está malformado.');
    return {
      width: bytes.readUInt16LE(start + 3) & 0x3fff,
      height: bytes.readUInt16LE(start + 5) & 0x3fff,
    };
  }
  if (chunk === 'VP8L') {
    if (bytes[20] !== 0x2f) throw new LibraryError('invalid', 'El WebP está malformado.');
    const packed = bytes.readUInt32LE(21);
    return { width: (packed & 0x3fff) + 1, height: ((packed >> 14) & 0x3fff) + 1 };
  }
  throw new LibraryError('invalid', 'El WebP no declara su tamaño.');
}
