import type { Database } from 'bun:sqlite';
import {
  customProviderManifest,
  validateCustomProviderDescriptor,
  type CustomProviderDescriptor,
  type CustomProviderRecord,
} from '../../../../../packages/shared/src/customProviders';
import { setCustomProviderManifests } from '../../../../../packages/shared/src/providers/registry';
import { getDb, peekDefaultDb } from '../../db/connection';

interface CustomProviderRow {
  id: string;
  descriptor_json: string;
  last_success_at: string | null;
  created_at: string;
  updated_at: string;
}

let cachedRecords: CustomProviderRecord[] = [];

function parseRow(row: CustomProviderRow): CustomProviderRecord | null {
  let raw: unknown;
  try {
    raw = JSON.parse(row.descriptor_json);
  } catch {
    return null;
  }
  // Checked again on load (ADR 0017): a row that no longer validates is not registered.
  const result = validateCustomProviderDescriptor(raw);
  if (!result.ok || result.descriptor.id !== row.id) return null;
  return {
    descriptor: result.descriptor,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastSuccessAt: row.last_success_at,
  };
}

function readRows(db: Database) {
  return db
    .query(
      'SELECT id, descriptor_json, last_success_at, created_at, updated_at FROM custom_generation_providers ORDER BY created_at, id',
    )
    .all() as CustomProviderRow[];
}

/**
 * Reloads the custom providers from SQLite and registers their manifests. Studio calls it at
 * startup and after each change. Without an open database it registers none.
 */
export function loadCustomProviders(db: Database | null = peekDefaultDb()) {
  cachedRecords = db ? readRows(db).flatMap((row) => parseRow(row) ?? []) : [];
  setCustomProviderManifests(cachedRecords.map(customProviderManifest));
  return cachedRecords;
}

/** The registered custom providers, from the last load. */
export function listCustomProviderRecords(): readonly CustomProviderRecord[] {
  return cachedRecords;
}

export function getCustomProviderRecord(providerId: string | null | undefined) {
  return cachedRecords.find((record) => record.descriptor.id === providerId) ?? null;
}

export function customProviderExists(providerId: string, db?: Database) {
  return Boolean(
    getDb(db).query('SELECT 1 FROM custom_generation_providers WHERE id = ?').get(providerId),
  );
}

/** Inserts or replaces a validated descriptor. The id and the creation time never change. */
export function saveCustomProvider(
  descriptor: CustomProviderDescriptor,
  now = new Date().toISOString(),
  db?: Database,
) {
  const database = getDb(db);
  database
    .query(
      `INSERT INTO custom_generation_providers
         (id, kind, schema_version, descriptor_json, last_success_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, NULL, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         kind = excluded.kind,
         schema_version = excluded.schema_version,
         descriptor_json = excluded.descriptor_json,
         updated_at = excluded.updated_at`,
    )
    .run(
      descriptor.id,
      descriptor.kind,
      descriptor.schemaVersion,
      JSON.stringify(descriptor),
      now,
      now,
    );
  loadCustomProviders(database);
}

export function removeCustomProvider(providerId: string, db?: Database) {
  const database = getDb(db);
  const removed =
    database.query('DELETE FROM custom_generation_providers WHERE id = ?').run(providerId).changes >
    0;
  loadCustomProviders(database);
  return removed;
}

/** Records a job that saved an image, which clears the Untested label. */
export function markCustomProviderSucceeded(
  providerId: string,
  now = new Date().toISOString(),
  db: Database | null = peekDefaultDb(),
) {
  if (!db || !getCustomProviderRecord(providerId)) return;
  db.query('UPDATE custom_generation_providers SET last_success_at = ? WHERE id = ?').run(
    now,
    providerId,
  );
  loadCustomProviders(db);
}
