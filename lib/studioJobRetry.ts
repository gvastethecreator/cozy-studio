import type { Job, JobSummary } from '../packages/shared/src';
import { canResumeStudioJob } from '../packages/shared/src/jobRecovery';
import { localizedServerText } from './serverText';
import { t } from './i18n';

export { canResumeStudioJob };

const RETRYABLE_JOB_STATUSES = new Set<Job['status']>(['failed', 'cancelled']);

export function canRetryStudioJob(
  job: Pick<Job, 'status' | 'providerId' | 'execution' | 'batchId'>,
) {
  return (
    RETRYABLE_JOB_STATUSES.has(job.status) &&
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
  /\bsign(?:ed)? in\b|usage (?:limit|window)|\bquota\b|no available usage|\bcredits?\b/i;

/** A failure the user fixes in the provider's account: a missing sign-in, a usage limit or credits. */
export function jobErrorNeedsAccount(error: string | null | undefined) {
  return Boolean(error && ACCOUNT_FIX_ERROR.test(error));
}

/**
 * A job error as the user reads it. Older jobs stored a proxy's HTML error page in `error`;
 * the page is cut and named instead of shown.
 */
export function readableJobError(job: Pick<Job, 'status' | 'error' | 'errorText'>) {
  // Only offsets travel with a provider failure. Keep the vendor's original detail
  // in the English message and out of persisted translation parameters.
  const { errorText, error: original } = job;
  const { detailStart, detailEnd, providerLength } = errorText?.params ?? {};
  const text =
    errorText && original && typeof detailStart === 'number'
      ? {
          ...errorText,
          params: {
            ...errorText.params,
            ...(typeof providerLength === 'number' && {
              provider: original.slice(0, providerLength),
            }),
            detail: original.slice(
              detailStart,
              typeof detailEnd === 'number' ? detailEnd : undefined,
            ),
          },
        }
      : errorText;
  const error = original && localizedServerText(text, original).trim();
  if (!error) return job.status === 'needs_review' ? t('jobRetry.noConfirmedImage') : null;
  const page = error.search(/<!doctype html|<html/i);
  if (page < 0) return error;
  return `${error.slice(0, page).trim()} ${t('jobRetry.errorPage')}`.trim();
}
