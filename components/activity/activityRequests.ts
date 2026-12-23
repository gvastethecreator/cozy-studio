import type { ShellActivityJob as StudioJob } from '../../lib/shellActivityJob';
import { readableJobError } from '../../lib/studioJobRetry';

/** One press of Generate: a batch, or a job sent alone. */
export interface ActivityRequest {
  key: string;
  batchId: string | null;
  /** In the order in which they were asked for. */
  jobs: StudioJob[];
}

export const isActiveJob = (job: Pick<StudioJob, 'status'>) =>
  job.status === 'queued' || job.status === 'running';

const newest = (request: ActivityRequest) =>
  Math.max(...request.jobs.map((job) => Date.parse(job.createdAt) || 0));

/**
 * Groups the jobs by request, the working ones first and then the newest. Unfinished jobs that were
 * sent alone also group by task and workflow, so nine style previews read as one request.
 */
export function groupActivityRequests(jobs: readonly StudioJob[]): ActivityRequest[] {
  const requests = new Map<string, ActivityRequest>();
  for (const job of jobs) {
    const open = isActiveJob(job) || job.status === 'needs_review';
    const key = job.batchId ?? (open ? `task:${job.kind}:${job.recipeId ?? ''}` : job.id);
    const request = requests.get(key) ?? { key, batchId: job.batchId ?? null, jobs: [] };
    request.jobs.push(job);
    requests.set(key, request);
  }
  const working = (request: ActivityRequest) => Number(request.jobs.some(isActiveJob));
  for (const request of requests.values())
    request.jobs.sort(
      (left, right) =>
        Date.parse(left.createdAt) - Date.parse(right.createdAt) || left.id.localeCompare(right.id),
    );
  return [...requests.values()].sort(
    (left, right) => working(right) - working(left) || newest(right) - newest(left),
  );
}

/** What most of these jobs failed for: the first sentence, and every reason in full. */
export function requestFailureReason(jobs: readonly StudioJob[]) {
  const reasons = new Map<string, number>();
  for (const job of jobs) {
    const error = readableJobError(job);
    if (error) reasons.set(error, (reasons.get(error) ?? 0) + 1);
  }
  const full = [...reasons].sort((left, right) => right[1] - left[1]).map(([error]) => error);
  if (!full[0]) return null;
  // The rest of a message explains or quotes the server, so it waits in the tooltip.
  const sentence = /^.{12,}?[.!?](?=\s)/s.exec(full[0])?.[0] ?? full[0];
  return { short: sentence.replace(/\.$/, ''), full: full.join('\n') };
}
