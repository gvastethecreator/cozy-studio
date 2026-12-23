import { useEffect, useReducer, useRef } from 'react';
import type { JobBatchSummary, RetryJobBatchRequest } from '../packages/shared/src';
import { t } from '../lib/i18n';
import { getStudioJobBatchSummary, retryStudioJobBatch } from '../services/studio-api/jobs';
import { withCreditSpendConfirmation } from '../services/creditSpendConfirmation';
import { StudioApiError } from '../services/studio-api/http';
import { useLatestRef } from './useLatestRef';

/** A read error keeps the last confirmed counts. A missing batch has no reliable counts. */
type BatchRead =
  | { phase: 'pending' | 'missing' }
  | { phase: 'ready' }
  | { phase: 'error'; message: string };

interface JobBatchState {
  batchId: string | null;
  batch: JobBatchSummary | null;
  read: BatchRead;
  retryError: string | null;
  busy: boolean;
  refresh: number;
  /** The idempotent replay of the in-flight retry. Reading it during render is exact. */
  retryRequest: RetryJobBatchRequest | null;
}

type JobBatchAction =
  | { type: 'switch'; batchId: string | null }
  | { type: 'loaded'; batch: JobBatchSummary }
  | { type: 'missing' }
  | { type: 'read_failed'; message: string }
  | { type: 'retrying'; retryRequest: RetryJobBatchRequest }
  | { type: 'retried' }
  | { type: 'retry_failed'; message: string }
  | { type: 'refetch' };

function freshJobBatchState(batchId: string | null): JobBatchState {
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

/** One batch with its counts and the retry of what failed. Without an id it reads nothing. */
export function useJobBatch(batchId: string | null, revision: string) {
  const [state, dispatch] = useReducer(jobBatchReducer, batchId, freshJobBatchState);
  // A batch switch resets every field during rendering, before anything stale can commit.
  if (state.batchId !== batchId) dispatch({ type: 'switch', batchId });
  const readVersion = useRef(0);
  const batchIdRef = useLatestRef(batchId);
  useEffect(() => {
    if (!batchId) return;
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
    if (!batchId || !state.batch || state.busy) return;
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
