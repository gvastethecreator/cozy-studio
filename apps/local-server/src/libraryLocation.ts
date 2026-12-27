/**
 * A Studio database names its own data folder, and the files in it, by absolute path. When the
 * folder is moved or copied, those names still point at the old place. This module finds that
 * before anything is written, and renames every stored path to the opened folder.
 *
 * It reads and writes databases only. It never moves, copies or deletes a file of the Library; the
 * one copy it makes is the database backup before a repair.
 */
import {
  accessSync,
  closeSync,
  constants as fsConstants,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Database } from 'bun:sqlite';
import type {
  LibraryChoice,
  LibraryFolderFacts,
  LibraryProblem,
  LibraryQuestion,
  LibraryRepairNotice,
  LibraryWorkStep,
} from '../../../packages/shared/src/libraryLocation';
import {
  errorServerText,
  serverText,
  withServerText,
} from '../../../packages/shared/src/serverMessages';
import { PORTABLE_STUDIO_LIBRARY_FOLDER_NAME } from '../../../packages/shared/src/onboardingContracts';
import { readBootstrapEnv } from './config';
import { readSchemaState } from './db/migrations';
import { LIBRARY_FOLDERS, LIBRARY_README } from './library';

/** More than this in the journal takes too long to fold in before the server listens. */
const LARGE_JOURNAL_BYTES = 64 * 1024 * 1024;

export const LIBRARY_REPAIR_NOTICE_KEY = 'library_relocation_notice';
/** Set by the portable launcher to the old path line that it did not use for this start. */
export const STALE_LINE_ENV = 'STUDIO_STALE_LIBRARY_LINE';

const runtimeRequire = createRequire(import.meta.url);
const sqlite = () => runtimeRequire('bun:sqlite') as typeof import('bun:sqlite');

const databaseFile = (folder: string) => path.join(folder, '.studio', 'studio.sqlite');
const stateFolder = (folder: string) => path.join(folder, '.studio', 'state');
const answerFile = (folder: string) => path.join(stateFolder(folder), 'library-location.json');
const retiredLineFile = (folder: string) =>
  path.join(stateFolder(folder), 'retired-path-line.json');

/** The data folder of a portable install that the user did not choose: the one beside app/. */
export function isPortableDefaultLibrary(folder: string, appRoot: string) {
  return (
    existsSync(path.join(appRoot, 'portable.json')) &&
    samePath(folder, path.join(path.dirname(appRoot), PORTABLE_STUDIO_LIBRARY_FOLDER_NAME))
  );
}

/**
 * Earlier versions wrote the full path of the portable data folder into app/.env.local, which kept
 * pointing at the old place after a move. That line is stale when the folder beside app/ holds a
 * database that names the same path: the folder beside app/ is the one that was moved or copied.
 * After the repair the database no longer names it, so a line that could not be removed is noted in
 * that folder, and stays stale for as long as the old path holds no database.
 */
export function isStalePortableLibraryLine(pinned: string, beside: string) {
  if (pathsOf(pinned).basename(pinned) !== PORTABLE_STUDIO_LIBRARY_FOLDER_NAME) return false;
  if (samePath(pinned, beside) || sameFolder(pinned, beside)) return false;
  const stored = readStoredLibraryFolder(beside);
  if (stored === null) return false;
  if (samePath(stored, pinned)) return true;
  const retired = readRetiredLine(beside);
  return retired !== null && samePath(retired, pinned) && !holdsStudioDatabase(pinned);
}

function readRetiredLine(folder: string) {
  try {
    const saved = JSON.parse(readFileSync(retiredLineFile(folder), 'utf8')) as { line?: string };
    return saved.line ?? null;
  } catch {
    return null;
  }
}

/** Notes, in the folder that replaced it, a path line that could not be removed. */
export function noteRetiredLine(folder: string, line: string) {
  mkdirSync(stateFolder(folder), { recursive: true });
  writeFileSync(retiredLineFile(folder), `${JSON.stringify({ line })}\n`);
}

function holdsStudioDatabase(folder: string) {
  return existsSync(databaseFile(folder));
}

/** Paths written on Windows stay readable when the folder is opened on another system. */
const pathsOf = (value: string) => (/^[a-z]:[\\/]|^\\\\/i.test(value) ? path.win32 : path.posix);

export function samePath(a: string, b: string) {
  const api = pathsOf(a);
  return api.relative(a, b) === '' && api.relative(b, a) === '';
}

/** True also for another spelling, a junction, a link or a mapped drive of the same folder. */
function sameFolder(a: string, b: string) {
  if (samePath(a, b)) return true;
  try {
    if (samePath(realpathSync.native(a), realpathSync.native(b))) return true;
    const [left, right] = [a, b].map((folder) => statSync(folder, { bigint: true }));
    // A drive that reports no file numbers gives zero for every folder.
    return left.ino !== 0n && left.ino === right.ino && left.dev === right.dev;
  } catch {
    return false;
  }
}

/**
 * Reads a database where it is, without changing it or its journal. A journal that a forced stop
 * left behind is read with it; SQLite may then create the small `-shm` file beside it.
 */
function readDatabase<T>(folder: string, read: (database: Database) => T): T {
  const { Database: Sqlite, constants } = sqlite();
  const file = databaseFile(folder);
  const journal = `${file}-wal`;
  const url = pathToFileURL(file);
  if (!existsSync(journal) || statSync(journal).size === 0) url.search = '?immutable=1';
  const database = new Sqlite(url.href, constants.SQLITE_OPEN_READONLY | constants.SQLITE_OPEN_URI);
  try {
    return read(database);
  } finally {
    database.close();
  }
}

const columnsOf = (database: Database, table: string) =>
  new Set(
    (database.query(`PRAGMA table_info(${table})`).all() as { name: string }[]).map(
      (column) => column.name,
    ),
  );

function storedFolderOf(database: Database) {
  if (!columnsOf(database, 'libraries').has('path')) return null;
  const row = database.query('SELECT path FROM libraries WHERE is_default = 1 LIMIT 1').get() as {
    path: string;
  } | null;
  return row?.path ?? null;
}

/** What the database in `folder` names and needs, or null when it cannot be read. */
function probe(folder: string) {
  try {
    return readDatabase(folder, (database) => ({
      stored: storedFolderOf(database),
      schema: readSchemaState(database),
    }));
  } catch {
    return null;
  }
}

/** The data folder that the database in `folder` names, or null when there is none to read. */
export function readStoredLibraryFolder(folder: string) {
  return holdsStudioDatabase(folder) ? (probe(folder)?.stored ?? null) : null;
}

/** Why the original cannot be opened, or null when it can. */
function originalProblem(folder: string): 'missing' | LibraryProblem['code'] | null {
  if (!holdsStudioDatabase(folder)) return 'missing';
  const found = probe(folder);
  if (!found || found.schema === 'too-old') return 'original-unreadable';
  return found.schema === 'newer' ? 'original-newer' : null;
}

function readFacts(folder: string): LibraryFolderFacts {
  try {
    return readDatabase(folder, (database) => {
      let images: number | null = null;
      const changes: string[] = [];
      if (columnsOf(database, 'catalog_images').has('is_deleted')) {
        const row = database
          .query(
            'SELECT COUNT(*) FILTER (WHERE is_deleted = 0) AS images, MAX(MAX(created_at), IFNULL(MAX(deleted_at), 0)) AS changed FROM catalog_images',
          )
          .get() as { images: number; changed: string | null };
        images = row.images;
        if (row.changed) changes.push(row.changed);
      }
      if (columnsOf(database, 'jobs').has('updated_at')) {
        const row = database.query('SELECT MAX(updated_at) AS changed FROM jobs').get() as {
          changed: string | null;
        };
        if (row.changed) changes.push(row.changed);
      }
      return { path: folder, images, lastChangedAt: changes.sort().at(-1) ?? null };
    });
  } catch {
    return { path: folder, images: null, lastChangedAt: null };
  }
}

const isAbsoluteFor = (api: typeof path.posix, value: string) =>
  api === path.win32 ? /^[a-z]:[\\/]|^\\\\/i.test(value) : value.startsWith('/');

function isInside(api: typeof path.posix, folder: string, value: string) {
  const relative = api.relative(folder, value);
  return !(relative === '..' || relative.startsWith(`..${api.sep}`) || api.isAbsolute(relative));
}

/**
 * Decides the new name of each stored path: every path under `from` moves to `to`, whether or not
 * the file is there, so nothing of the opened Library keeps pointing at the old folder.
 */
function createPathMover(from: string, to: string) {
  const api = pathsOf(from);
  // When one folder holds the other, the deeper one says which paths are already new.
  const toIsInsideFrom = isInside(api, from, to);

  function target(value: string) {
    if (!isAbsoluteFor(api, value) || !isInside(api, from, value)) return null;
    if (isInside(api, to, value) && (toIsInsideFrom || !isInside(api, to, from))) return null;
    const relative = api.relative(from, value);
    return relative ? path.join(to, ...relative.split(/[\\/]/)) : to;
  }
  const file = (value: string) => target(value) ?? value;

  return { target, file };
}
type PathMover = ReturnType<typeof createPathMover>;

/** The Input Store file that a prompt names, one per reference line. */
const PROMPT_REFERENCE = /(Reference image: )(.+?\.(?:png|webp|jpe?g|gif|avif))(?= \()/gi;

const movePrompt = (mover: PathMover, text: string) =>
  text.replace(PROMPT_REFERENCE, (_, label: string, file: string) => label + mover.file(file));

/** The only JSON fields that hold a path. Every other string stays, also one that looks like one. */
const PATH_FIELDS = new Set([
  'localPath',
  'rootPath',
  'sourcePath',
  'filePath',
  'pendingSourcePaths',
  'preferredOutputPath',
  'outputDirectory',
  'folder',
]);

function moveJson(mover: PathMover, value: unknown, key = ''): unknown {
  if (typeof value === 'string') {
    if (key === 'finalPromptUsed') return movePrompt(mover, value);
    return PATH_FIELDS.has(key) ? mover.file(value) : value;
  }
  if (Array.isArray(value)) return value.map((item) => moveJson(mover, item, key));
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value).map(([name, item]) => [name, moveJson(mover, item, name)]),
  );
}

function moveJsonText(mover: PathMover, text: string) {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return text;
  }
  const before = JSON.stringify(parsed);
  const after = JSON.stringify(moveJson(mover, parsed));
  return after === before ? text : after;
}

type Rewrite = (mover: PathMover, value: string) => string;
const file: Rewrite = (mover, value) => mover.file(value);

/**
 * Every column that can hold an absolute path. Columns that a database of an older schema lacks are
 * skipped. Left as they are: free text for display (job errors, events, logs) and prompts the user
 * typed; values that hold `/library/…` URLs or paths relative to the data folder; run records,
 * which are rebased when read; output name reservations, keyed by the old path and never matched
 * again; transcripts; and External Output Sources and ComfyUI folders, which cannot be inside it.
 */
const PATH_COLUMNS: Record<string, Record<string, Rewrite>> = {
  catalog_images: { file_path: file, thumbnail_path: file, generation_config: moveJsonText },
  assets: { file_path: file, thumbnail_path: file, prompt: movePrompt },
  jobs: {
    library_root: file,
    library_context_json: moveJsonText,
    source_spec_json: moveJsonText,
    final_prompt_used: movePrompt,
    finalization_source_path: file,
    finalization_file_path: file,
    finalization_outputs_json: moveJsonText,
  },
  job_attempts: { job_json: moveJsonText },
  codex_turns: { transcript_path: file },
};

/** Rows are read in blocks, so a large column is never held whole in memory. */
function rewriteColumns(database: Database, mover: PathMover) {
  for (const [table, rewrites] of Object.entries(PATH_COLUMNS)) {
    const present = columnsOf(database, table);
    for (const [column, rewrite] of Object.entries(rewrites)) {
      if (!present.has(column)) continue;
      const read = database.query(
        `SELECT rowid AS id, ${column} AS value FROM ${table} WHERE rowid > ? AND ${column} IS NOT NULL ORDER BY rowid LIMIT 1000`,
      );
      const update = database.query(`UPDATE ${table} SET ${column} = ? WHERE rowid = ?`);
      let after = -1;
      for (;;) {
        const rows = read.all(after) as { id: number; value: string }[];
        for (const row of rows) {
          const next = rewrite(mover, row.value);
          if (next !== row.value) update.run(next, row.id);
        }
        if (rows.length < 1000) break;
        after = rows[rows.length - 1].id;
      }
    }
  }
}

/**
 * A folder registered at its new path while another row still held the old one gives two rows for
 * one folder. Both stay, because images and jobs name them: the renamed one gets a trailing
 * separator, which names the same folder and satisfies the unique column.
 */
function rewriteLibraries(database: Database, mover: PathMover) {
  if (!columnsOf(database, 'libraries').has('path')) return;
  const rows = database.query('SELECT rowid AS id, path FROM libraries').all() as {
    id: number;
    path: string;
  }[];
  const taken = database.query('SELECT 1 FROM libraries WHERE path = ? AND rowid != ?');
  const update = database.query('UPDATE libraries SET path = ? WHERE rowid = ?');
  for (const row of rows) {
    let next = mover.file(row.path);
    if (next === row.path) continue;
    while (taken.get(next, row.id)) next += path.sep;
    update.run(next, row.id);
  }
}

/** Both sides of a move follow the folder, so a recovery never touches the old one. */
function rewriteFileMoves(database: Database, mover: PathMover) {
  if (!columnsOf(database, 'catalog_file_moves').has('from_path')) return;
  const rows = database.query('SELECT id, from_path, to_path FROM catalog_file_moves').all() as {
    id: number;
    from_path: string;
    to_path: string;
  }[];
  const update = database.query(
    'UPDATE catalog_file_moves SET from_path = ?, to_path = ? WHERE id = ?',
  );
  for (const row of rows) {
    const next = [mover.file(row.from_path), mover.file(row.to_path)];
    if (next[0] !== row.from_path || next[1] !== row.to_path) update.run(next[0], next[1], row.id);
  }
}

function rewriteSettings(database: Database, mover: PathMover) {
  if (!columnsOf(database, 'settings').has('value')) return;
  const row = database
    .query("SELECT value FROM settings WHERE key = 'editable_studio_settings'")
    .get() as { value: string } | null;
  if (!row) return;
  const next = moveJsonText(mover, row.value);
  if (next !== row.value)
    database
      .query("UPDATE settings SET value = ? WHERE key = 'editable_studio_settings'")
      .run(next);
}

/** A depth model folder inside the data folder is named by a file, not by the database. */
function rewriteStateFiles(folder: string, mover: PathMover) {
  const state = path.join(stateFolder(folder), 'depth-model.json');
  if (!existsSync(state)) return;
  const text = readFileSync(state, 'utf8');
  const next = moveJsonText(mover, text);
  if (next === text) return;
  const temporary = `${state}.tmp`;
  writeFileSync(temporary, next);
  renameSync(temporary, state);
}

const BACKUP_NAME = /^studio-.+\.sqlite$/;
const BACKUP_LIMIT = 3;

/** Checking a copy of a database in WAL mode leaves two empty files beside it. */
function removeJournalFiles(file: string) {
  for (const suffix of ['-shm', '-wal']) rmSync(`${file}${suffix}`, { force: true });
}

/**
 * A copy of the database, checked against the original, before any path changes. It takes its
 * final name only after the check, so a stopped start leaves no file that looks like a backup.
 */
function writeBackup(database: Database, folder: string) {
  const directory = path.join(stateFolder(folder), 'pre-relocation');
  const backup = path.join(
    directory,
    `studio-${new Date().toISOString().replace(/[:.]/g, '-')}-${process.pid}.sqlite`,
  );
  const temporary = `${backup}.${process.pid}.tmp`;
  const { Database: Sqlite } = sqlite();
  const count = (target: Database) =>
    JSON.stringify(
      ['libraries', 'catalog_images', 'jobs'].map((table) =>
        columnsOf(target, table).size
          ? (target.query(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n
          : 0,
      ),
    );
  try {
    mkdirSync(directory, { recursive: true });
    database.query('VACUUM INTO ?').run(temporary);
    const copy = new Sqlite(temporary, { readonly: true });
    try {
      const check = copy.query('PRAGMA quick_check').get() as { quick_check: string };
      if (check.quick_check !== 'ok' || count(copy) !== count(database))
        throw withServerText(
          new Error('the copy does not match the database'),
          serverText('maintenance.backupMismatch'),
        );
    } finally {
      copy.close();
    }
    renameSync(temporary, backup);
    removeJournalFiles(temporary);
  } catch (error) {
    rmSync(temporary, { force: true });
    removeJournalFiles(temporary);
    const prefix = 'The database backup failed, so nothing changed: ';
    const detail = error instanceof Error ? error.message : String(error);
    throw withServerText(
      new Error(prefix + detail, { cause: error }),
      errorServerText(error) ??
        serverText('maintenance.backupFailed', {
          detailStart: prefix.length,
          detailEnd: prefix.length + detail.length,
        }),
    );
  }
  for (const name of readdirSync(directory)
    .filter((name) => BACKUP_NAME.test(name))
    .sort()
    .slice(0, -BACKUP_LIMIT)) {
    try {
      rmSync(path.join(directory, name), { force: true });
    } catch {
      // A locked old copy only uses disk space; the next repair removes it.
    }
  }
}

const PARTIAL_BACKUP = /\.tmp(-journal|-wal|-shm)?$/;

/**
 * Removes the unfinished copies that a start killed during a backup left behind. Call it only while
 * holding the folder lock, so no other process is still writing one.
 */
export function removePartialBackups(folder: string) {
  for (const kind of ['pre-relocation', 'pre-migration']) {
    const directory = path.join(stateFolder(folder), kind);
    if (!existsSync(directory)) continue;
    for (const name of readdirSync(directory).filter((name) => PARTIAL_BACKUP.test(name))) {
      try {
        rmSync(path.join(directory, name), { force: true });
      } catch {
        // A locked file only uses disk space; the next start tries again.
      }
    }
  }
}

/** A stop while a repair folds its journal into the database leaves a large one. */
export function hasLargeJournal(folder: string) {
  try {
    return statSync(`${databaseFile(folder)}-wal`).size > LARGE_JOURNAL_BYTES;
  } catch {
    return false;
  }
}

/** Folds the journal into the database. Call it only while holding the folder lock. */
export function foldJournal(folder: string) {
  const schema = probe(folder)?.schema;
  // A database that this Studio refuses stays as it is.
  if (schema !== 'current' && schema !== 'pending') return;
  const { Database: Sqlite } = sqlite();
  const database = new Sqlite(databaseFile(folder));
  try {
    database.run('PRAGMA busy_timeout = 5000');
    database.run('PRAGMA wal_checkpoint(TRUNCATE)');
  } finally {
    database.close();
  }
}

interface RepairOptions {
  /** A copy whose original stays: its waiting jobs must not run a second time. */
  cancelJobs?: boolean;
  onStep?: (step: LibraryWorkStep) => void;
}

interface SettleOptions extends RepairOptions {
  /** The look that the caller already took to choose which folder to lock. */
  inspection?: Inspection;
}

const ACTIVE_JOBS = "status IN ('queued', 'running')";

/**
 * Renames the stored paths from `stored` to the opened folder: a checked backup, then one
 * transaction. An interrupted run leaves the old database, and the next start repairs it.
 * Returns null when another start has repaired the folder since it was looked at.
 */
function repairLibraryPaths(
  opened: string,
  stored: string,
  options: RepairOptions & { missing?: number },
): LibraryRepairNotice | null {
  const file = databaseFile(opened);
  accessSync(file, fsConstants.W_OK);
  const notice = {
    from: stored,
    missing: options.missing ?? countFiles(opened, stored).missing,
  };
  const mover = createPathMover(stored, opened);
  const { Database: Sqlite } = sqlite();
  const database = new Sqlite(file);
  try {
    database.run('PRAGMA busy_timeout = 5000');
    // The journal is folded in on close, so the files below are written right after the commit.
    database.run('PRAGMA wal_autocheckpoint = 0');
    const repaired = () => {
      const current = storedFolderOf(database);
      return current !== null && samePath(current, opened);
    };
    if (repaired()) return null;
    options.onStep?.('backup');
    writeBackup(database, opened);
    options.onStep?.('paths');
    const renamed = database
      .transaction(() => {
        // Another start repaired it while this one made its backup.
        if (repaired()) return false;
        rewriteLibraries(database, mover);
        rewriteColumns(database, mover);
        rewriteFileMoves(database, mover);
        rewriteSettings(database, mover);
        const at = new Date().toISOString();
        if (options.cancelJobs && columnsOf(database, 'jobs').has('completed_at'))
          database
            .query(
              `UPDATE jobs SET status = 'cancelled', updated_at = ?, completed_at = ? WHERE ${ACTIVE_JOBS}`,
            )
            .run(at, at);
        database
          .query(
            'INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at',
          )
          .run(LIBRARY_REPAIR_NOTICE_KEY, JSON.stringify(notice), at);
        return true;
      })
      .immediate();
    // Outside the transaction: a file cannot be rolled back with it.
    if (!renamed) return null;
    rewriteStateFiles(opened, mover);
    return notice;
  } finally {
    database.close();
  }
}

/** The image files that the old records name: here, not here, and only in the old folder. */
function countFiles(opened: string, stored: string) {
  const mover = createPathMover(stored, opened);
  const counts = { found: 0, missing: 0, onlyOld: 0 };
  return readDatabase(opened, (database) => {
    if (!columnsOf(database, 'catalog_images').has('file_path')) return counts;
    for (const row of database.query('SELECT file_path FROM catalog_images').iterate()) {
      const old = (row as { file_path: string }).file_path;
      const next = mover.target(old);
      if (next === null) continue;
      if (existsSync(next)) {
        counts.found += 1;
        continue;
      }
      counts.missing += 1;
      if (existsSync(old)) counts.onlyOld += 1;
    }
    return counts;
  });
}

/** Images that neither data folder holds, and the folder they are all in. */
function outsideImages(opened: string, stored: string) {
  const api = pathsOf(stored);
  return readDatabase(opened, (database) => {
    if (!columnsOf(database, 'catalog_images').has('is_deleted')) return null;
    let images = 0;
    let folder = '';
    for (const row of database
      .query('SELECT file_path FROM catalog_images WHERE is_deleted = 0')
      .iterate()) {
      const value = (row as { file_path: string }).file_path;
      if (
        !isAbsoluteFor(api, value) ||
        isInside(api, stored, value) ||
        isInside(api, opened, value)
      )
        continue;
      images += 1;
      folder ||= api.dirname(value);
      while (!isInside(api, folder, value) && api.dirname(folder) !== folder)
        folder = api.dirname(folder);
    }
    return images ? { images, folder } : null;
  });
}

function activeJobs(folder: string) {
  return readDatabase(folder, (database) =>
    columnsOf(database, 'jobs').has('status')
      ? (
          database.query(`SELECT COUNT(*) AS n FROM jobs WHERE ${ACTIVE_JOBS}`).get() as {
            n: number;
          }
        ).n
      : 0,
  );
}

type FileCounts = ReturnType<typeof countFiles>;

type Inspection =
  | { kind: 'ready'; folder: string }
  | { kind: 'repair'; folder: string; stored: string; files: FileCounts }
  | {
      kind: 'ask';
      folder: string;
      stored: string;
      state: LibraryQuestion['state'];
      problem?: LibraryProblem['code'];
      files?: FileCounts;
    };

function readRememberedOriginal(folder: string) {
  try {
    return (JSON.parse(readFileSync(answerFile(folder), 'utf8')) as { original?: string }).original;
  } catch {
    return undefined;
  }
}

/** A network share that does not answer can block for seconds, so it is not compared here. */
const isShare = (value: string) => value.startsWith('\\\\');

/** Where macOS and Linux mount drives, with the number of folders that name one mount. */
const MOUNT_ROOTS: [string, number][] = [
  ['/Volumes', 1],
  ['/mnt', 1],
  ['/run/media', 2],
  ['/media', 2],
];

/**
 * Whether the drive or share of a path is there. On macOS and Linux a missing drive looks like a
 * missing folder under a mount root, or like the empty folder that a fixed mount leaves.
 */
function isDriveThere(
  folder: string,
  list: (directory: string) => string[] = (directory) => readdirSync(directory),
) {
  const api = pathsOf(folder);
  const holdsSomething = (directory: string) => {
    try {
      return list(directory).length > 0;
    } catch {
      return false;
    }
  };
  if (api === path.win32) return holdsSomething(path.win32.parse(folder).root);
  for (const [root, depth] of MOUNT_ROOTS) {
    if (!folder.startsWith(`${root}/`)) continue;
    const parts = folder.slice(root.length + 1).split('/');
    return holdsSomething(
      [root, ...parts.slice(0, Math.min(depth, parts.length - 1) || 1)].join('/'),
    );
  }
  return true;
}

/** Call after the location check has ruled out an existing Library with a damaged database. */
export function isUninitializedDatabase(folder: string) {
  return !statSync(databaseFile(folder), { throwIfNoEntry: false })?.size;
}

// ensureLibrary creates the directory tree and README before SQLite's first write.
// Any other file (including a journal), link or unknown directory requires recovery.
function onlyStartupFiles(folder: string, relative = ''): boolean {
  return readdirSync(path.join(folder, relative), { withFileTypes: true }).every((entry) => {
    const name = relative ? relative + '/' + entry.name : entry.name;
    if (entry.isDirectory())
      return LIBRARY_FOLDERS.some((dir) => dir === name) && onlyStartupFiles(folder, name);
    if (!entry.isFile()) return false;
    if (name === '.studio/studio.sqlite') return true;
    if (name !== 'README.txt') return false;
    const readme = path.join(folder, name);
    return (
      statSync(readme).size === Buffer.byteLength(LIBRARY_README) &&
      readFileSync(readme, 'utf8') === LIBRARY_README
    );
  });
}

/** An unavailable volume is not a new data folder. Check before startup creates anything. */
function openingProblem(folder: string): LibraryProblem['code'] | null {
  if (!existsSync(folder)) {
    const connected =
      process.platform === 'win32' ? existsSync(path.parse(folder).root) : isDriveThere(folder);
    return connected ? null : 'drive-offline';
  }
  const file = databaseFile(folder);
  try {
    accessSync(folder, fsConstants.W_OK);
    if (existsSync(file)) {
      if (!statSync(file).size && !onlyStartupFiles(folder)) return 'unreadable';
      accessSync(path.dirname(file), fsConstants.W_OK);
      // Windows access() ignores ACLs. Request write access without creating or changing the file.
      if (process.platform === 'win32') closeSync(openSync(file, 'r+'));
      else accessSync(file, fsConstants.R_OK | fsConstants.W_OK);
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EBUSY') return 'in-use';
    return 'no-permission';
  }
  return null;
}

/** Looks only; nothing is written. */
export function inspectLibraryLocation(opened: string, depth = 0): Inspection {
  const ready = { kind: 'ready', folder: opened } as const;
  const failed = (problem: LibraryProblem['code']) =>
    ({ kind: 'ask', folder: opened, stored: opened, state: 'failed', problem }) as const;
  const problem = openingProblem(opened);
  if (problem) return failed(problem);
  if (isUninitializedDatabase(opened)) return ready;
  const found = probe(opened);
  if (!found) return failed('unreadable');
  if (!found.stored || found.schema === 'newer' || found.schema === 'too-old') return ready;
  const { stored } = found;
  if (samePath(stored, opened)) return ready;
  // Another name of this folder: keep the name that the records use.
  if (sameFolder(stored, opened)) return { kind: 'ready', folder: stored };
  const ask = { kind: 'ask', folder: opened, stored } as const;
  const remembered = readRememberedOriginal(opened);
  if (depth === 0 && remembered && samePath(remembered, stored)) {
    const problem = originalProblem(stored);
    if (problem === null) return inspectLibraryLocation(stored, 1);
    // Never repair or open the copy in its place: the user chose the original.
    return problem === 'missing'
      ? { ...ask, state: 'original-missing' }
      : { ...ask, state: 'copy', problem };
  }
  if (holdsStudioDatabase(stored)) {
    const problem = originalProblem(stored);
    return { ...ask, state: 'copy', ...(problem && problem !== 'missing' ? { problem } : {}) };
  }
  const line = process.env[STALE_LINE_ENV];
  if (line && samePath(line, stored) && !existsSync(stored) && !isDriveThere(stored))
    return { ...ask, state: 'unconfirmed' };
  const files = countFiles(opened, stored);
  if (files.onlyOld > 0 || files.missing > files.found)
    return { ...ask, state: 'incomplete', files };
  return { kind: 'repair', folder: opened, stored, files };
}

/**
 * The cheap look of a normal start: the folder to open when nothing has to be repaired, updated or
 * asked, or null when that takes the child process.
 */
export function readyLibraryFolder(opened: string, depth = 0): string | null {
  if (openingProblem(opened)) return null;
  if (isUninitializedDatabase(opened)) return opened;
  // Every read goes through the journal, so a large one is left to the child process.
  if (hasLargeJournal(opened)) return null;
  const found = probe(opened);
  if (!found) return null;
  if (found.schema === 'newer' || found.schema === 'too-old') return opened;
  const { stored, schema } = found;
  const settled = (folder: string) => (schema === 'pending' ? null : folder);
  if (!stored || samePath(stored, opened)) return settled(opened);
  if (!isShare(stored) && sameFolder(stored, opened)) return settled(stored);
  const remembered = readRememberedOriginal(opened);
  const original = depth === 0 && remembered && samePath(remembered, stored);
  if (original && !isShare(stored) && !originalProblem(stored))
    return readyLibraryFolder(stored, 1);
  return null;
}

/** Whether opening this folder's database would update its schema. */
export function hasPendingSchema(folder: string) {
  return !isUninitializedDatabase(folder) && probe(folder)?.schema === 'pending';
}

export type LibraryLocation =
  | { waiting: false; folder: string; repaired: LibraryRepairNotice | null }
  | { waiting: true; status: LibraryQuestion };

/** The language saved in this folder, so the page speaks it. */
export function readLibraryLanguage(folder: string) {
  try {
    return readDatabase(folder, (database) => {
      const row = database
        .query("SELECT value FROM settings WHERE key = 'editable_studio_settings'")
        .get() as { value: string } | null;
      return (JSON.parse(row?.value ?? '{}') as { language?: string }).language === 'es'
        ? 'es'
        : 'en';
    });
  } catch {
    return 'en';
  }
}

/** A code that the page can translate and give the fix for, and the system's own text. */
export function libraryProblem(error: unknown): LibraryProblem {
  const detail = error instanceof Error ? error.message : String(error);
  const code = /SQLITE_FULL|ENOSPC|disk is full|no space/i.test(detail)
    ? 'no-space'
    : /EPERM|EACCES|EROFS|SQLITE_READONLY|read-?only|not permitted|permission denied/i.test(detail)
      ? 'no-permission'
      : /SQLITE_BUSY|EBUSY|database is locked/i.test(detail)
        ? 'in-use'
        : 'other';
  return { code, detail, detailText: errorServerText(error) };
}

export function libraryQuestion(
  folder: string,
  stored: string,
  state: LibraryQuestion['state'],
  error: LibraryProblem | null = null,
  files?: FileCounts,
): LibraryLocation {
  const attempt = <T>(read: () => T, fallback: T) => {
    try {
      return read();
    } catch {
      return fallback;
    }
  };
  const other = !samePath(stored, folder) && holdsStudioDatabase(stored);
  return {
    waiting: true,
    status: {
      state,
      opened: readFacts(folder),
      original: other ? readFacts(stored) : null,
      from: stored,
      files:
        files ?? attempt(() => countFiles(folder, stored), { found: 0, missing: 0, onlyOld: 0 }),
      outside: other ? attempt(() => outsideImages(folder, stored), null) : null,
      activeJobs: other ? attempt(() => activeJobs(folder), 0) : 0,
      busy: false,
      step: null,
      language: readLibraryLanguage(folder),
      error,
    },
  };
}

function repairOrWait(
  folder: string,
  stored: string,
  options: RepairOptions & { missing?: number },
): LibraryLocation {
  try {
    return { waiting: false, folder, repaired: repairLibraryPaths(folder, stored, options) };
  } catch (error) {
    return libraryQuestion(folder, stored, 'failed', libraryProblem(error));
  }
}

/** Repairs a moved folder, or says what the user must decide before Studio may write. */
export function settleLibraryLocation(
  opened: string,
  options: SettleOptions = {},
): LibraryLocation {
  const inspection = options.inspection ?? inspectLibraryLocation(opened);
  if (inspection.kind === 'ready')
    return { waiting: false, folder: inspection.folder, repaired: null };
  const { folder, stored } = inspection;
  if (inspection.kind === 'repair')
    return repairOrWait(folder, stored, { ...options, missing: inspection.files.missing });
  return libraryQuestion(
    folder,
    stored,
    inspection.state,
    inspection.problem ? { code: inspection.problem, detail: null } : null,
    inspection.files,
  );
}

/** The user's answer to a question. */
export function answerLibraryLocation(
  opened: string,
  choice: LibraryChoice,
  options: SettleOptions = {},
): LibraryLocation {
  const inspection = options.inspection ?? inspectLibraryLocation(opened);
  if (
    choice === 'check-again' ||
    inspection.kind === 'ready' ||
    (inspection.kind === 'ask' && inspection.state === 'failed')
  )
    return settleLibraryLocation(opened, { ...options, inspection });
  const { folder, stored } = inspection;
  if (choice === 'use-this') {
    const result = repairOrWait(folder, stored, {
      ...options,
      missing: inspection.files?.missing,
      cancelJobs: holdsStudioDatabase(stored),
    });
    // The user's earlier "keep the original" no longer holds.
    if (!result.waiting) rmSync(answerFile(folder), { force: true });
    return result;
  }
  // Saved only for an original that Studio can open, or the next start could not ask again.
  const problem = originalProblem(stored);
  if (problem === 'missing') return libraryQuestion(folder, stored, 'original-missing');
  if (problem) return libraryQuestion(folder, stored, 'copy', { code: problem, detail: null });
  mkdirSync(stateFolder(folder), { recursive: true });
  writeFileSync(answerFile(folder), `${JSON.stringify({ original: stored })}\n`);
  // The answer changes what there is to see, so look again.
  return settleLibraryLocation(opened, { ...options, inspection: undefined });
}

/** Removes the path line with this value; the rest of the file stays byte for byte. */
export function removeLibraryLine(envPath: string, value: string) {
  const lines = readFileSync(envPath, 'utf8').split(/(?<=\n)/);
  const kept = lines.filter((line) => {
    const match = /^\s*(?:export\s+)?STUDIO_LIBRARY_DIR\s*=/.test(line);
    // Read the value as the start does, with its quotes and escaped dollar signs.
    const written = match && readBootstrapEnv(line).STUDIO_LIBRARY_DIR;
    return !written || !samePath(written, value);
  });
  if (kept.length !== lines.length) writeFileSync(envPath, kept.join(''));
}
