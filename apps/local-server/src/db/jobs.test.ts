import { DatabaseSync } from 'node:sqlite';
import type { Database } from 'bun:sqlite';
import { describe, expect, it, vi } from 'vitest';

import {
  getJobStatus,
  listJobSummariesFromDb,
  mapJobRow,
  markReviewJobFailed,
  requeueJob,
  updateJobStatus,
} from './jobs';

describe('getJobStatus', () => {
  it('returns result notices so a completed size mismatch is visible without review', () => {
    const sqlite = new DatabaseSync(':memory:');
    const db = { query: (sql: string) => sqlite.prepare(sql) } as unknown as Database;
    sqlite.exec(`
      CREATE TABLE jobs (id TEXT, status TEXT, error TEXT, updated_at TEXT, provider_id TEXT);
      CREATE TABLE job_events (id INTEGER PRIMARY KEY, job_id TEXT, type TEXT, message TEXT, metadata TEXT);
      INSERT INTO jobs VALUES ('job-1', 'completed', NULL, '2026-11-02T00:00:00.000Z', NULL);
      INSERT INTO jobs VALUES ('missing-base', 'failed', 'Google image_edit task requires an input or external_output asset', '2026-11-02T00:00:00.000Z', 'neon');
      INSERT INTO job_events (job_id, type, message) VALUES
        ('job-1', 'asset.created', 'Asset imported.'),
        ('job-1', 'asset.dimensions.info', 'Requested image size 1024x1024; provider returned 1024x1536. Original dimensions preserved.'),
        ('job-2', 'asset.dimensions.info', 'Another job.');
    `);

    expect(getJobStatus('missing-base', db)?.error).toMatch(/^neon .*Add the base image/);
    expect(getJobStatus('job-1', db)).toEqual({
      id: 'job-1',
      status: 'completed',
      error: null,
      updatedAt: '2026-11-02T00:00:00.000Z',
      notices: [
        'Requested image size 1024x1024; provider returned 1024x1536. Original dimensions preserved.',
      ],
    });
    expect(getJobStatus('missing', db)).toBeNull();
    sqlite.exec(`UPDATE jobs SET status = 'failed', error = 'No image';
      INSERT INTO job_events (job_id, type, message, metadata)
      VALUES ('job-1', 'job.failed', 'No image', '{"errorText":{"code":"job.noImage"}}')`);
    expect(getJobStatus('job-1', db)).toMatchObject({
      error: 'No image',
      errorText: { code: 'job.noImage' },
    });
    sqlite.exec(`UPDATE jobs SET error = 'Older uncoded error'`);
    expect(getJobStatus('job-1', db)?.errorText).toBeUndefined();
  });
});

describe('listJobSummariesFromDb', () => {
  it('uses projected columns without reading the Generation Task Spec', () => {
    const query = vi.fn((sql: string) => {
      expect(sql).not.toContain('source_spec_json');
      if (sql.includes('GROUP BY status'))
        return { all: () => [{ status: 'completed', count: 1 }] };
      if (sql.includes('COUNT(*)')) return { get: () => ({ count: 0 }) };
      if (sql.includes('SELECT DISTINCT') || !sql.includes("'completed', 'failed', 'cancelled'"))
        return { all: () => [] };
      return {
        all: () => [
          {
            id: 'job-1',
            workspace_id: 'workspace-1',
            recipe_id: 'styles',
            batch_id: 'batch-1',
            aspect_ratio: '2:3',
            kind: 'image_generate',
            provider_id: 'codex',
            status: 'completed',
            execution_json: null,
            prompt_preview: 'final prompt',
            error: null,
            created_at: '2026-08-08T00:00:00.000Z',
            updated_at: '2026-08-08T00:00:01.000Z',
            completed_at: '2026-08-08T00:00:01.000Z',
          },
        ],
      };
    });

    const summaries = listJobSummariesFromDb({
      query,
      transaction: (read: () => unknown) => read,
    } as never);

    expect(summaries.history).toEqual([
      expect.objectContaining({
        id: 'job-1',
        workspaceId: 'workspace-1',
        recipeId: 'styles',
        batchId: 'batch-1',
        aspectRatio: '2:3',
        promptPreview: 'final prompt',
      }),
    ]);
  });
});

describe('mapJobRow', () => {
  it('keeps the output folder and naming captured when the job was created', () => {
    const job = mapJobRow({
      id: 'job-1',
      kind: 'image_generate',
      status: 'queued',
      original_prompt: 'owl',
      final_prompt_used: 'owl',
      created_at: '2026-09-28T00:00:00.000Z',
      updated_at: '2026-09-28T00:00:00.000Z',
      library_id: 'library-1',
      library_root: 'D:/library',
      library_context_json: JSON.stringify({
        libraryId: 'stale',
        rootPath: 'D:/stale',
        output: { libraryId: 'pictures', rootPath: 'C:/Users/a/Pictures/Cozy Studio' },
        outputOrganization: { subfolderTokens: [], fileNameTemplate: '{date}_{style}_{prompt}' },
      }),
    });

    expect(job.libraryContext).toEqual({
      libraryId: 'library-1',
      rootPath: 'D:/library',
      output: { libraryId: 'pictures', rootPath: 'C:/Users/a/Pictures/Cozy Studio' },
      outputOrganization: { subfolderTokens: [], fileNameTemplate: '{date}_{style}_{prompt}' },
    });
  });

  it('preserves catalog_recorded and completed finalization states even when filePath is null', () => {
    const recorded = mapJobRow({
      id: 'job-cat',
      kind: 'image_generate',
      status: 'completed',
      original_prompt: 'owl',
      final_prompt_used: 'owl',
      created_at: '2026-09-28T00:00:00.000Z',
      updated_at: '2026-09-28T00:00:00.000Z',
      finalization_state: 'catalog_recorded',
      finalization_catalog_id: 'cat-1',
    });
    const completed = mapJobRow({
      id: 'job-done',
      kind: 'image_generate',
      status: 'completed',
      original_prompt: 'owl',
      final_prompt_used: 'owl',
      created_at: '2026-09-28T00:00:00.000Z',
      updated_at: '2026-09-28T00:00:00.000Z',
      finalization_state: 'completed',
      finalization_catalog_id: 'cat-2',
    });

    expect(recorded.finalization).toMatchObject({ state: 'catalog_recorded', catalogId: 'cat-1' });
    expect(completed.finalization).toMatchObject({ state: 'completed', catalogId: 'cat-2' });
  });
});

describe('markReviewJobFailed and updateJobStatus', () => {
  function createJobDb() {
    const sqlite = new DatabaseSync(':memory:');
    sqlite.exec(`
      CREATE TABLE jobs (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL DEFAULT 'default',
        recipe_id TEXT,
        batch_id TEXT,
        aspect_ratio TEXT,
        kind TEXT NOT NULL,
        provider_id TEXT,
        source_spec_json TEXT,
        status TEXT NOT NULL,
        execution_json TEXT,
        library_id TEXT,
        library_root TEXT,
        library_context_json TEXT,
        finalization_state TEXT,
        finalization_source_path TEXT,
        finalization_file_path TEXT,
        finalization_asset_id TEXT,
        finalization_catalog_id TEXT,
        finalization_outputs_json TEXT,
        remote_execution_json TEXT,
        original_prompt TEXT NOT NULL,
        expanded_prompt TEXT,
        final_prompt_used TEXT NOT NULL DEFAULT '',
        error TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        completed_at TEXT,
        attempt INTEGER NOT NULL DEFAULT 1,
        attempt_queued_at TEXT
      );
      CREATE TABLE job_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        job_id TEXT NOT NULL,
        type TEXT NOT NULL,
        message TEXT NOT NULL,
        metadata TEXT,
        created_at TEXT NOT NULL
      );
      CREATE TABLE job_attempts (
        job_id TEXT NOT NULL,
        attempt INTEGER NOT NULL,
        queued_at TEXT,
        archived_at TEXT NOT NULL,
        event_end_id INTEGER NOT NULL,
        job_json TEXT NOT NULL
      );
    `);
    return {
      query: (sql: string) => sqlite.prepare(sql),
      transaction: <T>(fn: () => T) => {
        const run = () => {
          sqlite.exec('BEGIN');
          try {
            const result = fn();
            sqlite.exec('COMMIT');
            return result;
          } catch (error) {
            sqlite.exec('ROLLBACK');
            throw error;
          }
        };
        run.immediate = run;
        return run;
      },
    } as unknown as Database;
  }

  it('closes extension remote_execution phase on markReviewJobFailed so retry can run, and keeps custom comfy resumable', () => {
    const db = createJobDb();
    db.query(
      `INSERT INTO jobs (id, kind, provider_id, status, remote_execution_json, original_prompt, created_at, updated_at)
       VALUES (?, 'image_generate', ?, 'needs_review', ?, 'prompt', '2026-10-01T00:00:00.000Z', '2026-10-01T00:00:00.000Z')`,
    ).run(
      'ext-review',
      'example.vendor/image',
      JSON.stringify({ providerId: 'example.vendor/image', phase: 'submitting', startedAt: 1 }),
    );
    db.query(
      `INSERT INTO jobs (id, kind, provider_id, status, remote_execution_json, original_prompt, created_at, updated_at)
       VALUES (?, 'image_generate', ?, 'needs_review', ?, 'prompt', '2026-10-01T00:00:00.000Z', '2026-10-01T00:00:00.000Z')`,
    ).run(
      'custom-comfy-review',
      'custom.comfy-1',
      JSON.stringify({
        providerId: 'custom.comfy-1',
        runtimeIdentity: 'local',
        promptId: 'prompt-1',
        phase: 'accepted',
        startedAt: 1,
      }),
    );

    db.query(
      "UPDATE jobs SET error = 'Unreadable', finalization_state = 'asset_moved', finalization_file_path = 'bad.png' WHERE id = 'ext-review'",
    ).run();
    db.query(`INSERT INTO job_events (job_id,type,message,metadata,created_at)
      VALUES ('ext-review','job.needs_review','Unreadable','{"errorText":{"code":"job.reviewUnreadable"}}',CURRENT_TIMESTAMP)`).run();
    const marked = markReviewJobFailed('ext-review', db);
    expect(marked?.status).toBe('failed');
    expect(marked?.remoteExecution?.phase).toBe('failed');

    const retried = requeueJob('ext-review', db);
    expect(retried?.status).toBe('queued');
    expect(retried?.remoteExecution).toBeNull();
    expect(retried?.finalization).toBeNull();

    expect(markReviewJobFailed('custom-comfy-review', db)).toBeNull();
  });

  it('clears completedAt when moving a job back to a non-terminal status', () => {
    const db = createJobDb();
    db.query(
      `INSERT INTO jobs (id, kind, provider_id, status, original_prompt, created_at, updated_at, completed_at)
       VALUES ('job-1', 'image_generate', 'dry_run', 'failed', 'prompt', '2026-10-01T00:00:00.000Z', '2026-10-01T00:00:00.000Z', '2026-10-01T00:01:00.000Z')`,
    ).run();

    const requeued = updateJobStatus('job-1', 'queued', null, db);
    expect(requeued?.status).toBe('queued');
    expect(requeued?.completedAt).toBeNull();
  });
});
