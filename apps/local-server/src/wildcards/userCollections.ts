// User Wildcard Collections (ADR 0021): plain `.txt` lists under `<Studio Data Folder>/Wildcards/`.
// Each first-level folder is one collection; its folders are categories; each `.txt` is one list.
// Editing and transfer validate the physical files separately from this read-only index.
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, readdirSync, type Stats } from 'node:fs';
import path from 'node:path';
import {
  WILDCARD_MAX_ENTRIES_PER_SOURCE,
  WILDCARD_MAX_FILE_BYTES,
  WILDCARD_MAX_FOLDER_DEPTH,
  WILDCARD_MAX_LISTS_PER_SOURCE,
} from '../../../../packages/shared/src/wildcards/limits';
import {
  normalizedListText,
  parseListText,
} from '../../../../packages/shared/src/wildcards/listText';
import { normalizeListId, wildcardListId } from '../../../../packages/shared/src/wildcards/syntax';
import type {
  WildcardEntry,
  WildcardList,
  WildcardListKind,
  WildcardSourceKind,
} from '../../../../packages/shared/src/wildcards/types';
import { isRecord } from '../../../../packages/shared/src/types';

export const WILDCARDS_FOLDER_NAME = 'Wildcards';

export interface WildcardSkip {
  /** Collection folder, or `collection/relative/path.txt`. */
  path: string;
  reason: string;
}

export interface WildcardSourceScan {
  id: string;
  kind: WildcardSourceKind;
  title: string;
  description: string | null;
  /** The extension version; null for a user collection. */
  version: string | null;
  /** The style pack id of a pack source, as preset manifests name it. */
  packId: string | null;
  /** Pack order: lower first. User collections order by `changedAt` instead. */
  order: number;
  /** Newest change of any list in the collection; newer collections win a short token. */
  changedAt: number;
  lists: WildcardList[];
  skipped: WildcardSkip[];
}

interface ListOptions {
  tags?: boolean;
  title?: string;
  description?: string;
  kind?: WildcardListKind;
}

export function collectionSlug(folderName: string): string {
  return folderName
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

export function listHash(entries: readonly WildcardEntry[]): string {
  return createHash('sha256').update(normalizedListText(entries)).digest('hex').slice(0, 16);
}

function safeStat(target: string): Stats | null {
  try {
    return lstatSync(target);
  } catch {
    return null;
  }
}

function safeReadDir(target: string) {
  try {
    return readdirSync(target, { withFileTypes: true });
  } catch {
    return [];
  }
}

function readCollectionOptions(folder: string, skipped: WildcardSkip[], label: string) {
  const file = path.join(folder, 'collection.json');
  const stat = safeStat(file);
  if (!stat?.isFile()) return { title: null, description: null, lists: {} };
  try {
    if (stat.size > WILDCARD_MAX_FILE_BYTES)
      throw new Error('collection.json is larger than 1 MiB.');
    const value: unknown = JSON.parse(readFileSync(file, 'utf8').replace(/^﻿/, ''));
    if (!isRecord(value)) throw new Error('collection.json is not an object.');
    const lists: Record<string, ListOptions> = {};
    if (isRecord(value.lists))
      for (const [key, options] of Object.entries(value.lists)) {
        if (!isRecord(options)) continue;
        lists[normalizeListId(key)] = {
          tags: options.tags === true,
          ...(typeof options.title === 'string' && { title: options.title.slice(0, 120) }),
          ...(typeof options.description === 'string' && {
            description: options.description.slice(0, 300),
          }),
          ...((options.kind === 'list' || options.kind === 'template') && { kind: options.kind }),
        };
      }
    return {
      title: typeof value.title === 'string' ? value.title.slice(0, 120) : null,
      description: typeof value.description === 'string' ? value.description.slice(0, 300) : null,
      lists,
    };
  } catch (error) {
    skipped.push({
      path: `${label}/collection.json`,
      reason: error instanceof Error ? error.message : 'collection.json could not be read.',
    });
    return { title: null, description: null, lists: {} };
  }
}

/** `.txt` files below a folder, at most 8 levels deep, sorted for a stable order. */
export function listFiles(
  root: string,
  depth = 0,
  prefix = '',
): { relative: string; stat: Stats }[] {
  if (depth > WILDCARD_MAX_FOLDER_DEPTH) return [];
  const result: { relative: string; stat: Stats }[] = [];
  const children = safeReadDir(root).sort((a, b) => a.name.localeCompare(b.name));
  for (const child of children) {
    if (child.name.startsWith('.')) continue;
    const relative = prefix ? `${prefix}/${child.name}` : child.name;
    const full = path.join(root, child.name);
    if (child.isDirectory()) result.push(...listFiles(full, depth + 1, relative));
    else if (child.isFile() && child.name.toLowerCase().endsWith('.txt')) {
      const stat = safeStat(full);
      if (stat?.isFile()) result.push({ relative, stat });
    }
  }
  return result;
}

function fingerprint(stat: Stats) {
  return [stat.ino, stat.ctimeMs, stat.mtimeMs, stat.size].join('|');
}

type CachedList = {
  signature: string;
  entries: WildcardEntry[];
  truncated: boolean;
  hash: string;
};

/** One line per collection folder and list file; it changes when any of them changes. */
export function wildcardFolderSignature(wildcardsDir: string): string {
  const parts: string[] = [];
  for (const folder of safeReadDir(wildcardsDir)) {
    if (!folder.isDirectory() || folder.name.startsWith('.')) continue;
    const root = path.join(wildcardsDir, folder.name);
    const options = safeStat(path.join(root, 'collection.json'));
    parts.push(`${folder.name}|${options?.mtimeMs ?? 0}`);
    for (const { relative, stat } of listFiles(root))
      parts.push(`${folder.name}/${relative}|${fingerprint(stat)}`);
  }
  return parts.join('\n');
}

/** Reads every collection. A file or collection over a limit is skipped with its reason. */
export function scanUserCollections(
  wildcardsDir: string,
  previous?: ReadonlyMap<string, CachedList>,
): {
  sources: WildcardSourceScan[];
  skipped: WildcardSkip[];
  cache: Map<string, CachedList>;
} {
  const cache = new Map<string, CachedList>();
  const sources: WildcardSourceScan[] = [];
  const skipped: WildcardSkip[] = [];
  const folders = safeReadDir(wildcardsDir)
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
    .sort((a, b) => a.name.localeCompare(b.name));
  for (const folder of folders) {
    const slug = collectionSlug(folder.name);
    const id = `user.${slug}`;
    if (!slug || sources.some((source) => source.id === id)) {
      skipped.push({
        path: folder.name,
        reason: slug
          ? `Another collection already uses the id ${id}. Rename one folder.`
          : 'The folder name has no letters or digits.',
      });
      continue;
    }
    const root = path.join(wildcardsDir, folder.name);
    const sourceSkips: WildcardSkip[] = [];
    const options = readCollectionOptions(root, sourceSkips, folder.name);
    const lists: WildcardList[] = [];
    let entryTotal = 0;
    let changedAt = safeStat(root)?.mtimeMs ?? 0;
    for (const { relative, stat } of listFiles(root)) {
      const label = `${folder.name}/${relative}`;
      changedAt = Math.max(changedAt, stat.mtimeMs);
      const listPath = normalizeListId(relative);
      if (!listPath) continue;
      if (lists.length >= WILDCARD_MAX_LISTS_PER_SOURCE) {
        sourceSkips.push({ path: label, reason: 'The collection has more than 2,000 lists.' });
        continue;
      }
      if (stat.size > WILDCARD_MAX_FILE_BYTES) {
        sourceSkips.push({ path: label, reason: 'The file is larger than 1 MiB.' });
        continue;
      }
      if (lists.some((list) => list.path === listPath)) {
        sourceSkips.push({
          path: label,
          reason: `Another file already makes the list ${listPath}.`,
        });
        continue;
      }
      const signature = fingerprint(stat);
      let parsed = previous?.get(label);
      if (parsed?.signature !== signature) {
        try {
          const { entries, truncated } = parseListText(
            readFileSync(path.join(root, relative), 'utf8'),
          );
          parsed = { signature, entries, truncated, hash: listHash(entries) };
        } catch {
          sourceSkips.push({ path: label, reason: 'The file could not be read.' });
          continue;
        }
      }
      if (entryTotal + parsed.entries.length > WILDCARD_MAX_ENTRIES_PER_SOURCE) {
        sourceSkips.push({ path: label, reason: 'The collection has more than 200,000 entries.' });
        continue;
      }
      if (parsed.truncated)
        sourceSkips.push({ path: label, reason: 'Only the first 10,000 entries are used.' });
      entryTotal += parsed.entries.length;
      cache.set(label, parsed);
      const listOptions = options.lists[listPath] ?? {};
      lists.push({
        id: wildcardListId(id, listPath),
        source: id,
        path: listPath,
        title: listOptions.title ?? listPath.split('/').at(-1)!,
        description: listOptions.description ?? null,
        kind: listOptions.kind ?? 'list',
        tags: listOptions.tags === true,
        entryCount: parsed.entries.length,
        listHash: parsed.hash,
        sourceVersion: null,
        entries: parsed.entries,
      });
    }
    sources.push({
      id,
      kind: 'user',
      title: options.title ?? folder.name,
      description: options.description,
      version: null,
      packId: null,
      order: 0,
      changedAt,
      lists,
      skipped: sourceSkips,
    });
  }
  return { sources, skipped, cache };
}
