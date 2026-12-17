// The "Starter" collection that ships with Studio (`starter/` beside this file). Nothing is written
// until the user or an agent asks; then only the missing files are copied into the user's folder.
import { readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { normalizeListId } from '../../../../packages/shared/src/wildcards/syntax';
import type { WildcardStarterResult } from '../../../../packages/shared/src/wildcards/types';
import type { WildcardIndex } from './index';
import { collectionSlug, listFiles } from './userCollections';
import { readText, safeFolder } from './userLists';

const STARTER_DIR = path.join(import.meta.dirname, 'starter');
const STARTER_FOLDER = 'starter';

/** Never overwrites: a list the user edited stays, and so does one with another letter case. */
export function addStarterLists(index: WildcardIndex): WildcardStarterResult {
  const root = index.folder();
  safeFolder(path.dirname(root), path.basename(root), true);
  const existing = readdirSync(root, { withFileTypes: true }).find(
    (entry) => entry.isDirectory() && collectionSlug(entry.name) === STARTER_FOLDER,
  );
  const folder = safeFolder(root, existing?.name ?? STARTER_FOLDER, true);
  const present = new Set(listFiles(folder).map((file) => normalizeListId(file.relative)));
  const copy = (relative: string) => {
    const parts = relative.split('/');
    let target = folder;
    for (const part of parts.slice(0, -1)) target = safeFolder(target, part, true);
    try {
      writeFileSync(path.join(target, parts.at(-1)!), readText(path.join(STARTER_DIR, relative)), {
        flag: 'wx',
      });
      return true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') return false;
      throw error;
    }
  };
  let added = 0;
  let kept = 0;
  for (const { relative } of listFiles(STARTER_DIR)) {
    if (!present.has(normalizeListId(relative)) && copy(relative)) added += 1;
    else kept += 1;
  }
  copy('collection.json');
  index.refreshUserFiles();
  return { source: `user.${STARTER_FOLDER}`, added, kept };
}
