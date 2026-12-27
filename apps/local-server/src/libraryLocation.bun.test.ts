import { Database } from 'bun:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { dropStaleLibraryLine } from '../../../scripts/portable-start';
import { serializeEnvPath } from './config';
import { migrateDatabase } from './db/migrations';
import { LIBRARY_FOLDERS, LIBRARY_README } from './library';
import {
  answerLibraryLocation,
  inspectLibraryLocation,
  readyLibraryFolder,
  removeLibraryLine,
  settleLibraryLocation,
  STALE_LINE_ENV,
} from './libraryLocation';

let root: string;
beforeEach(() => {
  root = mkdtempSync(path.join(os.tmpdir(), 'studio-location-'));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

const databaseOf = (folder: string) => path.join(folder, '.studio', 'studio.sqlite');
const touch = (file: string) => {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, 'image');
};

/** A data folder whose database names `folder` and one image per relative or absolute path. */
function seed(folder: string, images: string[]) {
  mkdirSync(path.join(folder, '.studio'), { recursive: true });
  const database = new Database(databaseOf(folder));
  migrateDatabase(database);
  database
    .query(
      `INSERT INTO libraries (id, name, path, is_default, created_at, kind)
       VALUES ('default', 'Output', ?, 1, '2026-01-01T00:00:00.000Z', 'output')`,
    )
    .run(folder);
  images.forEach((image, index) => {
    database
      .query(
        `INSERT INTO catalog_images (id, library_id, file_path, public_url, mime_type, workspace_id, created_at)
         VALUES (?, 'default', ?, '/library/x.png', 'image/png', 'default', '2026-01-01T00:00:00.000Z')`,
      )
      .run(`image-${index}`, path.resolve(folder, image));
  });
  database.close();
}

function storedPaths(folder: string) {
  const database = new Database(databaseOf(folder));
  const library = database.query('SELECT path FROM libraries WHERE is_default = 1').get() as {
    path: string;
  };
  const images = database.query('SELECT file_path FROM catalog_images ORDER BY id').all() as {
    file_path: string;
  }[];
  database.close();
  return [library.path, ...images.map((image) => image.file_path)];
}

describe('a data folder that was moved or copied', () => {
  it('repairs a moved folder after a backup, so no stored path stays in the old one', () => {
    const [before, after] = [path.join(root, 'before'), path.join(root, 'after')];
    const unreadable = path.join(root, 'unreadable');
    mkdirSync(path.dirname(databaseOf(unreadable)), { recursive: true });
    writeFileSync(databaseOf(unreadable), '');
    expect(readyLibraryFolder(unreadable)).toBe(unreadable);
    for (const dir of LIBRARY_FOLDERS) mkdirSync(path.join(unreadable, dir), { recursive: true });
    writeFileSync(path.join(unreadable, 'README.txt'), LIBRARY_README);
    expect(readyLibraryFolder(unreadable)).toBe(unreadable);
    expect(settleLibraryLocation(unreadable)).toMatchObject({ waiting: false, folder: unreadable });
    for (const file of [
      'outputs/still-here.png',
      '.studio/studio.sqlite-journal',
      '.studio/state/backup.sqlite',
      'README.txt',
    ]) {
      const evidence = path.join(unreadable, file);
      touch(evidence);
      expect(readyLibraryFolder(unreadable)).toBeNull();
      expect(settleLibraryLocation(unreadable)).toMatchObject({
        waiting: true,
        status: { state: 'failed', opened: { images: null }, error: { code: 'unreadable' } },
      });
      expect(readFileSync(databaseOf(unreadable))).toHaveLength(0);
      rmSync(evidence);
    }
    touch(databaseOf(unreadable));
    expect(readyLibraryFolder(unreadable)).toBeNull();
    expect(answerLibraryLocation(unreadable, 'use-this')).toMatchObject({
      waiting: true,
      status: { state: 'failed', error: { code: 'unreadable' } },
    });
    const outside = path.join(root, 'outside.png');
    seed(before, ['outputs/here.png', 'outputs/gone.png', outside]);
    touch(path.join(before, 'outputs/here.png'));
    renameSync(before, after);
    // A folder registered at its new path beside the row that still holds the old one.
    const rows = new Database(databaseOf(after));
    const register = (id: string, folder: string) =>
      rows.run(
        "INSERT INTO libraries (id, name, path, created_at, kind) VALUES (?, 'Out', ?, 'x', 'output')",
        [id, folder],
      );
    rows.run(
      "INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES ('editable_studio_settings', ?, 'x')",
      [JSON.stringify({ outputDirectory: path.join(before, 'outputs') })],
    );
    register('old-outputs', path.join(before, 'outputs'));
    register('new-outputs', path.join(after, 'outputs'));
    rows.close();

    const result = settleLibraryLocation(after);

    expect(result).toMatchObject({ waiting: false, repaired: { missing: 1 } });
    expect(storedPaths(after)).toEqual([
      after,
      path.join(after, 'outputs', 'here.png'),
      path.join(after, 'outputs', 'gone.png'),
      outside,
    ]);
    expect(readdirSync(path.join(after, '.studio', 'state', 'pre-relocation'))).toHaveLength(1);
    const repaired = new Database(databaseOf(after));
    expect(
      repaired.query("SELECT value FROM settings WHERE key = 'editable_studio_settings'").get(),
    ).toEqual({
      value: JSON.stringify({ outputDirectory: path.join(after, 'outputs') }),
    });
    expect(
      repaired.query("SELECT path FROM libraries WHERE id LIKE '%-outputs' ORDER BY id").all(),
    ).toEqual([
      { path: path.join(after, 'outputs') },
      { path: path.join(after, 'outputs') + path.sep },
    ]);
    repaired.close();
    expect(inspectLibraryLocation(after)).toEqual({ kind: 'ready', folder: after });
  });

  it('asks before it writes to a copy, and remembers "keep the original"', () => {
    const [original, copy] = [path.join(root, 'original'), path.join(root, 'copy')];
    seed(original, ['outputs/a.png']);
    seed(copy, []);
    const database = new Database(databaseOf(copy));
    database.query('UPDATE libraries SET path = ?').run(original);
    database.close();
    const untouched = readFileSync(databaseOf(copy));

    expect(settleLibraryLocation(copy)).toMatchObject({
      waiting: true,
      status: { state: 'copy', original: { path: original, images: 1 } },
    });
    expect(readFileSync(databaseOf(copy))).toEqual(untouched);
    expect(existsSync(path.join(copy, '.studio', 'state'))).toBe(false);

    expect(answerLibraryLocation(copy, 'use-original')).toMatchObject({
      waiting: false,
      folder: original,
    });
    expect(inspectLibraryLocation(copy)).toEqual({ kind: 'ready', folder: original });
    // An original that is not there is never replaced by the copy.
    renameSync(original, path.join(root, 'unplugged'));
    expect(settleLibraryLocation(copy)).toMatchObject({
      waiting: true,
      status: { state: 'original-missing', from: original },
    });
    expect(readFileSync(databaseOf(copy))).toEqual(untouched);
  });

  it('does not repair on its own while image files are only in the old folder', () => {
    const [before, after] = [path.join(root, 'before'), path.join(root, 'after')];
    seed(before, ['outputs/a.png', 'outputs/b.png']);
    renameSync(before, after);
    touch(path.join(before, 'outputs/a.png'));
    touch(path.join(after, 'outputs/b.png'));

    expect(settleLibraryLocation(after)).toMatchObject({
      waiting: true,
      status: { state: 'incomplete', files: { found: 1, missing: 1, onlyOld: 1 } },
    });
    expect(storedPaths(after)[0]).toBe(before);
    expect(answerLibraryLocation(after, 'use-this')).toMatchObject({
      waiting: false,
      repaired: { missing: 1 },
    });
  });

  it('leaves out only the automatic portable line that the folder beside app/ proves stale', () => {
    const app = path.join(root, 'new', 'app');
    const beside = path.join(root, 'new', 'Cozy Studio Library');
    const old = path.join(root, 'old', 'Cozy Studio Library');
    seed(old, []);
    mkdirSync(path.dirname(beside), { recursive: true });
    renameSync(old, beside);
    mkdirSync(app, { recursive: true });
    const envFile = path.join(app, '.env.local');
    const drop = (line: string) => {
      writeFileSync(envFile, `A=1\r\nSTUDIO_LIBRARY_DIR=${line}\r\nB=2\r\n`);
      const env: NodeJS.ProcessEnv = { STUDIO_LIBRARY_DIR: line };
      dropStaleLibraryLine(envFile, app, env);
      return [env.STUDIO_LIBRARY_DIR, env[STALE_LINE_ENV], readFileSync(envFile, 'utf8')];
    };

    const chosen = path.join(root, 'chosen', 'Cozy Studio Library');
    expect(drop(chosen)[0]).toBe(chosen);
    const file = `A=1\r\nSTUDIO_LIBRARY_DIR=${old}\r\nB=2\r\n`;
    // The line stays until the server has repaired the folder or the user has answered.
    expect(drop(old)).toEqual([beside, old, file]);
    removeLibraryLine(envFile, old);
    expect(readFileSync(envFile, 'utf8')).toBe('A=1\r\nB=2\r\n');
    // The line that Studio writes for a path with these characters is quoted and escaped.
    const marked = path.join(root, 'a $b #c', 'Cozy Studio Library');
    writeFileSync(envFile, `STUDIO_LIBRARY_DIR=${serializeEnvPath(marked)}\nB=2\n`);
    removeLibraryLine(envFile, marked);
    expect(readFileSync(envFile, 'utf8')).toBe('B=2\n');
  });
});
