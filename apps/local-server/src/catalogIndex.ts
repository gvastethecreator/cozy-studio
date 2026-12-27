import { createHash, randomUUID } from 'node:crypto';
import { copyFileSync, constants, existsSync, lstatSync, renameSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { getDb } from './db/connection';
import { resolveLibraryPath } from './library';
import { resolveStudioDataRoot } from './config';
import { authoringSharp } from './sharpAuthoringAdapter';
import { isPathInside } from './pathContainment';

interface Entry {
  id: string;
  file: string;
  root: string;
  hash: string | null;
}
const CATALOG = `SELECT i.id, i.file_path AS file,l.path AS root,i.content_sha256 AS hash
 FROM catalog_images i JOIN libraries l ON i.library_id=l.id
 WHERE i.is_deleted=0 AND COALESCE(i.workspace_id,'default')=?`;

export const SEARCH_ID = 'cozy.image-search';
export function previousIndex() {
  return resolveLibraryPath('library.sqlite') + '.semantic.sqlite';
}
export function searchFile(dir = path.join(resolveStudioDataRoot(), 'ExtensionData', SEARCH_ID)) {
  return path.join(
    dir,
    createHash('sha256').update(resolveLibraryPath('library.sqlite')).digest('hex') + '.sqlite',
  );
}
export function searchStore(id: string, dir: string) {
  const file = searchFile(dir);
  const previous = previousIndex();
  const migrate = id === SEARCH_ID;
  if (migrate && previous && existsSync(previous) && !existsSync(file)) {
    const info = lstatSync(previous);
    if (!info.isFile() || info.nlink !== 1) throw Error('Invalid previous index');
    // An interrupted copy cannot become the active index.
    const stage = file + '.' + randomUUID() + '.partial';
    copyFileSync(previous, stage, constants.COPYFILE_EXCL);
    renameSync(stage, file);
  }
  return { file, previousAssets: migrate ? path.join(resolveStudioDataRoot(), 'semantic') : null };
}

function entry(workspace: string, id: string) {
  return getDb()
    .query(CATALOG + ' AND i.id=?')
    .get(workspace, id) as Entry | null;
}
export async function indexPage(workspace: string, cursor: unknown) {
  if (typeof cursor === 'string') {
    const row = entry(workspace, cursor);
    return row ? [{ id: row.id, stamp: await fingerprint(row) }] : [];
  }
  if (typeof cursor !== 'number' || !Number.isSafeInteger(cursor) || cursor < 0)
    throw Error('Invalid offset');
  const rows = getDb()
    .query(CATALOG + " ORDER BY i.origin != 'input', i.id LIMIT 128 OFFSET ?")
    .all(workspace, cursor) as Entry[];
  return Promise.all(rows.map(async (row) => ({ id: row.id, stamp: await fingerprint(row) })));
}

export async function rgb(workspace: string, id: string, edge: unknown) {
  if (typeof edge !== 'number' || !Number.isInteger(edge) || edge < 16 || edge > 512)
    throw Error('Invalid size');
  const row = entry(workspace, id);
  if (!row || !(await fingerprint(row))) return null;
  // Resize in the decoder pipeline, before materializing RGB. Progressive and interlaced
  // images can still buffer a full frame, so keep the original ceiling for those.
  const image = authoringSharp(row.file, { limitInputPixels: 100_000_000, sequentialRead: true });
  const meta = await image.metadata().catch(() => null);
  if (!meta) return null;
  if (
    meta.width * meta.height > 64 * 1024 * 1024 &&
    (meta.isProgressive ||
      meta.depth !== 'uchar' ||
      (meta.pages ?? 1) > 1 ||
      !['png', 'jpeg', 'webp'].includes(meta.format))
  )
    return null;
  return image
    .rotate()
    .resize(edge, edge, { fit: 'fill', kernel: 'linear' })
    .removeAlpha()
    .toColourspace('srgb')
    .raw()
    .toBuffer()
    .catch(() => null);
}

// The catalog hash accounts for managed rewrites. Disk identity also catches replaced or
// modified files before a catalog refresh, including old entries without a content digest.
async function fingerprint(row: Entry) {
  try {
    if (
      !path.isAbsolute(row.file) ||
      !path.isAbsolute(row.root) ||
      !isPathInside(row.root, row.file)
    )
      return null;
    const s = await stat(row.file, { bigint: true });
    if (!s.isFile()) return null;
    return [row.hash, s.dev, s.ino, s.size, s.ctimeNs, s.mtimeNs].join(':');
  } catch {
    return null;
  }
}
