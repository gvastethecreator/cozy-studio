import type { CatalogProgress } from '../../../packages/shared/src';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { peekDefaultDb } from './db/connection';
import { storageVolume } from './studioStorage';
import { publishEvent } from './events';

type Action = CatalogProgress['action'];
const active = new Set<CatalogProgress>();

export function catalogProgress() {
  return active.values().next().value ?? null;
}

// Do not flash the status bar for short operations. One timer per long operation,
// independent of the number of files. The oldest operation owns the label.
export function trackCatalogProgress(action: Action, total?: number) {
  const progress: CatalogProgress = { action, done: 0, total };
  const report = () => {
    const current = catalogProgress();
    publishEvent('catalog.progress', current && { ...current });
  };
  const timer = setInterval(() => {
    active.add(progress);
    if (catalogProgress() === progress) report();
  }, 350);
  return {
    progress,
    close() {
      clearInterval(timer);
      const shown = catalogProgress() === progress;
      active.delete(progress);
      if (shown) report();
    },
  };
}

// SQLite normally checkpoints in the thread that did the last write. On a large
// Library even one such flush can block every request for several seconds.
function checkpoint(filename: string) {
  return new Promise<void>((resolve) => {
    const worker = new Worker(new URL('./catalogCheckpointWorker.ts', import.meta.url), {
      workerData: filename,
    });
    worker.once('error', () => resolve());
    worker.once('exit', () => resolve());
  }).catch(() => undefined);
}

export function beginCatalogWrites(count: number) {
  if (count < 32 || typeof Bun === 'undefined') return;
  const db = peekDefaultDb();
  if (!db?.filename || db.filename === ':memory:') return;
  try {
    // Keep SQLite's automatic safety net (128 MiB at the standard page size).
    if (storageVolume(path.dirname(db.filename)).libraryFreeBytes < 256 * 1024 * 1024) return;
    const previous = db
      .query<{ wal_autocheckpoint: number }, []>('PRAGMA wal_autocheckpoint')
      .get()!.wal_autocheckpoint;
    if (!previous || previous >= 32768) return;
    db.run('PRAGMA wal_autocheckpoint = 32768');
    return {
      flush: () => checkpoint(db.filename),
      async close() {
        await checkpoint(db.filename);
        try {
          if (peekDefaultDb() === db) db.run(`PRAGMA wal_autocheckpoint = ${previous}`);
        } catch {
          // A closing connection must not turn a committed import into a failed one.
        }
      },
    };
  } catch {
    // Low space or unavailable volume: keep the normal SQLite policy.
    return;
  }
}

// Finish each file and its transaction before returning control to the event loop.
export async function* catalogBatch<T>(action: Action, items: readonly T[]) {
  const writes =
    action === 'export' || action === 'scan' || action === 'hash' || action === 'thumbnail'
      ? undefined
      : beginCatalogWrites(items.length);
  const tracker = trackCatalogProgress(action, items.length);
  let start = performance.now();
  try {
    for (const item of items) {
      yield item;
      tracker.progress.done++;
      if (writes && tracker.progress.done % 500 === 0 && tracker.progress.done < items.length)
        await writes.flush();
      if (tracker.progress.done % 100 === 0 || performance.now() - start >= 32) {
        await new Promise<void>((resolve) => setImmediate(resolve));
        start = performance.now();
      }
    }
  } finally {
    try {
      await writes?.close();
    } finally {
      tracker.close();
    }
  }
}
