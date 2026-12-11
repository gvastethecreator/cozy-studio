import type { Database } from 'bun:sqlite';
import { existsSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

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
export const ORGANIZER_PLAN_FILE = 'organizer.sqlite';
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

interface PlanRow {
  id: string;
  status: string;
  source: string;
  updated_at: string;
  body: string;
}

export interface OrganizerPlanMigrationResult {
  migrated: number;
  wizardBackup: string;
  targetBackup: string | null;
}

const hasTable = (db: Database, name: string) =>
  Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name));

/** `<file>.bak-organizer-<stamp>` written with VACUUM INTO and checked before it is trusted. */
function checkedBackup(file: string, countTable: string): string {
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
  let target = `${file}.bak-organizer-${stamp}`;
  for (let index = 2; existsSync(target); index += 1)
    target = `${file}.bak-organizer-${stamp}-${index}`;
  const count = (db: Database) =>
    hasTable(db, countTable)
      ? (db.prepare(`SELECT COUNT(*) AS n FROM ${countTable}`).get() as { n: number }).n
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
  return target;
}

/**
 * Moves the Wizard's `organizer_plans` rows into `<dataDir>/organizer.sqlite`. Returns null when
 * there is nothing to move: no Wizard library, no table (never made or already migrated) or no
 * rows. A plan id the extension already has keeps the extension's copy.
 */
export function migrateWizardOrganizerPlans(options: {
  wizardLibraryFile: string;
  dataDir: string;
}): OrganizerPlanMigrationResult | null {
  const { wizardLibraryFile, dataDir } = options;
  if (!existsSync(wizardLibraryFile)) return null;
  const probe = openDatabase(wizardLibraryFile, { readonly: true });
  let rows: PlanRow[];
  try {
    if (!hasTable(probe, SOURCE_TABLE)) return null;
    rows = probe
      .prepare(`SELECT id, status, source, updated_at, body FROM ${SOURCE_TABLE}`)
      .all() as PlanRow[];
  } finally {
    probe.close(true);
  }
  if (rows.length === 0) return null;

  const wizardBackup = checkedBackup(wizardLibraryFile, SOURCE_TABLE);
  const targetFile = path.join(dataDir, ORGANIZER_PLAN_FILE);
  const targetBackup = existsSync(targetFile) ? checkedBackup(targetFile, SOURCE_TABLE) : null;

  const target = openDatabase(targetFile, { create: true, strict: true });
  try {
    target.exec('PRAGMA busy_timeout = 5000;');
    target.exec(TARGET_SCHEMA);
    const insert = target.prepare(
      'INSERT OR IGNORE INTO organizer_plans (id, status, source, updated_at, body) VALUES (?, ?, ?, ?, ?)',
    );
    target.transaction(() => {
      for (const row of rows) insert.run(row.id, row.status, row.source, row.updated_at, row.body);
    })();
    // Every Wizard id must now be in the extension's file before the Wizard table is renamed.
    const present = new Set(
      (target.prepare('SELECT id FROM organizer_plans').all() as { id: string }[]).map(
        (row) => row.id,
      ),
    );
    const missing = rows.filter((row) => !present.has(row.id));
    if (missing.length > 0)
      throw new Error(`${missing.length} plans did not reach the extension's file`);
  } finally {
    target.close(true);
  }

  const wizard = openDatabase(wizardLibraryFile);
  try {
    wizard.exec('PRAGMA busy_timeout = 5000;');
    let renamed = MIGRATED_TABLE;
    for (let index = 2; hasTable(wizard, renamed); index += 1)
      renamed = `${MIGRATED_TABLE}_${index}`;
    wizard.exec(`ALTER TABLE ${SOURCE_TABLE} RENAME TO ${renamed}`);
  } finally {
    wizard.close(true);
  }
  return { migrated: rows.length, wizardBackup, targetBackup };
}
