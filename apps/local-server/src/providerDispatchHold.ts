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
function renewQueueStamp(
  db: Database,
  databasePath: string,
  previous: string | null,
  next: string,
) {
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
    let current = next;
    const write = (ids: string[], settled = false) => {
      // In-place restore can preserve the file identity and the startup stamp.
      // Invalidate older backups before removing a paid request from the marker.
      if (settled) {
        current = randomUUID();
        try {
          setSettingValue('queueStartupStamp', current, undefined, db);
        } catch {
          // An unmatched marker also makes recovery stop for review.
        }
      }
      try {
        writeFileSync(pending, [current, ...ids].join('\n'), { mode: 0o600 });
        renameSync(pending, marker);
      } catch {
        // A missing stamp moves open work to review instead of dispatching twice.
        try {
          unlinkSync(marker);
        } catch {
          /* Temporary volume unavailable. */
        }
      }
    };
    return { interrupted, write };
  } catch {
    return null;
  }
}

export function recoverStartupQueue(db: Database, databasePath: string) {
  const { scheduled, write } = db
    .transaction(() => {
      const jobs = listRecoverableJobs(db);
      const key = 'queueStartupStamp';
      const next = randomUUID();
      const stamp = renewQueueStamp(db, databasePath, getSettingValue(key, db), next);
      const interrupted = stamp?.interrupted;
      setSettingValue(key, next, undefined, db);

      const scheduled = jobs.filter((job) => {
        // Finalization uses an existing local file and never contacts a provider.
        // The checkpoint exists only once every returned image is on disk.
        if (job.finalization) return true;
        // These adapters only read the accepted request by id on recovery.
        if (
          (job.providerId === 'replicate' || job.providerId === 'fal') &&
          job.remoteExecution?.providerId === job.providerId &&
          job.remoteExecution.phase === 'accepted'
        )
          return true;
        const unsaved = interrupted?.has(job.id);
        if (interrupted && !unsaved) return true;
        const message = unsaved
          ? 'Save unconfirmed. Check the provider’s history before retrying.'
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
      return { scheduled, write: stamp?.write };
    })
    .immediate();
  // Publish the next stamp only after the review transitions have committed.
  setSaveCheckpoint(write);
  return scheduled;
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
