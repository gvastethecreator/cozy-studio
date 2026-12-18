import { Button } from '@/components/ui/button';
import { useEffect, useReducer, useRef } from 'react';
import { useLatestRef } from '../hooks/useLatestRef';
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

/** A read error keeps the last confirmed counts. A missing batch has no reliable counts. */
type BatchRead =
  | { phase: 'pending' | 'missing' }
  | { phase: 'ready' }
  | { phase: 'error'; message: string };

interface JobBatchState {
  batchId: string;
  batch: JobBatchSummary | null;
  read: BatchRead;
  retryError: string | null;
  busy: boolean;
  refresh: number;
  /** The idempotent replay of the in-flight retry. Reading it during render is exact. */
  retryRequest: RetryJobBatchRequest | null;
}

type JobBatchAction =
  | { type: 'switch'; batchId: string }
  | { type: 'loaded'; batch: JobBatchSummary }
  | { type: 'missing' }
  | { type: 'read_failed'; message: string }
  | { type: 'retrying'; retryRequest: RetryJobBatchRequest }
  | { type: 'retried' }
  | { type: 'retry_failed'; message: string }
  | { type: 'refetch' };

function freshJobBatchState(batchId: string): JobBatchState {
  return {
    batchId,
    batch: null,
    read: { phase: 'pending' },
    retryError: null,
    busy: false,
    refresh: 0,
    retryRequest: null,
  };
}

function jobBatchReducer(state: JobBatchState, action: JobBatchAction): JobBatchState {
  switch (action.type) {
    case 'switch':
      return freshJobBatchState(action.batchId);
    case 'loaded':
      return { ...state, batch: action.batch, read: { phase: 'ready' } };
    case 'missing':
      return {
        ...state,
        batch: null,
        retryError: null,
        retryRequest: null,
        read: { phase: 'missing' },
      };
    case 'read_failed':
      return { ...state, read: { phase: 'error', message: action.message } };
    case 'retrying':
      return { ...state, busy: true, retryError: null, retryRequest: action.retryRequest };
    case 'retried':
      return { ...state, busy: false, retryRequest: null, refresh: state.refresh + 1 };
    case 'retry_failed':
      return { ...state, busy: false, retryError: action.message };
    case 'refetch':
      // The last read state stays until the new read answers: clearing it here would show an
      // empty card on a first-read failure and re-enable retry over stale data while pending.
      return { ...state, refresh: state.refresh + 1 };
  }
}

function useJobBatch(batchId: string, revision: string) {
  const [state, dispatch] = useReducer(jobBatchReducer, batchId, freshJobBatchState);
  // A batch switch resets every field during rendering, before anything stale can commit.
  if (state.batchId !== batchId) dispatch({ type: 'switch', batchId });
  const readVersion = useRef(0);
  const batchIdRef = useLatestRef(batchId);
  useEffect(() => {
    const controller = new AbortController();
    const version = ++readVersion.current;
    void getStudioJobBatchSummary(batchId, controller.signal)
      .then((next) => {
        if (controller.signal.aborted || readVersion.current !== version) return;
        dispatch({ type: 'loaded', batch: next });
      })
      .catch((failure) => {
        if (controller.signal.aborted || readVersion.current !== version) return;
        // Old metadata records do not establish a requested membership count.
        if (failure instanceof StudioApiError && failure.status === 404) {
          dispatch({ type: 'missing' });
          return;
        }
        dispatch({
          type: 'read_failed',
          message: failure instanceof Error ? failure.message : t('queue.batchCard.missing'),
        });
      });
    return () => controller.abort();
  }, [batchId, revision, state.refresh]);

  const retryFailed = async () => {
    if (!state.batch || state.busy) return;
    // One identity for the whole retry, so an uncertain answer replays instead of duplicating.
    const retry = state.retryRequest ?? {
      requestId: crypto.randomUUID(),
      items: state.batch.retryable,
    };
    const retryBatchId = batchId;
    dispatch({ type: 'retrying', retryRequest: retry });
    try {
      await withCreditSpendConfirmation((confirmCreditSpend) =>
        retryStudioJobBatch(batchId, confirmCreditSpend ? { ...retry, confirmCreditSpend } : retry),
      );
      if (batchIdRef.current === retryBatchId) dispatch({ type: 'retried' });
    } catch (failure) {
      if (batchIdRef.current === retryBatchId)
        dispatch({
          type: 'retry_failed',
          message: failure instanceof Error ? failure.message : t('jobs.batch.retryError'),
        });
    }
  };
  const refetch = () => dispatch({ type: 'refetch' });
  return { ...state, retryFailed, refetch };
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
  const { batch, read, retryError, busy, retryRequest, retryFailed, refetch } = useJobBatch(
    batchId,
    revision,
  );
  if (read.phase === 'pending' || read.phase === 'missing') {
    return (
      <div className="job-batch" data-framed={framed ? '' : undefined}>
        <p role="status" className="flex items-center gap-2">
          {read.phase === 'pending' ? <CozyLoader size={14} /> : null}
          {read.phase === 'pending' ? t('queue.batchCard.loading') : t('queue.batchCard.missing')}
        </p>
      </div>
    );
  }
  const error = read.phase === 'error' ? read.message : null;
  return (
    <section
      aria-label={t('queue.batchCard.aria', { id: batchId })}
      className="job-batch"
      data-framed={framed ? '' : undefined}
    >
      {framed && batch ? (
        <div className="job-batch-head">
          <CozyLoader size={16} value={batchSettledPercent(batch)} />
          {t('queue.batchCard.requested', { count: batch.requestedCount })}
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
        <p role="alert" data-tone="danger">
          {error} {batch ? t('queue.batchCard.lastConfirmed') : ''}{' '}
          <Button variant="ghost" size="sm" type="button" onClick={refetch}>
            {t('queue.batchCard.refresh')}
          </Button>
        </p>
      ) : null}
      {retryError ? (
        <p role="alert" data-tone="danger">
          {retryError}
        </p>
      ) : null}
      {batch && (batch.retryable.length > 0 || retryRequest) ? (
        <Button
          variant="secondary"
          size="sm"
          type="button"
          disabled={busy || Boolean(error)}
          onClick={() => void retryFailed()}
        >
          {busy
            ? t('queue.batchCard.queuingRetry')
            : retryRequest
              ? t('queue.batchCard.retryRequest')
              : t('queue.batchCard.retryFailed', { count: batch.retryable.length })}
        </Button>
      ) : null}
    </section>
  );
}
