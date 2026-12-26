/**
 * The heavy part of opening a data folder, in its own process so that the server keeps answering:
 * the repair of a moved folder and the database update. The server never opens the database for
 * writing while this runs.
 */
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import type { LibraryChoice, LibraryWorkStep } from '../../../packages/shared/src/libraryLocation';
import { getSettings, loadDotEnvLocal } from './config';
import { closeDb, getDb } from './db/connection';
import { migrateDatabase } from './db/migrations';
import { ensureLibrary } from './library';
import {
  answerLibraryLocation,
  foldJournal,
  hasLargeJournal,
  hasPendingSchema,
  inspectLibraryLocation,
  libraryProblem,
  libraryQuestion,
  removePartialBackups,
  settleLibraryLocation,
  type LibraryLocation,
} from './libraryLocation';
import { LIBRARY_WORKER_PREFIX, type LibraryWorkerMessage } from './libraryLocationRun';

const emit = (message: LibraryWorkerMessage) =>
  process.stdout.write(`${LIBRARY_WORKER_PREFIX}${JSON.stringify(message)}\n`);
const onStep = (step: LibraryWorkStep) => emit({ step });

/**
 * One process at a time writes to a data folder, also when an earlier start left its process
 * behind. The lock is a database transaction, so it ends with the process that holds it.
 */
function lockFolder(folder: string) {
  const { Database } = createRequire(import.meta.url)('bun:sqlite') as typeof import('bun:sqlite');
  const state = path.join(folder, '.studio', 'state');
  mkdirSync(state, { recursive: true });
  const lock = new Database(path.join(state, 'maintenance.lock'));
  for (let attempt = 0; ; attempt += 1) {
    try {
      lock.run('BEGIN EXCLUSIVE');
      return () => {
        lock.run('ROLLBACK');
        lock.close();
      };
    } catch (error) {
      if (libraryProblem(error).code !== 'in-use') throw error;
      if (attempt === 0) onStep('waiting');
      Bun.sleepSync(500);
    }
  }
}

function migrate(folder: string): LibraryLocation | null {
  if (!hasPendingSchema(folder)) return null;
  try {
    process.env.STUDIO_LIBRARY_DIR = folder;
    ensureLibrary();
    try {
      migrateDatabase(getDb(), onStep);
    } finally {
      closeDb();
    }
    return null;
  } catch (error) {
    return libraryQuestion(folder, folder, 'failed', libraryProblem(error));
  }
}

function work(opened: string, choice: LibraryChoice | 'start'): LibraryLocation {
  onStep('checking');
  const inspection = inspectLibraryLocation(opened);
  if (inspection.kind === 'ask' && inspection.state === 'failed')
    return settleLibraryLocation(opened, { inspection });
  const answered = choice === 'use-this' || choice === 'use-original';
  const fold = inspection.kind === 'ready' && hasLargeJournal(inspection.folder);
  // A question writes nothing, so it also takes no lock inside the folder.
  const writes =
    answered ||
    inspection.kind === 'repair' ||
    fold ||
    (inspection.kind === 'ready' && hasPendingSchema(inspection.folder));
  let release: (() => void) | null = null;
  try {
    if (writes) {
      release = lockFolder(inspection.folder);
      removePartialBackups(inspection.folder);
    }
    if (fold) foldJournal(inspection.folder);
    // "Ready" is cheap to see again, and another process may have worked while this one waited.
    const look = inspection.kind === 'ready' ? undefined : inspection;
    const result = answered
      ? answerLibraryLocation(opened, choice, { onStep, inspection: look })
      : settleLibraryLocation(opened, { onStep, inspection: look });
    if (result.waiting) return result;
    return migrate(result.folder) ?? result;
  } catch (error) {
    return libraryQuestion(opened, opened, 'failed', libraryProblem(error));
  } finally {
    release?.();
  }
}

if (import.meta.main) {
  loadDotEnvLocal();
  emit({ result: work(getSettings().libraryDir, process.argv[2] as LibraryChoice | 'start') });
}
