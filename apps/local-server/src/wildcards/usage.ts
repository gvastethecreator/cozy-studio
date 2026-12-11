// Ranking state of Wildcard Lists (ADR 0021): use counts, last use and favorites, by list id.
// The entries stay in their files; this table never holds a copy of them.
import type { Database } from 'bun:sqlite';
import { getDb } from '../db/connection';

export interface WildcardUsage {
  uses: number;
  lastUsedAt: string | null;
  favorite: boolean;
}

export interface WildcardUsageStore {
  read(): Map<string, WildcardUsage>;
  /** One use per list id; called once per accepted job. */
  recordUses(listIds: readonly string[], at: string): void;
  setFavorite(listId: string, favorite: boolean): void;
}

export function createWildcardUsageStore(database?: () => Database): WildcardUsageStore {
  const db = database ?? (() => getDb());
  return {
    read() {
      const rows = db()
        .query('SELECT list_id, uses, last_used_at, favorite FROM wildcard_usage')
        .all() as {
        list_id: string;
        uses: number;
        last_used_at: string | null;
        favorite: number;
      }[];
      return new Map(
        rows.map((row) => [
          row.list_id,
          { uses: row.uses, lastUsedAt: row.last_used_at, favorite: row.favorite === 1 },
        ]),
      );
    },
    recordUses(listIds, at) {
      if (!listIds.length) return;
      const statement = db().query(
        `INSERT INTO wildcard_usage (list_id, uses, last_used_at) VALUES (?, 1, ?)
         ON CONFLICT(list_id) DO UPDATE SET uses = uses + 1, last_used_at = excluded.last_used_at`,
      );
      db().transaction(() => {
        for (const id of new Set(listIds)) statement.run(id, at);
      })();
    },
    setFavorite(listId, favorite) {
      db()
        .query(
          `INSERT INTO wildcard_usage (list_id, uses, favorite) VALUES (?, 0, ?)
           ON CONFLICT(list_id) DO UPDATE SET favorite = excluded.favorite`,
        )
        .run(listId, favorite ? 1 : 0);
    },
  };
}
