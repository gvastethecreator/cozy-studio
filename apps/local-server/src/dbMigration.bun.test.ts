import { Database } from 'bun:sqlite';
import { describe, expect, it, spyOn } from 'bun:test';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  createJob,
  getJob,
  getJobStatus,
  listJobSummaries,
  listRecoverableJobs,
  updateJobFinalization,
  updateJobRemoteExecution,
  updateJobStatus,
  updateJobFinalPrompt,
  listJobAttempts,
  markReviewJobFailed,
  readJobsSummaryFromDb,
  requeueJob,
} from './db/jobs';
import { getSubscriptionAuthController } from './auth/controller';
import { getGoogleCredentialsStore } from './auth/googleCredentials';
import { closeDb, getDb } from './db/connection';
import { listJobEvents } from './db/events';
import { getOutputGeneration } from './db/outputGenerations';
import { createJobBatchRoutes } from './jobBatchRoutes';
import { createPersistentJobIntake } from './persistentJobIntake';
import {
  createJobBatch,
  getJobBatch,
  getJobBatchSummary,
  findAcceptedJobBatch,
  retryFailedJobBatch,
} from './db/jobBatches';
import type { Job, RetryJobBatchResponse } from '../../../packages/shared/src';
import { addAsset, getAssetByJobId } from './db/assets';
import {
  countUnorganizedCatalogImages,
  getCatalogImage,
  listCatalogFacets,
  purgeCatalogImage,
  queryCatalog,
  queryCatalogIds,
  registerCatalogImage,
  registerReferenceInput,
  restoreCatalogImage,
  softDeleteCatalogImage,
} from './catalog';
import { readRecentStyles, updateRecentStyles } from './db/workspaces';
import { LATEST_DATABASE_SCHEMA_VERSION, migrateDatabase } from './db/migrations';
import { createGenerationTaskSpec } from '../../../packages/shared/src/generationContracts';
import { inferCatalogOrigin } from '../../../packages/shared/src/catalogOrigin';
import { resolveLibraryPath } from './library';
import { resetStudioData } from './reset';
import { closeRotatingLogs } from './rotatingLog';
import { createVectors, fingerprint } from './semantic/vectors';
import { moveLegacyInputs, readInputStoreStatus, resolveMovedInputPath } from './inputStore';

/** A migrated database with one queued job and the asset, catalog, turn and event rows of it. */
function createSeededDatabase() {
  const database = new Database(':memory:');
  database.run('PRAGMA foreign_keys = ON');
  migrateDatabase(database);
  database
    .query(
      `INSERT INTO jobs (
        id, workspace_id, kind, status, original_prompt, final_prompt_used, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      'job-sentinel',
      'default',
      'image_generate',
      'queued',
      'sentinel prompt',
      'sentinel prompt',
      '2026-01-01',
      '2026-01-01',
    );
  database
    .query('INSERT INTO libraries (id, name, path, is_default, created_at) VALUES (?, ?, ?, ?, ?)')
    .run('library-sentinel', 'Sentinel Library', 'D:/library', 1, '2026-01-01');
  database
    .query(
      `INSERT INTO assets (
        id, job_id, file_path, thumbnail_path, public_url, prompt,
        width, height, mime_type, created_at, deleted_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      'asset-sentinel',
      'job-sentinel',
      'D:/library/outputs/sentinel.png',
      null,
      '/library/library-sentinel/outputs/sentinel.png',
      'sentinel prompt',
      1024,
      1024,
      'image/png',
      '2026-01-01',
      null,
    );
  database
    .query(
      `INSERT INTO catalog_images (
        id, library_id, file_path, public_url, mime_type, job_id, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      'catalog-sentinel',
      'library-sentinel',
      'D:/library/outputs/sentinel.png',
      '/library/library-sentinel/outputs/sentinel.png',
      'image/png',
      'job-sentinel',
      '2026-01-01',
    );
  database
    .query(
      `INSERT INTO codex_turns (
        id, job_id, codex_thread_id, codex_turn_id, transcript_path, status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      'turn-sentinel',
      'job-sentinel',
      'thread-sentinel',
      'turn-runtime-sentinel',
      null,
      'completed',
      '2026-01-01',
      '2026-01-01',
    );
  database
    .query(
      'INSERT INTO job_events (job_id, type, message, metadata, created_at) VALUES (?, ?, ?, ?, ?)',
    )
    .run('job-sentinel', 'created', 'Sentinel event', null, '2026-01-01');
  return database;
}

function readColumnNames(database: Database) {
  return (database.query('PRAGMA table_info(jobs)').all() as Array<{ name: string }>).map(
    (column) => column.name,
  );
}

function inspectOutputGenerations() {
  const root = mkdtempSync(path.join(os.tmpdir(), 'studio-output-generations-'));
  const databasePath = path.join(root, 'library.sqlite');
  let sequenceDb = new Database(databasePath);
  try {
    migrateDatabase(sequenceDb);
    const jobs = Array.from({ length: 10 }, (_, index) =>
      createJob({ id: `sequence-${index + 1}`, kind: 'image_generate', prompt: 'owl' }, sequenceDb),
    );
    const ninth = jobs[8]!;
    const tenth = jobs[9]!;
    // Completion order and retries must not change admission order.
    updateJobStatus(tenth.id, 'completed', null, sequenceDb);
    updateJobStatus(ninth.id, 'failed', 'retry fixture', sequenceDb);
    requeueJob(ninth.id, sequenceDb);
    if (getOutputGeneration(`job:${tenth.id}`, sequenceDb) !== 10) return false;
    if (getOutputGeneration(`job:${ninth.id}`, sequenceDb) !== 9) return false;
    sequenceDb.close();
    sequenceDb = new Database(databasePath);
    migrateDatabase(sequenceDb);
    if (getOutputGeneration(`job:${ninth.id}`, sequenceDb) !== 9) return false;

    const atlasNumber = getOutputGeneration('workflow:atlas-sequence', sequenceDb);
    if (atlasNumber !== 11 || getOutputGeneration('workflow:atlas-sequence', sequenceDb) !== 11) {
      return false;
    }
    return getOutputGeneration('workflow:animation-sequence', sequenceDb) === 12;
  } finally {
    sequenceDb.close();
    rmSync(root, { recursive: true, force: true });
  }
}

function inspectPreMigrationBackup() {
  const root = mkdtempSync(path.join(os.tmpdir(), 'studio-pre-migration-'));
  const backupDir = path.join(root, 'state', 'pre-migration');
  const latest = LATEST_DATABASE_SCHEMA_VERSION;
  const latestApplied = (db: Database) =>
    (db.query('SELECT MAX(version) AS version FROM schema_migrations').get() as { version: number })
      .version;
  const listBackups = () => readdirSync(backupDir).sort();
  const db = new Database(path.join(root, 'studio.sqlite'));
  let failingDb: Database | null = null;
  try {
    db.run('PRAGMA journal_mode = WAL');
    migrateDatabase(db);
    // A new database has nothing to protect.
    if (existsSync(backupDir)) return false;

    createJob({ id: 'backup-sentinel', kind: 'image_generate', prompt: 'owl' }, db);
    mkdirSync(backupDir, { recursive: true });
    for (const day of ['01', '02', '03']) {
      writeFileSync(
        path.join(backupDir, `studio-2026-01-${day}T00-00-00-000Z-schema-v1.sqlite`),
        '',
      );
    }
    writeFileSync(path.join(backupDir, 'notes.txt'), 'kept');
    // Removing the newest ledger row exercises an idempotent migration replay.
    db.query('DELETE FROM schema_migrations WHERE version = ?').run(latest);
    migrateDatabase(db);
    const backups = listBackups();
    const newest = backups.filter((name) => name !== 'notes.txt').at(-1) ?? '';
    // The sentinel job is still in the WAL; VACUUM INTO must include it.
    const copy = new Database(path.join(backupDir, newest), { readonly: true });
    const copyVersion = latestApplied(copy);
    const copyHasSentinel = Boolean(getJob('backup-sentinel', copy));
    copy.close();
    migrateDatabase(db);

    // A failed backup stops the migration and leaves the database unchanged.
    const failingRoot = path.join(root, 'failing');
    mkdirSync(failingRoot);
    failingDb = new Database(path.join(failingRoot, 'studio.sqlite'));
    migrateDatabase(failingDb);
    writeFileSync(path.join(failingRoot, 'state'), 'not a folder');
    failingDb.query('DELETE FROM schema_migrations WHERE version = ?').run(latest);
    let failure = '';
    try {
      migrateDatabase(failingDb);
    } catch (error) {
      failure = error instanceof Error ? error.message : String(error);
    }

    return (
      /^studio-\d{4}-\d{2}-\d{2}T[\d-]+Z-schema-v\d+\.sqlite$/.test(newest) &&
      newest.endsWith(`-schema-v${latest - 1}.sqlite`) &&
      copyVersion === latest - 1 &&
      copyHasSentinel &&
      latestApplied(db) === latest &&
      // Retention keeps the newest 3 copies, ignores other files, and an up-to-date start adds none.
      JSON.stringify(listBackups()) ===
        JSON.stringify([
          'notes.txt',
          'studio-2026-01-02T00-00-00-000Z-schema-v1.sqlite',
          'studio-2026-01-03T00-00-00-000Z-schema-v1.sqlite',
          newest,
        ]) &&
      failure.includes(`Studio did not update the database from schema v${latest - 1}`) &&
      failure.includes('The database is unchanged.') &&
      latestApplied(failingDb) === latest - 1
    );
  } finally {
    db.close();
    failingDb?.close();
    rmSync(root, { recursive: true, force: true });
  }
}

function inspectJobHistory() {
  const historyDb = createSeededDatabase();
  try {
    migrateDatabase(historyDb);
    historyDb.query("UPDATE jobs SET workspace_id = 'history-a', status = 'running'").run();
    const insert = historyDb.query(`INSERT INTO jobs (id, workspace_id, kind, provider_id, status,
      original_prompt, final_prompt_used, created_at, updated_at)
      VALUES (?, ?, 'image_generate', 'codex', ?, 'prompt', 'prompt', ?, ?)`);
    const timestamp = '2026-09-05T12:00:00.000Z';
    for (let index = 0; index < 103; index += 1) {
      const status = index === 0 ? 'failed' : index === 1 ? 'cancelled' : 'completed';
      insert.run(
        `history-${String(index).padStart(3, '0')}`,
        'history-a',
        status,
        timestamp,
        timestamp,
      );
    }
    insert.run('other-review', 'history-b', 'needs_review', timestamp, timestamp);
    const first = listJobSummaries({ workspaceId: 'history-a', limit: 20 }, historyDb);
    // A terminal event while older pages are being read must not move the cursor or duplicate rows.
    historyDb
      .query("UPDATE jobs SET status = 'completed', updated_at = ? WHERE id = 'job-sentinel'")
      .run(timestamp);
    const ids = first.history.map((job) => job.id);
    let cursor = first.nextCursor;
    while (cursor) {
      const page = listJobSummaries({ workspaceId: 'history-a', limit: 20, cursor }, historyDb);
      ids.push(...page.history.map((job) => job.id));
      cursor = page.nextCursor;
    }
    const failed = listJobSummaries({ workspaceId: 'history-a', status: 'failed' }, historyDb);
    const cancelled = listJobSummaries(
      { workspaceId: 'history-a', status: 'cancelled' },
      historyDb,
    );
    let rejectsInvalidCursor = false;
    try {
      listJobSummaries({ cursor: 'invalid' }, historyDb);
    } catch {
      rejectsInvalidCursor = true;
    }
    return (
      first.open.some((job) => job.id === 'job-sentinel') &&
      first.history.length === 20 &&
      first.counts.open === 1 &&
      first.counts.history === 103 &&
      first.globalOpenCount === 2 &&
      ids.length === 104 &&
      new Set(ids).size === 104 &&
      ids.includes('job-sentinel') &&
      failed.history[0]?.id === 'history-000' &&
      failed.counts.history === 1 &&
      failed.counts.open === 0 &&
      cancelled.history[0]?.id === 'history-001' &&
      cancelled.counts.history === 1 &&
      failed.workspaces.some((workspace) => workspace.id === 'history-b') &&
      rejectsInvalidCursor
    );
  } finally {
    historyDb.close();
  }
}

function inspectJobsSummary() {
  const summaryDb = createSeededDatabase();
  try {
    migrateDatabase(summaryDb);
    summaryDb.query("UPDATE jobs SET status = 'completed'").run();
    summaryDb
      .query("INSERT OR REPLACE INTO workspaces (id, name, created_at) VALUES ('ws-a', 'Alpha', ?)")
      .run('2026-11-20T00:00:00.000Z');
    const insert = summaryDb.query(`INSERT INTO jobs (id, workspace_id, batch_id, kind, provider_id,
      status, original_prompt, final_prompt_used, error, created_at, updated_at)
      VALUES (?, 'ws-a', ?, 'image_generate', 'chatgpt', ?, ?, '', ?, ?, ?)`);
    const at = Date.parse('2026-11-20T12:00:00.000Z');
    const ago = (minutes: number) => new Date(at - minutes * 60_000).toISOString();
    for (const [id, batchId, status, minutes, error] of [
      ['a-1', 'batch-a', 'running', 1, null],
      ['a-2', 'batch-a', 'queued', 2, null],
      ['a-3', 'batch-a', 'completed', 3, null],
      ['solo', null, 'queued', 5, null],
      ['stuck', null, 'running', 45, null],
      ['f-1', 'batch-f', 'failed', 30, 'Quota reached'],
      ['f-2', 'batch-f', 'failed', 40, 'Older error'],
      ['f-old', 'batch-old', 'failed', 25 * 60, 'Yesterday'],
      ['r-1', 'batch-r', 'needs_review', 60, null],
      ['r-2', 'batch-r', 'needs_review', 61, null],
    ] as const)
      insert.run(id, batchId, status, `prompt ${id}`, error, ago(minutes), ago(minutes));
    const queries: string[] = [];
    const recording = new Proxy(summaryDb, {
      get(target, key) {
        if (key === 'query')
          return (sql: string) => {
            queries.push(sql);
            return target.query(sql);
          };
        const value = Reflect.get(target, key);
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });
    const summary = readJobsSummaryFromDb(recording, at);
    // No summary query may walk the whole job table, which holds every finished job.
    const tableScans = queries.flatMap((sql) =>
      (summaryDb.query(`EXPLAIN QUERY PLAN ${sql}`).all() as Array<{ detail: string }>)
        .map(({ detail }) => detail)
        .filter((detail) => detail.startsWith('SCAN jobs')),
    );
    const active = listJobSummaries({ status: 'active' }, summaryDb);
    const running = listJobSummaries({ status: 'running' }, summaryDb);
    return (
      queries.length === 5 &&
      tableScans.length === 0 &&
      JSON.stringify(summary.counts) ===
        JSON.stringify({ queued: 2, running: 2, needs_review: 2 }) &&
      summary.reviewGroups === 1 &&
      JSON.stringify(summary.longRunning) ===
        JSON.stringify({ count: 1, jobId: 'stuck', since: ago(45) }) &&
      summary.active.map(({ batchId, jobId }) => `${batchId}:${jobId}`).join() ===
        'batch-a:a-1,null:solo,null:stuck' &&
      summary.active[0]?.counts.completed === 1 &&
      summary.active[0]?.workspaceName === 'Alpha' &&
      summary.recentFailures.length === 1 &&
      summary.recentFailures[0]?.failed === 2 &&
      summary.recentFailures[0]?.error === 'Quota reached' &&
      active.open.length === 6 &&
      active.history.length === 0 &&
      running.open.map(({ id }) => id).join() === 'a-1,stuck' &&
      running.history.length === 0
    );
  } finally {
    summaryDb.close();
  }
}

async function inspectJobBatches() {
  const batchDb = createSeededDatabase();
  try {
    migrateDatabase(batchDb);
    let sequence = 0;
    const dispatched: Job[] = [];
    const dispatchedCount = () => dispatched.length;
    const store = {
      createJobBatch: (id: string, hash: string, items: Parameters<typeof createJobBatch>[2]) =>
        createJobBatch(id, hash, items, batchDb),
      getJobBatch: (id: string) => getJobBatch(id, batchDb),
      getJobBatchSummary: (id: string) => getJobBatchSummary(id, batchDb),
      findAcceptedJobBatch: (id: string, hash: string) => findAcceptedJobBatch(id, hash, batchDb),
      retryFailedJobBatch: (
        id: string,
        request: Parameters<typeof retryFailedJobBatch>[1],
        hash: string,
      ) => retryFailedJobBatch(id, request, hash, batchDb),
    };
    const intake = createPersistentJobIntake({
      createJobId: () => `batch-job-${++sequence}`,
      createJob: (input) => createJob(input, batchDb),
      updateJobFinalPrompt: (id, prompt) => updateJobFinalPrompt(id, prompt, batchDb),
      processReferences: async (prompt) => ({ augmentedPrompt: prompt, persistedRefs: [] }),
      hydrateSourceSpecAssetPaths: (spec) => spec,
      readLibraryDir: () => 'X:/isolated-fixture',

      resolveProviderExecutionBlocker: () => null,
      isReferenceProcessingError: (_error): _error is never => false,
      publishEvent: (type, payload) => ({ type, payload, createdAt: new Date().toISOString() }),
      logJobCreated: () => {},
      enqueueJob: (job) => {
        const batch = store.getJobBatch(job.batchId!);
        if (!batch || batch.jobs.length !== batch.requestedCount)
          throw new Error('Dispatch observed an incomplete batch.');
        dispatched.push(job);
      },
    });
    let cancelDuringPreflight: string | null = null;
    let failDuringRetryPrepare: string | null = null;
    const prepareRetry: typeof intake.prepareRetry = (jobs) => intake.prepareRetry(jobs);
    const routes = createJobBatchRoutes({
      store,
      intake: {
        ...intake,
        prepareRetry: async (jobs) => {
          if (failDuringRetryPrepare)
            updateJobStatus(
              failDuringRetryPrepare,
              'failed',
              'failed before the retry write',
              batchDb,
            );
          return prepareRetry(jobs);
        },
      },
      resolveProviderExecutionBlocker: async () => {
        if (cancelDuringPreflight)
          updateJobStatus(cancelDuringPreflight, 'cancelled', null, batchDb);
        return null;
      },
    });
    const post = (path: string, body: unknown) =>
      routes.request(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
    const item = { kind: 'dry_run', prompt: 'draw', workspaceId: 'batch-workspace' };
    const count = () => (batchDb.query('SELECT COUNT(*) AS n FROM jobs').get() as { n: number }).n;
    const before = count();
    const invalid = await post('/', {
      requestId: 'batch-invalid',
      items: [item, { ...item, prompt: '' }],
    });
    if (invalid.status !== 400 || count() !== before || dispatched.length)
      throw new Error('Invalid batch left accepted work.');
    const request = { requestId: 'batch-atomic', items: [item, item] };
    const [left, right] = await Promise.all([post('/', request), post('/', request)]);
    const accepted = store.getJobBatch(request.requestId)!;
    if (
      ![200, 201].includes(left.status) ||
      ![200, 201].includes(right.status) ||
      count() !== before + 2 ||
      dispatchedCount() !== 2 ||
      accepted.requestedCount !== 2
    )
      throw new Error('Concurrent delivery duplicated or lost batch members.');
    const conflict = await post('/', {
      ...request,
      items: [{ ...item, prompt: 'different' }, item],
    });
    if (conflict.status !== 409 || count() !== before + 2)
      throw new Error('Request identity accepted a different payload.');
    const [success, failure] = accepted.jobs;
    updateJobStatus(success.id, 'completed', null, batchDb);
    updateJobStatus(failure.id, 'failed', 'provider rejected request', batchDb);
    const keptAsset = addAsset(
      {
        jobId: success.id,
        filePath: 'outputs/kept.webp',
        thumbnailPath: null,
        publicUrl: '/kept.webp',
        prompt: 'draw',
        width: null,
        height: null,
        mimeType: 'image/webp',
      },
      batchDb,
    );
    const partial = store.getJobBatchSummary(request.requestId)!;
    if (
      partial.status !== 'partial' ||
      partial.counts.completed !== 1 ||
      partial.counts.failed !== 1 ||
      partial.retryable.length !== 1
    )
      throw new Error('Partial counts lost backend truth.');
    const retry = { requestId: 'retry-atomic', items: partial.retryable };
    const retries = await Promise.all([
      post('/batch-atomic/retry', retry),
      post('/batch-atomic/retry', retry),
    ]);
    const queuedJobIds = await Promise.all(
      retries.map(
        async (response) => ((await response.json()) as RetryJobBatchResponse).queuedJobIds,
      ),
    );
    if (
      retries.some((response) => response.status !== 200) ||
      queuedJobIds.flat().length !== 1 ||
      dispatchedCount() !== 3 ||
      getJob(failure.id, batchDb)?.attempt !== 2
    )
      throw new Error('Repeated retry duplicated dispatch.');
    const archived = listJobAttempts(failure.id, batchDb);
    if (
      archived.length !== 1 ||
      archived[0].job.error !== 'provider rejected request' ||
      archived[0].job.status !== 'failed'
    )
      throw new Error('Retry erased prior attempt evidence.');
    updateJobStatus(failure.id, 'failed', 'second failure', batchDb);
    await post('/batch-atomic/retry', retry);
    await post('/batch-atomic/retry', { ...retry, requestId: 'retry-stale-view' });
    if (dispatchedCount() !== 3 || getJob(failure.id, batchDb)?.status !== 'failed')
      throw new Error('Stale retry dispatched a later attempt.');
    updateJobStatus(failure.id, 'running', null, batchDb);
    failDuringRetryPrepare = failure.id;
    await post('/batch-atomic/retry', {
      requestId: 'retry-running-race',
      items: [{ jobId: failure.id, attempt: 2 }],
    });
    failDuringRetryPrepare = null;
    if (dispatchedCount() !== 3 || getJob(failure.id, batchDb)?.status !== 'failed')
      throw new Error('Retry requeued a job that was running during its provider checks.');
    cancelDuringPreflight = failure.id;
    await post('/batch-atomic/retry', {
      requestId: 'retry-cancel-race',
      items: [{ jobId: failure.id, attempt: 2 }],
    });
    cancelDuringPreflight = null;
    updateJobStatus(failure.id, 'needs_review', null, batchDb);
    await post('/batch-atomic/retry', {
      requestId: 'retry-uncertain',
      items: [{ jobId: failure.id, attempt: 2 }],
    });
    if (
      dispatchedCount() !== 3 ||
      getJob(success.id, batchDb)?.status !== 'completed' ||
      !batchDb.query('SELECT id FROM assets WHERE id = ?').get(keptAsset.id)
    )
      throw new Error('Retry lost success or dispatched an ineligible item.');
    if (store.getJobBatchSummary('batch-1'))
      throw new Error('Migration invented historical batch membership.');
    return true;
  } finally {
    batchDb.close();
  }
}

/** A database from before the baseline (schema 19 or older) is refused before any write. */
function inspectPreBaselineRefusal() {
  const root = mkdtempSync(path.join(os.tmpdir(), 'studio-pre-baseline-'));
  const databasePath = path.join(root, 'studio.sqlite');
  let db = new Database(databasePath);
  try {
    migrateDatabase(db);
    createJob({ id: 'old-sentinel', kind: 'image_generate', prompt: 'owl' }, db);
    db.run('DELETE FROM schema_migrations WHERE version >= 20');
    db.close();
    const bytesBefore = readFileSync(databasePath);
    db = new Database(databasePath);
    let failure = '';
    try {
      migrateDatabase(db);
    } catch (error) {
      failure = error instanceof Error ? error.message : String(error);
    }
    db.close();
    const preBaselineRefused =
      failure.includes('it has schema version 19') &&
      failure.includes('The database is unchanged.') &&
      failure.includes('Studio v0.2.0') &&
      readFileSync(databasePath).equals(bytesBefore) &&
      !existsSync(path.join(root, 'state'));
    // A ledger from a newer Studio is refused too, before any write.
    const newerPath = path.join(root, 'newer.sqlite');
    db = new Database(newerPath);
    migrateDatabase(db);
    db.query('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)').run(
      LATEST_DATABASE_SCHEMA_VERSION + 1,
      'from-a-newer-studio',
      new Date().toISOString(),
    );
    db.close();
    const newerBytes = readFileSync(newerPath);
    db = new Database(newerPath);
    let newerFailure = '';
    try {
      migrateDatabase(db);
    } catch (error) {
      newerFailure = error instanceof Error ? error.message : String(error);
    }
    db.close();
    return (
      preBaselineRefused &&
      newerFailure.includes(`schema version ${LATEST_DATABASE_SCHEMA_VERSION + 1}`) &&
      newerFailure.includes('The database is unchanged.') &&
      readFileSync(newerPath).equals(newerBytes) &&
      !existsSync(path.join(root, 'state'))
    );
  } finally {
    db.close();
    rmSync(root, { recursive: true, force: true });
  }
}

describe('database migrations', () => {
  it('keeps the last twenty distinct applications and queued styles in each workspace', () => {
    const db = new Database(':memory:');
    try {
      migrateDatabase(db);
      db.run("INSERT INTO workspaces (id,name,created_at) VALUES ('other','Other','2026-01-01')");
      const refs = Array.from({ length: 21 }, (_, i) => ({
        packId: 'example.pack-a',
        presetId: `style-${i}`,
      }));
      for (const ref of refs) updateRecentStyles(db, 'default', [ref]);
      expect(readRecentStyles(db, 'default')).toEqual(refs.slice(1).reverse());
      const spec = createGenerationTaskSpec({
        id: 'recent',
        task: 'image_generate',
        providerId: 'dry_run',
        prompt: 'paper',
        recipeId: 'styles',
        recipeParams: { selectedStyles: [refs[2], { ...refs[1], enabled: false }] },
      });
      createJob({ kind: 'image_generate', prompt: 'paper', sourceSpec: spec }, db);
      const reordered = [refs[2], ...refs.slice(3).reverse(), refs[1]];
      expect(readRecentStyles(db, 'default')).toEqual(reordered);
      updateRecentStyles(db, 'other', [refs[0]]);
      updateRecentStyles(db, 'default', 'clear');
      expect(readRecentStyles(db, 'default')).toEqual([]);
      expect(readRecentStyles(db, 'other')).toEqual([refs[0]]);
    } finally {
      db.close();
    }
  });
  it('builds the schema idempotently and atomically and keeps job, batch and backup behavior', async () => {
    const database = createSeededDatabase();
    try {
      migrateDatabase(database);
      const migrationRows = database
        .query('SELECT version, name FROM schema_migrations ORDER BY version')
        .all() as Array<{ version: number; name: string }>;
      const indexes = database.query("PRAGMA index_list('jobs')").all() as Array<{ name: string }>;
      const requiredColumns = [
        'provider_id',
        'source_spec_json',
        'execution_json',
        'library_id',
        'library_root',
        'library_context_json',
        'finalization_state',
        'finalization_source_path',
        'finalization_file_path',
        'finalization_asset_id',
        'finalization_catalog_id',
        'finalization_outputs_json',
        'workspace_id',
        'recipe_id',
        'batch_id',
        'aspect_ratio',
      ];
      const columns = readColumnNames(database);
      database
        .query(
          `UPDATE jobs
       SET provider_id = ?,
           source_spec_json = ?,
           workspace_id = ?,
           recipe_id = ?,
           batch_id = ?,
           aspect_ratio = ?
       WHERE id = ?`,
        )
        .run(
          'codex',
          JSON.stringify({
            recipeId: 'styles',
            output: { aspectRatio: '2:3' },
            metadata: { workspaceId: 'workspace-summary', batchId: 'batch-1' },
          }),
          'workspace-summary',
          'styles',
          'batch-1',
          '2:3',
          'job-sentinel',
        );
      const summaryPage = listJobSummaries({}, database);
      const summary = [...summaryPage.open, ...summaryPage.history].find(
        (job) => job.id === 'job-sentinel',
      );
      const createdJob = createJob(
        {
          id: 'job-workspace-only',
          workspaceId: 'workspace-created',
          kind: 'image_generate',
          providerId: 'codex',
          sourceSpec: createGenerationTaskSpec({
            id: 'spec-workspace-only',
            task: 'image_generate',
            providerId: 'codex',
            prompt: 'workspace-only prompt',
          }),
          prompt: 'workspace-only prompt',
          execution: {
            model: 'gpt-5.5',
            reasoningEffort: 'provider_default',
            providerOptions: {
              codex: {
                transport: 'subscription_http',
                image: { model: 'gpt-image-2', size: '1536x864', quality: 'medium' },
              },
            },
          },
        },
        database,
      );
      updateJobRemoteExecution(
        createdJob.id,
        { providerId: 'codex', phase: 'submitting', startedAt: 2000 },
        database,
      );
      const createdJobRow = database
        .query('SELECT workspace_id, source_spec_json FROM jobs WHERE id = ?')
        .get(createdJob.id) as { workspace_id: string; source_spec_json: string | null } | null;
      const asset = addAsset(
        {
          jobId: 'job-sentinel',
          filePath: 'D:/library/outputs/result.png',
          thumbnailPath: null,
          publicUrl: '/library/library-1/outputs/result.png',
          prompt: 'sentinel prompt',
          width: null,
          height: null,
          mimeType: 'image/png',
        },
        database,
      );
      const recoverableJobs = listRecoverableJobs(database);
      const checkpoint = updateJobFinalization(
        'job-sentinel',
        {
          state: 'asset_recorded',
          sourcePath: 'D:/provider/result.png',
          filePath: asset.filePath,
          assetId: asset.id,
          catalogId: null,
          outputIndex: 0,
          pendingSourcePaths: ['D:/provider/layer2.png', 'D:/provider/companion.svg'],
        },
        database,
      );
      const checkpointPage = listJobSummaries({}, database);
      const checkpointSummary = [...checkpointPage.open, ...checkpointPage.history].find(
        (job) => job.id === 'job-sentinel',
      );
      // A new database is built in one transaction: a failure in the last step leaves no schema.
      const rollbackDatabase = new Database(':memory:');
      rollbackDatabase.run(`
    CREATE TABLE schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    )
  `);
      rollbackDatabase.run(`
    CREATE TRIGGER reject_last_migration
    BEFORE INSERT ON schema_migrations
    WHEN NEW.version = ${LATEST_DATABASE_SCHEMA_VERSION}
    BEGIN
      SELECT RAISE(ABORT, 'forced migration failure');
    END
  `);
      let migrationFailed = false;
      try {
        migrateDatabase(rollbackDatabase);
      } catch {
        migrationFailed = true;
      }
      const rolledBackMigrationCount = (
        rollbackDatabase.query('SELECT COUNT(*) AS count FROM schema_migrations').get() as {
          count: number;
        }
      ).count;
      const rollbackTables = rollbackDatabase
        .query("SELECT name FROM sqlite_master WHERE type = 'table'")
        .all() as Array<{ name: string }>;
      rollbackDatabase.close();
      const columnSet = new Set(columns);

      expect({
        idempotent:
          migrationRows.length === LATEST_DATABASE_SCHEMA_VERSION &&
          migrationRows.at(-1)?.version === LATEST_DATABASE_SCHEMA_VERSION &&
          requiredColumns.every((column) => columnSet.has(column)),
        workspaceOnlyJob:
          createdJob.workspaceId === 'workspace-created' &&
          createdJobRow?.workspace_id === 'workspace-created' &&
          JSON.parse(createdJobRow?.source_spec_json ?? '{}').metadata?.workspaceId ===
            'workspace-created',
        indexesPresent:
          indexes.some((index) => index.name === 'idx_jobs_library_created_desc') &&
          indexes.some((index) => index.name === 'idx_jobs_finalization_state'),
        transactionRolledBack:
          migrationFailed &&
          rolledBackMigrationCount === 0 &&
          rollbackTables.map(({ name }) => name).join() === 'schema_migrations',
        preBaselineRefused: inspectPreBaselineRefusal(),
        recoverableCheckpoint:
          checkpoint?.finalization?.state === 'asset_recorded' &&
          checkpoint.finalization.assetId === asset.id &&
          checkpoint.finalization.outputIndex === 0 &&
          checkpoint.finalization.pendingSourcePaths?.join() ===
            'D:/provider/layer2.png,D:/provider/companion.svg' &&
          checkpointSummary?.finalization?.outputIndex === 0 &&
          recoverableJobs.some(
            (job) =>
              job.id === 'job-sentinel' &&
              job.finalization?.state === 'catalog_recorded' &&
              job.finalization.assetId === 'asset-sentinel' &&
              job.finalization.catalogId === 'catalog-sentinel',
          ),
        summaryProjection:
          summary?.workspaceId === 'workspace-summary' &&
          summary.recipeId === 'styles' &&
          summary.batchId === 'batch-1' &&
          summary.aspectRatio === '2:3' &&
          summary.promptPreview === 'sentinel prompt' &&
          !summary.workspaceId?.includes('{'),
        schemaVersion: migrationRows.at(-1)?.version,
        completeJobHistory: inspectJobHistory(),
        jobsSummary: inspectJobsSummary(),
        atomicBatchRecovery: await inspectJobBatches(),
        durableOutputGenerations: inspectOutputGenerations(),
        preMigrationBackup: inspectPreMigrationBackup(),
        executionPolicyPreserved:
          getJob('job-workspace-only', database)?.execution?.providerOptions?.codex?.image?.size ===
            '1536x864' &&
          getJob('job-workspace-only', database)?.remoteExecution?.providerId === 'codex',
      }).toEqual({
        idempotent: true,
        workspaceOnlyJob: true,
        indexesPresent: true,
        transactionRolledBack: true,
        preBaselineRefused: true,
        recoverableCheckpoint: true,
        summaryProjection: true,
        schemaVersion: LATEST_DATABASE_SCHEMA_VERSION,
        completeJobHistory: true,
        jobsSummary: true,
        executionPolicyPreserved: true,
        atomicBatchRecovery: true,
        durableOutputGenerations: true,
        preMigrationBackup: true,
      });
    } finally {
      database.close();
    }
  });
});

describe('store-prompts-once migrations', () => {
  it('stores a repeated prompt once and reads the same prompts back', () => {
    const database = createSeededDatabase();
    try {
      database
        .query(
          `INSERT INTO jobs (
            id, workspace_id, kind, status, original_prompt, final_prompt_used, created_at, updated_at
          ) VALUES (?, 'default', 'image_generate', 'completed', 'owl', 'owl, at dusk', ?, ?)`,
        )
        .run('job-rewritten', '2026-01-02', '2026-01-02');
      // The seeded rows repeat each prompt, as every database before migration 24 does.
      database.query('DELETE FROM schema_migrations WHERE version = 24').run();
      migrateDatabase(database);
      const stored = database
        .query('SELECT id, final_prompt_used AS final FROM jobs ORDER BY id')
        .all();
      const storedAsset = database
        .query("SELECT prompt FROM assets WHERE id = 'asset-sentinel'")
        .get();
      const readBack = {
        sentinel: getJob('job-sentinel', database)?.finalPromptUsed,
        rewritten: getJob('job-rewritten', database)?.finalPromptUsed,
        asset: getAssetByJobId('job-sentinel', null, database)?.prompt,
      };
      updateJobFinalPrompt('job-rewritten', 'owl', database);
      const rewrittenBack = database
        .query("SELECT final_prompt_used AS final FROM jobs WHERE id = 'job-rewritten'")
        .get();
      expect({
        stored,
        storedAsset,
        readBack,
        rewrittenBack,
        reread: getJob('job-rewritten', database)?.finalPromptUsed,
      }).toEqual({
        stored: [
          { id: 'job-rewritten', final: 'owl, at dusk' },
          { id: 'job-sentinel', final: '' },
        ],
        storedAsset: { prompt: '' },
        readBack: {
          sentinel: 'sentinel prompt',
          rewritten: 'owl, at dusk',
          asset: 'sentinel prompt',
        },
        rewrittenBack: { final: '' },
        reread: 'owl',
      });
    } finally {
      database.close();
    }
  });

  it('stores a source spec or generation config prompt once and reads the same JSON back', () => {
    const database = createSeededDatabase();
    try {
      const spec = (prompt: string) => JSON.stringify({ id: 'spec', prompt, output: { count: 1 } });
      const config = (prompt: string) => JSON.stringify({ prompt, model: 'm' });
      database
        .query("UPDATE jobs SET source_spec_json = ? WHERE id = 'job-sentinel'")
        .run(spec('sentinel prompt'));
      database
        .query(
          `INSERT INTO jobs (
            id, workspace_id, kind, status, original_prompt, final_prompt_used, source_spec_json,
            created_at, updated_at
          ) VALUES ('job-other', 'default', 'image_generate', 'completed', 'owl', 'owl', ?, ?, ?)`,
        )
        .run(spec('owl, trimmed'), '2026-01-02', '2026-01-02');
      database
        .query(
          "UPDATE catalog_images SET prompt = 'sentinel prompt', generation_config = ? WHERE id = 'catalog-sentinel'",
        )
        .run(config('sentinel prompt'));
      database
        .query(
          `INSERT INTO catalog_images (id, library_id, file_path, public_url, mime_type, prompt, generation_config, created_at)
           VALUES ('catalog-other', 'library-sentinel', 'D:/library/a.png', '/a.png', 'image/png', 'fox', ?, '2026-01-02')`,
        )
        .run(config('fox, edited'));
      database.query('DELETE FROM schema_migrations WHERE version = 25').run();
      migrateDatabase(database);
      const created = createJob(
        {
          kind: 'image_generate',
          prompt: 'heron',
          sourceSpec: createGenerationTaskSpec({
            id: 'spec-heron',
            task: 'image_generate',
            providerId: 'dry_run',
            prompt: 'heron',
          }),
        },
        database,
      );
      const storedPrompts = (sql: string) =>
        Object.fromEntries(
          (database.query(sql).all() as Array<{ id: string; prompt: string }>).map(
            ({ id, prompt }) => [id, prompt],
          ),
        );
      expect({
        storedSpecs: storedPrompts(
          "SELECT id, json_extract(source_spec_json, '$.prompt') AS prompt FROM jobs WHERE source_spec_json IS NOT NULL",
        ),
        storedConfigs: storedPrompts(
          "SELECT id, json_extract(generation_config, '$.prompt') AS prompt FROM catalog_images",
        ),
        specs: ['job-sentinel', 'job-other', created.id].map((id) =>
          JSON.stringify(getJob(id, database)?.sourceSpec),
        ),
        configs: ['catalog-sentinel', 'catalog-other'].map((id) =>
          JSON.stringify(getCatalogImage(id, database)?.generationConfig),
        ),
        createdSpec: getJob(created.id, database)?.sourceSpec,
      }).toEqual({
        storedSpecs: { [created.id]: '', 'job-other': 'owl, trimmed', 'job-sentinel': '' },
        storedConfigs: { 'catalog-other': 'fox, edited', 'catalog-sentinel': '' },
        specs: [spec('sentinel prompt'), spec('owl, trimmed'), JSON.stringify(created.sourceSpec)],
        configs: [config('sentinel prompt'), config('fox, edited')],
        createdSpec: created.sourceSpec,
      });
    } finally {
      database.close();
    }
  });
});

describe('catalog image origin migration', () => {
  it('backfills each entry from its job, tags and config, as inferCatalogOrigin does', () => {
    const database = createSeededDatabase();
    try {
      const insert = database.query(
        `INSERT INTO catalog_images (id, library_id, file_path, public_url, mime_type, job_id, tags, generation_config, created_at)
         VALUES (?, 'library-sentinel', ?, '/x.png', 'image/png', ?, ?, ?, '2026-01-02')`,
      );
      const rows = {
        'mcp-reference': [null, '["imported reference"]', '{"source":"imported reference"}'],
        'untagged-reference': [null, '[]', '{"source":"imported reference"}'],
        'external-source': [null, '["external-output-source","comfy"]', '{}'],
        'converted-output': [null, '[]', '{"imageConversion":{"sourceJobId":"job-sentinel"}}'],
        'archive-import': [null, '["kept"]', '{"providerId":"chatgpt"}'],
        'broken-json': [null, 'not json', 'not json'],
      } as const;
      for (const [id, [jobId, tags, config]] of Object.entries(rows))
        insert.run(id, `D:/library/${id}.png`, jobId, tags, config);
      database.query('DELETE FROM schema_migrations WHERE version = 29').run();
      migrateDatabase(database);
      const stored = Object.fromEntries(
        (
          database.query('SELECT id, origin FROM catalog_images ORDER BY id').all() as Array<{
            id: string;
            origin: string;
          }>
        ).map(({ id, origin }) => [id, origin]),
      );
      const inferred = Object.fromEntries(
        Object.keys(stored).map((id) => {
          const image = getCatalogImage(id, database)!;
          return [id, inferCatalogOrigin(image)];
        }),
      );
      expect(stored).toEqual({
        'archive-import': 'imported',
        'broken-json': 'imported',
        'catalog-sentinel': 'generated',
        'converted-output': 'generated',
        'external-source': 'imported',
        'mcp-reference': 'input',
        'untagged-reference': 'input',
      });
      expect(inferred).toEqual(stored as typeof inferred);
      expect(() =>
        database
          .query("UPDATE catalog_images SET origin = 'other' WHERE id = 'mcp-reference'")
          .run(),
      ).toThrow();
      const indexes = (
        database.query("PRAGMA index_list('catalog_images')").all() as Array<{ name: string }>
      ).map((row) => row.name);
      expect(indexes).toContain('idx_catalog_images_deleted_origin');
      expect(indexes).toContain('idx_catalog_images_all_created');
      expect(indexes).toContain('idx_catalog_images_content_sha256');
      const cols = (
        database.query("PRAGMA table_info('catalog_images')").all() as Array<{ name: string }>
      ).map((row) => row.name);
      expect(cols).toContain('deleted_from_path');
      // Old rows keep a NULL Content Identity; the bounded backfill fills it later.
      expect(cols).toContain('content_sha256');
      expect(
        database
          .query('SELECT COUNT(*) AS n FROM catalog_images WHERE content_sha256 IS NOT NULL')
          .get(),
      ).toEqual({ n: 0 });
      const wsCols = (
        database.query("PRAGMA table_info('workspaces')").all() as Array<{ name: string }>
      ).map((row) => row.name);
      expect(wsCols).toEqual(expect.arrayContaining(['accent', 'emoji']));
      expect(cols).toContain('deleted_workspace_name');
      expect(LATEST_DATABASE_SCHEMA_VERSION).toBe(49);
      expect(
        database
          .query("SELECT 1 AS ok FROM sqlite_master WHERE name = 'catalog_attachments'")
          .get(),
      ).toEqual({ ok: 1 });
      expect(wsCols).toContain('recent_styles_json');
      expect(database.query("PRAGMA table_info('workflow_output_captures')").all()).toMatchObject([
        { name: 'identity_sha256', notnull: 1, pk: 1 },
        { name: 'catalog_id', notnull: 1, pk: 0 },
      ]);
      expect(
        database.query("PRAGMA foreign_key_list('workflow_output_captures')").all(),
      ).toMatchObject([
        { table: 'catalog_images', from: 'catalog_id', to: 'id', on_delete: 'CASCADE' },
      ]);
      database.run('ALTER TABLE external_import_index DROP COLUMN source_sha256');
      database.run(`INSERT INTO external_import_index
        (source_id, relative_path, catalog_image_id, imported_at)
        VALUES ('source', 'example.png', 'external-source', '2026-01-02')`);
      database.run('DELETE FROM schema_migrations WHERE version = 44');
      migrateDatabase(database);
      expect(
        database.query('SELECT catalog_image_id, source_sha256 FROM external_import_index').all(),
      ).toEqual([{ catalog_image_id: 'external-source', source_sha256: null }]);
      const usageCols = (
        database.query("PRAGMA table_info('wildcard_usage')").all() as Array<{ name: string }>
      ).map((row) => row.name);
      expect(usageCols).toEqual(['list_id', 'uses', 'last_used_at', 'favorite']);
      const tables = (
        database.query("SELECT name FROM sqlite_master WHERE type = 'table'").all() as Array<{
          name: string;
        }>
      ).map((row) => row.name);
      expect(tables).toEqual(
        expect.arrayContaining([
          'input_blobs',
          'input_blob_aliases',
          'job_inputs',
          'input_store_moves',
          'draft_inputs',
        ]),
      );
    } finally {
      database.close();
    }
  });

  it('preserves shared reference files on trash/purge and restores normal files to deleted_from_path', async () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'studio-origin-trash-'));
    const database = new Database(path.join(root, 'studio.sqlite'));
    try {
      migrateDatabase(database);
      const createdAt = '2026-06-01T00:00:00.000Z';
      database
        .query(
          'INSERT INTO libraries (id, name, path, is_default, created_at, kind) VALUES (?, ?, ?, 1, ?, ?)',
        )
        .run('lib-1', 'Test', root, createdAt, 'library');
      database
        .query('INSERT INTO workspaces (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)')
        .run('ws-1', 'Workspace One', createdAt, createdAt);

      // Shared Create reference file inside .studio/references/content/
      const refDir = path.join(root, '.studio', 'references', 'content');
      mkdirSync(refDir, { recursive: true });
      const refPath = path.join(refDir, 'deadbeef.webp');
      writeFileSync(refPath, 'ref-bytes');

      const inputEntry = (await registerReferenceInput(
        {
          libraryId: 'lib-1',
          filePath: refPath,
          name: 'ref.png',
          mimeType: 'image/webp',
          fileSizeBytes: 9,
          width: 64,
          height: 64,
          workspaceId: 'ws-1',
        },
        database,
      ))!;
      expect(inputEntry.origin).toBe('input');
      // Inputs are excluded from Unorganized counts even before any tag check.
      expect(countUnorganizedCatalogImages(database)).toEqual([]);

      // Archiving an Input does not move the shared reference file.
      const trashedInput = softDeleteCatalogImage(inputEntry.id, database)!;
      expect(trashedInput.isDeleted).toBe(true);
      expect(existsSync(refPath)).toBe(true);

      // Re-uploading the same file restores the archived Input instead of creating a duplicate.
      const reuploaded = (await registerReferenceInput(
        {
          libraryId: 'lib-1',
          filePath: refPath,
          name: 'ref.png',
          mimeType: 'image/webp',
          fileSizeBytes: 9,
          width: 64,
          height: 64,
          workspaceId: 'ws-1',
        },
        database,
      ))!;
      expect(reuploaded.id).toBe(inputEntry.id);
      expect(reuploaded.isDeleted).toBe(false);

      // Purging a trashed Input removes its DB row while keeping the shared reference file.
      softDeleteCatalogImage(inputEntry.id, database);
      expect(purgeCatalogImage(inputEntry.id, database)?.id).toBe(inputEntry.id);
      expect(getCatalogImage(inputEntry.id, database)).toBeNull();
      expect(existsSync(refPath)).toBe(true);

      // Normal file in workspace subfolder records deleted_from_path and restores to the same path.
      const wsDir = path.join(root, 'ws-1');
      mkdirSync(wsDir, { recursive: true });
      const genPath = path.join(wsDir, 'shot.png');
      writeFileSync(genPath, 'img-bytes');
      const genEntry = registerCatalogImage(
        {
          libraryId: 'lib-1',
          filePath: genPath,
          mimeType: 'image/png',
          workspaceId: 'ws-1',
          origin: 'generated',
          createdAt: '2026-06-01T00:00:00.000Z',
          generationConfig: { providerId: 'chatgpt' },
        },
        database,
      );
      const trashedGen = softDeleteCatalogImage(genEntry.id, database)!;
      expect(trashedGen.deletedFromPath).toBe(path.join('ws-1', 'shot.png'));
      expect(existsSync(genPath)).toBe(false);
      expect(existsSync(trashedGen.filePath)).toBe(true);

      const restoredGen = restoreCatalogImage(genEntry.id, database)!;
      expect(restoredGen.isDeleted).toBe(false);
      expect(restoredGen.deletedFromPath ?? null).toBeNull();
      expect(restoredGen.filePath).toBe(genPath);
      expect(existsSync(genPath)).toBe(true);

      // Scope, origin, cursor, ids and all-workspace facets.
      const second = registerCatalogImage(
        {
          libraryId: 'lib-1',
          filePath: path.join(root, 'imp.png'),
          mimeType: 'image/png',
          workspaceId: 'default',
          origin: 'imported',
          createdAt: '2026-06-02T00:00:00.000Z',
          generationConfig: { providerId: 'codex' },
        },
        database,
      );
      const allPage1 = queryCatalog({ scope: 'all', origin: 'outputs', limit: 1 }, database);
      expect(allPage1.total).toBe(2);
      expect(allPage1.images.map((i) => i.id)).toEqual([second.id]);
      expect(allPage1.nextCursor).toBeTruthy();
      const allPage2 = queryCatalog(
        { scope: 'all', origin: 'outputs', limit: 1, cursor: allPage1.nextCursor },
        database,
      );
      expect(allPage2.images.map((i) => i.id)).toEqual([genEntry.id]);
      expect(allPage2.hasMore).toBe(false);
      expect(queryCatalogIds({ scope: 'all', origin: 'outputs' }, database).ids).toEqual([
        second.id,
        genEntry.id,
      ]);
      expect(listCatalogFacets(null, database).providers).toEqual([
        { id: 'chatgpt', count: 1 },
        { id: 'codex', count: 1 },
      ]);
    } finally {
      database.close();
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('Input Store move', () => {
  it('moves legacy input files on request, repoints rows, survives a crash midway and re-runs as a no-op', async () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'studio-input-move-'));
    const database = new Database(path.join(root, 'studio.sqlite'));
    try {
      migrateDatabase(database);
      const createdAt = '2026-06-01T00:00:00.000Z';
      database
        .query(
          'INSERT INTO libraries (id, name, path, is_default, created_at, kind) VALUES (?, ?, ?, 1, ?, ?)',
        )
        .run('lib-1', 'Test', root, createdAt, 'library');
      database
        .query('INSERT INTO workspaces (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)')
        .run('ws-1', 'Workspace One', createdAt, createdAt);
      const legacy = (folder: 'content' | 'imports', bytes: Buffer) => {
        const directory = path.join(root, '.studio', 'references', folder);
        mkdirSync(directory, { recursive: true });
        const sha = new Bun.CryptoHasher('sha256').update(bytes).digest('hex');
        const filePath = path.join(directory, `${sha}.webp`);
        writeFileSync(filePath, bytes);
        return { filePath, sha, store: path.join(root, '.studio', 'inputs', `${sha}.webp`) };
      };
      const created = legacy('content', Buffer.from('create-reference-bytes'));
      const imported = legacy('imports', Buffer.from('mcp-import-bytes'));
      const createEntry = (await registerReferenceInput(
        {
          libraryId: 'lib-1',
          filePath: created.filePath,
          name: 'ref.png',
          mimeType: 'image/webp',
          fileSizeBytes: 22,
          width: 64,
          height: 48,
          workspaceId: 'ws-1',
        },
        database,
      ))!;
      const importEntry = registerCatalogImage(
        {
          libraryId: 'lib-1',
          filePath: imported.filePath,
          prompt: 'still',
          mimeType: 'image/webp',
          fileSizeBytes: 16,
          workspaceId: 'ws-1',
          origin: 'input',
          tags: ['imported reference'],
          generationConfig: { source: 'imported reference' },
        },
        database,
      );
      const libraryContext = { libraryId: 'lib-1', rootPath: root };
      const spec = (localPath: string) =>
        createGenerationTaskSpec({
          id: `spec-${path.basename(localPath)}`,
          task: 'image_edit',
          providerId: 'dry_run',
          prompt: 'edit',
          assets: [{ role: 'reference', name: 'ref.webp', localPath }],
        });
      const job = createJob(
        { kind: 'image_edit', prompt: 'edit', sourceSpec: spec(created.filePath), libraryContext },
        database,
      );
      updateJobFinalPrompt(job.id, `edit\n1. Reference image: ${created.filePath}`, database);

      expect(readInputStoreStatus(root)).toMatchObject({
        legacy: { files: 2 },
        store: { files: 0 },
        moveRecommended: true,
      });
      // A crash after the copy and before the rows changed: the store file already exists.
      mkdirSync(path.dirname(created.store), { recursive: true });
      writeFileSync(created.store, readFileSync(created.filePath));

      const first = moveLegacyInputs(root, 'lib-1', database);
      expect(first).toMatchObject({ moved: 2, skipped: [], status: { moveRecommended: false } });
      // Two Input entries and one job (its spec and final prompt).
      expect(first.rowsUpdated).toBe(3);
      expect(existsSync(created.filePath) || existsSync(imported.filePath)).toBe(false);
      expect(getCatalogImage(createEntry.id, database)).toMatchObject({
        filePath: created.store,
        publicUrl: expect.stringContaining('/.studio/inputs/'),
      });
      expect(getCatalogImage(importEntry.id, database)?.filePath).toBe(imported.store);
      const moved = getJob(job.id, database)!;
      expect(moved.sourceSpec?.assets[0]?.localPath).toBe(created.store);
      expect(moved.finalPromptUsed).toContain(created.store);
      expect(moved.finalPromptUsed).not.toContain(created.filePath);
      expect(
        database.query('SELECT role, sha256 FROM job_inputs WHERE job_id = ?').all(job.id),
      ).toEqual([{ role: 'reference', sha256: created.sha }]);
      // Old links open the moved file, and a job sent with an old path reads the store file.
      expect(resolveMovedInputPath(database, root, created.filePath)).toBe(created.store);
      const late = createJob(
        { kind: 'image_edit', prompt: 'edit', sourceSpec: spec(imported.filePath), libraryContext },
        database,
      );
      expect(getJob(late.id, database)?.sourceSpec?.assets[0]?.localPath).toBe(imported.store);

      // A crash after the rows changed and before the old file went: the next run removes it.
      writeFileSync(imported.filePath, readFileSync(imported.store));
      expect(moveLegacyInputs(root, 'lib-1', database)).toMatchObject({
        moved: 1,
        rowsUpdated: 0,
        skipped: [],
      });
      expect(moveLegacyInputs(root, 'lib-1', database)).toMatchObject({
        moved: 0,
        rowsUpdated: 0,
        skipped: [],
        status: { legacy: { files: 0 }, store: { files: 2 } },
      });
      // Store files are shared: archiving their Input entry keeps the file.
      softDeleteCatalogImage(createEntry.id, database);
      expect(existsSync(created.store)).toBe(true);
    } finally {
      database.close();
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('similarity index', () => {
  it('indexes references first and never lets them into a search', async () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'studio-semantic-'));
    const db = new Database(':memory:');
    db.run('CREATE TABLE libraries (id TEXT PRIMARY KEY, path TEXT)');
    db.run(`CREATE TABLE catalog_images (id TEXT PRIMARY KEY, library_id TEXT, file_path TEXT,
      content_sha256 TEXT, is_deleted INTEGER, origin TEXT, workspace_id TEXT)`);
    db.query('INSERT INTO libraries VALUES (?, ?)').run('lib', root);
    const vectors = createVectors(db);
    try {
      for (const [id, origin] of [
        ['near', 'generated'],
        ['far', 'imported'],
        ['ref', 'input'],
      ]) {
        const file = path.join(root, `${id}.png`);
        writeFileSync(file, id);
        db.query('INSERT INTO catalog_images VALUES (?, ?, ?, ?, 0, ?, ?)').run(
          id,
          'lib',
          file,
          id,
          origin,
          'w',
        );
      }
      expect(vectors.entries('w').map((row) => row.id)[0]).toBe('ref');
      const unit = (...values: number[]) => {
        const vector = new Float32Array(768);
        values.forEach((value, index) => (vector[index] = value));
        return vector;
      };
      const query = unit(1);
      const search = async () =>
        (
          await vectors.nearest(
            'w',
            new Set(['near', 'far']),
            query,
            10,
            new AbortController().signal,
          )
        ).map((hit) => hit.id);
      for (const [id, vector] of [
        ['near', unit(0.9, 0.1)],
        ['far', unit(0.1, 0.9)],
      ] as const)
        vectors.write('w', id, (await fingerprint(vectors.find('w', id)!))!, vector);
      const before = await search();
      // The reference matches the query exactly, so it would lead any ranking that included it.
      vectors.write('w', 'ref', (await fingerprint(vectors.find('w', 'ref')!))!, unit(1));
      expect(vectors.counts('w').indexed).toBe(3);
      expect(await search()).toEqual(before);
      expect(before).toEqual(['near', 'far']);
    } finally {
      vectors.close();
      db.close();
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('Studio reset', () => {
  it('rebuilds the Library while the similarity index is open', async () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'studio-reset-'));
    const previous = process.env.STUDIO_LIBRARY_DIR;
    const auth = getSubscriptionAuthController();
    const google = getGoogleCredentialsStore();
    // No real sign-out: this test only covers the Library files.
    const spies = [
      spyOn(auth, 'logout').mockImplementation(async () => undefined as never),
      spyOn(google, 'clear').mockImplementation(() => undefined as never),
    ];
    let vectors: ReturnType<typeof createVectors> | undefined;
    closeDb();
    process.env.STUDIO_LIBRARY_DIR = root;
    try {
      if (resolveLibraryPath() !== root) throw new Error('The test Library is not in use.');
      const image = path.join(root, 'outputs', 'image.png');
      mkdirSync(path.dirname(image), { recursive: true });
      mkdirSync(path.join(root, '.studio'));
      writeFileSync(image, 'image');
      vectors = createVectors(getDb());
      vectors.setMode('default', 'enabled');
      await resetStudioData({ resetWorkerState: async () => undefined }, async () =>
        vectors?.close(),
      );
      expect(existsSync(image)).toBe(false);
      expect(existsSync(resolveLibraryPath('library.sqlite') + '.semantic.sqlite')).toBe(false);
      expect(getDb().query('SELECT COUNT(*) AS n FROM workspaces').get()).toEqual({ n: 1 });
    } finally {
      vectors?.close();
      closeDb();
      closeRotatingLogs();
      for (const spy of spies) spy.mockRestore();
      if (previous === undefined) delete process.env.STUDIO_LIBRARY_DIR;
      else process.env.STUDIO_LIBRARY_DIR = previous;
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('mark a Review job as failed', () => {
  it('fails a non-resumable Review job with its submission and leaves a resumable one alone', () => {
    const database = new Database(':memory:');
    try {
      migrateDatabase(database);
      createJob(
        { id: 'http-review', kind: 'image_generate', providerId: 'chatgpt', prompt: 'owl' },
        database,
      );
      createJob(
        { id: 'comfy-review', kind: 'image_generate', providerId: 'comfy', prompt: 'owl' },
        database,
      );
      const comfyCheckpoint = {
        providerId: 'comfy' as const,
        runtimeIdentity: 'runtime-a-hash',
        promptId: 'prompt-1',
        phase: 'accepted' as const,
        startedAt: 1000,
      };
      updateJobRemoteExecution(
        'http-review',
        { providerId: 'chatgpt', phase: 'submitting', startedAt: 1000 },
        database,
      );
      updateJobRemoteExecution('comfy-review', comfyCheckpoint, database);
      updateJobStatus('http-review', 'needs_review', 'ChatGPT HTTP returned 520.', database);
      updateJobStatus('comfy-review', 'needs_review', null, database);

      const marked = markReviewJobFailed('http-review', database);
      expect(marked).toMatchObject({
        status: 'failed',
        error: 'Marked as failed after review. ChatGPT HTTP returned 520.',
        remoteExecution: { providerId: 'chatgpt', phase: 'failed', startedAt: 1000 },
      });
      expect(listJobEvents('http-review', database).at(-1)).toMatchObject({ type: 'job.failed' });
      // The normal Retry then sends a new submission instead of stopping at the recorded one.
      expect(requeueJob('http-review', database)?.remoteExecution ?? null).toBeNull();

      expect(markReviewJobFailed('comfy-review', database)).toBeNull();
      expect(getJob('comfy-review', database)).toMatchObject({
        status: 'needs_review',
        error: null,
        remoteExecution: comfyCheckpoint,
      });
    } finally {
      database.close();
    }
  });
});
