import { missingEditInput, missingEditMessage } from '../../../packages/shared/src/jobBatches';
import {
  errorServerText,
  serverText,
  withServerText,
} from '../../../packages/shared/src/serverMessages';
import { createHash } from 'node:crypto';
import { Hono } from 'hono';
import { Exit, Schema } from 'effect';
import { CreateJobRequestBoundarySchema } from '../../../packages/shared/src/studioApiSchemas';
import type {
  CreateJobRequest,
  RetryJobBatchRequest,
  RetryJobBatchResponse,
} from '../../../packages/shared/src';
import {
  fileBatchInOneCollection,
  RUN_UNAVAILABLE,
  type createPersistentJobIntake,
  type PersistentJobIntakeDependencies,
  type PreparedPersistentJob,
} from './persistentJobIntake';
import { BatchRequestConflictError, type JobBatchStore } from './db/jobBatches';
import { jobImageMetadata } from './providers/jobImageMetadata';
import { isRecord, type Job } from '../../../packages/shared/src/types';
import { randomWildcardSeed, seedFromString } from '../../../packages/shared/src/wildcards/rng';
import { readJobWildcards } from './wildcards/applyWildcards';

function requestHash(value: unknown): string {
  const canonical = (item: unknown): unknown => {
    if (Array.isArray(item)) return item.map(canonical);
    if (item && typeof item === 'object')
      return Object.fromEntries(
        Object.entries(item)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([key, child]) => [key, canonical(child)]),
      );
    return item;
  };
  return createHash('sha256')
    .update(JSON.stringify(canonical(value)))
    .digest('hex');
}
function validRequestId(value: unknown): value is string {
  return typeof value === 'string' && /^[a-z0-9-]{8,128}$/i.test(value);
}
function validSeed(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < 2 ** 32;
}
/** The caller's wildcard seed, if it sent a valid one. */
function requestedSeed(requests: readonly CreateJobRequest[]) {
  const seed = requests.find((request) => request.wildcards?.seed !== undefined)?.wildcards?.seed;
  return seed === undefined ? null : validSeed(seed) ? seed : Number.NaN;
}
const INVALID_SEED = {
  error: 'wildcards.seed must be an integer from 0 to 4294967295.',
  errorText: serverText('job.seed'),
};

export function createJobBatchRoutes({
  store,
  intake,
  resolveProviderExecutionBlocker,
}: {
  store: JobBatchStore;
  intake: ReturnType<typeof createPersistentJobIntake>;
  resolveProviderExecutionBlocker: PersistentJobIntakeDependencies['resolveProviderExecutionBlocker'];
}) {
  const routes = new Hono();
  routes.onError((error, c) => {
    if (error instanceof BatchRequestConflictError)
      return c.json({ error: error.message, errorText: errorServerText(error) }, 409);
    throw error;
  });
  routes.get('/:id', (c) => {
    const batch = store.getJobBatch(c.req.param('id'));
    return batch
      ? c.json(batch)
      : c.json({ error: 'Batch not found', errorText: serverText('job.batchMissing') }, 404);
  });
  routes.get('/:id/summary', (c) => {
    const batch = store.getJobBatchSummary(c.req.param('id'));
    return batch
      ? c.json(batch)
      : c.json({ error: 'Batch not found', errorText: serverText('job.batchMissing') }, 404);
  });
  routes.post('/', async (c) => {
    const body: unknown = await c.req.json().catch(() => null);
    if (
      !isRecord(body) ||
      !validRequestId(body.requestId) ||
      !body.requestId.startsWith('batch-') ||
      !Array.isArray(body.items) ||
      !body.items.length ||
      body.items.length > 16
    )
      return c.json(
        {
          error: 'A batch needs a request identity and between 1 and 16 items.',
          errorText: serverText('job.batchSize'),
        },
        400,
      );
    const hash = requestHash(body.items);
    const accepted = store.findAcceptedJobBatch(body.requestId, hash);
    if (accepted) return c.json(accepted);
    const requests: CreateJobRequest[] = [];
    for (const item of body.items) {
      const decoded = Schema.decodeUnknownExit(CreateJobRequestBoundarySchema)(item);
      if (Exit.isFailure(decoded))
        return c.json(
          {
            error: 'Invalid batch item. No jobs were accepted.',
            errorText: serverText('job.batchRejected'),
          },
          400,
        );
      requests.push(decoded.value as CreateJobRequest);
    }
    // Wildcards resolve before filing, which reads the prompt for automatic tags. Without a caller
    // seed, the request id gives one, so a resent batch gets the same picks.
    const seed = requestedSeed(requests) ?? seedFromString(body.requestId);
    if (Number.isNaN(seed)) return c.json(INVALID_SEED, 400);
    await intake.refreshWildcards();
    const proposals = new Map<string, unknown>();
    const resolved: CreateJobRequest[] = [];
    for (const [index, request] of requests.entries()) {
      const result = await intake.resolveWildcards(request, seed, index, {
        size: requests.length,
        proposals,
      });
      if (!result.ok) return c.json(result.error.body, result.error.status);
      resolved.push(result.request);
    }
    const prepared: PreparedPersistentJob[] = [];
    const filed = fileBatchInOneCollection(
      resolved,
      new Date(),
      (request) => intake.automaticTagsFor(request),
      intake.language(),
    );
    for (const item of filed) {
      const result = await intake.prepareJob(item, {
        wildcardsResolved: true,
        batchSize: filed.length,
        requestId: body.requestId,
      });
      if (!result.ok) return c.json(result.error.body, result.error.status);
      prepared.push(result.prepared);
    }
    if (prepared.some((item) => item.runIsCurrent?.() === false))
      return c.json(RUN_UNAVAILABLE, 409);
    // No await between this check and the SQLite transaction. A different client
    // may have submitted the same step while we were preparing the references.
    for (const item of prepared) {
      const conflict = item.stepConflict?.();
      if (conflict) {
        const existing = store.findAcceptedJobBatch(body.requestId, hash);
        return existing ? c.json(existing) : c.json(conflict, 409);
      }
    }
    const result = store.createJobBatch(body.requestId, hash, prepared);
    // SQLite commits every member before the first worker can start.
    if (result.created) await intake.dispatchJobs(result.batch.jobs);
    return c.json(result.batch, result.created ? 201 : 200);
  });
  // A dry run of batch intake for agents: it creates no job or batch and calls no provider.
  routes.post('/plan', async (c) => {
    const body: unknown = await c.req.json().catch(() => null);
    if (
      !isRecord(body) ||
      !Array.isArray(body.items) ||
      !body.items.length ||
      body.items.length > 16
    )
      return c.json(
        { error: 'A plan needs between 1 and 16 items.', errorText: serverText('job.planSize') },
        400,
      );
    const plans = [];
    const requests: CreateJobRequest[] = [];
    for (const item of body.items) {
      const decoded = Schema.decodeUnknownExit(CreateJobRequestBoundarySchema)(item);
      if (Exit.isFailure(decoded))
        return c.json(
          { error: 'Invalid batch item.', errorText: serverText('job.batchItem') },
          400,
        );
      // Intake saves inline references into the Library, which a plan must never do.
      if (decoded.value.references)
        return c.json(
          { error: 'A plan cannot carry inline references.', errorText: serverText('job.inline') },
          400,
        );
      requests.push(decoded.value as CreateJobRequest);
    }
    const seed =
      requestedSeed(requests) ??
      (validRequestId(body.requestId) ? seedFromString(body.requestId) : randomWildcardSeed());
    if (Number.isNaN(seed)) return c.json(INVALID_SEED, 400);
    await intake.refreshWildcards();
    const proposals = new Map<string, unknown>();
    for (const [index, request] of requests.entries()) {
      const wildcarded = await intake.resolveWildcards(request, seed, index, {
        size: requests.length,
        proposals,
        preview: true,
      });
      if (!wildcarded.ok) return c.json(wildcarded.error.body, wildcarded.error.status);
      const result = await intake.prepareJob(wildcarded.request, {
        wildcardsResolved: true,
        batchSize: requests.length,
        preview: true,
      });
      if (!result.ok) return c.json(result.error.body, result.error.status);
      const { input, finalPrompt } = result.prepared;
      const job: Job = {
        ...input,
        workspaceId: input.workspaceId ?? 'default',
        status: 'queued',
        originalPrompt: input.prompt,
        expandedPrompt: null,
        finalPromptUsed: finalPrompt,
        error: null,
        createdAt: '',
        updatedAt: '',
        completedAt: null,
      };
      const wildcards = readJobWildcards(input.sourceSpec);
      plans.push({
        providerId: input.providerId,
        kind: input.kind,
        recipeId: input.sourceSpec?.recipeId ?? null,
        ...jobImageMetadata(job),
        ...(wildcards && {
          wildcards: {
            seed: wildcards.seed,
            index: wildcards.index,
            mode: wildcards.mode,
            template: wildcards.template,
            resolvedPrompt: input.prompt,
            picks: wildcards.picks,
            ...(wildcards.fields && { fields: wildcards.fields }),
            ...(wildcards.negativePicks && { negativePicks: wildcards.negativePicks }),
          },
        }),
      });
    }
    return c.json({ items: plans });
  });
  routes.post('/:id/retry', async (c) => {
    const raw: unknown = await c.req.json().catch(() => null);
    if (
      !isRecord(raw) ||
      !validRequestId(raw.requestId) ||
      !Array.isArray(raw.items) ||
      !raw.items.length ||
      raw.items.length > 16 ||
      raw.items.some(
        (item) =>
          !isRecord(item) ||
          typeof item.jobId !== 'string' ||
          !Number.isInteger(item.attempt) ||
          Number(item.attempt) < 1,
      )
    )
      return c.json(
        {
          error: 'Retry requires a request identity and the failed attempt identities.',
          errorText: serverText('job.retryIds'),
        },
        400,
      );
    const request = raw as unknown as RetryJobBatchRequest;
    if (new Set(request.items.map((item) => item.jobId)).size !== request.items.length)
      return c.json(
        { error: 'Retry items must be unique.', errorText: serverText('job.unique') },
        400,
      );
    const id = c.req.param('id');
    const batch = store.getJobBatch(id);
    if (!batch)
      return c.json({ error: 'Batch not found', errorText: serverText('job.batchMissing') }, 404);
    const batchJobIds = new Set(batch.jobs.map((job) => job.id));
    if (request.items.some((item) => !batchJobIds.has(item.jobId)))
      throw withServerText(
        new BatchRequestConflictError('A retry item does not belong to this batch.'),
        serverText('job.wrongBatch'),
      );
    const precheckedFailed = batch.jobs.filter(
      (job) =>
        request.items.some((item) => item.jobId === job.id && item.attempt === job.attempt) &&
        job.status === 'failed',
    );
    const incomplete = precheckedFailed.find((job) => missingEditInput(job.error));
    if (incomplete)
      return c.json(
        {
          code: 'missing_edit_input',
          error: missingEditMessage(incomplete.providerId ?? 'Provider'),
        },
        400,
      );
    for (const providerId of new Set(precheckedFailed.map((job) => job.providerId))) {
      const blocker = await resolveProviderExecutionBlocker(providerId ?? 'codex');
      if (blocker) return c.json(blocker, 400);
      const spendBlock = await intake.checkSpend(
        providerId ?? 'codex',
        request.confirmCreditSpend === true,
      );
      if (spendBlock) return c.json(spendBlock.body, spendBlock.status);
    }
    const canRetry = await intake.prepareRetry(precheckedFailed);
    if (!canRetry()) return c.json(RUN_UNAVAILABLE, 409);
    const conflict = intake.retryConflict(precheckedFailed);
    if (conflict) return c.json(conflict, 409);
    const checkedRequest: RetryJobBatchRequest = {
      ...request,
      items: precheckedFailed.map((job) => ({ jobId: job.id, attempt: job.attempt ?? 1 })),
    };
    const result = store.retryFailedJobBatch(id, checkedRequest, requestHash(request.items));
    if (!result)
      return c.json({ error: 'Batch not found', errorText: serverText('job.batchMissing') }, 404);
    await intake.dispatchJobs(result.queued);
    return c.json({
      ...result.batch,
      queuedJobIds: result.queued.map(({ id }) => id),
    } satisfies RetryJobBatchResponse);
  });
  return routes;
}
