import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { lstat, readdir, readFile, stat } from 'node:fs/promises';
import {
  EXTENSION_GUIDE_BYTES,
  extensionUsageSchema,
} from '../../../../../packages/shared/src/extensionUsage';
import path from 'node:path';

/** Every file under `root` as forward-slash relative paths, sorted. */
export async function listFiles(root: string): Promise<string[]> {
  const files: string[] = [];
  const walk = async (dir: string, prefix: string) => {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) await walk(path.join(dir, entry.name), relative);
      else if (entry.isFile()) files.push(relative);
    }
  };
  if (existsSync(root)) await walk(root, '');
  return files.sort();
}

export const sha256Hex = (bytes: Uint8Array | string) =>
  createHash('sha256').update(bytes).digest('hex');

/**
 * The hash of an installed extension's files: sha256 over `<sha256>  <path>\n` lines, forward-slash
 * paths sorted. The trust store pins it at Enable; a changed file disables the extension.
 */
export async function hashExtensionFiles(root: string) {
  const lines: string[] = [];
  for (const file of await listFiles(root)) {
    // react-doctor-disable-next-line react-doctor/async-await-in-loop -- One file at a time keeps memory flat for large bundles.
    lines.push(`${sha256Hex(await readFile(path.join(root, ...file.split('/'))))}  ${file}`);
  }
  return sha256Hex(lines.join('\n'));
}

export async function folderBytes(root: string) {
  let total = 0;
  for (const file of await listFiles(root)) {
    // react-doctor-disable-next-line react-doctor/async-await-in-loop -- Sizes are summed in order; folders are small.
    total += (await stat(path.join(root, ...file.split('/')))).size;
  }
  return total;
}

/** A path inside `root`, or null when `relativePath` escapes it. */
export function insideRoot(root: string, relativePath: string) {
  const resolved = path.resolve(root, ...relativePath.split('/'));
  const relative = path.relative(path.resolve(root), resolved);
  return relative && !relative.startsWith('..') && !path.isAbsolute(relative) ? resolved : null;
}

/** Only fixed, non-linked regular files from the installation itself. */
export async function readGuide(root: string, name: 'SKILL.md' | 'usage.json') {
  const file = path.join(root, name);
  const info = await lstat(file).catch(() => null);
  if (!info?.isFile() || info.nlink !== 1 || info.size > EXTENSION_GUIDE_BYTES) return null;
  const bytes = await readFile(file).catch(() => null);
  return bytes && bytes.length <= EXTENSION_GUIDE_BYTES
    ? bytes.toString('utf8').trim() || null
    : null;
}

export async function readUsage(root: string) {
  const text = await readGuide(root, 'usage.json');
  if (!text) return null;
  try {
    return extensionUsageSchema.safeParse(JSON.parse(text)).data ?? null;
  } catch {
    return null;
  }
}
