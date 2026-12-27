import type { Database } from 'bun:sqlite';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { resolveStudioDataRoot } from '../../config';

const runtimeRequire = createRequire(import.meta.url);

/** Loads bun:sqlite on first use, as db/connection.ts does, so Vitest can import the server. */
function openDatabase(...args: ConstructorParameters<typeof Database>): Database {
  const { Database: DatabaseConstructor } = runtimeRequire(
    'bun:sqlite',
  ) as typeof import('bun:sqlite');
  return new DatabaseConstructor(...args);
}

// One-time move of the Organizer plans from the Prompt Wizard library to the Cozy Organizer
// extension's own SQLite file (ADR 0016 → Migration). It runs before the extension's first start:
// both files are backed up and checked, the rows are copied as they are, every id is verified in
// the copy, and only then is the Wizard table renamed. The rows stay in the Wizard library under
// the new name; nothing is deleted.

/** The extension's plan file inside `ExtensionData/cozy.organizer/`; the extension opens the same name. */
const ORGANIZER_PLAN_FILE = 'organizer.sqlite';
const SOURCE_TABLE = 'organizer_plans';
const MIGRATED_TABLE = 'organizer_plans_migrated';
/** The extension's table, same shape as the Wizard's. Keep in sync with the extension's store. */
const TARGET_SCHEMA = `
CREATE TABLE IF NOT EXISTS organizer_plans (
  id TEXT PRIMARY KEY,
  status TEXT NOT NULL,
  source TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  body TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS organizer_plans_updated ON organizer_plans (updated_at DESC);`;

const hasTable = (db: Database, name: string) =>
  Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name));

/** `<file>.bak-organizer-<stamp>` written with VACUUM INTO and checked before it is trusted. */
function checkedBackup(file: string) {
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
  let target = `${file}.bak-organizer-${stamp}`;
  for (let index = 2; existsSync(target); index += 1)
    target = `${file}.bak-organizer-${stamp}-${index}`;
  const count = (db: Database) =>
    hasTable(db, SOURCE_TABLE)
      ? (db.prepare(`SELECT COUNT(*) AS n FROM ${SOURCE_TABLE}`).get() as { n: number }).n
      : 0;
  const source = openDatabase(file, { readonly: true });
  let expected: number;
  try {
    expected = count(source);
    source.prepare('VACUUM INTO ?').run(target);
  } finally {
    source.close(true);
  }
  const copy = openDatabase(target, { readonly: true });
  try {
    const check = copy.prepare('PRAGMA integrity_check').get() as Record<string, unknown> | null;
    if (!check || Object.values(check)[0] !== 'ok' || count(copy) !== expected) {
      throw new Error(`the backup of ${path.basename(file)} did not check out`);
    }
  } catch (error) {
    copy.close(true);
    rmSync(target, { force: true });
    throw error;
  }
  copy.close(true);
}

/** Only the built-in Wizard used this location. The current Wizard is a separate extension. */
function wizardFile() {
  const override = process.env.PROMPT_WIZARD_DATA_DIR;
  if (override !== undefined) {
    if (!path.isAbsolute(override)) throw new Error('Expected an absolute Wizard data directory.');
    return path.join(override, 'library.sqlite');
  }
  const folder =
    process.platform === 'darwin' || process.platform === 'win32'
      ? 'Prompt Wizard'
      : 'prompt-wizard';
  return path.join(path.dirname(resolveStudioDataRoot()), folder, 'library.sqlite');
}

export function migrateWizardOrganizerPlans(dataDir: string) {
  const file = wizardFile();
  if (!existsSync(file)) return;
  const wizard = openDatabase(file, { readwrite: true });
  try {
    if (!hasTable(wizard, SOURCE_TABLE)) return;
    // Keep the source stable from backup through rename. A crash after the target commit
    // leaves the source in place. Repeating the copy preserves the Organizer's newer rows.
    wizard
      .transaction(() => {
        const rows = wizard
          .query('SELECT id, status, source, updated_at, body FROM organizer_plans')
          .all() as {
          id: string;
          status: string;
          source: string;
          updated_at: string;
          body: string;
        }[];
        if (!rows.length) return;
        for (const row of rows) {
          const plan = JSON.parse(row.body);
          if (
            plan.id !== row.id ||
            !Array.isArray(plan.groups) ||
            !Array.isArray(plan.operationIds) ||
            !Array.isArray(plan.unchangedIds) ||
            !Array.isArray(plan.skippedImageIds)
          )
            throw new Error('Invalid Wizard plan');
        }
        checkedBackup(file);
        mkdirSync(dataDir, { recursive: true });
        const dest = path.join(dataDir, ORGANIZER_PLAN_FILE);
        if (existsSync(dest)) checkedBackup(dest);
        const target = openDatabase(dest, { create: true, strict: true });
        try {
          target
            .transaction(() => {
              target.exec(TARGET_SCHEMA);
              const insert = target.prepare(
                'INSERT INTO organizer_plans (id,status,source,updated_at,body) VALUES (?,?,?,?,?) ON CONFLICT(id) DO NOTHING',
              );
              const find = target.prepare('SELECT 1 FROM organizer_plans WHERE id = ?');
              for (const row of rows) {
                insert.run(row.id, row.status, row.source, row.updated_at, row.body);
                if (!find.get(row.id)) throw new Error('Missing Organizer plan after copy');
              }
            })
            .immediate();
        } finally {
          target.close(true);
        }
        let renamed = MIGRATED_TABLE;
        for (let n = 2; hasTable(wizard, renamed); n++) renamed = MIGRATED_TABLE + '_' + n;
        wizard.exec('ALTER TABLE organizer_plans RENAME TO ' + renamed);
      })
      .immediate();
  } finally {
    wizard.close(true);
  }
}
