// Where a code extension's model files may live (ADR 0016 → `ctx.runtime`): Studio's own data
// folder by default, or a folder the user picks, shown with the free space of its drive. Never
// inside a Studio Library, never a network path, and always outside the extension's own data
// folder, so the extension cannot replace the engine Studio runs.
import { existsSync, readdirSync, statfsSync } from 'node:fs';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { ExtensionRuntimeFolderOption } from '../../../../../../packages/shared/src/extensionApi/runtime';
import { RuntimeError } from './errors';

/** Free space a folder must keep after the download. */
export const DISK_MARGIN_BYTES = 2 * 1024 ** 3;
const SUGGESTED_NAME = 'Cozy Studio Models';

export interface DiskSpace {
  freeBytes: number;
  totalBytes: number;
}

/** Free and total bytes of the drive of `folder`, from the nearest parent that exists. */
export function diskSpace(folder: string): DiskSpace | null {
  let current = path.resolve(folder);
  for (;;) {
    if (existsSync(current)) {
      try {
        const stats = statfsSync(current);
        return {
          freeBytes: Number(stats.bavail) * Number(stats.bsize),
          totalBytes: Number(stats.blocks) * Number(stats.bsize),
        };
      } catch {
        return null;
      }
    }
    const parent = path.dirname(current);
    if (parent === current) return null;
    current = parent;
  }
}

const sameOrInside = (child: string, parent: string) => {
  const relative = path.relative(path.resolve(parent), path.resolve(child));
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
};
const folderKey = (value: string) =>
  process.platform === 'win32' ? path.resolve(value).toLowerCase() : path.resolve(value);

/**
 * Checks a folder the user or an agent chose, without writing anything. `filesDir` is the folder
 * Studio will write (`<folder>/<extension id>`); neither may overlap a Library.
 */
export function checkFolder(folder: string, filesDir: string, protectedRoots: readonly string[]) {
  if (
    typeof folder !== 'string' ||
    folder.length > 400 ||
    folder.includes('\0') ||
    !path.isAbsolute(folder) ||
    // A network share can vanish mid-run and is slow for multi-GB files.
    /^[\\/]{2}/.test(folder)
  )
    throw new RuntimeError('folder_invalid');
  for (const root of protectedRoots.filter(Boolean))
    if (sameOrInside(filesDir, root) || sameOrInside(root, filesDir))
      throw new RuntimeError('folder_in_library');
}

/** Creates the folder and proves Studio can write to it. */
export async function ensureWritable(dir: string) {
  try {
    await mkdir(dir, { recursive: true });
    const probe = path.join(dir, `.cozy-write-check-${process.pid}`);
    await writeFile(probe, '');
    await rm(probe, { force: true });
  } catch {
    throw new RuntimeError('folder_not_writable');
  }
}

/** Drive or volume roots worth offering, each with a suggested folder. */
function candidateRoots(): { label: string; folder: string }[] {
  const home = os.homedir();
  if (process.platform === 'win32') {
    const roots: { label: string; folder: string }[] = [];
    for (let code = 67; code <= 90; code += 1) {
      const drive = `${String.fromCharCode(code)}:\\`;
      if (existsSync(drive))
        roots.push({ label: drive.slice(0, 2), folder: path.join(drive, SUGGESTED_NAME) });
    }
    return roots;
  }
  const roots = [{ label: 'Home', folder: path.join(home, SUGGESTED_NAME) }];
  const mounts =
    process.platform === 'darwin'
      ? ['/Volumes']
      : ['/mnt', `/media/${os.userInfo().username}`, `/run/media/${os.userInfo().username}`];
  for (const base of mounts) {
    let names: string[] = [];
    try {
      names = readdirSync(base);
    } catch {
      continue;
    }
    for (const name of names.slice(0, 20)) {
      const mount = path.join(base, name);
      // macOS lists the startup disk in /Volumes as a link to `/`: Home covers it.
      if (process.platform === 'darwin' && path.resolve(mount) === '/') continue;
      roots.push({ label: mount, folder: path.join(mount, SUGGESTED_NAME) });
    }
  }
  return roots;
}

/** The default folder, the current one and one folder per drive, with free space. */
export function folderOptions(input: {
  defaultFolder: string;
  currentFolder: string;
  neededBytes: number;
  extensionId: string;
  protectedRoots: readonly string[];
}): ExtensionRuntimeFolderOption[] {
  const seen = new Set<string>();
  const options: ExtensionRuntimeFolderOption[] = [];
  const add = (folder: string, label: string, isDefault: boolean) => {
    const key = folderKey(folder);
    if (seen.has(key)) return;
    seen.add(key);
    try {
      checkFolder(folder, path.join(folder, input.extensionId), input.protectedRoots);
    } catch {
      return;
    }
    const space = diskSpace(folder);
    options.push({
      path: folder,
      label,
      freeBytes: space?.freeBytes ?? null,
      totalBytes: space?.totalBytes ?? null,
      isDefault,
      current: key === folderKey(input.currentFolder),
      fits: space !== null && space.freeBytes >= input.neededBytes + DISK_MARGIN_BYTES,
    });
  };
  add(input.defaultFolder, 'Studio', true);
  add(input.currentFolder, path.parse(input.currentFolder).root || input.currentFolder, false);
  for (const root of candidateRoots()) add(root.folder, root.label, false);
  return options;
}
