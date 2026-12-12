import type { Database } from 'bun:sqlite';
import { createHash } from 'node:crypto';
import type { DraftInputRegistration } from '../../../packages/shared/src';

const UUID = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const INPUT_KEY = /^(?:[a-f0-9]{64}|(?:content|imports)\/[a-f0-9]{64}\.(?:png|jpe?g|gif|webp))$/;

export function isDraftInputRegistration(value: unknown): value is DraftInputRegistration {
  if (!value || typeof value !== 'object' || Object.keys(value).length !== 4) return false;
  const { profile, slot, revision, references } = value as DraftInputRegistration;
  return (
    typeof profile === 'string' &&
    UUID.test(profile) &&
    typeof slot === 'string' &&
    (UUID.test(slot) || /^[1-9]\d{0,6}$/.test(slot)) &&
    Number.isSafeInteger(revision) &&
    revision > 0 &&
    (references === null ||
      (Array.isArray(references) &&
        references.every((key) => typeof key === 'string' && INPUT_KEY.test(key))))
  );
}

function resolveInputs(db: Database, references: string[]) {
  const hashes = JSON.stringify(
    references.map((key) => (key.includes('/') ? key.split('/')[1]!.slice(0, 64) : key)),
  );
  const paths = JSON.stringify(
    references.filter((key) => key.includes('/')).map((key) => '.studio/references/' + key),
  );
  return db
    .query<{ sha256: string }, [string, string]>(`
    WITH hashes AS (SELECT value FROM json_each(?))
    SELECT sha256 FROM input_blobs WHERE sha256 IN hashes
    UNION SELECT sha256 FROM input_blob_aliases WHERE source_sha256 IN hashes
    UNION SELECT sha256 FROM input_store_moves WHERE from_path IN (SELECT value FROM json_each(?))
  `)
    .all(hashes, paths)
    .map((row) => row.sha256);
}

/** A reservation can only grow the protected set. Only its own IDB completion can shrink it. */
export function registerDraftInputs(
  db: Database,
  { profile, slot, revision, references }: DraftInputRegistration,
) {
  return db
    .transaction(() => {
      const head = db
        .query<
          { revision: number; digest: string; current_refs: string; previous_refs: string },
          [string, string]
        >(
          'SELECT revision, digest, current_refs, previous_refs FROM draft_inputs WHERE profile = ? AND slot = ?',
        )
        .get(profile, slot);
      if (references === null) {
        if (revision !== head?.revision) return false;
        db.query("UPDATE draft_inputs SET previous_refs = '[]' WHERE profile = ? AND slot = ?").run(
          profile,
          slot,
        );
        return true;
      }
      const keys = [...new Set(references)].sort();
      const digest = createHash('sha256').update(JSON.stringify(keys)).digest('hex');
      if (head && revision <= head.revision)
        return revision === head.revision && digest === head.digest;
      const retained = head
        ? new Set<string>([...JSON.parse(head.previous_refs), ...JSON.parse(head.current_refs)])
        : new Set<string>();
      const current = resolveInputs(db, keys);
      for (const hash of current) retained.delete(hash);
      db.query(`INSERT INTO draft_inputs (profile, slot, revision, digest, current_refs, previous_refs)
      VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(profile, slot) DO UPDATE SET
        revision = excluded.revision, digest = excluded.digest,
        current_refs = excluded.current_refs, previous_refs = excluded.previous_refs`).run(
        profile,
        slot,
        revision,
        digest,
        JSON.stringify(current),
        JSON.stringify([...retained]),
      );
      return true;
    })
    .immediate();
}
