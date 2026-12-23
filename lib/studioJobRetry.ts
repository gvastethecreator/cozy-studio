import { missingEditInput } from '../packages/shared/src/jobBatches';
import type { Job, JobSummary } from '../packages/shared/src';
import { canResumeStudioJob } from '../packages/shared/src/jobRecovery';
import { localizedServerText } from './serverText';
import { t } from './i18n';

export { canResumeStudioJob };

const RETRYABLE_JOB_STATUSES = new Set<Job['status']>(['failed', 'cancelled']);

export function canRetryStudioJob(
  job: Pick<Job, 'status' | 'providerId' | 'execution' | 'batchId'> & { error?: string | null },
) {
  return (
    RETRYABLE_JOB_STATUSES.has(job.status) &&
    !missingEditInput(job.error) &&
    !(job.batchId && job.status === 'cancelled') &&
    (job.providerId !== 'codex' || Boolean(job.execution?.providerOptions?.codex)) &&
    (job.providerId !== 'chatgpt' || Boolean(job.execution?.providerOptions?.chatgpt))
  );
}

/** Review jobs Studio cannot resume; the user may mark them failed to get the normal Retry. */
export function canMarkStudioJobFailed(
  job: Pick<Job | JobSummary, 'status' | 'remoteExecution' | 'finalization'>,
) {
  return job.status === 'needs_review' && !canResumeStudioJob(job);
}

const ACCOUNT_FIX_ERROR =
  /\bsign(?:ed)? in\b|usage (?:limit|window)|\bquota\b|no available usage|\bcredits?\b|attempt\(s\): 40[123]\b/i;

/** A failure the user fixes in the provider's account: a missing sign-in, a refused key, a usage limit or credits. */
export function jobErrorNeedsAccount(error: string | null | undefined) {
  return Boolean(error && ACCOUNT_FIX_ERROR.test(error));
}

/**
 * A job error as the user reads it. Older jobs stored a proxy's HTML error page in `error`;
 * the page is cut and named instead of shown.
 */
export function readableJobError(
  job: Pick<Job, 'status' | 'error' | 'errorText'> & { providerId?: string | null },
) {
  if (missingEditInput(job.error))
    return t('jobRetry.addBase', { provider: job.providerId ?? '—' });
  const error = job.error && localizedServerText(job.errorText, job.error).trim();
  if (!error) return job.status === 'needs_review' ? t('jobRetry.noConfirmedImage') : null;
  const page = error.search(/<!doctype html|<html/i);
  if (page < 0) return error;
  return `${error.slice(0, page).trim()} ${t('jobRetry.errorPage')}`.trim();
}
