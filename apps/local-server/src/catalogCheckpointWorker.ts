import { Database } from 'bun:sqlite';
import { workerData } from 'node:worker_threads';

// A passive checkpoint lets writers keep committing while SQLite copies the WAL.
// Never create a new database if the Library went away.
const db = new Database(workerData as string, { readwrite: true, create: false });
try {
  db.run('PRAGMA synchronous = NORMAL');
  // Drain the large prefix without taking the writer lock. If a favourite or
  // generation committed meanwhile, finish just that tail so the next writer
  // can reuse the WAL. Never wait on another writer or reader.
  const result = db
    .query<{ busy: number; log: number; checkpointed: number }, []>(
      'PRAGMA wal_checkpoint(PASSIVE)',
    )
    .get();
  if (result && !result.busy && result.log === result.checkpointed) {
    // Catch up on writes made during the large copy before requesting a restart.
    db.run('PRAGMA wal_checkpoint(PASSIVE)');
    db.run('PRAGMA wal_checkpoint(RESTART)');
  }
} finally {
  db.close();
}
