// One quiet offer in the dock while relief is not possible; nothing once it works. The advanced
// panel keeps the folder and the removal of the model.
import React, { useState } from 'react';
import {
  IconDownload as DownloadIcon,
  IconMountainFilled as ReliefIcon,
  IconRefresh as RetryIcon,
  IconX as CancelIcon,
} from '@tabler/icons-react';
import type { DepthModelStatus } from '../../../packages/shared/src/depthModel';
import { useT } from '../../../lib/i18n';
import {
  cancelDepthModelDownload,
  downloadDepthModel,
} from '../../../services/studio-api/depthModel';
import { errorText } from '../workflowControls';

export function ReliefChip({
  status,
  failed,
  onRefresh,
  onRetry,
}: {
  status: DepthModelStatus | null;
  /** Why the last reading of the relief failed. */
  failed: string | null;
  onRefresh: (next?: DepthModelStatus) => void;
  onRetry: () => void;
}) {
  const { t, formatBytes, formatPercent } = useT();
  const [error, setError] = useState<string | null>(null);
  const run = (action: () => Promise<DepthModelStatus>) => {
    setError(null);
    action()
      .then(onRefresh)
      .catch((reason: unknown) => setError(errorText(reason)));
  };
  if (!status) return null;
  if (status.state === 'ready') {
    return failed ? (
      <button
        type="button"
        className="relight-chip is-failed"
        data-tooltip={failed}
        onClick={onRetry}
      >
        <RetryIcon width={15} height={15} aria-hidden="true" />
        {t('relight.relief.failed')}
      </button>
    ) : null;
  }
  if (status.state === 'downloading') {
    const part = status.bytesDone / Math.max(1, status.model.size);
    return (
      <button
        type="button"
        className="relight-chip"
        aria-label={t('relight.relief.chipCancel')}
        data-tooltip={t('relight.relief.chipCancel')}
        onClick={() => run(cancelDepthModelDownload)}
      >
        <span
          className="relight-chip-fill"
          style={{ transform: `scaleX(${part})` }}
          aria-hidden="true"
        />
        <CancelIcon width={15} height={15} aria-hidden="true" />
        {t('relight.relief.chip')}
        <span className="relight-chip-note">{formatPercent(part)}</span>
      </button>
    );
  }
  const problem = error ?? status.error?.message ?? null;
  return (
    <button
      type="button"
      className={`relight-chip${problem ? ' is-failed' : ''}`}
      data-tooltip={
        problem ?? t('relight.relief.chipHint', { size: formatBytes(status.model.size) })
      }
      onClick={() => run(downloadDepthModel)}
    >
      <ReliefIcon width={15} height={15} aria-hidden="true" />
      {t('relight.relief.chip')}
      <DownloadIcon width={14} height={14} aria-hidden="true" />
    </button>
  );
}
