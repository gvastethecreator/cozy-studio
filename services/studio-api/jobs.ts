import type {
  Job,
  JobDetailResponse,
  JobListQuery,
  JobListPage,
  JobStatusSnapshot,
  DraftInputRegistration,
  ReferenceHandoffRequest,
  ReferenceHandoffResponse,
  CreateJobBatchRequest,
  JobBatchDetail,
  JobBatchSummary,
  RetryJobBatchRequest,
  RetryJobBatchResponse,
} from '../../packages/shared/src';
import { request, StudioApiError } from './http';

export function registerDraftInputs(input: DraftInputRegistration) {
  return request<void>('/api/references/drafts', {
    method: 'POST',
    body: JSON.stringify(input),
    signal: AbortSignal.timeout(10_000),
  });
}

export async function createReferenceHandoff(input: ReferenceHandoffRequest) {
  return request<ReferenceHandoffResponse>('/api/references/handoff', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function listStudioJobs(query: JobListQuery = {}, signal?: AbortSignal) {
  const params = new URLSearchParams();
  if (query.workspaceId) params.set('workspaceId', query.workspaceId);
  if (query.status) params.set('status', query.status);
  if (query.cursor) params.set('cursor', query.cursor);
  if (query.limit !== undefined) params.set('limit', String(query.limit));
  const suffix = params.size ? `?${params}` : '';
  return request<JobListPage>(`/api/jobs${suffix}`, { signal });
}

export async function getStudioJobDetail(jobId: string) {
  return request<JobDetailResponse>(`/api/jobs/${encodeURIComponent(jobId)}`);
}

export async function getStudioJobStatus(jobId: string, signal?: AbortSignal) {
  return request<JobStatusSnapshot>(`/api/jobs/${encodeURIComponent(jobId)}/status`, { signal });
}

export async function retryStudioJobById(
  jobId: string,
  confirmCreditSpend = false,
  attempt?: number,
) {
  const body: { attempt?: number; confirmCreditSpend?: boolean } = {};
  if (attempt !== undefined) body.attempt = attempt;
  if (confirmCreditSpend) body.confirmCreditSpend = true;
  return request<Job>(`/api/jobs/${encodeURIComponent(jobId)}/retry`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export class BatchSubmissionUncertainError extends Error {
  constructor(readonly batchId: string) {
    super(
      `Batch ${batchId} may have been accepted, but its acknowledgement was lost. Open Queue to reconcile it before generating again.`,
    );
    this.name = 'BatchSubmissionUncertainError';
  }
}
export function planStudioJobBatch(body: CreateJobBatchRequest) {
  return request<{ items: { providerId: string; kind: string; prompt: string; model: string }[] }>(
    '/api/jobs/batches/plan',
    {
      method: 'POST',
      body: JSON.stringify(body),
    },
  );
}

export async function createStudioJobBatch(body: CreateJobBatchRequest, signal?: AbortSignal) {
  const submit = () =>
    request<JobBatchDetail>('/api/jobs/batches', {
      method: 'POST',
      body: JSON.stringify(body),
      signal,
    });
  const cancelled = () => new DOMException('Batch submission cancelled', 'AbortError');
  if (signal?.aborted) throw cancelled();
  try {
    return await submit();
  } catch (error) {
    if (error instanceof StudioApiError && error.status >= 400 && error.status < 500) throw error;
    // Repeat only the same request identity, and never after cancellation.
    if (!signal?.aborted) {
      try {
        return await submit();
      } catch {
        // Either attempt may have reached the server.
      }
    }
    try {
      return await getStudioJobBatch(body.requestId);
    } catch (lookupError) {
      if (signal?.aborted && lookupError instanceof StudioApiError && lookupError.status === 404)
        throw cancelled();
      throw new BatchSubmissionUncertainError(body.requestId);
    }
  }
}
export async function getStudioJobBatch(batchId: string) {
  return request<JobBatchDetail>(`/api/jobs/batches/${encodeURIComponent(batchId)}`);
}
export async function getStudioJobBatchSummary(batchId: string, signal?: AbortSignal) {
  return request<JobBatchSummary>(`/api/jobs/batches/${encodeURIComponent(batchId)}/summary`, {
    signal,
  });
}
export async function retryStudioJobBatch(batchId: string, body: RetryJobBatchRequest) {
  return request<RetryJobBatchResponse>(`/api/jobs/batches/${encodeURIComponent(batchId)}/retry`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

/** Moves a Review job that Studio cannot resume to `failed`, so the normal Retry applies. */
export async function markStudioJobFailed(jobId: string) {
  return request<Job>(`/api/jobs/${encodeURIComponent(jobId)}/mark-failed`, { method: 'POST' });
}

export async function cancelStudioJob(jobId: string) {
  return request<Job>(`/api/jobs/${encodeURIComponent(jobId)}/cancel`, { method: 'POST' });
}
