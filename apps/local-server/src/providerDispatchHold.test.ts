import {
  protectImageRequest,
  trackImageWriter,
  holdImageWriter,
  releaseImageWriter,
} from './imageSaveWait';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openTestDatabase } from './db/testDatabase';
import { getJob, markReviewJobFailed, requeueJob } from './db/jobs';
import { getSettingValue, setSettingValue } from './db/settings';
import { describe, expect, it, vi } from 'vitest';

import {
  providerDispatchHeld,
  recoverStartupQueue,
  scheduleRecoverableJobs,
} from './providerDispatchHold';

describe('provider dispatch hold', () => {
  it('holds only when the env flag is exactly 1', () => {
    expect(providerDispatchHeld({})).toBe(false);
    expect(providerDispatchHeld({ STUDIO_HOLD_PROVIDER_DISPATCH: 'true' })).toBe(false);
    expect(providerDispatchHeld({ STUDIO_HOLD_PROVIDER_DISPATCH: '1' })).toBe(true);
  });

  it('leaves recoverable jobs unscheduled while held and enqueues them otherwise', () => {
    const enqueue = vi.fn();
    expect(scheduleRecoverableJobs([{ id: 'queued' }, { id: 'running' }], enqueue, true)).toEqual({
      scheduled: 0,
      held: 2,
    });
    expect(enqueue).not.toHaveBeenCalled();
    expect(scheduleRecoverableJobs([{ id: 'queued' }], enqueue, false)).toEqual({
      scheduled: 1,
      held: 0,
    });
    expect(enqueue).toHaveBeenCalledWith({ id: 'queued' });

    const folder = mkdtempSync(path.join(tmpdir(), 'studio-queue-'));
    try {
      const file = path.join(folder, 'studio.sqlite');
      const copy = path.join(folder, 'copy.sqlite');
      writeFileSync(file, '');
      writeFileSync(copy, '');
      const db = openTestDatabase();
      vi.stubEnv('TMP', folder);
      vi.stubEnv('TEMP', folder);
      vi.stubEnv('TMPDIR', folder);
      const queue =
        db.query(`INSERT INTO jobs (id, workspace_id, kind, provider_id, status,original_prompt,final_prompt_used,created_at,updated_at)
        VALUES (?, 'default','image_generate','chatgpt','queued','fixture','',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)`);
      queue.run('legacy');
      expect(recoverStartupQueue(db, file)).toEqual([]);
      expect(getJob('legacy', db)?.status).toBe('needs_review');
      queue.run('pending');
      queue.run('prediction');
      db.run(
        "UPDATE jobs SET status='running', provider_id='replicate', remote_execution_json=? WHERE id='prediction'",
        [
          JSON.stringify({
            providerId: 'replicate',
            phase: 'accepted',
            predictionId: 'slow',
            startedAt: 1,
          }),
        ],
      );
      trackImageWriter('prediction', () => {});
      protectImageRequest('prediction');
      queue.run('saving');
      db.run("UPDATE jobs SET status='running' WHERE id='saving'");
      queue.run('saved');
      db.run(
        "UPDATE jobs SET status='running', finalization_state='moving_asset' WHERE id='saved'",
      );
      trackImageWriter('saving', () => {});
      trackImageWriter('saved', () => {});
      try {
        protectImageRequest('saving');
        protectImageRequest('saved');
        holdImageWriter('saving', true);
        releaseImageWriter('saving', () => getJob('saving', db)?.status);
        db.run(
          "CREATE TEMP TRIGGER full_disk BEFORE UPDATE ON jobs BEGIN SELECT RAISE(ABORT, 'disk full'); END",
        );
        expect(() => recoverStartupQueue(db, file)).toThrow('disk full');
        db.run('DROP TRIGGER full_disk');
        const scheduled = recoverStartupQueue(db, file).map((job) => job.id);
        expect(scheduled.toSorted()).toEqual(['pending', 'prediction', 'saved']);
        db.run("UPDATE jobs SET status='completed' WHERE id='prediction'");
        db.run("UPDATE jobs SET status='succeeded' WHERE id='saved'");
        expect(getJob('saving', db)?.status).toBe('needs_review');
      } finally {
        releaseImageWriter('saving', () => getJob('saving', db)?.status);
        releaseImageWriter('prediction', () => getJob('prediction', db)?.status);
        releaseImageWriter('saved', () => getJob('saved', db)?.status);
      }
      const backup = getSettingValue('queueStartupStamp', db)!;
      trackImageWriter('finished', () => {});
      protectImageRequest('finished');
      releaseImageWriter('finished', () => 'completed');
      expect(getSettingValue('queueStartupStamp', db)).not.toBe(backup);
      expect(recoverStartupQueue(db, file).map((job) => job.id)).toEqual(['pending']);
      setSettingValue('queueStartupStamp', backup, undefined, db);
      expect(recoverStartupQueue(db, file)).toEqual([]);
      expect(getJob('pending', db)?.status).toBe('needs_review');
      expect(markReviewJobFailed('pending', db)?.status).toBe('failed');
      expect(requeueJob('pending', db)?.status).toBe('queued');
      expect(recoverStartupQueue(db, copy)).toEqual([]);
      expect(recoverStartupQueue(db, copy)).toEqual([]);
      expect(getJob('pending', db)?.status).toBe('needs_review');
    } finally {
      vi.unstubAllEnvs();
      rmSync(folder, { recursive: true, force: true });
    }
  });
});
