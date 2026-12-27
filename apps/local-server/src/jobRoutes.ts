import { missingEditInput, missingEditMessage } from '../../../packages/shared/src/jobBatches';
import { serverText } from '../../../packages/shared/src/serverMessages';
import { Hono } from 'hono';
import { Exit, Schema } from 'effect';
import type {
  CreateJobRequest,
  Job,
  JobDetailResponse,
  JobListPage,
  JobListQuery,
  JobListStatusFilter,
  JobsSummary,
  JobStatusSnapshot,
} from '../../../packages/shared/src/types';
import {
  CreateJobRequestBoundarySchema,
  type CreateJobRequestBoundary,
} from '../../../packages/shared/src/studioApiSchemas';
import { getProviderAdapter } from './providers/registry';
import { JOB_LIST_STATUS_FILTERS, isRecord } from '../../../packages/shared/src/types';
import { canResumeStudioJob } from '../../../packages/shared/src/jobRecovery';
import { createJobBatchRoutes } from './jobBatchRoutes';
import type { JobBatchStore } from './db/jobBatches';
import {
  createPersistentJobIntake,
  RUN_UNAVAILABLE,
  type PersistentJobIntakeDependencies,
} from './persistentJobIntake';

interface JobRoutesDependencies extends PersistentJobIntakeDependencies {
  listJobs: (query: JobListQuery) => JobListPage;
  getJob: (jobId: string) => Job | null;
  getJobStatus?: (jobId: string) => JobStatusSnapshot | null;
  getJobDetail: (jobId: string) => Promise<JobDetailResponse | null>;
  requeueJob?: (jobId: string, expected?: { attempt: number; status: Job['status'] }) => Job | null;
  markReviewJobFailed?: (jobId: string) => Job | null;
  batchStore?: JobBatchStore;
  readJobsSummary?: () => JobsSummary;
  cancelQueuedOrRunningJob: (jobId: string) => Job | null;
}

const ACTIVE_RETRY_STATUSES = new Set<Job['status']>(['queued', 'running']);
const REQUEUEABLE_STATUSES = new Set<Job['status']>(['failed', 'cancelled']);

function decodeCreateJobRequestBoundary(body: unknown) {
  return Schema.decodeUnknownExit(CreateJobRequestBoundarySchema)(body);
}

function resolveJobProviderId(job: Pick<Job, 'providerId' | 'sourceSpec'>) {
  return job.providerId ?? job.sourceSpec?.providerId ?? 'codex';
}

export function createJobRoutes(
  deps: JobRoutesDependencies,
  persistentJobIntake = createPersistentJobIntake(deps),
) {
  const {
    listJobs,
    getJob,
    getJobStatus = (id) => {
      const job = getJob(id);
      return (
        job && {
          id: job.id,
          status: job.status,
          error: job.error,
          errorText: job.errorText,
          updatedAt: job.updatedAt,
        }
      );
    },
    getJobDetail,
    requeueJob,
    markReviewJobFailed,
    batchStore,
    readJobsSummary,
    cancelQueuedOrRunningJob,
    resolveProviderExecutionBlocker,
    readGrokAvailableModels,
    publishEvent,
    enqueueJob,
    onJobsAccepted,
  } = deps;
  const routes = new Hono();

  if (batchStore)
    routes.route(
      '/batches',
      createJobBatchRoutes({
        store: batchStore,
        intake: persistentJobIntake,
        resolveProviderExecutionBlocker,
      }),
    );

  if (readJobsSummary) routes.get('/summary', (c) => c.json(readJobsSummary()));

  routes.get('/', (c) => {
    const status = c.req.query('status');
    const limit = c.req.query('limit');
    const cursor = c.req.query('cursor');
    const workspaceId = c.req.query('workspaceId');
    if (
      (status && !(JOB_LIST_STATUS_FILTERS as readonly string[]).includes(status)) ||
      (limit && (!/^\d+$/.test(limit) || Number(limit) < 1 || Number(limit) > 100)) ||
      (cursor && cursor.length > 1024) ||
      (workspaceId && workspaceId.length > 512)
    ) {
      return c.json(
        { error: 'Invalid job history filter.', errorText: serverText('job.filter') },
        400,
      );
    }
    try {
      return c.json(
        listJobs({
          workspaceId,
          status: status as JobListStatusFilter | undefined,
          cursor,
          limit: limit ? Number(limit) : undefined,
        }),
      );
    } catch (error) {
      if (error instanceof Error && error.message === 'Invalid job history cursor.')
        return c.json({ error: error.message, errorText: serverText('job.cursor') }, 400);
      throw error;
    }
  });

  routes.get('/:id/status', (c) => {
    const snapshot = getJobStatus(c.req.param('id'));
    if (!snapshot)
      return c.json({ error: 'Job not found', errorText: serverText('job.missing') }, 404);
    return c.json(snapshot);
  });

  routes.get('/:id', async (c) => {
    const detail = await getJobDetail(c.req.param('id'));
    if (!detail)
      return c.json({ error: 'Job not found', errorText: serverText('job.missing') }, 404);
    return c.json(detail);
  });

  routes.post('/:id/cancel', (c) => {
    const jobId = c.req.param('id');
    const job = getJob(jobId);
    if (!job) return c.json({ error: 'Job not found', errorText: serverText('job.missing') }, 404);

    if (job.status === 'needs_review') {
      return c.json(
        {
          error: 'Review the job and reconcile its provider result before taking another action.',
          errorText: serverText('job.review'),
          code: 'job_requires_review',
          status: job.status,
        },
        409,
      );
    }

    if (job.status === 'completed' || job.status === 'failed' || job.status === 'cancelled') {
      return c.json(job);
    }

    const updatedJob = cancelQueuedOrRunningJob(jobId);
    if (!updatedJob) {
      return c.json(
        { error: 'Job cannot be cancelled right now', errorText: serverText('job.cancel') },
        409,
      );
    }

    return c.json(updatedJob);
  });

  // The user's way out of Review when Studio cannot resume the job. The client confirms first
  // that the provider may already have made the image, so a retry can use usage twice.
  routes.post('/:id/mark-failed', (c) => {
    const job = getJob(c.req.param('id'));
    if (!job) return c.json({ error: 'Job not found', errorText: serverText('job.missing') }, 404);
    if (job.status !== 'needs_review' || canResumeStudioJob(job)) {
      return c.json(
        {
          error: canResumeStudioJob(job)
            ? 'Resume this job instead. Studio can still read its saved or remote result.'
            : 'Only a job in Review can be marked as failed.',
          errorText: serverText(canResumeStudioJob(job) ? 'job.resume' : 'job.onlyReview'),
          code: 'invalid_mark_failed_status',
          status: job.status,
        },
        409,
      );
    }
    const updatedJob = markReviewJobFailed?.(job.id);
    if (!updatedJob)
      return c.json(
        {
          error: 'This job changed. Refresh it and try again.',
          errorText: serverText('job.changed'),
        },
        409,
      );
    publishEvent('job.failed', updatedJob);
    return c.json(updatedJob);
  });

  routes.post('/:id/retry', async (c) => {
    const jobId = c.req.param('id');
    const job = getJob(jobId);
    if (!job) return c.json({ error: 'Job not found', errorText: serverText('job.missing') }, 404);
    const body: unknown = await c.req.json().catch(() => null);
    const expectedAttempt =
      body && typeof body === 'object' && 'attempt' in body ? Number(body.attempt) : null;
    if (job.batchId && job.status === 'cancelled')
      return c.json(
        {
          error: 'Cancelled batch items require a new generation request.',
          errorText: serverText('job.cancelledBatch'),
        },
        409,
      );
    if (
      job.batchId &&
      batchStore?.getJobBatchSummary(job.batchId) &&
      !Number.isInteger(expectedAttempt)
    )
      return c.json(
        {
          error: 'Review the current batch attempt before retrying.',
          errorText: serverText('job.reviewBatch'),
        },
        409,
      );
    if (expectedAttempt !== null && job.attempt !== expectedAttempt)
      return c.json(
        {
          error: 'This attempt changed. Refresh the job before retrying.',
          errorText: serverText('job.attempt'),
        },
        409,
      );

    if (ACTIVE_RETRY_STATUSES.has(job.status)) {
      return c.json(job);
    }

    const resumeRemoteExecution = canResumeStudioJob(job);
    if (!REQUEUEABLE_STATUSES.has(job.status) && !resumeRemoteExecution) {
      return c.json(
        {
          error: 'Job cannot be retried from its current status',
          errorText: serverText('job.status'),
          code: 'invalid_retry_status',
          status: job.status,
        },
        409,
      );
    }

    const providerId = resolveJobProviderId(job);
    if (missingEditInput(job.error))
      return c.json({ code: 'missing_edit_input', error: missingEditMessage(providerId) }, 400);
    const retryHooks = getProviderAdapter(providerId)?.retry;
    const storedOptions = job.execution?.providerOptions as Record<string, unknown> | undefined;
    if (
      job.finalization?.outputIndex === undefined &&
      retryHooks?.requiresStoredProviderOptions &&
      !storedOptions?.[providerId]
    ) {
      return c.json(
        {
          error:
            'This job has no captured execution policy. Review its result and create a new job.',
          errorText: serverText('job.policy'),
          code: `${providerId}_execution_missing`,
        },
        409,
      );
    }
    const blockerProviderId = retryHooks?.gateProviderId?.(job) ?? providerId;
    const providerBlocker = resumeRemoteExecution
      ? null
      : await resolveProviderExecutionBlocker(blockerProviderId);
    if (providerBlocker) {
      return c.json(providerBlocker as Record<string, unknown>, 400);
    }
    if (!resumeRemoteExecution) {
      const spendBlock = await persistentJobIntake.checkSpend(
        blockerProviderId,
        isRecord(body) && body.confirmCreditSpend === true,
      );
      if (spendBlock) return c.json(spendBlock.body, spendBlock.status);
    }

    if (job.finalization?.outputIndex === undefined) {
      const retryIssue = retryHooks?.checkRetry?.({
        job,
        readLiveModels: (id) => (id === 'grok' ? readGrokAvailableModels?.() : undefined),
      });
      if (retryIssue) return c.json(retryIssue.body, retryIssue.status);
    }

    const canRetry = await persistentJobIntake.prepareRetry([job]);
    if (!canRetry()) return c.json(RUN_UNAVAILABLE, 409);
    const conflict = !resumeRemoteExecution && persistentJobIntake.retryConflict([job]);
    if (conflict) return c.json(conflict, 409);
    const updatedJob = requeueJob?.(jobId, {
      attempt: expectedAttempt ?? job.attempt ?? 1,
      status: job.status,
    });
    if (!updatedJob) {
      return c.json({ error: 'Job retry is unavailable', errorText: serverText('job.retry') }, 409);
    }

    if (updatedJob.sourceSpec?.metadata.extensionRun) await onJobsAccepted?.([updatedJob]);
    publishEvent('job.progress', updatedJob);
    enqueueJob(updatedJob);
    return c.json(updatedJob);
  });

  routes.post('/', async (c) => {
    const rawBody = await c.req
      .json<Record<string, unknown>>()
      .catch(() => ({ __invalidJson: true }) as { __invalidJson: true });
    if ('__invalidJson' in rawBody) {
      return c.json(
        {
          error: 'Invalid request body',
          errorText: serverText('job.body'),
          code: 'invalid_json',
          reason: 'Request body must be valid JSON.',
        },
        400,
      );
    }

    const decodedBody = decodeCreateJobRequestBoundary(rawBody);
    if (Exit.isFailure(decodedBody)) {
      return c.json(
        {
          error: 'Invalid request body',
          errorText: serverText('job.body'),
          code: 'invalid_request_body',
          reason: 'Request payload does not match CreateJobRequest boundary schema.',
        },
        400,
      );
    }

    const boundaryBody: CreateJobRequestBoundary = decodedBody.value;
    const body: CreateJobRequest = {
      workspaceId: boundaryBody.workspaceId,
      kind: boundaryBody.kind,
      providerId: boundaryBody.providerId,
      sourceSpec: boundaryBody.sourceSpec as CreateJobRequest['sourceSpec'],
      prompt: boundaryBody.prompt ?? '',
      execution: boundaryBody.execution as CreateJobRequest['execution'],
      references: boundaryBody.references as CreateJobRequest['references'],
      confirmCreditSpend: boundaryBody.confirmCreditSpend,
    };

    const result = await persistentJobIntake.createJob(body);
    if (!result.ok) return c.json(result.error.body, result.error.status);
    return c.json(result.job, result.status);
  });

  return routes;
}
