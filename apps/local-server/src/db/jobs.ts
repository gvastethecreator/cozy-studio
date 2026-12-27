import {
  LOCAL_REFERENCE_PREFIX,
  portablePrompt,
} from '../../../../packages/shared/src/libraryArchive';
import { imageWaitFields, waitingForSpace } from '../imageSaveWait';
import { missingEditInput, missingEditMessage } from '../../../../packages/shared/src/jobBatches';
import type { Database } from 'bun:sqlite';
import { randomUUID } from 'node:crypto';
import { runHandoff, type RunOwner } from '../extensions/host/workflowRuns';
import type { ExtensionRunJob } from '../../../../packages/shared/src/extensionApi/api';

import { JOB_NOTICE_EVENT_TYPES } from '../../../../packages/shared/src/types';
import type {
  GenerationProviderId,
  GenerationTaskSpec,
  Job,
  JobExecutionOptions,
  JobFinalization,
  JobFinalizationState,
  JobKind,
  JobLibraryContext,
  JobStatus,
  JobSummary,
  JobRemoteExecution,
  JobListPage,
  JobListQuery,
  JobCounts,
  JobAttemptRecord,
  JobListStatusFilter,
  JobsSummary,
  TerminalJobStatus,
} from '../../../../packages/shared/src';
import {
  normalizeWorkspaceId,
  resolveJobWorkspaceId,
  withWorkspaceMetadata,
} from '../../../../packages/shared/src/workspaceContracts';
import { serverText } from '../../../../packages/shared/src/serverMessages';
import { canResumeStudioJob } from '../../../../packages/shared/src/jobRecovery';
import { getDb } from './connection';
import { addJobEvent } from './events';
import { getOutputGeneration } from './outputGenerations';
import { recipeStyles } from '../cozyRecipeBuilder';
import { ensureDefaultWorkspaceRow, updateRecentStyles } from './workspaces';
import { forwardMovedInputs, recordJobInputs } from '../inputStore';

function now() {
  return new Date().toISOString();
}

function parseJson<T>(value: unknown, fallback: T): T {
  if (typeof value !== 'string' || !value) return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

function jobError(error: unknown, provider: unknown) {
  const message = nullableString(error);
  return missingEditInput(message)
    ? missingEditMessage(nullableString(provider) ?? 'Provider')
    : message;
}

function nullableString(value: unknown) {
  return typeof value === 'string' ? value : null;
}

// Read enough to recognize a reference block even when it starts at the preview limit.
const PROMPT_PREVIEW_READ = 161 + LOCAL_REFERENCE_PREFIX.length;
function createPromptPreview(value: string | null | undefined, limit = 160) {
  const text = (value ?? '').trim();
  if (text.length <= limit) return text;
  if (limit <= 3) return text.slice(0, limit);
  return `${text.slice(0, limit - 3).trimEnd()}...`;
}

function mapJobFinalization(row: Record<string, unknown>): JobFinalization | null {
  if (!row.finalization_state) return null;
  const state = row.finalization_state as JobFinalizationState;
  const sourcePath = nullableString(row.finalization_source_path);
  const filePath = nullableString(row.finalization_file_path);
  const assetId = nullableString(row.finalization_asset_id);
  const catalogId = nullableString(row.finalization_catalog_id);
  const outputs = parseJson<
    Pick<
      JobFinalization,
      'outputIndex' | 'pendingSourcePaths' | 'models' | 'modelSha256' | 'imageOutputCost'
    >
  >(row.finalization_outputs_json, {});
  if (state === 'asset_moved' && filePath) {
    return { state, sourcePath, filePath, assetId, catalogId, ...outputs };
  }
  if (state === 'asset_recorded' && filePath && assetId) {
    return { state, sourcePath, filePath, assetId, catalogId, ...outputs };
  }
  if ((state === 'catalog_recorded' || state === 'completed') && catalogId) {
    return { state, sourcePath, filePath, assetId, catalogId, ...outputs };
  }
  return {
    state: 'moving_asset',
    sourcePath,
    filePath,
    assetId,
    catalogId,
    ...outputs,
  };
}

export function mapJobRow(row: Record<string, unknown>): Job {
  const sourceSpec = parseJson<GenerationTaskSpec | null>(row.source_spec_json, null);
  // Empty when it equals the original prompt (migration 25 stores each prompt once).
  if (sourceSpec?.prompt === '') sourceSpec.prompt = String(row.original_prompt);
  const workspaceId = resolveJobWorkspaceId({
    columnWorkspaceId: nullableString(row.workspace_id),
    sourceSpecMetadata: sourceSpec?.metadata,
  });
  return {
    id: String(row.id),
    attempt: Number(row.attempt ?? 1),
    attemptQueuedAt: nullableString(row.attempt_queued_at) ?? undefined,
    workspaceId,
    recipeId: nullableString(row.recipe_id) ?? sourceSpec?.recipeId ?? null,
    batchId: nullableString(row.batch_id),
    aspectRatio: nullableString(row.aspect_ratio) ?? sourceSpec?.output?.aspectRatio ?? null,
    kind: row.kind as Job['kind'],
    providerId: row.provider_id as Job['providerId'],
    sourceSpec,
    status: row.status as Job['status'],
    execution: parseJson<JobExecutionOptions | null>(row.execution_json, null),
    libraryContext:
      typeof row.library_id === 'string' && typeof row.library_root === 'string'
        ? {
            ...parseJson<Partial<JobLibraryContext>>(row.library_context_json, {}),
            libraryId: row.library_id,
            rootPath: row.library_root,
          }
        : null,
    finalization: mapJobFinalization(row),
    remoteExecution: parseJson<JobRemoteExecution | null>(row.remote_execution_json, null),
    originalPrompt: String(row.original_prompt),
    expandedPrompt: nullableString(row.expanded_prompt),
    // Empty when it equals the original prompt (migration 24 stores each prompt once).
    finalPromptUsed: String(row.final_prompt_used || row.original_prompt),
    error: jobError(row.error, row.provider_id),
    errorText: parseJson<Job['errorText']>(row.error_text, undefined),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    ...imageWaitFields(String(row.id), row.status),
    completedAt: nullableString(row.completed_at),
  };
}

export function mapJobSummaryRow(row: Record<string, unknown>): JobSummary {
  return {
    remoteExecution: parseJson<JobRemoteExecution | null>(row.remote_execution_json, null),
    ...(typeof row.finalization_output_index === 'number'
      ? { finalization: { outputIndex: row.finalization_output_index } }
      : {}),
    id: String(row.id),
    attempt: Number(row.attempt ?? 1),
    attemptQueuedAt: nullableString(row.attempt_queued_at) ?? undefined,
    kind: row.kind as JobSummary['kind'],
    providerId: row.provider_id as JobSummary['providerId'],
    workspaceId: resolveJobWorkspaceId({
      columnWorkspaceId: nullableString(row.workspace_id),
    }),
    recipeId: nullableString(row.recipe_id),
    batchId: nullableString(row.batch_id),
    aspectRatio: nullableString(row.aspect_ratio),
    status: row.status as JobSummary['status'],
    execution: parseJson<JobExecutionOptions | null>(row.execution_json, null),
    error: jobError(row.error, row.provider_id),
    errorText: parseJson<Job['errorText']>(row.error_text, undefined),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    ...imageWaitFields(String(row.id), row.status),
    completedAt: nullableString(row.completed_at),
    promptPreview: createPromptPreview(portablePrompt(nullableString(row.prompt_preview) ?? '')),
  };
}

export function createJob(
  input: {
    id?: string;
    workspaceId?: string | null;
    batchId?: string | null;
    kind: JobKind;
    providerId?: GenerationProviderId | null;
    sourceSpec?: GenerationTaskSpec | null;
    prompt: string;
    execution?: JobExecutionOptions | null;
    libraryContext?: JobLibraryContext | null;
  },
  db?: Database,
) {
  const database = getDb(db);
  ensureDefaultWorkspaceRow(database);
  const workspaceId = normalizeWorkspaceId(input.workspaceId);
  const workspaceSpec =
    withWorkspaceMetadata(input.sourceSpec ?? null, workspaceId) ?? input.sourceSpec ?? null;
  const sourceSpec =
    workspaceSpec && input.batchId
      ? { ...workspaceSpec, metadata: { ...workspaceSpec.metadata, batchId: input.batchId } }
      : workspaceSpec;
  const recipeId =
    typeof sourceSpec?.recipeId === 'string' && sourceSpec.recipeId.trim()
      ? sourceSpec.recipeId
      : null;
  const batchId =
    input.batchId ??
    (sourceSpec?.metadata &&
    typeof sourceSpec.metadata === 'object' &&
    !Array.isArray(sourceSpec.metadata) &&
    typeof sourceSpec.metadata.batchId === 'string'
      ? sourceSpec.metadata.batchId
      : null);
  const aspectRatio =
    typeof sourceSpec?.output?.aspectRatio === 'string' ? sourceSpec.output.aspectRatio : null;
  const timestamp = now();

  const job: Job = {
    id: input.id ?? randomUUID(),
    attempt: 1,
    attemptQueuedAt: timestamp,
    workspaceId,
    recipeId,
    batchId,
    aspectRatio,
    kind: input.kind,
    providerId: input.providerId ?? null,
    sourceSpec,
    status: 'queued',
    execution: input.execution ?? null,
    libraryContext: input.libraryContext ?? null,
    finalization: null,
    originalPrompt: input.prompt,
    expandedPrompt: null,
    finalPromptUsed: input.prompt,
    error: null,
    createdAt: timestamp,
    updatedAt: timestamp,
    completedAt: null,
  };
  database
    .transaction(() => {
      // Inside the insert, so a concurrent Input Store move either rewrites this job or is seen here.
      job.sourceSpec = forwardMovedInputs(database, job.sourceSpec, job.libraryContext?.rootPath);
      database
        .query(`
      INSERT INTO jobs (
        id, workspace_id, recipe_id, batch_id, aspect_ratio,
        kind, provider_id, source_spec_json, status, execution_json,
        library_id, library_root, library_context_json, original_prompt, expanded_prompt,
        final_prompt_used, error, created_at, updated_at, completed_at, attempt_queued_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
        .run(
          job.id,
          job.workspaceId,
          job.recipeId ?? null,
          job.batchId ?? null,
          job.aspectRatio ?? null,
          job.kind,
          job.providerId,
          job.sourceSpec ? storedSourceSpec(job.sourceSpec, job.originalPrompt) : null,
          job.status,
          job.execution ? JSON.stringify(job.execution) : null,
          job.libraryContext?.libraryId ?? null,
          job.libraryContext?.rootPath ?? null,
          job.libraryContext ? JSON.stringify(job.libraryContext) : null,
          job.originalPrompt,
          job.expandedPrompt,
          storedFinalPrompt(job.finalPromptUsed, job.originalPrompt),
          job.error,
          job.createdAt,
          job.updatedAt,
          job.completedAt,
          timestamp,
        );
      const used = recipeStyles(job.sourceSpec?.recipeParams, null, {}).flatMap(
        ({ enabled, packId, presetId }) => (enabled && packId ? [{ packId, presetId }] : []),
      );
      if (used.length) updateRecentStyles(database, workspaceId, used.reverse());
      recordJobInputs(database, job.id, job.sourceSpec, job.libraryContext?.rootPath);
      getOutputGeneration(`job:${job.id}`, database);
    })
    .immediate();
  return job;
}

/** The stored final prompt: empty when it repeats the original prompt, which readers use then. */
function storedFinalPrompt(finalPrompt: string, originalPrompt: string) {
  return finalPrompt === originalPrompt ? '' : finalPrompt;
}

/** The stored source spec: its prompt is empty when it repeats the original prompt. */
function storedSourceSpec(spec: GenerationTaskSpec, originalPrompt: string) {
  return JSON.stringify(
    originalPrompt && spec.prompt === originalPrompt ? { ...spec, prompt: '' } : spec,
  );
}

export function updateJobFinalPrompt(id: string, finalPrompt: string, db?: Database) {
  getDb(db)
    .query(
      "UPDATE jobs SET final_prompt_used = CASE WHEN ?1 = original_prompt THEN '' ELSE ?1 END, updated_at = ?2 WHERE id = ?3",
    )
    .run(finalPrompt, now(), id);
  return getJob(id, db);
}

export function updateJobStatus(
  id: string,
  status: JobStatus,
  error: string | null = null,
  db?: Database,
) {
  const isTerminal = status === 'completed' || status === 'failed' || status === 'cancelled';
  const timestamp = now();
  if (isTerminal) {
    getDb(db)
      .query(
        'UPDATE jobs SET status = ?, error = ?, updated_at = ?, completed_at = COALESCE(completed_at, ?) WHERE id = ?',
      )
      .run(status, error, timestamp, timestamp, id);
  } else {
    getDb(db)
      .query(
        'UPDATE jobs SET status = ?, error = ?, updated_at = ?, completed_at = NULL WHERE id = ?',
      )
      .run(status, error, timestamp, id);
  }
  return getJob(id, db);
}

export function updateJobFinalization(id: string, finalization: JobFinalization, db?: Database) {
  getDb(db)
    .query(
      `UPDATE jobs
       SET finalization_state = ?, finalization_source_path = ?, finalization_file_path = ?,
           finalization_asset_id = ?, finalization_catalog_id = ?, finalization_outputs_json = ?, updated_at = ?
       WHERE id = ?`,
    )
    .run(
      finalization.state,
      finalization.sourcePath,
      finalization.filePath,
      finalization.assetId,
      finalization.catalogId,
      finalization.outputIndex === undefined &&
        !finalization.models?.length &&
        !finalization.imageOutputCost
        ? null
        : JSON.stringify({
            ...(finalization.outputIndex === undefined
              ? {}
              : {
                  outputIndex: finalization.outputIndex,
                  pendingSourcePaths: finalization.pendingSourcePaths ?? [],
                }),
            ...(finalization.imageOutputCost && { imageOutputCost: finalization.imageOutputCost }),
            ...(finalization.models?.length ? { models: finalization.models } : {}),
            ...(finalization.modelSha256 ? { modelSha256: finalization.modelSha256 } : {}),
          }),
      now(),
      id,
    );
  return getJob(id, db);
}

export function requeueJob(
  id: string,
  db?: Database,
  expected?: { attempt: number; status: JobStatus },
) {
  const database = getDb(db);
  return database.transaction(() => {
    const previous = getJob(id, database);
    if (!previous || !['failed', 'cancelled', 'needs_review'].includes(previous.status))
      return null;
    if (expected && (previous.status !== expected.status || previous.attempt !== expected.attempt))
      return null;
    const resume = previous.status === 'needs_review';
    if (!resume) {
      const eventEnd = database
        .query('SELECT COALESCE(MAX(id), 0) AS id FROM job_events WHERE job_id = ?')
        .get(id) as { id: number };
      database
        .query(`INSERT INTO job_attempts (job_id, attempt, queued_at, archived_at, event_end_id, job_json)
        VALUES (?, ?, ?, ?, ?, ?)`)
        .run(
          id,
          previous.attempt ?? 1,
          previous.attemptQueuedAt ?? null,
          now(),
          eventEnd.id,
          JSON.stringify(previous),
        );
      // A deliberate retry needs fresh pixels. Keep the bad file in the archived attempt,
      // but never discard a resumable import or a checkpoint for a transient disk failure.
      if (
        previous.finalization?.state === 'asset_moved' &&
        previous.finalization.outputIndex === undefined &&
        (previous.errorText?.code === 'job.reviewUnreadable' ||
          previous.errorText?.code === 'job.imageBytes')
      )
        database
          .query(`UPDATE jobs SET finalization_state = NULL, finalization_source_path = NULL,
          finalization_file_path = NULL, finalization_asset_id = NULL, finalization_catalog_id = NULL,
          finalization_outputs_json = NULL WHERE id = ?`)
          .run(id);
    }
    const result = database
      .query(
        `UPDATE jobs SET status = 'queued', error = NULL, updated_at = ?, completed_at = NULL,
       attempt = attempt + ?, attempt_queued_at = CASE WHEN ? = 1 THEN ? ELSE attempt_queued_at END,
       remote_execution_json = CASE WHEN json_extract(remote_execution_json, '$.phase') IN ('failed', 'cancelled')
         THEN NULL ELSE remote_execution_json END
       WHERE id = ? AND status IN ('failed', 'cancelled', 'needs_review')`,
      )
      .run(now(), resume ? 0 : 1, resume ? 0 : 1, now(), id);
    if (result.changes !== 1) return null;
    return getJob(id, database);
  })();
}

/**
 * Puts a job the provider rejected before it ran back in the queue, in the same attempt. A rejected
 * HTTP submission is cleared, so the next dispatch can send the request again.
 */
export function returnRejectedJobToQueue(id: string, db?: Database) {
  getDb(db)
    .query(
      `UPDATE jobs SET status = 'queued', error = NULL, updated_at = ?,
       remote_execution_json = CASE WHEN json_extract(remote_execution_json, '$.phase') = 'failed'
         THEN NULL ELSE remote_execution_json END
       WHERE id = ? AND status IN ('queued', 'running')`,
    )
    .run(now(), id);
  return getJob(id, db);
}

const REVIEW_PREFIX = 'Marked as failed after review. ';
const REVIEW_EVENT = 'Marked as failed after review. A retry may use provider usage again.';

/**
 * The user's way out of Review for a job Studio cannot resume: it becomes `failed`, so the normal
 * Retry applies. A recorded HTTP submission is marked failed too, or the retry would stop at it.
 */
export function markReviewJobFailed(id: string, db?: Database) {
  const database = getDb(db);
  return database.transaction(() => {
    const previous = getJob(id, database);
    if (!previous || previous.status !== 'needs_review' || canResumeStudioJob(previous))
      return null;
    const error = `${REVIEW_PREFIX}${previous.error ?? 'The provider did not return a confirmed, usable image result.'}`;
    const result = database
      .query(
        `UPDATE jobs SET status = 'failed', error = ?, updated_at = ?, completed_at = COALESCE(completed_at, ?),
       remote_execution_json = CASE WHEN json_extract(remote_execution_json, '$.phase') IN ('submitting', 'accepted', 'completed')
         THEN json_set(remote_execution_json, '$.phase', 'failed') ELSE remote_execution_json END
       WHERE id = ? AND status = 'needs_review'`,
      )
      .run(error, now(), now(), id);
    if (result.changes !== 1) return null;
    // Preserve the original provider detail offsets relative to the previous error.
    const errorText = previous.errorText
      ? serverText(previous.errorText.code, {
          ...previous.errorText.params,
          reviewPrefixLength: REVIEW_PREFIX.length,
        })
      : previous.error == null
        ? serverText('job.reviewedEmpty')
        : serverText('job.reviewed', { detailStart: REVIEW_PREFIX.length });
    addJobEvent(id, 'job.failed', REVIEW_EVENT, { errorText }, database);
    return getJob(id, database);
  })();
}

export function listJobAttempts(id: string, db?: Database): JobAttemptRecord[] {
  return (
    getDb(db)
      .query('SELECT * FROM job_attempts WHERE job_id = ? ORDER BY attempt')
      .all(id) as Array<Record<string, unknown>>
  ).map((row) => ({
    attempt: Number(row.attempt),
    queuedAt: nullableString(row.queued_at),
    archivedAt: String(row.archived_at),
    eventEndId: Number(row.event_end_id),
    job: JSON.parse(String(row.job_json)) as Job,
  }));
}

export function updateJobRemoteExecution(
  id: string,
  checkpoint: JobRemoteExecution,
  db?: Database,
) {
  const result = getDb(db)
    .query('UPDATE jobs SET remote_execution_json = ?, updated_at = ? WHERE id = ?')
    .run(JSON.stringify(checkpoint), now(), id);
  if (result.changes !== 1) throw new Error('Could not persist remote execution identity.');
}

// Use the most recent failure event for this attempt. Its indexed metadata keeps old
// rows and the English error column intact, including for archived retry snapshots.
export const JOB_ERROR_TEXT = `CASE WHEN jobs.error IS NOT NULL THEN (
 SELECT CASE WHEN json_valid(metadata) AND (
   message = jobs.error OR
   (message = '${REVIEW_EVENT}' AND substr(jobs.error, 1, ${REVIEW_PREFIX.length}) = '${REVIEW_PREFIX}')
 ) THEN json_extract(metadata, '$.errorText') END
 FROM job_events WHERE job_id = jobs.id AND type IN ('job.failed', 'job.needs_review', 'job.started')
 ORDER BY id DESC LIMIT 1
) END AS error_text`;

export function getJob(id: string, db?: Database) {
  const row = getDb(db).query(`SELECT *, ${JOB_ERROR_TEXT} FROM jobs WHERE id = ?`).get(id);
  return row ? mapJobRow(row as Record<string, unknown>) : null;
}

const RUN_JOBS = `FROM jobs WHERE workspace_id = ? AND recipe_id = ?
      AND json_valid(source_spec_json)
      AND json_extract(source_spec_json,'$.recipeId') = recipe_id
      AND json_extract(source_spec_json,'$.metadata.extensionRun.extensionId') = ?
      AND json_extract(source_spec_json,'$.metadata.extensionRun.ownerKey') = ?
      AND json_extract(source_spec_json,'$.metadata.extensionRun.workspaceId') = workspace_id
      AND json_extract(source_spec_json,'$.metadata.extensionRun.recipeId') = recipe_id
      AND json_extract(source_spec_json,'$.metadata.extensionRun.runId') = ?
      AND json_extract(source_spec_json,'$.recipeParams.runId') = ?`;

// Insertion order survives a clock rollback. A batch can have several variants of the same step.
export function readRunStep(owner: RunOwner, item: string, db?: Database) {
  const { workspaceId, recipeId, runId, extensionId, ownerKey } = owner;
  return getDb(db)
    .query(`
    SELECT id, batch_id AS batchId, status, attempt
    ${RUN_JOBS} AND json_extract(source_spec_json,'$.recipeParams.runItemId') = ?
    ORDER BY rowid DESC`)
    .all(workspaceId, recipeId, extensionId, ownerKey, runId, runId, item) as Pick<
    Job,
    'id' | 'batchId' | 'status' | 'attempt'
  >[];
}

/** Bounded projection for an authenticated run. Never load the prompt, files or transcript. */
export function listRunJobs(owner: RunOwner, after = '', db?: Database) {
  const { workspaceId, recipeId, runId, extensionId, ownerKey } = owner;
  const rows = getDb(db)
    .query(`
    SELECT id, attempt, status, substr(error,1,500) AS error, provider_id AS providerId, finalization_catalog_id AS catalogId,
      json_extract(source_spec_json,'$.recipeParams.runItemId') AS runItemId,
      json_extract(source_spec_json,'$.recipeParams.dispatchId') AS dispatchId,
      json_type(source_spec_json,'$.recipeParams.correctionMode') AS correction
    ${RUN_JOBS} AND id > ?
    ORDER BY id LIMIT 101
  `)
    .all(workspaceId, recipeId, extensionId, ownerKey, runId, runId, after) as (Pick<
    ExtensionRunJob,
    'id' | 'attempt' | 'status' | 'providerId' | 'catalogId' | 'error'
  > & { runItemId: unknown; dispatchId: unknown; correction: string | null })[];
  return {
    jobs: rows.slice(0, 100).map(({ runItemId, dispatchId, correction, ...row }) => ({
      ...row,
      workspaceId,
      recipeId,
      runId,
      ...runHandoff({
        runItemId,
        dispatchId,
        correctionMode:
          correction === 'true' || correction === 'false' ? correction === 'true' : undefined,
      }),
    })),
    next: rows.length > 100 ? rows[99]!.id : null,
  };
}

export function getJobStatus(id: string, db?: Database) {
  const row = getDb(db)
    .query(
      `SELECT id, status, provider_id, error, updated_at, ${JOB_ERROR_TEXT} FROM jobs WHERE id = ?`,
    )
    .get(id) as {
    id: string;
    status: Job['status'];
    provider_id: string | null;
    error: string | null;
    error_text: string | null;
    updated_at: string;
  } | null;
  if (!row) return null;
  const notices = getDb(db)
    .query(
      `SELECT message FROM job_events WHERE job_id = ? AND type IN (${JOB_NOTICE_EVENT_TYPES.map(() => '?').join(', ')}) ORDER BY id`,
    )
    .all(id, ...JOB_NOTICE_EVENT_TYPES) as { message: string }[];
  return {
    id: row.id,
    status: row.status,
    error: jobError(row.error, row.provider_id),
    errorText: parseJson<Job['errorText']>(row.error_text, undefined),
    updatedAt: row.updated_at,
    ...imageWaitFields(row.id, row.status),
    notices: notices.map((notice) => notice.message),
  };
}

export const JOB_SUMMARY_COLUMNS = `id, attempt, attempt_queued_at, workspace_id, recipe_id, batch_id, aspect_ratio,
  kind, provider_id, status, execution_json, remote_execution_json,
  json_extract(finalization_outputs_json, '$.outputIndex') AS finalization_output_index,
  substr(COALESCE(NULLIF(trim(final_prompt_used), ''), original_prompt, ''), 1, ${PROMPT_PREVIEW_READ}) AS prompt_preview,
  error, ${JOB_ERROR_TEXT}, created_at, updated_at, completed_at`;
const OPEN_JOB_SQL = "status IN ('queued', 'running', 'needs_review')";
// Unary `+` keeps the planner off the status index: history is most of the table, so walking
// created_at order with LIMIT beats sorting every terminal job. Check with EXPLAIN QUERY PLAN.
const TERMINAL_JOB_SQL = "+status IN ('completed', 'failed', 'cancelled')";
/** The open jobs each status filter returns, and its history page: every terminal status, one, or none. */
const JOB_LIST_FILTERS: Record<
  JobListStatusFilter | 'all',
  { open: string; history: TerminalJobStatus | 'all' | null }
> = {
  all: { open: OPEN_JOB_SQL, history: 'all' },
  active: { open: OPEN_JOB_SQL, history: null },
  queued: { open: "status = 'queued'", history: null },
  running: { open: "status = 'running'", history: null },
  needs_review: { open: "status = 'needs_review'", history: null },
  completed: { open: OPEN_JOB_SQL, history: 'completed' },
  failed: { open: OPEN_JOB_SQL, history: 'failed' },
  cancelled: { open: OPEN_JOB_SQL, history: 'cancelled' },
};

function decodeJobHistoryCursor(cursor: string) {
  let value: unknown;
  try {
    value = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
  } catch {
    throw new Error('Invalid job history cursor.');
  }
  if (
    !Array.isArray(value) ||
    value.length !== 2 ||
    typeof value[0] !== 'string' ||
    !Number.isFinite(Date.parse(value[0])) ||
    typeof value[1] !== 'string' ||
    value[1].length === 0
  ) {
    throw new Error('Invalid job history cursor.');
  }
  return value as [string, string];
}

export function listJobSummariesFromDb(database: Database, query: JobListQuery = {}): JobListPage {
  const limit = Math.min(100, Math.max(1, query.limit ?? 20));
  const cursor = query.cursor ? decodeJobHistoryCursor(query.cursor) : null;
  const scope = query.workspaceId ? 'workspace_id = ?' : '1 = 1';
  const params: Array<string | number> = query.workspaceId ? [query.workspaceId] : [];
  return database.transaction(() => {
    const counts: JobCounts = {
      queued: 0,
      running: 0,
      needs_review: 0,
      completed: 0,
      failed: 0,
      cancelled: 0,
      open: 0,
      history: 0,
      total: 0,
    };
    const grouped = database
      .query(`SELECT status, COUNT(*) AS count FROM jobs WHERE ${scope} GROUP BY status`)
      .all(...params) as Array<{ status: JobStatus; count: number }>;
    for (const row of grouped) counts[row.status] = row.count;
    counts.open = counts.queued + counts.running + counts.needs_review;
    const filter = JOB_LIST_FILTERS[query.status ?? 'all'];
    counts.history =
      filter.history && filter.history !== 'all'
        ? counts[filter.history]
        : counts.completed + counts.failed + counts.cancelled;
    counts.total = counts.open + counts.history;
    const open = database
      .query(
        `SELECT ${JOB_SUMMARY_COLUMNS} FROM jobs WHERE ${scope} AND ${filter.open} ORDER BY created_at DESC, id DESC`,
      )
      .all(...params);
    const historyParams =
      filter.history && filter.history !== 'all' ? [...params, filter.history] : [...params];
    if (cursor) historyParams.push(cursor[0], cursor[1]);
    const history = filter.history
      ? database
          .query(`SELECT ${JOB_SUMMARY_COLUMNS} FROM jobs
      WHERE ${scope} AND ${filter.history === 'all' ? TERMINAL_JOB_SQL : 'status = ?'}
      ${cursor ? 'AND (created_at, id) < (?, ?)' : ''}
      ORDER BY created_at DESC, id DESC LIMIT ?`)
          .all(...historyParams, limit + 1)
          .map((row) => mapJobSummaryRow(row as Record<string, unknown>))
      : [];
    const hasMore = history.length > limit;
    history.length = Math.min(limit, history.length);
    const last = history.at(-1);
    const global = database
      .query(`SELECT COUNT(*) AS count FROM jobs WHERE ${OPEN_JOB_SQL}`)
      .get() as { count: number };
    const workspaces = database
      .query(`SELECT DISTINCT jobs.workspace_id AS id, COALESCE(workspaces.name, jobs.workspace_id) AS name
      FROM jobs LEFT JOIN workspaces ON jobs.workspace_id = workspaces.id ORDER BY name, jobs.workspace_id`)
      .all() as Array<{ id: string; name: string }>;
    return {
      open: open.map((row) => mapJobSummaryRow(row as Record<string, unknown>)),
      history,
      counts,
      globalOpenCount: global.count,
      workspaces,
      nextCursor:
        hasMore && last
          ? Buffer.from(JSON.stringify([last.createdAt, last.id])).toString('base64url')
          : null,
    };
  })();
}

export function listJobSummaries(query: JobListQuery = {}, db?: Database) {
  return listJobSummariesFromDb(getDb(db), query);
}

const JOBS_SUMMARY_GROUP_LIMIT = 10;
const JOBS_SUMMARY_FAILURE_WINDOW_MS = 24 * 60 * 60 * 1000;
const JOBS_SUMMARY_LONG_RUNNING_MS = 30 * 60 * 1000;
const JOBS_SUMMARY_COLUMNS = `jobs.id, jobs.batch_id, jobs.workspace_id, jobs.provider_id, jobs.status,
  jobs.error, jobs.updated_at, COALESCE(workspaces.name, jobs.workspace_id) AS workspace_name,
  substr(COALESCE(NULLIF(trim(jobs.final_prompt_used), ''), jobs.original_prompt, ''), 1, ${PROMPT_PREVIEW_READ}) AS prompt_preview`;
const JOBS_SUMMARY_FROM = 'jobs LEFT JOIN workspaces ON jobs.workspace_id = workspaces.id';

interface JobsSummaryRow {
  id: string;
  batch_id: string | null;
  workspace_id: string | null;
  provider_id: GenerationProviderId | null;
  status: JobStatus;
  error: string | null;
  updated_at: string;
  workspace_name: string | null;
  prompt_preview: string | null;
}

/** Rows grouped by batch (a job without a batch is its own group), newest group first. */
function groupJobsSummaryRows(rows: JobsSummaryRow[]) {
  const groups = new Map<string, JobsSummaryRow[]>();
  for (const row of rows) {
    const key = row.batch_id ?? row.id;
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  return [...groups.values()]
    .map((group) => group.sort((left, right) => right.updated_at.localeCompare(left.updated_at)))
    .sort((left, right) => right[0]!.updated_at.localeCompare(left[0]!.updated_at))
    .slice(0, JOBS_SUMMARY_GROUP_LIMIT)
    .map((group) => {
      const newest = group[0]!;
      const workspaceId = resolveJobWorkspaceId({ columnWorkspaceId: newest.workspace_id });
      return {
        rows: group,
        group: {
          batchId: newest.batch_id,
          jobId: newest.id,
          workspaceId,
          workspaceName: newest.workspace_name ?? workspaceId,
          providerId: newest.provider_id,
          promptPreview: createPromptPreview(portablePrompt(newest.prompt_preview ?? '')),
          updatedAt: newest.updated_at,
        },
      };
    });
}

/** Open-job counts in one indexed scan, for small status reads like the health response. */
export function readOpenJobCountsFromDb(database: Database) {
  const counts = { queued: 0, running: 0, needs_review: 0 };
  const grouped = database
    .query(`SELECT status, COUNT(*) AS count FROM jobs WHERE ${OPEN_JOB_SQL} GROUP BY status`)
    .all() as Array<{ status: keyof typeof counts; count: number }>;
  for (const row of grouped) counts[row.status] = row.count;
  return counts;
}

/** Every query reads through the status or batch index; none walks the job history. */
export function readJobsSummaryFromDb(database: Database, at = Date.now()): JobsSummary {
  return database.transaction(() => {
    const counts = readOpenJobCountsFromDb(database);
    const waiting = waitingForSpace();
    const { reviewGroups } = database
      .query(
        "SELECT COUNT(DISTINCT COALESCE(batch_id, id)) AS reviewGroups FROM jobs WHERE status = 'needs_review'",
      )
      .get() as { reviewGroups: number };
    const working = database
      .query(
        `SELECT ${JOBS_SUMMARY_COLUMNS} FROM ${JOBS_SUMMARY_FROM} WHERE jobs.status IN ('queued', 'running')`,
      )
      .all() as JobsSummaryRow[];
    const batchIds = [...new Set(working.flatMap(({ batch_id }) => (batch_id ? [batch_id] : [])))];
    const batched = batchIds.length
      ? (database
          .query(
            `SELECT ${JOBS_SUMMARY_COLUMNS} FROM ${JOBS_SUMMARY_FROM} WHERE jobs.batch_id IN (${batchIds.map(() => '?').join(', ')})`,
          )
          .all(...batchIds) as JobsSummaryRow[])
      : [];
    const failures = database
      .query(
        `SELECT ${JOBS_SUMMARY_COLUMNS} FROM ${JOBS_SUMMARY_FROM} WHERE jobs.status = 'failed' AND jobs.updated_at >= ?`,
      )
      .all(new Date(at - JOBS_SUMMARY_FAILURE_WINDOW_MS).toISOString()) as JobsSummaryRow[];
    const quietSince = new Date(at - JOBS_SUMMARY_LONG_RUNNING_MS).toISOString();
    const longRunning = working
      .filter(
        (row) =>
          row.status === 'running' && !waiting.includes(row.id) && row.updated_at < quietSince,
      )
      .sort((left, right) => left.updated_at.localeCompare(right.updated_at));
    return {
      counts,
      ...(waiting.length ? { waitingForSpace: waiting } : {}),
      active: groupJobsSummaryRows([
        ...working.filter(({ batch_id }) => !batch_id),
        ...batched,
      ]).map(({ rows, group }) => {
        const statusCounts: Record<JobStatus, number> = {
          queued: 0,
          running: 0,
          needs_review: 0,
          completed: 0,
          failed: 0,
          cancelled: 0,
        };
        for (const row of rows) statusCounts[row.status] += 1;
        return { ...group, counts: statusCounts };
      }),
      recentFailures: groupJobsSummaryRows(failures).map(({ rows, group }) => ({
        ...group,
        failed: rows.length,
        error: rows[0]!.error && createPromptPreview(rows[0]!.error),
      })),
      reviewGroups,
      longRunning: {
        count: longRunning.length,
        jobId: longRunning[0]?.id ?? null,
        since: longRunning[0]?.updated_at ?? null,
      },
    };
  })();
}

export function readJobsSummary(db?: Database) {
  return readJobsSummaryFromDb(getDb(db));
}

export function readOpenJobCounts(db?: Database) {
  return readOpenJobCountsFromDb(getDb(db));
}

export function listRecoverableJobs(db?: Database) {
  return getDb(db)
    .query(`
      SELECT
        jobs.*,
        assets.id AS recovery_asset_id,
        assets.file_path AS recovery_asset_path,
        catalog_images.id AS recovery_catalog_id
      FROM jobs
      LEFT JOIN assets
        ON assets.id = (
          SELECT candidate_asset.id
          FROM assets AS candidate_asset
          WHERE candidate_asset.job_id = jobs.id
            AND candidate_asset.deleted_at IS NULL
          ORDER BY candidate_asset.created_at ASC
          LIMIT 1
        )
      LEFT JOIN catalog_images
        ON catalog_images.id = (
          SELECT candidate_catalog.id
          FROM catalog_images AS candidate_catalog
          WHERE candidate_catalog.job_id = jobs.id
            AND candidate_catalog.file_path = assets.file_path
          ORDER BY candidate_catalog.created_at ASC
          LIMIT 1
        )
      WHERE jobs.status IN ('queued', 'running')
      ORDER BY jobs.created_at ASC
    `)
    .all()
    .map((rawRow) => {
      const row = rawRow as Record<string, unknown>;
      const job = mapJobRow(row);
      const recoveryAssetId = nullableString(row.recovery_asset_id);
      const recoveryAssetPath = nullableString(row.recovery_asset_path);
      const recoveryCatalogId = nullableString(row.recovery_catalog_id);
      if (!job.finalization && recoveryAssetId && recoveryAssetPath) {
        job.finalization = recoveryCatalogId
          ? {
              state: 'catalog_recorded',
              sourcePath: recoveryAssetPath,
              filePath: recoveryAssetPath,
              assetId: recoveryAssetId,
              catalogId: recoveryCatalogId,
            }
          : {
              state: 'asset_recorded',
              sourcePath: recoveryAssetPath,
              filePath: recoveryAssetPath,
              assetId: recoveryAssetId,
              catalogId: null,
            };
      }
      return job;
    });
}
