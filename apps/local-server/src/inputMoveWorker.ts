import { Database } from 'bun:sqlite';
import { moveLegacyInputs } from './inputStore';

declare const self: Worker;

self.onmessage = ({
  data,
}: MessageEvent<{ libraryDir: string; libraryId: string; dbPath: string }>) => {
  try {
    const db = new Database(data.dbPath, { readwrite: true, create: false });
    let result;
    try {
      db.exec('PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;');
      result = moveLegacyInputs(data.libraryDir, data.libraryId, db);
    } finally {
      db.close();
    }
    self.postMessage(result);
  } catch {
    // A database or filesystem error can contain private paths.
    self.postMessage(null);
  }
};
