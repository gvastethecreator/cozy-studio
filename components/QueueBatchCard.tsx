import { Button } from '@/components/ui/button';
import type { JobBatchSummary } from '../packages/shared/src';
import { useJobBatch } from '../hooks/useJobBatch';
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
