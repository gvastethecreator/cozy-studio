import {
  lstat,
  mkdir,
  mkdtemp,
  open,
  opendir,
  realpath,
  rename,
  rm,
  writeFile,
} from 'node:fs/promises';
import path from 'node:path';
import JSZip from 'jszip';
import { isRecord } from '../../../../packages/shared/src/types';
import {
  WILDCARD_MAX_ENTRIES_PER_LIST,
  WILDCARD_MAX_FILE_BYTES,
  WILDCARD_MAX_FOLDER_DEPTH,
} from '../../../../packages/shared/src/wildcards/limits';
import type { WildcardImportResult } from '../../../../packages/shared/src/wildcards/types';
import { isPathInside } from '../pathContainment';
import { archiveEntries, readEntry } from '../zipEntries';
import type { WildcardIndex } from './index';
import {
  checkSegment,
  checkedEntries,
  checkedText,
  checkTotals,
  listPath,
  safeFolder,
  userCollection,
  WildcardFileError,
} from './userLists';

// Bound source bytes, decompression and generated text independently. ZIP headers have extra room.
const MAX_TEXT_BYTES = 64 * 1024 * 1024;
const MAX_ZIP_BYTES = 80 * 1024 * 1024;
const MAX_ITEMS = 20_001;
const META = 'collection.json';
const SUPPORTED = /\.(txt|yaml|yml|json)$/i;

function invalid(message: string): never {
  throw new WildcardFileError(message);
}

function checkSize(bytes: number, max: number) {
  if (bytes > max)
    throw new WildcardFileError(
      'Wildcard transfer exceeds the file or collection size limit.',
      413,
    );
}

function checkRelative(name: string) {
  const parts = name.replace(/\/$/, '').split('/');
  if (parts.length > WILDCARD_MAX_FOLDER_DEPTH + Number(!name.endsWith('/')))
    invalid('A collection can have up to 8 folder levels.');
  parts.forEach(checkSegment);
  return true;
}

/** Open once. A larger file, including one growing while read, never expands the allocation. */
async function readBounded(file: string, max: number) {
  const before = await lstat(file);
  if (!before.isFile() || before.nlink !== 1) invalid('Use regular files without links.');
  checkSize(before.size, max);
  const handle = await open(file, 'r');
  try {
    const info = await handle.stat();
    if (
      !info.isFile() ||
      info.ino !== before.ino ||
      info.dev !== before.dev ||
      info.size !== before.size
    )
      invalid('The import source changed while Studio was reading it.');
    const buffer = Buffer.allocUnsafe(info.size + 1);
    let length = 0;
    while (length < buffer.length) {
      const { bytesRead } = await handle.read(buffer, length, buffer.length - length, length);
      if (bytesRead === 0) break;
      length += bytesRead;
    }
    if (length !== info.size || (await handle.stat()).mtimeMs !== info.mtimeMs)
      invalid('The import source changed while Studio was reading it.');
    return buffer.subarray(0, length);
  } finally {
    await handle.close();
  }
}

function structuredData(text: string, yaml: boolean): unknown {
  const source = text.replace(/^\uFEFF/, '');
  // Dynamic Prompts needs only nested mappings, sequences and scalar values. Bun YAML supports
  // cyclic aliases and explicit type tags, so reject the extended syntax before parsing.
  if (yaml && /(?:^|[\s,[{:])(?:[&*][^\s,[\]{}]+|!|<<\s*:)|^%(?:TAG|YAML)\b/m.test(source))
    invalid('Use plain YAML without aliases, anchors, directives or tags.');
  try {
    return yaml ? Bun.YAML.parse(source) : JSON.parse(source);
  } catch {
    return invalid('Invalid wildcard YAML or JSON.');
  }
}

function entryLine(item: unknown) {
  const raw = typeof item === 'string' ? item : isRecord(item) ? item.text : null;
  if (typeof raw !== 'string' || !raw.trim() || /[\r\n\0]/.test(raw))
    invalid('Each imported entry needs one line of text.');
  const text = raw.trim();
  if (isRecord(item)) {
    const weight = item.weight ?? 1;
    if (
      typeof weight !== 'number' ||
      !(weight > 0) ||
      !Number.isFinite(weight) ||
      /e/i.test(String(weight))
    )
      invalid('Use positive decimal weights.');
    return String(weight) + '::' + text;
  }
  return text.startsWith('#') ? '1::' + text : text;
}

/** Build the whole collection in memory before making it visible. Names match the index's ids. */
function collectionFiles() {
  const files = new Map<string, string>();
  const paths = new Set<string>();
  let entries = 0;
  let bytes = 0;
  const store = (name: string, text: string) => {
    bytes += Buffer.byteLength(text);
    checkSize(bytes, MAX_TEXT_BYTES);
    if (files.has(name)) invalid('Duplicate file in this collection.');
    files.set(name, text);
  };
  function addList(name: string, text: string) {
    const key = listPath(name);
    if (paths.has(key)) invalid('Two files have the same normalized list path.');
    paths.add(key);
    entries += checkedEntries(text);
    checkTotals(paths.size, entries);
    store(name, text);
  }
  function add(name: string, text: string) {
    if (name === META) {
      const value = structuredData(text, false);
      if (!isRecord(value) || (value.lists !== undefined && !isRecord(value.lists)))
        invalid('Use an object for collection.json and its lists.');
      store(META, text);
      return;
    }
    if (/\.txt$/i.test(name)) {
      addList(name, text);
      return;
    }
    const data = structuredData(text, /\.ya?ml$/i.test(name));
    const seen = new WeakSet<object>();
    function visit(value: unknown, parts: string[]) {
      if (parts.length > WILDCARD_MAX_FOLDER_DEPTH + 1) invalid('Too many nested wildcard keys.');
      if (Array.isArray(value)) {
        if (value.length > WILDCARD_MAX_ENTRIES_PER_LIST) invalid('Too many entries in one list.');
        addList(parts.join('/') + '.txt', value.map(entryLine).join('\n') + '\n');
        return;
      }
      if (!isRecord(value) || seen.has(value)) invalid('Expected nested keys ending in lists.');
      seen.add(value);
      for (const [key, child] of Object.entries(value)) {
        checkSegment(key);
        visit(child, [...parts, key]);
      }
    }
    const parts = name.split('/');
    const file = parts.pop()!;
    if (Array.isArray(data)) parts.push(path.parse(file).name);
    visit(data, parts);
  }
  return {
    files,
    add,
    totals() {
      if (!paths.size) invalid('No wildcard lists were found.');
      return { listCount: paths.size, entryCount: entries };
    },
  };
}

type CollectionFiles = ReturnType<typeof collectionFiles>;

async function readFolder(folder: string, collection: CollectionFiles, exporting: boolean) {
  let items = 0;
  let bytes = 0;
  async function walk(relative: string) {
    for await (const entry of await opendir(path.join(folder, relative))) {
      if (++items > MAX_ITEMS) invalid('Too many files and folders.');
      if (entry.name.startsWith('.')) continue;
      const name = relative + entry.name;
      const file = path.join(folder, name);
      if (entry.isSymbolicLink()) invalid('Collections cannot contain links.');
      if (entry.isDirectory()) {
        checkRelative(name + '/');
        await walk(name + '/');
      } else if (name === META || (exporting ? /\.txt$/i.test(name) : SUPPORTED.test(name))) {
        checkRelative(name);
        if (!entry.isFile()) invalid('Collections require regular files.');
        const buffer = await readBounded(
          file,
          Math.min(WILDCARD_MAX_FILE_BYTES, MAX_TEXT_BYTES - bytes),
        );
        bytes += buffer.length;
        collection.add(name, checkedText(buffer));
      }
    }
  }
  await walk('');
}

function readZip(buffer: Buffer, collection: CollectionFiles) {
  const archive = archiveEntries(buffer, checkRelative, invalid);
  let bytes = 0;
  for (const entry of archive.values()) {
    checkSize(entry.size, WILDCARD_MAX_FILE_BYTES);
    bytes += entry.size;
    checkSize(bytes, MAX_TEXT_BYTES);
  }
  for (const entry of archive.values()) {
    if (!SUPPORTED.test(entry.name)) continue;
    const data = readEntry(entry, WILDCARD_MAX_FILE_BYTES, invalid);
    collection.add(entry.name, checkedText(data));
  }
}

export async function importWildcards(
  index: WildcardIndex,
  input: unknown,
  roots: string[],
): Promise<WildcardImportResult> {
  if (!isRecord(input) || typeof input.path !== 'string' || typeof input.collection !== 'string')
    invalid('Send an import path and a new collection name.');
  const file = input.path;
  if (
    !path.isAbsolute(file) ||
    file.split(/[\\/]/).includes('..') ||
    file.includes('\0') ||
    !roots.some((root) => path.isAbsolute(root) && isPathInside(root, file, { allowRoot: true }))
  )
    throw new WildcardFileError(
      'Choose a path inside an Allowed import folder.',
      403,
      'wildcard_import_forbidden',
    );
  const root = index.folder();
  const { folder, source } = userCollection(root, input.collection, true);
  const collection = collectionFiles();
  const info = await lstat(file);
  if (info.isDirectory()) {
    await readFolder(await realpath(file), collection, false);
  } else if (/\.zip$/i.test(file)) {
    readZip(await readBounded(file, MAX_ZIP_BYTES), collection);
  } else if (SUPPORTED.test(file)) {
    const name = path.basename(file);
    checkRelative(name);
    collection.add(name, checkedText(await readBounded(file, WILDCARD_MAX_FILE_BYTES)));
  } else invalid('Choose a folder, ZIP, TXT, JSON or YAML file.');
  const totals = collection.totals();
  safeFolder(path.dirname(root), path.basename(root), true);
  const staging = await mkdtemp(path.join(root, '.import-'));
  try {
    for (const [relative, text] of collection.files) {
      const target = path.join(staging, relative);
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, text, { flag: 'wx' });
    }
    userCollection(root, input.collection, true);
    await rename(staging, folder);
  } catch (error) {
    await rm(staging, { recursive: true, force: true });
    throw error;
  }
  index.refreshUserFiles();
  return { source, ...totals };
}

export async function exportWildcards(root: string, source: string) {
  if (!source.startsWith('user.')) invalid('Choose a user collection.');
  const { folder } = userCollection(root, source);
  const collection = collectionFiles();
  await readFolder(folder, collection, true);
  collection.totals();
  const zip = new JSZip();
  if (!collection.files.has(META))
    collection.add(META, JSON.stringify({ title: path.basename(folder) }));
  for (const [name, text] of collection.files) zip.file(name, text, { createFolders: false });
  return zip.generateAsync({ type: 'arraybuffer', compression: 'DEFLATE' });
}
