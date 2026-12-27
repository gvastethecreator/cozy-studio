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
  WILDCARD_MAX_ENTRY_CHARS,
  WILDCARD_MAX_FILE_BYTES,
  WILDCARD_MAX_FOLDER_DEPTH,
  WILDCARD_MAX_IMPORT_BYTES,
  WILDCARD_MAX_ZIP_BYTES,
  WILDCARD_IMPORT_EXTENSIONS,
} from '../../../../packages/shared/src/wildcards/limits';
import {
  convertForeignTokens,
  parsePrompt,
  serializeToken,
  hasWildcardPath,
} from '../../../../packages/shared/src/wildcards/syntax';
import { serverText, type ServerMessageCode } from '../../../../packages/shared/src/serverMessages';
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
const MAX_ITEMS = 20_001;
/** A ZIP at its limit plus the part headers of a folder with the most files. */
export const WILDCARD_UPLOAD_MAX_BYTES = WILDCARD_MAX_ZIP_BYTES + 8 * 1024 * 1024;
const META = 'collection.json';
const isSupported = (name: string) =>
  WILDCARD_IMPORT_EXTENSIONS.some((extension) => name.toLowerCase().endsWith(extension));

function invalid(
  message: string,
  text?: ServerMessageCode,
  params?: Record<string, number>,
): never {
  throw new WildcardFileError(message, 400, 'wildcard_invalid', text && serverText(text, params));
}

const invalidZip = (message: string) => invalid(message, 'wildcard.zip');

function checkSize(bytes: number, max: number) {
  if (bytes > max)
    throw new WildcardFileError(
      'Wildcard transfer exceeds the file or collection size limit.',
      413,
      'wildcard_too_large',
      serverText('wildcard.tooLarge'),
    );
}

function checkRelative(name: string) {
  const parts = name.replace(/\/$/, '').split('/');
  if (parts.length > WILDCARD_MAX_FOLDER_DEPTH + Number(!name.endsWith('/')))
    invalid('A collection can have up to 8 folder levels.', 'wildcard.depth');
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
  // Only a node that starts with the indicator is extended syntax; `wow !` inside a plain scalar is text.
  const extended = yaml
    ? /(?:^[ \t]*|[?:-][ \t]+|[[{,][ \t]*|["'][ \t]*:[ \t]*)(?:[&*!]|<<[ \t]*:)|^%(?:TAG|YAML)\b/m.exec(
        source,
      )
    : null;
  if (extended) {
    const line = source.slice(0, extended.index).split('\n').length;
    invalid(
      `Use plain YAML without aliases, anchors, directives or tags (line ${line}).`,
      'wildcard.plainYaml',
      {
        line,
      },
    );
  }
  try {
    return yaml ? Bun.YAML.parse(source) : JSON.parse(source);
  } catch {
    return invalid('Invalid wildcard YAML or JSON.', 'wildcard.syntax');
  }
}

function entryLine(item: unknown) {
  const value = isRecord(item) ? item.text : item;
  // A bare number or word such as `- 3` is a valid entry; YAML reads it as a number.
  const raw = typeof value === 'number' && Number.isFinite(value) ? String(value) : value;
  if (typeof raw !== 'string' || !raw.trim() || /[\r\n\0]/.test(raw))
    invalid('Each imported entry needs one line of text.', 'wildcard.entryLine');
  const text = raw.trim();
  if (isRecord(item)) {
    const weight = item.weight ?? 1;
    if (
      typeof weight !== 'number' ||
      !(weight > 0) ||
      !Number.isFinite(weight) ||
      /e/i.test(String(weight))
    )
      invalid('Use positive decimal weights.', 'wildcard.weight');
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
  let exportedSource: string | undefined;
  const store = (name: string, text: string) => {
    bytes += Buffer.byteLength(text);
    checkSize(bytes, WILDCARD_MAX_IMPORT_BYTES);
    if (files.has(name)) invalid('Duplicate file in this collection.', 'wildcard.duplicate');
    files.set(name, text);
  };
  function addList(name: string, text: string) {
    const key = listPath(name);
    if (paths.has(key))
      invalid('Two files have the same normalized list path.', 'wildcard.duplicate');
    paths.add(key);
    entries += checkedEntries(text);
    checkTotals(paths.size, entries);
    store(name, text);
  }
  function add(name: string, text: string) {
    if (name === META) {
      const value = structuredData(text, false);
      if (!isRecord(value) || (value.lists !== undefined && !isRecord(value.lists)))
        invalid('Use an object for collection.json and its lists.', 'wildcard.structure');
      if (typeof value.exportedSource === 'string' && value.exportedSource.startsWith('user.'))
        exportedSource = value.exportedSource;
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
      if (parts.length > WILDCARD_MAX_FOLDER_DEPTH + 1)
        invalid('Too many nested wildcard keys.', 'wildcard.depth');
      if (Array.isArray(value)) {
        if (value.length > WILDCARD_MAX_ENTRIES_PER_LIST)
          invalid('Too many entries in one list.', 'wildcard.entries');
        addList(parts.join('/') + '.txt', value.map(entryLine).join('\n') + '\n');
        return;
      }
      if (!isRecord(value) || seen.has(value))
        invalid('Expected nested keys ending in lists.', 'wildcard.structure');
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
  /**
   * Point calls between the imported lists (`__name__`, `<wildcard:name>`) at this collection once
   * every list path is known. Returns the calls that match no list; those stay literal text.
   */
  function link(source: string) {
    const known = new Map([...paths].map((key) => [key, true] as const));
    let unresolved = 0;
    const isKnown = (path: string, folder: boolean) => {
      const found = hasWildcardPath(known, path, folder);
      if (!found) unresolved += 1;
      return found;
    };
    // A Studio ZIP already contains native calls. Only redirect its own lists.
    function relink(text: string): string {
      return parsePrompt(text)
        .map((part) => {
          if (part.type === 'choice') return '{' + relink(part.raw.slice(1, -1)) + '}';
          if (
            part.type !== 'token' ||
            part.token.source !== exportedSource ||
            !hasWildcardPath(known, part.token.path, part.token.folder)
          )
            return part.raw;
          return serializeToken({ ...part.token, source });
        })
        .join('');
    }
    for (const [name, text] of files) {
      if (name === META || !/\.txt$/i.test(name)) continue;
      if (
        exportedSource
          ? exportedSource === source || !text.includes('@{')
          : !/__|<(?:wildcard|wc):/.test(text)
      )
        continue;
      let changed = false;
      const lines = text.split('\n').map((line) => {
        const result = exportedSource
          ? { text: relink(line), converted: 1 }
          : convertForeignTokens(line, isKnown, source);
        if (result.text === line) return line;
        // A longer line would be skipped as an entry; keep the original text then.
        if (result.text.trim().length > WILDCARD_MAX_ENTRY_CHARS) {
          unresolved += result.converted;
          return line;
        }
        changed = true;
        return result.text;
      });
      if (!changed) continue;
      const next = lines.join('\n');
      if (Buffer.byteLength(next) > WILDCARD_MAX_FILE_BYTES) {
        unresolved += 1;
        continue;
      }
      bytes += Buffer.byteLength(next) - Buffer.byteLength(text);
      checkSize(bytes, WILDCARD_MAX_IMPORT_BYTES);
      checkedEntries(next);
      files.set(name, next);
    }
    return unresolved;
  }
  return {
    files,
    add,
    link,
    markExport(source: string, title: string) {
      const raw = files.get(META);
      const metadata = raw ? structuredData(raw, false) : { title };
      if (!isRecord(metadata)) return;
      const text = JSON.stringify({ ...metadata, exportedSource: source });
      checkSize(Buffer.byteLength(text), WILDCARD_MAX_FILE_BYTES);
      checkSize(
        bytes + Buffer.byteLength(text) - Buffer.byteLength(raw ?? ''),
        WILDCARD_MAX_IMPORT_BYTES,
      );
      files.set(META, text);
    },
    totals() {
      if (!paths.size) invalid('No wildcard lists were found.', 'wildcard.noLists');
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
      } else if (name === META || (exporting ? /\.txt$/i.test(name) : isSupported(name))) {
        checkRelative(name);
        if (!entry.isFile()) invalid('Collections require regular files.');
        const buffer = await readBounded(
          file,
          Math.min(WILDCARD_MAX_FILE_BYTES, WILDCARD_MAX_IMPORT_BYTES - bytes),
        );
        bytes += buffer.length;
        collection.add(name, checkedText(buffer));
      }
    }
  }
  await walk('');
}

/** Hidden entries, archiver leftovers and files an import never reads are skipped, not rejected. */
function skippedEntry(name: string) {
  const parts = name.replace(/\/$/, '').split('/');
  // Traversal and absolute paths are never skipped quietly: the name check rejects the archive.
  if (parts.some((part) => part === '' || part === '..')) return false;
  return (
    parts.some((part) => part.startsWith('.') || part === '__MACOSX') ||
    (!name.endsWith('/') && !isSupported(name))
  );
}

interface SourceFile {
  name: string;
  size: number;
  read: () => Buffer | Promise<Buffer>;
}

/** Files that came with their content, from a ZIP or from the page. Names are already checked. */
async function addFiles(sourceFiles: SourceFile[], collection: CollectionFiles) {
  const read = sourceFiles.filter((entry) => !skippedEntry(entry.name));
  // A folder compressed by the system keeps its metadata inside the one folder it holds.
  const top = read[0]?.name.split('/')[0];
  const wrapped =
    top !== undefined &&
    read.some((entry) => entry.name === `${top}/${META}`) &&
    read.every((entry) => entry.name.startsWith(`${top}/`));
  let bytes = 0;
  for (const entry of read) {
    checkSize(entry.size, WILDCARD_MAX_FILE_BYTES);
    bytes += entry.size;
    checkSize(bytes, WILDCARD_MAX_IMPORT_BYTES);
  }
  for (const entry of read) {
    if (entry.name.endsWith('/')) continue;
    const name = wrapped ? entry.name.slice(top!.length + 1) : entry.name;
    // Another collection.json deeper down is not this collection's metadata and not a list.
    if (name !== META && name.endsWith(`/${META}`)) continue;
    try {
      collection.add(name, checkedText(await entry.read()));
    } catch (error) {
      if (error instanceof WildcardFileError) error.file = entry.name;
      throw error;
    }
  }
}

const acceptName = (name: string) => skippedEntry(name) || checkRelative(name);

async function readZip(buffer: Buffer, collection: CollectionFiles) {
  const archive = archiveEntries(buffer, acceptName, invalidZip);
  await addFiles(
    [...archive.values()].map((entry) => ({
      name: entry.name,
      size: entry.size,
      read: () => readEntry(entry, WILDCARD_MAX_FILE_BYTES, invalidZip),
    })),
    collection,
  );
}

async function readUpload(form: FormData, collection: CollectionFiles) {
  const uploaded: [string, File][] = [];
  form.forEach((file, name) => {
    if (typeof file === 'string' || uploaded.length >= MAX_ITEMS)
      invalid('Send up to 20,001 files.', 'wildcard.tooLarge');
    try {
      acceptName(name);
    } catch (error) {
      if (error instanceof WildcardFileError) error.file = name;
      throw error;
    }
    uploaded.push([name, file]);
  });
  const bytes = async (file: File) => Buffer.from(await file.arrayBuffer());
  const [only] = uploaded;
  if (uploaded.length === 1 && /\.zip$/i.test(only![0])) {
    checkSize(only![1].size, WILDCARD_MAX_ZIP_BYTES);
    await readZip(await bytes(only![1]), collection);
    return;
  }
  await addFiles(
    uploaded.map(([name, file]) => ({ name, size: file.size, read: () => bytes(file) })),
    collection,
  );
}

/** Validate a new collection in memory, then make it visible with one rename. */
async function saveCollection(
  index: WildcardIndex,
  name: string,
  fill: (collection: CollectionFiles) => Promise<void>,
): Promise<WildcardImportResult> {
  const root = index.folder();
  const { folder, source } = userCollection(root, name, true);
  const collection = collectionFiles();
  await fill(collection);
  const totals = collection.totals();
  const unresolvedCalls = collection.link(source);
  safeFolder(path.dirname(root), path.basename(root), true);
  const staging = await mkdtemp(path.join(root, '.import-'));
  try {
    for (const [relative, text] of collection.files) {
      const target = path.join(staging, relative);
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, text, { flag: 'wx' });
    }
    userCollection(root, name, true);
    await rename(staging, folder);
  } catch (error) {
    await rm(staging, { recursive: true, force: true });
    throw error;
  }
  index.refreshUserFiles();
  return { source, ...totals, unresolvedCalls };
}

/**
 * Import what the person picked in the page. Each form part is one file: its name is the path
 * inside the picked folder. No part names a file of this computer.
 */
export function importWildcardUpload(index: WildcardIndex, name: string, form: FormData) {
  return saveCollection(index, name, (collection) => readUpload(form, collection));
}

/** Import from a path, for agents: only inside the folders the user allowed. */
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
  return saveCollection(index, input.collection, async (collection) => {
    const info = await lstat(file);
    if (info.isDirectory()) {
      await readFolder(await realpath(file), collection, false);
    } else if (/\.zip$/i.test(file)) {
      await readZip(await readBounded(file, WILDCARD_MAX_ZIP_BYTES), collection);
    } else if (isSupported(file)) {
      const name = path.basename(file);
      checkRelative(name);
      collection.add(name, checkedText(await readBounded(file, WILDCARD_MAX_FILE_BYTES)));
    } else invalid('Choose a folder, ZIP, TXT, JSON or YAML file.');
  });
}

export async function exportWildcards(root: string, source: string) {
  if (!source.startsWith('user.')) invalid('Choose a user collection.');
  const { folder, source: exportedSource } = userCollection(root, source);
  const collection = collectionFiles();
  await readFolder(folder, collection, true);
  collection.totals();
  const zip = new JSZip();
  collection.markExport(exportedSource, path.basename(folder));
  for (const [name, text] of collection.files) zip.file(name, text, { createFolders: false });
  return zip.generateAsync({ type: 'arraybuffer', compression: 'DEFLATE' });
}
