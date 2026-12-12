import { inflateRawSync } from 'node:zlib';

type RejectZip = (message: string) => never;

interface ZipEntry {
  name: string;
  compression: number;
  crc: number;
  size: number;
  data: Buffer;
}

/** Validate both directories before inflation. ZIP64 and split archives cannot fit this format. */
export function archiveEntries(
  archive: Buffer,
  accept: (name: string) => boolean,
  reject: RejectZip,
): Map<string, ZipEntry> {
  let end = archive.length - 22;
  for (; end >= Math.max(0, archive.length - 65_557); end--) {
    if (
      archive.readUInt32LE(end) === 0x06054b50 &&
      end + 22 + archive.readUInt16LE(end + 20) === archive.length
    )
      break;
  }
  if (end < Math.max(0, archive.length - 65_557)) reject('Invalid ZIP archive.');
  const count = archive.readUInt16LE(end + 10);
  const centralSize = archive.readUInt32LE(end + 12);
  const centralStart = archive.readUInt32LE(end + 16);
  if (
    archive.readUInt32LE(end + 4) !== 0 ||
    archive.readUInt16LE(end + 8) !== count ||
    count > 20_001 ||
    centralStart + centralSize !== end
  )
    reject('Unsupported ZIP directory.');
  const entries = new Map<string, ZipEntry>();
  const regions: { start: number; end: number }[] = [];
  let cursor = centralStart;
  for (let index = 0; index < count; index++) {
    if (cursor + 46 > end || archive.readUInt32LE(cursor) !== 0x02014b50)
      reject('Invalid ZIP entry.');
    const flags = archive.readUInt16LE(cursor + 8);
    const compression = archive.readUInt16LE(cursor + 10);
    const crc = archive.readUInt32LE(cursor + 16);
    const compressedSize = archive.readUInt32LE(cursor + 20);
    const size = archive.readUInt32LE(cursor + 24);
    const nameLength = archive.readUInt16LE(cursor + 28);
    const next =
      cursor +
      46 +
      nameLength +
      archive.readUInt16LE(cursor + 30) +
      archive.readUInt16LE(cursor + 32);
    if (next > end) reject('Truncated ZIP directory.');
    const nameBytes = archive.subarray(cursor + 46, cursor + 46 + nameLength);
    const name = nameBytes.toString('utf8');
    const permissions = archive.readUInt32LE(cursor + 38);
    if (!accept(name)) reject('Archive contains an unsupported path.');
    if (entries.has(name) || !nameBytes.equals(Buffer.from(name)))
      reject('Duplicate or invalid ZIP name.');
    const kind = (permissions >>> 16) & 0o170000;
    if (kind !== 0 && kind !== 0o100000 && !(name.endsWith('/') && kind === 0o040000))
      reject('Archive cannot contain links or special files.');
    if ((permissions & 0x10) !== 0 && !name.endsWith('/')) reject('Invalid ZIP directory entry.');
    if (
      (flags & ~0x808) !== 0 ||
      ![0, 8].includes(compression) ||
      archive.readUInt16LE(cursor + 34) !== 0
    )
      reject('Unsupported ZIP encoding.');
    const local = archive.readUInt32LE(cursor + 42);
    if (local + 30 > centralStart || archive.readUInt32LE(local) !== 0x04034b50)
      reject('Invalid ZIP local header.');
    const localNameLength = archive.readUInt16LE(local + 26);
    const dataStart = local + 30 + localNameLength + archive.readUInt16LE(local + 28);
    const dataEnd = dataStart + compressedSize;
    if (
      dataEnd > centralStart ||
      archive.readUInt16LE(local + 6) !== flags ||
      archive.readUInt16LE(local + 8) !== compression ||
      !archive.subarray(local + 30, local + 30 + localNameLength).equals(nameBytes)
    )
      reject('ZIP headers disagree.');
    let regionEnd = dataEnd;
    if (flags & 8) {
      const descriptor =
        dataEnd +
        (dataEnd + 4 <= centralStart && archive.readUInt32LE(dataEnd) === 0x08074b50 ? 4 : 0);
      if (
        descriptor + 12 > centralStart ||
        archive.readUInt32LE(descriptor) !== crc ||
        archive.readUInt32LE(descriptor + 4) !== compressedSize ||
        archive.readUInt32LE(descriptor + 8) !== size
      )
        reject('Invalid ZIP data descriptor.');
      regionEnd = descriptor + 12;
    } else if (
      archive.readUInt32LE(local + 14) !== crc ||
      archive.readUInt32LE(local + 18) !== compressedSize ||
      archive.readUInt32LE(local + 22) !== size
    )
      reject('ZIP headers disagree.');
    if (name.endsWith('/') && (size !== 0 || compressedSize !== 0 || crc !== 0))
      reject('Invalid ZIP directory.');
    regions.push({ start: local, end: regionEnd });
    entries.set(name, { name, compression, crc, size, data: archive.subarray(dataStart, dataEnd) });
    cursor = next;
  }
  if (cursor !== end) reject('Invalid ZIP directory length.');
  let offset = 0;
  for (const region of regions.sort((a, b) => a.start - b.start)) {
    if (region.start !== offset) reject('Overlapping or unlisted ZIP entries.');
    offset = region.end;
  }
  if (offset !== centralStart) reject('Unlisted ZIP contents.');
  return entries;
}

/** Native inflation bounds actual output, including when the central-directory size is forged. */
export function readEntry(entry: ZipEntry, limit: number, reject: RejectZip): Buffer {
  if (entry.size > limit || limit <= 0) reject('Expanded archive exceeds the size limit.');
  let bytes: Buffer;
  try {
    bytes =
      entry.compression === 0 ? entry.data : inflateRawSync(entry.data, { maxOutputLength: limit });
  } catch {
    reject('ZIP entry cannot be decompressed within the size limit.');
  }
  if (bytes.length > limit || bytes.length !== entry.size) reject('Invalid expanded ZIP size.');
  if (Bun.hash.crc32(bytes) !== entry.crc) reject('ZIP CRC-32 mismatch.');
  return bytes;
}
