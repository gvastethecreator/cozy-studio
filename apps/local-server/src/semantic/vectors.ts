import type { Database } from 'bun:sqlite';
import { existsSync, lstatSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { isPathInside } from '../pathContainment';
import { SEMANTIC_REVISION } from './assets';

export type Mode = 'enabled' | 'off' | 'paused';
interface Entry {
  id: string;
  file: string;
  root: string;
  hash: string | null;
}
const CATALOG = `SELECT i.id, i.file_path AS file,l.path AS root,i.content_sha256 AS hash
 FROM catalog_images i JOIN libraries l ON i.library_id=l.id
 WHERE i.is_deleted=0 AND COALESCE(i.workspace_id,'default')=?`;
// Imported references are indexed so Suggest can group them. Search never ranks them: the catalog
// query that feeds `nearest` lists outputs only. They come first, so they are ready sooner.
const INDEX_ORDER = " ORDER BY i.origin != 'input'";

// The DB is a disposable sibling of this Library's own catalog. A fresh, disabled Library
// gets no file or schema change. A memory-only catalog never opens a file.
export function createVectors(db: Database) {
  const file =
    db.filename && db.filename !== ':memory:' ? db.filename + '.semantic.sqlite' : ':memory:';
  let cache: Database | undefined;
  let closed = false;
  function open() {
    if (closed) throw Error('Semantic index closed.');
    if (cache) return cache;
    if (file !== ':memory:' && existsSync(file)) {
      const info = lstatSync(file);
      if (!info.isFile() || info.nlink !== 1) throw Error('Invalid semantic index.');
    }
    const Sqlite = db.constructor as typeof Database;
    const index = new Sqlite(file);
    index.run('PRAGMA busy_timeout=3000');
    index.run(
      `CREATE TABLE IF NOT EXISTS workspaces (workspace TEXT PRIMARY KEY, mode TEXT NOT NULL)`,
    );
    index.run(`CREATE TABLE IF NOT EXISTS vectors (
    workspace TEXT NOT NULL,id TEXT NOT NULL,fingerprint TEXT NOT NULL,vector BLOB,
    PRIMARY KEY(workspace,id)) WITHOUT ROWID`);
    cache = index;
    return cache;
  }
  function mode(workspace: string): Mode {
    if (!cache && (file === ':memory:' || !existsSync(file))) return 'off';
    const row = open().query('SELECT mode FROM workspaces WHERE workspace=?').get(workspace) as {
      mode: Mode;
    } | null;
    return row?.mode ?? 'off';
  }
  function setMode(workspace: string, value: Mode) {
    open().query('INSERT OR REPLACE INTO workspaces VALUES(?,?)').run(workspace, value);
  }
  function clear(workspace: string) {
    open().query('DELETE FROM vectors WHERE workspace=?').run(workspace);
  }
  function entries(workspace: string) {
    return db.query(CATALOG + INDEX_ORDER).all(workspace) as Entry[];
  }
  function find(workspace: string, id: string) {
    return db.query(CATALOG + ' AND i.id=?').get(workspace, id) as Entry | null;
  }
  function purgeRemoved(workspace: string, rows: Entry[]) {
    const keep = new Set(rows.map((row) => row.id));
    const index = open();
    const old = index.query('SELECT id FROM vectors WHERE workspace=?').all(workspace) as {
      id: string;
    }[];
    const remove = index.query('DELETE FROM vectors WHERE workspace=? AND id=?');
    index.transaction(() => {
      for (const { id } of old) if (!keep.has(id)) remove.run(workspace, id);
    })();
  }
  function counts(workspace: string) {
    if (!cache && (file === ':memory:' || !existsSync(file))) return { indexed: 0, failed: 0 };
    const row = open()
      .query(
        'SELECT COUNT(vector) AS indexed,COUNT(*)-COUNT(vector) AS failed FROM vectors WHERE workspace=?',
      )
      .get(workspace) as { indexed: number; failed: number };
    return row;
  }
  function state(workspace: string, id: string) {
    return open()
      .query(
        'SELECT fingerprint,vector IS NOT NULL AS indexed FROM vectors WHERE workspace=? AND id=?',
      )
      .get(workspace, id) as { fingerprint: string; indexed: number } | null;
  }
  function write(workspace: string, id: string, fingerprint: string, vector: Float32Array | null) {
    open()
      .query('INSERT OR REPLACE INTO vectors VALUES(?,?,?,?)')
      .run(
        workspace,
        id,
        fingerprint,
        vector ? new Uint8Array(vector.buffer, vector.byteOffset, vector.byteLength) : null,
      );
  }
  async function read(workspace: string, row: Entry) {
    const stored = open()
      .query('SELECT fingerprint,vector FROM vectors WHERE workspace=? AND id=?')
      .get(workspace, row.id) as { fingerprint: string; vector: Uint8Array | null } | null;
    if (stored?.vector?.byteLength !== 768 * 4 || (await fingerprint(row)) !== stored.fingerprint)
      return null;
    return new Float32Array(stored.vector.buffer, stored.vector.byteOffset, 768);
  }
  // Score only IDs that the catalog query allowed. Bound SQLite materialization, yield between
  // batches, then perform filesystem checks only on the best matches (and replacements).
  async function nearest(
    workspace: string,
    candidates: Set<string>,
    query: Float32Array,
    limit: number,
    signal: AbortSignal,
  ) {
    const ids = Array.from(candidates);
    const select = open().query(
      'SELECT id,fingerprint,vector FROM vectors WHERE workspace=? AND id IN (SELECT value FROM json_each(?)) AND vector IS NOT NULL',
    );
    const scores: { id: string; score: number; fingerprint: string }[] = [];
    for (let i = 0; i < ids.length; i += 256) {
      if (i) await new Promise<void>((resolve) => setImmediate(resolve));
      signal.throwIfAborted();
      const rows = select.all(workspace, JSON.stringify(ids.slice(i, i + 256))) as {
        id: string;
        fingerprint: string;
        vector: Uint8Array;
      }[];
      for (const row of rows) {
        if (row.vector.byteLength !== 768 * 4) continue;
        const v = new Float32Array(row.vector.buffer, row.vector.byteOffset, 768);
        let score = 0;
        for (let j = 0; j < 768; j++) score += query[j] * v[j];
        if (Number.isFinite(score))
          scores.push({ id: row.id, score, fingerprint: row.fingerprint });
      }
    }
    scores.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
    const ranked: { id: string; score: number }[] = [];
    for (const hit of scores) {
      const row = find(workspace, hit.id);
      if (row && (await fingerprint(row)) === hit.fingerprint)
        ranked.push({ id: hit.id, score: hit.score });
      signal.throwIfAborted();
      if (ranked.length === limit) break;
    }
    return ranked.filter((hit) => find(workspace, hit.id) !== null);
  }
  return {
    mode,
    setMode,
    clear,
    entries,
    find,
    purgeRemoved,
    counts,
    state,
    write,
    read,
    nearest,
    close() {
      closed = true;
      cache?.close();
      cache = undefined;
    },
  };
}

// The catalog hash accounts for managed rewrites. Disk identity also catches replaced or
// modified files before a catalog refresh, including old entries without a content digest.
export async function fingerprint(row: Entry) {
  try {
    if (
      !path.isAbsolute(row.file) ||
      !path.isAbsolute(row.root) ||
      !isPathInside(row.root, row.file)
    )
      return null;
    const s = await stat(row.file, { bigint: true });
    if (!s.isFile()) return null;
    return [SEMANTIC_REVISION, row.hash, s.dev, s.ino, s.size, s.ctimeNs, s.mtimeNs].join(':');
  } catch {
    return null;
  }
}
