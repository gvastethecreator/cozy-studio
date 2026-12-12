import { randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, open, realpath } from 'node:fs/promises';
import path from 'node:path';
import type { ExtensionImageFile } from '../../../../../packages/shared/src/extensionApi/images';
import { isSafeExtensionPath } from '../../../../../packages/shared/src/extensionApi/manifest';
import { insideRoot } from './files';
import { ExtensionHostError } from './supervisor';

export const MAX_IMAGE_BYTES = 32 * 1024 * 1024;

const reject = () => {
  throw new ExtensionHostError(
    'invalid_arguments',
    'The image file is unavailable or unsafe.',
    400,
  );
};

async function directory(dir: string) {
  const info = await lstat(dir);
  if (!info.isDirectory() || info.isSymbolicLink()) reject();
}

// Inspect components, not just the final real path. Even a link pointing back into the tree is
// invalid. Disallow ADS, reserved devices, and Windows aliases such as a trailing space or dot.
async function checkedPath(root: string, file: string) {
  if (!isSafeExtensionPath(file)) reject();
  const parts = file.split('/');
  if (
    parts.length > 32 ||
    parts.some((part) => /[. ]$|^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(part))
  )
    reject();
  const absolute = insideRoot(root, file);
  if (!absolute) return reject();
  await directory(path.dirname(root));
  await directory(root);
  let dir = root;
  for (const part of parts.slice(0, -1)) {
    dir = path.join(dir, part);
    await directory(dir);
  }
  return absolute;
}

export async function readImageFile(root: string, file: string, remainingBytes: number) {
  const absolute = await checkedPath(root, file);
  const before = await lstat(absolute, { bigint: true });
  if (
    !before.isFile() ||
    before.nlink !== 1n ||
    before.size <= 0n ||
    before.size > BigInt(Math.min(remainingBytes, MAX_IMAGE_BYTES))
  )
    reject();
  const descriptor = await open(
    absolute,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    const opened = await descriptor.stat({ bigint: true });
    if (
      !opened.isFile() ||
      opened.nlink !== 1n ||
      opened.dev !== before.dev ||
      opened.ino !== before.ino ||
      opened.size !== before.size ||
      path.relative(await realpath(root), await realpath(absolute)) !==
        file.split('/').join(path.sep)
    )
      reject();
    // Do not readFile(): growth after the stat must not allocate beyond the checked length.
    const bytes = Buffer.alloc(Number(opened.size));
    for (let offset = 0; offset < bytes.length;) {
      const read = await descriptor.read(bytes, offset, bytes.length - offset, offset);
      if (!read.bytesRead) reject();
      offset += read.bytesRead;
    }
    const after = await descriptor.stat({ bigint: true });
    if (after.size !== opened.size || after.ctimeNs !== opened.ctimeNs || after.nlink !== 1n)
      reject();
    return bytes;
  } finally {
    await descriptor.close();
  }
}

export async function saveImageFile(
  dataDir: string,
  bytes: Buffer,
  width: number,
  height: number,
  format: 'png' | 'webp' | 'gif',
  checkGrant: () => void,
): Promise<ExtensionImageFile> {
  if (bytes.length > MAX_IMAGE_BYTES) reject();
  const file = 'image-' + randomUUID() + '.' + format;
  const absolute = await checkedPath(dataDir, file);
  checkGrant();
  const descriptor = await open(absolute, 'wx', 0o600);
  try {
    await directory(dataDir);
    if (path.relative(await realpath(dataDir), await realpath(absolute)) !== file) reject();
    checkGrant();
    await descriptor.writeFile(bytes);
  } finally {
    await descriptor.close();
  }
  return { file, width, height, mimeType: `image/${format}`, bytes: bytes.length };
}
