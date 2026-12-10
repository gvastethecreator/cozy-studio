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
import { collectGrokImagineJobIssues } from '../../../packages/shared/src/grokImagineContract';
import { JOB_LIST_STATUS_FILTERS, isRecord } from '../../../packages/shared/src/types';
import { canResumeStudioJob } from '../../../packages/shared/src/jobRecovery';
import { createJobBatchRoutes } from './jobBatchRoutes';
import type { JobBatchStore } from './db/jobBatches';
import {
  createPersistentJobIntake,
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

export function createJobRoutes({
  listJobs,
  getJob,
  getJobStatus = (id) => {
    const job = getJob(id);
    return job && { id: job.id, status: job.status, error: job.error, updatedAt: job.updatedAt };
  },
  getJobDetail,
  requeueJob,
  markReviewJobFailed,
  batchStore,
  readJobsSummary,
  cancelQueuedOrRunningJob,
  ensureDefaultWorkspaceId,
  createJobId,
  createJob,
  updateJobFinalPrompt,
  processReferences,
  hydrateSourceSpecAssetPaths,
  readLibraryDir,
  readLibraryContext,
  validateManagedAssets,
  resolveProviderExecutionBlocker,
  readGrokAvailableModels,
  readChatgptUsageStatus,
  readCodexTransportAvailability,
  resolveBootstrapExecution,
  readEditableSettings,
  readWorkspaceTagNames,
  isReferenceProcessingError,
  publishEvent,
  logJobCreated,
  enqueueJob,
  validateDispatch,
  onJobsAccepted,
}: JobRoutesDependencies) {
  const routes = new Hono();
  const persistentJobIntake = createPersistentJobIntake({
    ensureDefaultWorkspaceId,
    createJobId,
    createJob,
    updateJobFinalPrompt,
    processReferences,
    hydrateSourceSpecAssetPaths,
    readLibraryDir,
    readLibraryContext,
    validateManagedAssets,
    resolveProviderExecutionBlocker,
    readGrokAvailableModels,
    readChatgptUsageStatus,
    readCodexTransportAvailability,
    resolveBootstrapExecution,
    readEditableSettings,
    readWorkspaceTagNames,
    isReferenceProcessingError,
    publishEvent,
    logJobCreated,
    enqueueJob,
    validateDispatch,
    onJobsAccepted,
  });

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
      return c.json({ error: 'Invalid job history filter.' }, 400);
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
        return c.json({ error: error.message }, 400);
      throw error;
    }
  });

  routes.get('/:id/status', (c) => {
    const snapshot = getJobStatus(c.req.param('id'));
    if (!snapshot) return c.json({ error: 'Job not found' }, 404);
    return c.json(snapshot);
  });

  routes.get('/:id', async (c) => {
    const detail = await getJobDetail(c.req.param('id'));
    if (!detail) return c.json({ error: 'Job not found' }, 404);
    return c.json(detail);
  });

  routes.post('/:id/cancel', (c) => {
    const jobId = c.req.param('id');
    const job = getJob(jobId);
    if (!job) return c.json({ error: 'Job not found' }, 404);

    if (job.status === 'needs_review') {
      return c.json(
        {
          error: 'Review the job and reconcile its provider result before taking another action.',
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
      return c.json({ error: 'Job cannot be cancelled right now' }, 409);
    }

    return c.json(updatedJob);
  });

  // The user's way out of Review when Studio cannot resume the job. The client confirms first
  // that the provider may already have made the image, so a retry can use usage twice.
  routes.post('/:id/mark-failed', (c) => {
    const job = getJob(c.req.param('id'));
    if (!job) return c.json({ error: 'Job not found' }, 404);
    if (job.status !== 'needs_review' || canResumeStudioJob(job)) {
      return c.json(
        {
          error: canResumeStudioJob(job)
            ? 'Resume this job instead. Studio can still read its saved or remote result.'
            : 'Only a job in Review can be marked as failed.',
          code: 'invalid_mark_failed_status',
          status: job.status,
        },
        409,
      );
    }
    const updatedJob = markReviewJobFailed?.(job.id);
    if (!updatedJob) return c.json({ error: 'This job changed. Refresh it and try again.' }, 409);
    publishEvent('job.failed', updatedJob);
    return c.json(updatedJob);
  });

  routes.post('/:id/retry', async (c) => {
    const jobId = c.req.param('id');
    const job = getJob(jobId);
    if (!job) return c.json({ error: 'Job not found' }, 404);
    const body: unknown = await c.req.json().catch(() => null);
    const expectedAttempt =
      body && typeof body === 'object' && 'attempt' in body ? Number(body.attempt) : null;
    if (job.batchId && job.status === 'cancelled')
      return c.json({ error: 'Cancelled batch items require a new generation request.' }, 409);
    if (
      job.batchId &&
      batchStore?.getJobBatchSummary(job.batchId) &&
      !Number.isInteger(expectedAttempt)
    )
      return c.json({ error: 'Review the current batch attempt before retrying.' }, 409);
    if (expectedAttempt !== null && job.attempt !== expectedAttempt)
      return c.json({ error: 'This attempt changed. Refresh the job before retrying.' }, 409);

    if (ACTIVE_RETRY_STATUSES.has(job.status)) {
      return c.json(job);
    }

    const resumeRemoteExecution = canResumeStudioJob(job);
    if (!REQUEUEABLE_STATUSES.has(job.status) && !resumeRemoteExecution) {
      return c.json(
        {
          error: 'Job cannot be retried from its current status',
          code: 'invalid_retry_status',
          status: job.status,
        },
        409,
      );
    }

    const providerId = resolveJobProviderId(job);
    if (
      job.finalization?.outputIndex === undefined &&
      ((providerId === 'codex' && !job.execution?.providerOptions?.codex) ||
        (providerId === 'chatgpt' && !job.execution?.providerOptions?.chatgpt))
    ) {
      return c.json(
        {
          error:
            'This job has no captured execution policy. Review its result and create a new job.',
          code: `${providerId}_execution_missing`,
        },
        409,
      );
    }
    const blockerProviderId =
      providerId === 'codex' &&
      job.execution?.providerOptions?.codex?.transport === 'subscription_http'
        ? 'chatgpt'
        : providerId;
    const providerBlocker = resumeRemoteExecution
      ? null
      : await resolveProviderExecutionBlocker(blockerProviderId);
    if (providerBlocker) {
      return c.json(providerBlocker as Record<string, unknown>, 400);
    }
    if (blockerProviderId === 'chatgpt' && !resumeRemoteExecution) {
      const creditBlock = await persistentJobIntake.checkCreditSpend(
        isRecord(body) && body.confirmCreditSpend === true,
      );
      if (creditBlock) return c.json(creditBlock.body, creditBlock.status);
    }

    if (providerId === 'grok' && job.finalization?.outputIndex === undefined) {
      const grokIssues = collectGrokImagineJobIssues({
        sourceSpec: job.sourceSpec,
        execution: job.execution,
        availableModels: readGrokAvailableModels?.() ?? [],
      });
      if (grokIssues.length > 0) {
        return c.json(
          {
            error: grokIssues[0]!.message,
            code: grokIssues[0]!.code,
            field: grokIssues[0]!.field,
            reason: grokIssues[0]!.message,
            issues: grokIssues,
          },
          400,
        );
      }
    }

    const updatedJob = requeueJob?.(jobId, {
      attempt: expectedAttempt ?? job.attempt ?? 1,
      status: job.status,
    });
    if (!updatedJob) {
      return c.json({ error: 'Job retry is unavailable' }, 409);
    }

    publishEvent('job.progress', updatedJob);
    enqueueJob(updatedJob);
    return c.json(updatedJob);
  });

  routes.post('/', async (c) => {
    const rawBody = await c.req
      .json()
      .catch(() => ({ __invalidJson: true }) as { __invalidJson: true });
    if ('__invalidJson' in rawBody) {
      return c.json(
        {
          error: 'Invalid request body',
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
