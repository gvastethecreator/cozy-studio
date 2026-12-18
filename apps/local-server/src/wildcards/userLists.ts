import { createHash, randomUUID } from 'node:crypto';
import {
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { isRecord } from '../../../../packages/shared/src/types';
import {
  WILDCARD_MAX_ENTRIES_PER_SOURCE,
  WILDCARD_MAX_FILE_BYTES,
  WILDCARD_MAX_FOLDER_DEPTH,
  WILDCARD_MAX_LISTS_PER_SOURCE,
} from '../../../../packages/shared/src/wildcards/limits';
import { serverText, type ServerText } from '../../../../packages/shared/src/serverMessages';
import { parseListText } from '../../../../packages/shared/src/wildcards/listText';
import { normalizeListId, wildcardListId } from '../../../../packages/shared/src/wildcards/syntax';
import type {
  WildcardListText,
  WildcardSaveResult,
} from '../../../../packages/shared/src/wildcards/types';
import { collectionSlug, listFiles } from './userCollections';
import type { WildcardIndex } from './index';

export class WildcardFileError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 403 | 404 | 409 | 413 = 400,
    readonly code = 'wildcard_invalid',
    /** What the page shows in its own language; the message stays English for agents. */
    readonly text?: ServerText,
  ) {
    super(message);
  }

  /** The imported file that failed, relative to what the person picked. */
  file?: string;
}

function conflict(): never {
  throw new WildcardFileError(
    'This list changed. Reload it or save a copy under a new name.',
    409,
    'wildcard_revision_conflict',
    serverText('wildcard.changed'),
  );
}

const stat = (file: string) => lstatSync(file, { throwIfNoEntry: false });

/** Never create through a symlink, junction or a file in place of a directory. */
export function safeFolder(parent: string, name: string, create = false): string {
  const folder = path.join(parent, name);
  const info = stat(folder);
  if (info && (!info.isDirectory() || info.isSymbolicLink()))
    throw new WildcardFileError(
      'Use a regular folder without links.',
      undefined,
      undefined,
      serverText('wildcard.folder'),
    );
  if (!info && create) mkdirSync(folder);
  return folder;
}

export function checkSegment(name: string) {
  if (
    !/^[\p{L}\p{N}_ .-]+$/u.test(name) ||
    name.length > 240 ||
    name !== name.trim() ||
    name.startsWith('.') ||
    name.endsWith('.') ||
    /^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(name)
  )
    throw new WildcardFileError(
      'Use a plain folder or list name without special characters.',
      400,
      'wildcard_invalid',
      serverText('wildcard.name'),
    );
}

export function listPath(value: string) {
  const parts = value.split('/');
  if (parts.length > WILDCARD_MAX_FOLDER_DEPTH + 1)
    throw new WildcardFileError(
      'A list can have up to 8 folders.',
      400,
      'wildcard_invalid',
      serverText('wildcard.depth'),
    );
  parts.forEach(checkSegment);
  const normalized = normalizeListId(value);
  const leaf = normalized.split('/').at(-1)!;
  checkSegment(leaf);
  if (leaf.endsWith('.txt'))
    throw new WildcardFileError(
      'Use the list name without a second .txt suffix.',
      undefined,
      undefined,
      serverText('wildcard.suffix'),
    );
  return normalized;
}

/** A name creates a collection. Only an exact user source id selects an existing one. */
export function userCollection(root: string, name: string, createOnly = false) {
  safeFolder(path.dirname(root), path.basename(root));
  const existing = name.startsWith('user.');
  if (existing && createOnly)
    throw new WildcardFileError(
      'Choose a new collection name, not a source id.',
      undefined,
      undefined,
      serverText('wildcard.source'),
    );
  if (!existing) {
    checkSegment(name);
    if (name.includes('.'))
      throw new WildcardFileError(
        'Use a new collection name without dots.',
        400,
        'wildcard_invalid',
        serverText('wildcard.collectionName'),
      );
  }
  const slug = existing ? name.slice(5) : collectionSlug(name);
  if (!slug || collectionSlug(slug) !== slug)
    throw new WildcardFileError(
      'Choose a collection name containing letters or numbers.',
      400,
      'wildcard_invalid',
      serverText('wildcard.collectionName'),
    );
  const matches = stat(root)
    ? readdirSync(root, { withFileTypes: true }).filter(
        (entry) =>
          entry.isDirectory() && !entry.name.startsWith('.') && collectionSlug(entry.name) === slug,
      )
    : [];
  if (existing && !matches.length)
    throw new WildcardFileError(
      'Unknown user collection.',
      404,
      'wildcard_collection_unknown',
      serverText('wildcard.missingCollection'),
    );
  if (matches.length > 1 || (!existing && matches.length))
    throw new WildcardFileError(
      'That collection name is already in use.',
      409,
      'wildcard_collection_conflict',
      serverText('wildcard.exists'),
    );
  const folder = safeFolder(root, matches[0]?.name ?? name);
  return { folder, source: 'user.' + slug, existing };
}

export function checkedText(bytes: Uint8Array) {
  if (bytes.length > WILDCARD_MAX_FILE_BYTES)
    throw new WildcardFileError(
      'A list can contain up to 1 MiB.',
      413,
      'wildcard_too_large',
      serverText('wildcard.tooLarge'),
    );
  try {
    const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
    if (!text.includes('\0')) return text;
  } catch {
    /* Report a format error without a local file path. */
  }
  throw new WildcardFileError(
    'Use a UTF-8 text file without null bytes.',
    400,
    'wildcard_invalid',
    serverText('wildcard.encoding'),
  );
}

export function readText(file: string) {
  const info = stat(file);
  if (!info?.isFile() || info.nlink !== 1)
    throw new WildcardFileError(
      'Use a regular file without links.',
      undefined,
      undefined,
      serverText('wildcard.file'),
    );
  if (info.size > WILDCARD_MAX_FILE_BYTES)
    throw new WildcardFileError(
      'A file exceeds 1 MiB.',
      413,
      undefined,
      serverText('wildcard.fileSize'),
    );
  return checkedText(readFileSync(file));
}

export function checkedEntries(text: string) {
  if (Buffer.byteLength(text) > WILDCARD_MAX_FILE_BYTES)
    throw new WildcardFileError(
      'A list can contain up to 1 MiB.',
      413,
      'wildcard_too_large',
      serverText('wildcard.tooLarge'),
    );
  const parsed = parseListText(text);
  if (
    text.includes('\0') ||
    /\r(?!\n)/.test(text) ||
    parsed.skipped ||
    parsed.truncated ||
    !parsed.entries.length ||
    parsed.entries.some((entry) => !Number.isFinite(entry.weight))
  )
    throw new WildcardFileError(
      'Use 1 to 10,000 entries of up to 300 characters each, with positive weights.',
      400,
      'wildcard_invalid',
      serverText('wildcard.entries'),
    );
  return parsed.entries.length;
}

export function checkTotals(lists: number, entries: number) {
  if (lists > WILDCARD_MAX_LISTS_PER_SOURCE || entries > WILDCARD_MAX_ENTRIES_PER_SOURCE)
    throw new WildcardFileError(
      'A collection can contain up to 2,000 lists and 200,000 entries.',
      413,
      'wildcard_too_large',
      serverText('wildcard.totals'),
    );
}

function revision(text: string) {
  return createHash('sha256').update(text).digest('hex');
}

function target(root: string, collection: string, requested: string) {
  const { folder, source } = userCollection(root, collection);
  const key = listPath(requested);
  const files = listFiles(folder);
  const matches = files.filter((entry) => normalizeListId(entry.relative) === key);
  if (matches.length > 1)
    throw new WildcardFileError(
      'Two files have the same normalized list name.',
      409,
      undefined,
      serverText('wildcard.same'),
    );
  const relative = matches[0]?.relative ?? key + '.txt';
  return {
    folder,
    file: path.join(folder, relative),
    relative,
    exists: matches.length > 0,
    identity: { source, path: key, id: wildcardListId(source, key) },
  };
}

export function readUserList(root: string, id: string): WildcardListText {
  const split = id.indexOf(':');
  if (split < 6 || !id.startsWith('user.'))
    throw new WildcardFileError(
      'Choose a user list by its complete id.',
      undefined,
      undefined,
      serverText('wildcard.id'),
    );
  const { file, exists, identity } = target(root, id.slice(0, split), id.slice(split + 1));
  if (!exists)
    throw new WildcardFileError(
      'Unknown user list.',
      404,
      'wildcard_unknown',
      serverText('wildcard.missingList'),
    );
  const text = readText(file);
  return { ...identity, text, revision: revision(text) };
}

function replace(
  root: string,
  file: string,
  source: string,
  relative: string,
  expected: string,
  text: string,
) {
  const previous = readText(file);
  if (revision(previous) !== expected) conflict();
  if (text === previous) return;
  const parts = relative.split('/');
  let trash = path.dirname(root);
  for (const part of [
    '.studio',
    '.trash',
    'wildcards',
    source,
    randomUUID(),
    ...parts.slice(0, -1),
  ])
    trash = safeFolder(trash, part, true);
  writeFileSync(path.join(trash, parts.at(-1)!), previous, { flag: 'wx' });
  const temp = path.join(path.dirname(file), '.' + randomUUID() + '.tmp');
  writeFileSync(temp, text, { flag: 'wx' });
  try {
    if (readText(file) !== previous) conflict();
    renameSync(temp, file);
  } finally {
    if (stat(temp)) unlinkSync(temp);
  }
}

export function saveUserList(index: WildcardIndex, input: unknown): WildcardSaveResult {
  const root = index.folder();
  if (
    !isRecord(input) ||
    typeof input.collection !== 'string' ||
    typeof input.path !== 'string' ||
    typeof input.text !== 'string' ||
    (input.revision !== undefined && typeof input.revision !== 'string')
  )
    throw new WildcardFileError('Send collection, path, text and the revision when editing.');
  const { text } = input;
  const entryCount = checkedEntries(text);
  const { folder, file, relative, identity, exists } = target(root, input.collection, input.path);
  if (exists !== (input.revision !== undefined)) conflict();
  const others = index
    .userListsForSave(identity.source)
    .filter((list) => list.path !== identity.path);
  checkTotals(
    others.length + 1,
    others.reduce((sum, list) => sum + list.entryCount, entryCount),
  );
  safeFolder(path.dirname(root), path.basename(root), true);
  let dir = safeFolder(root, path.basename(folder), true);
  for (const name of relative.split('/').slice(0, -1)) dir = safeFolder(dir, name, true);
  if (exists) replace(root, file, identity.source, relative, input.revision as string, text);
  else {
    if (stat(file)) conflict();
    writeFileSync(file, text, { flag: 'wx' });
  }
  index.refreshUserFiles();
  return { ...identity, revision: revision(text), created: !exists, entryCount };
}
