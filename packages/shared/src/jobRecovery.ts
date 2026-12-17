import type { ComfyRemoteExecution, Job, JobRemoteExecution, JobSummary } from './types';

function isComfyRemoteExecution(
  remote: JobRemoteExecution | null | undefined,
): remote is ComfyRemoteExecution {
  return Boolean(
    remote &&
    (remote.providerId === 'comfy' || remote.providerId.startsWith('custom.')) &&
    'promptId' in remote &&
    typeof remote.promptId === 'string',
  );
}

/** Resume only reads a saved result or an existing remote execution; it never submits a new one. */
export function canResumeStudioJob(
  job: Pick<Job | JobSummary, 'status' | 'remoteExecution' | 'finalization'>,
) {
  return (
    job.status === 'needs_review' &&
    (job.finalization?.outputIndex !== undefined ||
      (isComfyRemoteExecution(job.remoteExecution) &&
        ['submitting', 'accepted', 'completed'].includes(job.remoteExecution.phase)))
  );
}
