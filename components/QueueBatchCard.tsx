import { Button } from '@/components/ui/button';
import { useEffect, useRef, useState } from 'react';
import type { JobBatchSummary, RetryJobBatchRequest } from '../packages/shared/src';
import { getStudioJobBatchSummary, retryStudioJobBatch } from '../services/studio-api/jobs';
import { withCreditSpendConfirmation } from '../services/creditSpendConfirmation';
import { StudioApiError } from '../services/studio-api/http';
import { CozyLoader } from './CozyMascot';
import { t, type TranslationKey } from '../lib/i18n';

const BATCH_COUNT_KEYS: Record<keyof JobBatchSummary['counts'], TranslationKey> = {
  queued: 'queue.batchCard.count.queued',
  running: 'queue.batchCard.count.running',
  needs_review: 'queue.batchCard.count.needs_review',
  completed: 'queue.batchCard.count.completed',
  failed: 'queue.batchCard.count.failed',
  cancelled: 'queue.batchCard.count.cancelled',
};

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

function BatchCounts({ batch, error }: { batch: JobBatchSummary | null; error: string | null }) {
  if (!batch) return null;
  return (
    <p>
      {t('queue.batchCard.completed', {
        done: batch.counts.completed,
        total: batch.requestedCount,
      })}
      {Object.entries(batch.counts)
        .filter(([status, count]) => status !== 'completed' && count > 0)
        .map(
          ([status, count]) =>
            ` · ${t(BATCH_COUNT_KEYS[status as keyof JobBatchSummary['counts']], { count })}`,
        )
        .join('')}
      {error ? ` ${t('queue.batchCard.lastConfirmed')}` : ''}
    </p>
  );
}

export function QueueBatchCard({ batchId, revision }: { batchId: string; revision: string }) {
  const { batch, error, retryError, busy, retryRequest, setRefresh, retryFailed } = useJobBatch(
    batchId,
    revision,
  );
  if (!batch && !error) return null;
  return (
    <section
      aria-label={t('queue.batchCard.aria', { id: batchId })}
      className="space-y-1 rounded-[var(--wb-radius)] border border-[color:var(--wb-border)] bg-[color-mix(in_srgb,var(--wb-ink)_6%,transparent)] p-2 text-[11px] text-[color:var(--wb-muted)]"
    >
      <div className="flex justify-between gap-2">
        <span className="flex min-w-0 items-center gap-1.5">
          {batch ? <CozyLoader size={16} value={batchSettledPercent(batch)} /> : null}
          {t('queue.batchCard.requested', { count: batch?.requestedCount ?? '—' })}
        </span>
        <strong className="capitalize">
          {batch ? t(BATCH_STATUS_KEYS[batch.status]) : t('inspector.duration.unavailable')}
        </strong>
      </div>
      <BatchCounts batch={batch} error={error} />
      {error ? (
        <p role="alert">
          {error}{' '}
          <Button
            variant="ghost"
            type="button"
            onClick={() => setRefresh((value) => value + 1)}
            className="underline"
          >
            {t('queue.batchCard.refresh')}
          </Button>
        </p>
      ) : null}
      {retryError ? (
        <p role="alert" className="text-[color:var(--wb-danger)] ">
          {retryError}
        </p>
      ) : null}
      {batch && (batch.retryable.length > 0 || retryRequest.current) ? (
        <Button
          variant="ghost"
          type="button"
          disabled={busy || Boolean(error)}
          onClick={() => void retryFailed()}
          className="rounded bg-[color-mix(in_srgb,var(--wb-ink)_8%,transparent)] px-2 py-1 "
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
