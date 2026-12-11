import { randomUUID } from 'node:crypto';
import type { Database } from 'bun:sqlite';
import {
  SAVED_STYLE_MIX_SCHEMA_VERSION,
  sanitizeCreateSavedStyleMixInput,
  sanitizeUpdateSavedStyleMixInput,
  type CreateSavedStyleMixInput,
  type SavedStyleMix,
  type SavedStyleMixSlot,
  type UpdateSavedStyleMixInput,
} from '../../../packages/shared/src/savedStyleMixes';
import { getDb } from './db/connection';

export interface SavedStyleMixStore {
  listSavedStyleMixes(): SavedStyleMix[];
  getSavedStyleMix(id: string): SavedStyleMix | null;
  createSavedStyleMix(input: CreateSavedStyleMixInput): SavedStyleMix;
  updateSavedStyleMix(id: string, patch: UpdateSavedStyleMixInput): SavedStyleMix | null;
  deleteSavedStyleMix(id: string): SavedStyleMix | null;
}

function now() {
  return new Date().toISOString();
}

function createSavedStyleMixId() {
  return `style-mix-${randomUUID()}`;
}

function parseSlotsJson(value: string | null | undefined): SavedStyleMixSlot[] {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? (parsed as SavedStyleMixSlot[]) : [];
  } catch {
    return [];
  }
}

interface SavedStyleMixRow {
  id: string;
  name: string;
  slots_json: string;
  created_at: string;
  updated_at: string;
}

function mapSavedStyleMix(row: SavedStyleMixRow): SavedStyleMix {
  return {
    schemaVersion: SAVED_STYLE_MIX_SCHEMA_VERSION,
    id: row.id,
    name: row.name,
    slots: parseSlotsJson(row.slots_json),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function createSqliteSavedStyleMixStore(database?: Database): SavedStyleMixStore {
  const db = () => getDb(database);

  function getSavedStyleMix(id: string): SavedStyleMix | null {
    const row = db()
      .query('SELECT * FROM saved_style_mixes WHERE id = ?')
      .get(id) as SavedStyleMixRow | null;
    return row ? mapSavedStyleMix(row) : null;
  }

  return {
    listSavedStyleMixes() {
      const rows = db()
        .query('SELECT * FROM saved_style_mixes ORDER BY updated_at DESC, id DESC')
        .all() as SavedStyleMixRow[];
      return rows.map(mapSavedStyleMix);
    },
    getSavedStyleMix,
    createSavedStyleMix(input) {
      const sanitized = sanitizeCreateSavedStyleMixInput(input);
      if (!sanitized.ok || !sanitized.value) {
        throw new Error(`Invalid saved style mix: ${sanitized.issues.join('; ')}`);
      }
      const createdAt = now();
      const mix: SavedStyleMix = {
        schemaVersion: SAVED_STYLE_MIX_SCHEMA_VERSION,
        id: createSavedStyleMixId(),
        name: sanitized.value.name,
        slots: sanitized.value.slots,
        createdAt,
        updatedAt: createdAt,
      };
      db()
        .query(
          `INSERT INTO saved_style_mixes (id, name, slots_json, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?)`,
        )
        .run(mix.id, mix.name, JSON.stringify(mix.slots), mix.createdAt, mix.updatedAt);
      return mix;
    },
    updateSavedStyleMix(id, patch) {
      const current = getSavedStyleMix(id);
      if (!current) return null;
      const sanitized = sanitizeUpdateSavedStyleMixInput(patch);
      if (!sanitized.ok || !sanitized.value) {
        throw new Error(`Invalid saved style mix patch: ${sanitized.issues.join('; ')}`);
      }
      const next: SavedStyleMix = {
        ...current,
        name: sanitized.value.name ?? current.name,
        slots: sanitized.value.slots ?? current.slots,
        updatedAt: now(),
      };
      db()
        .query(
          `UPDATE saved_style_mixes
           SET name = ?, slots_json = ?, updated_at = ?
           WHERE id = ?`,
        )
        .run(next.name, JSON.stringify(next.slots), next.updatedAt, id);
      return next;
    },
    deleteSavedStyleMix(id) {
      const current = getSavedStyleMix(id);
      if (!current) return null;
      db().query('DELETE FROM saved_style_mixes WHERE id = ?').run(id);
      return current;
    },
  };
}
