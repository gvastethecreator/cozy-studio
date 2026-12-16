import { Button } from '@/components/ui/button';
import { useEffect, useRef, useState } from 'react';
import type { JobBatchSummary, RetryJobBatchRequest } from '../packages/shared/src';
import { getStudioJobBatchSummary, retryStudioJobBatch } from '../services/studio-api/jobs';
import { withCreditSpendConfirmation } from '../services/creditSpendConfirmation';
import { StudioApiError } from '../services/studio-api/http';
import { CozyLoader } from './CozyMascot';
import { t, type TranslationKey } from '../lib/i18n';

const BATCH_STATUS_KEYS: Record<JobBatchSummary['status'], TranslationKey> = {
  queued: 'jobs.status.queued',
  running: 'jobs.status.running',
  needs_review: 'jobs.status.needsReview',
  completed: 'jobs.status.completed',
  partial: 'queue.batchStatus.partial',
  failed: 'jobs.status.failed',
  cancelled: 'jobs.status.cancelled',
};

function useJobBatch(batchId: string, revision: string) {
  const [batch, setBatch] = useState<JobBatchSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retryError, setRetryError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const retryRequest = useRef<RetryJobBatchRequest | null>(null);
  const readVersion = useRef(0);
  useEffect(() => {
    const controller = new AbortController();
    const version = ++readVersion.current;
    void getStudioJobBatchSummary(batchId, controller.signal)
      .then((next) => {
        if (controller.signal.aborted || readVersion.current !== version) return;
        setBatch(next);
        setError(null);
      })
      .catch((failure) => {
        if (controller.signal.aborted || readVersion.current !== version) return;
        // Old metadata records do not establish a requested membership count.
        if (failure instanceof StudioApiError && failure.status === 404) return;
        setError(failure instanceof Error ? failure.message : 'Batch counts are unavailable.');
      });
    return () => controller.abort();
  }, [batchId, revision, refresh]);

  const retryFailed = async () => {
    if (!batch || busy) return;
    retryRequest.current ??= { requestId: crypto.randomUUID(), items: batch.retryable };
    setBusy(true);
    setRetryError(null);
    try {
      const retry = retryRequest.current;
      await withCreditSpendConfirmation((confirmCreditSpend) =>
        retryStudioJobBatch(batchId, confirmCreditSpend ? { ...retry, confirmCreditSpend } : retry),
      );
      setRefresh((value) => value + 1);
      retryRequest.current = null;
    } catch (failure) {
      setRetryError(failure instanceof Error ? failure.message : 'Unable to retry failed items.');
    } finally {
      setBusy(false);
    }
  };
  return { batch, error, retryError, busy, retryRequest, setRefresh, retryFailed };
}

/** Share of the requested jobs that are no longer queued or running, 0..100. */
function batchSettledPercent(batch: JobBatchSummary) {
  if (batch.requestedCount <= 0) return 0;
  const open = (batch.counts.queued ?? 0) + (batch.counts.running ?? 0);
  const total = Object.values(batch.counts).reduce((sum, count) => sum + count, 0);
  return Math.min(100, Math.max(0, ((total - open) / batch.requestedCount) * 100));
}

const BATCH_COUNT_ORDER = ['running', 'queued', 'needs_review', 'failed', 'cancelled'] as const;

export function QueueBatchCard({
  batchId,
  revision,
  framed = false,
}: {
  batchId: string;
  revision: string;
  /** Its own surface, where the batch stands alone instead of inside a card or a group. */
  framed?: boolean;
}) {
  const { batch, error, retryError, busy, retryRequest, setRefresh, retryFailed } = useJobBatch(
    batchId,
    revision,
  );
  if (!batch && !error) return null;
  return (
    <section
      aria-label={t('queue.batchCard.aria', { id: batchId })}
      className="job-batch"
      data-framed={framed ? '' : undefined}
    >
      {framed ? (
        <div className="job-batch-head">
          {batch ? <CozyLoader size={16} value={batchSettledPercent(batch)} /> : null}
          {t('queue.batchCard.requested', { count: batch?.requestedCount ?? '—' })}
        </div>
      ) : null}
      {batch ? (
        <dl className="job-facts">
          <div>
            <dt>{t('queue.history.status')}</dt>
            <dd>{t(BATCH_STATUS_KEYS[batch.status])}</dd>
          </div>
          <div>
            <dt>{t(BATCH_STATUS_KEYS.completed)}</dt>
            <dd>
              {batch.counts.completed} / {batch.requestedCount}
            </dd>
          </div>
          {BATCH_COUNT_ORDER.filter((status) => batch.counts[status] > 0).map((status) => (
            <div key={status}>
              <dt>{t(BATCH_STATUS_KEYS[status])}</dt>
              <dd>{batch.counts[status]}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {error ? (
        <p role="alert">
          {error} {batch ? t('queue.batchCard.lastConfirmed') : ''}{' '}
          <Button
            variant="ghost"
            size="sm"
            type="button"
            onClick={() => setRefresh((value) => value + 1)}
          >
            {t('queue.batchCard.refresh')}
          </Button>
        </p>
      ) : null}
      {retryError ? (
        <p role="alert" data-tone="danger">
          {retryError}
        </p>
      ) : null}
      {batch && (batch.retryable.length > 0 || retryRequest.current) ? (
        <Button
          variant="secondary"
          size="sm"
          type="button"
          disabled={busy || Boolean(error)}
          onClick={() => void retryFailed()}
        >
          {busy
            ? t('queue.batchCard.queuingRetry')
            : retryRequest.current
              ? t('queue.batchCard.retryRequest')
              : t('queue.batchCard.retryFailed', { count: batch.retryable.length })}
        </Button>
      ) : null}
    </section>
  );
}
