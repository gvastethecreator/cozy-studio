import type { Database } from 'bun:sqlite';
import {
  closeSync,
  fstatSync,
  fsyncSync,
  ftruncateSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  realpathSync,
  unlinkSync,
  writeFileSync,
  type BigIntStats,
} from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { hashFileContentSync, sameFileVersion, sha256Hex } from './contentIdentity';
import { INPUT_REFERENCE_QUERIES } from './storageAudit';
import { log } from './logger';
import { isPathInside } from './pathContainment';

type Library = { id: string; path: string };
const outputRoot = z.strictObject({
  catalogId: z.uuid(),
  libraryId: z.string(),
  rootPath: z.string(),
  directory: z.string(),
});
const header = z.strictObject({
  version: z.literal(1),
  library: z.string(),
  root: z.string(),
  directory: z.string(),
  journal: z.string(),
  workspace: z.uuid().optional(),
  output: outputRoot.optional(),
  pid: z.number().int().positive(),
});
const proof = z.strictObject({
  owner: z.string(),
  file: z.string(),
  parent: z.string(),
  size: z.number().int().positive(),
  digest: z.string().regex(/^[a-f0-9]{64}$/),
});
const identity = (s: BigIntStats) => [s.dev, s.ino, s.birthtimeNs].join(':');
const stat = (file: string) => lstatSync(file, { bigint: true });
const directory = (root: string) => path.join(root, '.studio', 'archive-imports');
function warn(message: string) {
  try {
    log('warn', 'catalog', message);
  } catch {
    console.warn(message);
  }
}

function sameCreatedFile(created: BigIntStats, current: BigIntStats) {
  return created.dev === current.dev && created.ino === current.ino && current.nlink === 1n;
}

function discardIncomplete(file: string, created: BigIntStats | undefined) {
  try {
    const current = lstatSync(file, { bigint: true, throwIfNoEntry: false });
    if (!current) return;
    if (created?.ino && sameCreatedFile(created, current)) {
      unlinkSync(file);
      return;
    }
  } catch {
    // Keep the original write error.
  }
  warn('Could not safely remove an incomplete file. Check the output folder and drive.');
}

function inside(root: string, file: string) {
  if (
    !isPathInside(root, file) ||
    path.relative(realpathSync(root), realpathSync(path.dirname(file))) !==
      path.relative(root, path.dirname(file))
  )
    throw new Error('Unsafe archive import location.');
}

// Chain checksums so a damaged or reordered record invalidates the whole journal.
function line(previous: string, payload: string) {
  return sha256Hex(Buffer.from(previous + payload)) + ' ' + payload + '\n';
}

export function startArchiveJournal(
  library: Library,
  operation: string,
  output?: { libraryId: string; rootPath: string },
) {
  const root = library.path;
  const destination = output?.rootPath ?? root;
  const file = path.join(directory(root), operation + '.jsonl');
  if (!isPathInside(root, file)) throw new Error('Unsafe archive journal location.');
  mkdirSync(path.dirname(file), { recursive: true });
  inside(root, file);
  // Studio owns the outputs folder inside the Library. An external one may be a missing drive.
  if (output?.libraryId === library.id) mkdirSync(destination, { recursive: true });
  const rootId = identity(stat(root));
  const outputId = output && identity(stat(destination));
  const journal = openSync(file, 'wx');
  let journalInfo: BigIntStats | undefined;
  let placed = false;
  let length = 0;
  let previous = '';
  function append(value: unknown) {
    const record = line(previous, JSON.stringify(value));
    try {
      writeFileSync(journal, record);
    } catch (error) {
      // Keep earlier proofs readable if a later line was only partially written.
      if (length) ftruncateSync(journal, length);
      throw error;
    }
    length += Buffer.byteLength(record);
    previous = record.slice(0, 64);
  }
  try {
    journalInfo = fstatSync(journal, { bigint: true });
    append({
      version: 1,
      library: library.id,
      root,
      directory: rootId,
      journal: identity(journalInfo),
      ...(output
        ? {
            output: {
              catalogId: operation,
              libraryId: output.libraryId,
              rootPath: destination,
              directory: outputId,
            },
          }
        : { workspace: operation }),
      pid: process.pid,
    });
  } catch (error) {
    closeSync(journal);
    discardIncomplete(file, journalInfo);
    throw error;
  }
  // A plan can cover many files. It grants no ownership, even for an existing identical model.
  const planned = new Set<string>();
  return {
    plan(targets: string[]) {
      if (!targets.length) return;
      append(targets.map((target) => path.relative(destination, target)));
      fsyncSync(journal);
      for (const target of targets) planned.add(target);
    },
    place(target: string, bytes: Uint8Array, digest = sha256Hex(bytes)) {
      if (!planned.delete(target) || !isPathInside(destination, target))
        throw new Error('Unsafe archive destination.');
      mkdirSync(path.dirname(target), { recursive: true });
      inside(destination, target);
      const fd = openSync(target, 'wx', output ? 0o600 : undefined);
      let created: BigIntStats | undefined;
      let complete = false;
      try {
        try {
          created = fstatSync(fd, { bigint: true });
          if (output && path.relative(target, realpathSync(target))) return;
          append({
            file: path.relative(destination, target),
            parent: identity(stat(path.dirname(target))),
            owner: identity(created),
            size: bytes.length,
            digest,
          });
          writeFileSync(fd, bytes);
          fsyncSync(fd);
        } finally {
          closeSync(fd);
        }
        const written = output ? stat(target) : undefined;
        if (
          written &&
          (!sameCreatedFile(created, written) || written.size !== BigInt(bytes.length))
        )
          return;
        complete = true;
        placed = true;
        return written;
      } finally {
        if (!complete) discardIncomplete(target, created);
      }
    },
    finish(database: Database, committed: boolean) {
      try {
        closeSync(journal);
        if (committed || !placed) unlinkSync(file);
        else recover(database, library, file, true);
      } catch {
        warn('Could not finish file cleanup. Studio will check again at startup.');
      }
    },
  };
}

// Paths can be absolute or Library-relative. Keep ambiguous matches, including Trash and undo.
function references(db: Database, outputName?: string) {
  const names = new Set<string>();
  for (const query of [
    ...INPUT_REFERENCE_QUERIES,
    'SELECT finalization_outputs_json FROM jobs',
    'SELECT changes_json FROM catalog_organize_history',
    'SELECT from_path, sha256 FROM input_store_moves',
    'SELECT relative_path FROM external_import_index',
    'SELECT sha256 FROM catalog_attachments',
    'SELECT sha256 FROM input_blobs',
    'SELECT source_sha256,sha256 FROM input_blob_aliases',
    'SELECT sha256 FROM job_inputs',
    'SELECT sha256, stored_sha256 FROM reference_import_receipts',
    'SELECT current_refs, previous_refs FROM draft_inputs',
  ]) {
    for (const row of db.query<Record<string, string | null>, []>(query).iterate()) {
      for (const [column, value] of Object.entries(row)) {
        if (!value || column === 'content_sha256') continue;
        if (outputName) {
          if (value.toLowerCase().includes(outputName)) names.add(outputName);
          continue;
        }
        for (const match of value.matchAll(
          /[0-9a-f]{64}|[0-9a-f-]{36}\.(?:png|jpg|webp|gif)|[0-9a-f]{12}\.512\.webp/gi,
        ))
          names.add(match[0].toLowerCase());
      }
    }
  }
  return names;
}

function recover(db: Database, library: Library, file: string, own = false) {
  const root = library.path;
  inside(root, file);
  const info = stat(file);
  if (!info.isFile() || info.nlink !== 1n || info.size > 32 * 1024 * 1024)
    throw new Error('Invalid journal.');
  const lines = readFileSync(file, 'utf8').split('\n');
  if (lines.pop() !== '') throw new Error('Incomplete journal.');
  let previous = '';
  function read(index: number): unknown {
    const row = lines[index],
      payload = row.slice(65);
    if (line(previous, payload) !== row + '\n') throw new Error('Damaged journal.');
    previous = row.slice(0, 64);
    return JSON.parse(payload);
  }
  const h = header.parse(read(0));
  if (
    h.library !== library.id ||
    h.root !== root ||
    h.directory !== identity(stat(root)) ||
    h.journal !== identity(info) ||
    Boolean(h.output) === Boolean(h.workspace) ||
    path.basename(file) !== (h.output?.catalogId ?? h.workspace) + '.jsonl'
  )
    throw new Error('Foreign journal.');
  if (!own) {
    try {
      process.kill(h.pid, 0);
      return;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error;
    }
  }
  const output = h.output;
  const destination = output?.rootPath ?? root;
  // Validate the entire journal before touching even its first file.
  const files: z.infer<typeof proof>[] = [];
  const planned = new Set<string>();
  for (let i = 1; i < lines.length; i++) {
    const record = read(i);
    if (Array.isArray(record)) {
      for (const target of z.array(z.string()).parse(record)) planned.add(target);
      continue;
    }
    const entry = proof.parse(record);
    if (!planned.delete(entry.file)) throw new Error('Unplanned import file.');
    const name = entry.file.replaceAll('\\', '/');
    const prefix = 'outputs/imports/' + h.workspace + '/';
    if (output) {
      if (files.length || !isPathInside(destination, path.join(destination, entry.file)))
        throw new Error('Invalid output plan.');
    } else if (!(
      /^\.studio\/models\/[a-f0-9]{64}\.glb$/.test(name) ||
      /^\.studio\/thumbnails\/[a-f0-9]{12}\.512\.webp$/.test(name) ||
      (name.startsWith(prefix) &&
        /^[a-f0-9-]{36}\.(png|jpg|webp|gif)$/.test(name.slice(prefix.length)))
    ))
      throw new Error('Invalid import path.');
    files.push(entry);
  }
  db.transaction(() => {
    if (!db.query('SELECT 1 FROM libraries WHERE id=? AND path=?').get(library.id, root))
      throw new Error('Unknown Library.');
    const committed = output
      ? db.query('SELECT 1 FROM catalog_images WHERE id=?').get(output.catalogId)
      : db.query('SELECT 1 FROM workspaces WHERE id=?').get(h.workspace!);
    if (!committed) {
      if (output) {
        const authorized =
          output.libraryId === library.id
            ? path.relative(path.join(root, 'outputs'), destination) === '' &&
              isPathInside(root, destination)
            : db
                .query("SELECT 1 FROM libraries WHERE id=? AND path=? AND kind='output'")
                .get(output.libraryId, destination);
        if (!authorized || identity(stat(destination)) !== output.directory)
          throw new Error('Output folder unavailable.');
      }
      if (planned.size)
        warn(
          'A save stopped before all its writes were confirmed. Studio leaves unconfirmed paths alone.',
        );
      // The scan reads every job and image row, so skip it when nothing was written.
      const used = files.length
        ? references(db, output ? path.basename(files[0].file).toLowerCase() : undefined)
        : new Set<string>();
      for (const entry of files) {
        const target = path.join(destination, entry.file);
        if (identity(stat(path.dirname(target))) !== entry.parent)
          throw new Error('Import folder changed.');
        const before = lstatSync(target, { bigint: true, throwIfNoEntry: false });
        if (!before) continue;
        inside(destination, target);
        if (
          !before.isFile() ||
          before.nlink !== 1n ||
          !before.ino ||
          identity(before) !== entry.owner ||
          used.has(path.basename(target).toLowerCase()) ||
          used.has(entry.digest) ||
          before.size !== BigInt(entry.size) ||
          hashFileContentSync(target) !== entry.digest ||
          !sameFileVersion(before, stat(target))
        ) {
          warn('Kept a changed or shared file from an interrupted save.');
          continue;
        }
        unlinkSync(target);
      }
    }
    if (!sameFileVersion(info, stat(file))) throw new Error('Archive journal changed.');
    unlinkSync(file);
  }).immediate();
}

export function recoverArchiveImports(database: Database, library: Library) {
  const dir = directory(library.path);
  try {
    const info = lstatSync(dir, { throwIfNoEntry: false });
    if (!info) return;
    if (!info.isDirectory() || !isPathInside(library.path, dir))
      throw new Error('Invalid journal folder.');
    for (const name of readdirSync(dir)) {
      if (!name.endsWith('.jsonl')) continue;
      try {
        recover(database, library, path.join(dir, name));
      } catch {
        warn(
          'Could not verify an interrupted save. Check the output folder and drive. Studio kept its journal.',
        );
      }
    }
  } catch {
    warn('File recovery journals are unavailable. Check the Library drive.');
  }
}
