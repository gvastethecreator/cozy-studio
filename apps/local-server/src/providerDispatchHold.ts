import { setSaveCheckpoint } from './imageSaveWait';
import { createHash, randomUUID } from 'node:crypto';
import {
  readFileSync,
  realpathSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Database } from 'bun:sqlite';
import { serverText } from '../../../packages/shared/src/serverMessages';
import { addJobEvent } from './db/events';
import { listRecoverableJobs, updateJobStatus } from './db/jobs';
import { getSettingValue, setSettingValue } from './db/settings';

// A backup can return to the same path. Rotate a matching stamp outside the Library
// on each start so even an in-place rollback cannot reuse a previous startup's queue.
function renewQueueStamp(databasePath: string, previous: string | null, next: string) {
  try {
    const file = realpathSync.native(databasePath);
    const { dev, ino } = statSync(file, { bigint: true });
    if (!ino) return null;
    const id = createHash('sha256')
      .update(JSON.stringify([file, String(dev), String(ino)]))
      .digest('hex');
    const marker = path.join(tmpdir(), 'cozy-studio-queue-' + id);
    let interrupted: Set<string> | null = null;
    try {
      const [stamp, ...ids] = readFileSync(marker, 'utf8').split('\n');
      if (stamp === previous) interrupted = new Set(ids);
    } catch {
      // First start, a copy, or a cleared temporary directory.
    }
    const pending = marker + '.' + next;
    writeFileSync(pending, next, { flag: 'wx', mode: 0o600 });
    try {
      renameSync(pending, marker);
    } catch {
      unlinkSync(pending);
      return null;
    }
    setSaveCheckpoint((ids) => {
      try {
        writeFileSync(pending, [next, ...ids].join('\n'), { mode: 0o600 });
        renameSync(pending, marker);
      } catch {
        // A missing stamp moves open work to review instead of dispatching twice.
        try {
          unlinkSync(marker);
        } catch {
          /* Temporary volume unavailable. */
        }
      }
    });
    return interrupted;
  } catch {
    return null;
  }
}

export function recoverStartupQueue(db: Database, databasePath: string) {
  return db
    .transaction(() => {
      const jobs = listRecoverableJobs(db);
      const key = 'queueStartupStamp';
      const next = randomUUID();
      const interrupted = renewQueueStamp(databasePath, getSettingValue(key, db), next);
      setSettingValue(key, next, undefined, db);

      return jobs.filter((job) => {
        // Finalization uses an existing local file and never contacts a provider.
        if (job.finalization || (interrupted && !interrupted.has(job.id))) return true;
        const unsaved = interrupted?.has(job.id);
        const message = unsaved
          ? 'Image not saved. Check the provider’s history before retrying.'
          : 'Studio could not verify this queue after a restart or restore. Check for an existing result before retrying.';
        updateJobStatus(job.id, 'needs_review', message, db);
        addJobEvent(
          job.id,
          'job.needs_review',
          message,
          { errorText: serverText(unsaved ? 'job.reviewUnsaved' : 'job.queueReview') },
          db,
        );
        return false;
      });
    })
    .immediate();
}

export const SUBSCRIPTION_HTTP_DIAGNOSTIC_REVISION = 'named_seconds_v1' as const;

export function providerDispatchHeld(env: Record<string, string | undefined> = process.env) {
  return env.STUDIO_HOLD_PROVIDER_DISPATCH === '1';
}

export function scheduleRecoverableJobs<T>(
  jobs: readonly T[],
  enqueue: (job: T) => void,
  hold: boolean,
) {
  if (hold) return { scheduled: 0, held: jobs.length };
  for (const job of jobs) enqueue(job);
  return { scheduled: jobs.length, held: 0 };
}
