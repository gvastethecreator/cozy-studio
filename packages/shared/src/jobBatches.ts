import type { ChatgptBatchCredits } from './chatgptUsage';
import type { CreateJobRequest, Job, JobStatus, JobSummary, JobMetricSummary } from './types';

export interface CreateJobBatchRequest {
  requestId: string;
  items: CreateJobRequest[];
}
export type JobBatchStatus =
  | 'queued'
  | 'running'
  | 'needs_review'
  | 'completed'
  | 'partial'
  | 'failed'
  | 'cancelled';
export interface JobBatchSummary {
  id: string;
  workspaceId: string;
  requestedCount: number;
  createdAt: string;
  status: JobBatchStatus;
  counts: Record<JobStatus, number>;
  retryable: Array<{ jobId: string; attempt: number }>;
  /** Measured ChatGPT credits of the batch's jobs, every attempt included; absent when none spent credits. */
  credits?: ChatgptBatchCredits;
}
export interface JobBatchDetail extends JobBatchSummary {
  jobs: Job[];
}
export interface RetryJobBatchRequest {
  requestId: string;
  items: Array<{ jobId: string; attempt: number }>;
  /** The user agreed that retried ChatGPT jobs may spend credits (credits policy `ask`). */
  confirmCreditSpend?: boolean;
}
/** The batch after a retry, and the jobs this request queued (none on a replay). */
export interface RetryJobBatchResponse extends JobBatchDetail {
  queuedJobIds: string[];
}
export interface JobAttemptRecord {
  attempt: number;
  queuedAt: string | null;
  archivedAt: string;
  eventEndId: number;
  job: Job;
  metrics?: JobMetricSummary;
}
export function missingEditInput(error?: string | null) {
  return Boolean(error?.includes('image_edit task requires an input or external_output asset'));
}
export function missingEditMessage(provider: string) {
  return (
    provider +
    ' image_edit task requires an input or external_output asset. Add the base image in Create and plan again.'
  );
}
export function canRetryFailedBatchItem(
  job: Pick<Job, 'status' | 'providerId' | 'execution'> & { error?: string | null },
) {
  return (
    job.status === 'failed' &&
    !missingEditInput(job.error) &&
    (job.providerId !== 'codex' || Boolean(job.execution?.providerOptions?.codex)) &&
    (job.providerId !== 'chatgpt' || Boolean(job.execution?.providerOptions?.chatgpt))
  );
}
export function summarizeJobBatch(
  batch: Pick<JobBatchSummary, 'id' | 'workspaceId' | 'requestedCount' | 'createdAt'>,
  jobs: Array<Job | JobSummary>,
): JobBatchSummary {
  const counts: Record<JobStatus, number> = {
    queued: 0,
    running: 0,
    needs_review: 0,
    completed: 0,
    failed: 0,
    cancelled: 0,
  };
  for (const job of jobs) counts[job.status] += 1;
  const status: JobBatchStatus = counts.needs_review
    ? 'needs_review'
    : counts.running
      ? 'running'
      : counts.queued
        ? 'queued'
        : counts.completed === batch.requestedCount
          ? 'completed'
          : counts.completed
            ? 'partial'
            : counts.failed
              ? 'failed'
              : 'cancelled';
  return {
    ...batch,
    counts,
    status,
    retryable: jobs
      .filter(canRetryFailedBatchItem)
      .map((job) => ({ jobId: job.id, attempt: job.attempt ?? 1 })),
  };
}
