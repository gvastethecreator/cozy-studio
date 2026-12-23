import { IconListDetails as RunDetails, IconRefresh as Retry } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { useJobBatch } from '../hooks/useJobBatch';
import { requestStudioOpen } from '../hooks/useStudioOpenRequest';
import { useT } from '../lib/i18n';

/** Asks again only for the images that failed, as Activity does, or opens the run there. */
export default function ToolbarFailedRun({
  batchId,
  revision,
}: {
  batchId: string;
  revision: string;
}) {
  const { t } = useT();
  const { batch, busy, retryError, retryFailed } = useJobBatch(batchId, revision);
  const count = batch?.retryable.length ?? 0;
  return (
    <span className="create-failed-run">
      {count ? (
        <Button
          type="button"
          variant="secondary"
          size="sm"
          aria-disabled={busy || undefined}
          aria-label={t('activity.retryImages', { count })}
          data-tooltip={t('activity.retryHint')}
          onClick={() => void retryFailed()}
        >
          <Retry width={14} height={14} aria-hidden="true" />
          {t('create.live.retry', { count })}
        </Button>
      ) : null}
      <Button
        type="button"
        variant="ghost"
        size={count ? 'icon-sm' : 'sm'}
        aria-label={t('create.live.failedDetailsHint')}
        data-tooltip={t('create.live.failedDetailsHint')}
        onClick={() => void requestStudioOpen({ kind: 'batch', batchId })}
      >
        {count ? (
          <RunDetails width={14} height={14} aria-hidden="true" />
        ) : (
          t('create.live.failedDetails')
        )}
      </Button>
      {retryError ? (
        <span role="alert" className="create-failed-run-error">
          {retryError}
        </span>
      ) : null}
    </span>
  );
}
