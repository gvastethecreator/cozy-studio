import type { Job, JobSummary } from './types';

/** Resume only reads a saved result or an existing remote execution; it never submits a new one. */
export function canResumeStudioJob(
  job: Pick<Job | JobSummary, 'status' | 'remoteExecution' | 'finalization'>,
) {
  return (
    job.status === 'needs_review' &&
    (job.finalization?.outputIndex !== undefined ||
      (job.remoteExecution?.providerId === 'comfy' &&
        ['submitting', 'accepted', 'completed'].includes(job.remoteExecution.phase)))
  );
}
