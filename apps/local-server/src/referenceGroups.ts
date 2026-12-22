import { existsSync, lstatSync } from 'node:fs';
import type { Database } from 'bun:sqlite';
import { getDb } from './db/connection';
import { searchFile, previousIndex, indexPage } from './catalogIndex';
import type { VisualGrouper } from './catalogOrganize';
import { groupVisually } from './visualGroups';

// Suggest has no dependency on a running extension. It opens an existing index read-only.
export const referenceGroups: VisualGrouper = async (workspace, ids) => {
  const file = existsSync(searchFile()) ? searchFile() : previousIndex();
  const empty = { groups: [], pending: ids.length };
  if (!file || !existsSync(file)) return { ...empty, state: 'off' };
  let db: Database | undefined;
  try {
    const info = lstatSync(file);
    if (!info.isFile() || info.nlink !== 1) return { ...empty, state: 'unavailable' };
    const Sqlite = getDb().constructor as typeof Database;
    db = new Sqlite(file, { readonly: true });
    const read = db.query('SELECT fingerprint,vector FROM vectors WHERE workspace=? AND id=?');
    const rows = new Float32Array(ids.length * 768),
      grouped: string[] = [];
    let pending = 0;
    for (const id of ids) {
      const hit = read.get(workspace, id) as {
        fingerprint: string;
        vector: Uint8Array | null;
      } | null;
      if (!hit) {
        pending++;
        continue;
      }
      if (hit.vector?.byteLength !== 768 * 4) continue;
      const stamp = (await indexPage(workspace, id))[0]?.stamp;
      if (!stamp || !hit.fingerprint.endsWith(':' + stamp)) {
        pending++;
        continue;
      }
      rows.set(
        new Float32Array(hit.vector.buffer, hit.vector.byteOffset, 768),
        grouped.length * 768,
      );
      grouped.push(id);
    }
    const groups = groupVisually(rows, grouped.length).map((group) => group.map((i) => grouped[i]));
    return { groups, pending, state: pending ? 'indexing' : 'ready' };
  } catch {
    return { ...empty, state: 'unavailable' };
  } finally {
    db?.close();
  }
};
