import { Checkbox } from '@/components/ui/checkbox';
import { Button } from '@/components/ui/button';
import React, { useRef, useState } from 'react';
import { ConfirmationModal } from './ConfirmationModal';
import { useLatestRef } from '../hooks/useLatestRef';
import { canMarkStudioJobFailed, canResumeStudioJob } from '../lib/studioJobRetry';
import type { ShellActivityJob as StudioJob } from '../lib/shellActivityJob';
import { markStudioJobFailed } from '../services/studio-api/jobs';
import { t } from '../lib/i18n';

export function QueueReviewBulkBar({
  jobs,
  selectedIds,
  onSelectionChange,
  onResume,
}: {
  jobs: readonly StudioJob[];
  selectedIds: ReadonlySet<string>;
  onSelectionChange: (ids: Set<string>) => void;
  onResume?: (jobId: string, attempt?: number) => void;
}) {
  const [markFailedState, setMarkFailedState] = useState<
    { phase: 'idle' } | { phase: 'confirming' } | { phase: 'submitting'; count: number }
  >({ phase: 'idle' });
  const submittingRef = useRef(false);
  const selectedIdsRef = useLatestRef(selectedIds);
  const [error, setError] = useState<string | null>(null);
  const selected = jobs.filter((job) => selectedIds.has(job.id));
  const resumable = selected.filter((job) => canResumeStudioJob(job));
  const failable = selected.filter((job) => canMarkStudioJobFailed(job));
  const allSelected = jobs.length > 0 && selected.length === jobs.length;
  const isWorking = markFailedState.phase === 'submitting';
  const confirmationCount = isWorking ? markFailedState.count : failable.length;

  const resume = () => {
    for (const job of resumable) onResume?.(job.id, job.attempt);
    onSelectionChange(new Set(failable.map((job) => job.id)));
  };

  const markFailed = async () => {
    if (markFailedState.phase !== 'confirming' || submittingRef.current) return;
    submittingRef.current = true;
    setMarkFailedState({ phase: 'submitting', count: failable.length });
    setError(null);
    const failedIds = new Set<string>();
    const failureMessages: string[] = [];
    // One request at a time, like the per-job action; each job.failed event refreshes the list.
    for (const job of failable) {
      try {
        await markStudioJobFailed(job.id);
      } catch (caught) {
        failedIds.add(job.id);
        failureMessages.push(
          caught instanceof Error ? caught.message : t('queue.bulk.markFailedOne'),
        );
      }
    }
    const remaining = new Set(selectedIdsRef.current);
    for (const job of failable) {
      if (!failedIds.has(job.id)) remaining.delete(job.id);
    }
    submittingRef.current = false;
    setMarkFailedState({ phase: 'idle' });
    onSelectionChange(remaining);
    if (failureMessages.length > 0)
      setError(
        `${t('queue.bulk.markFailedSome', { failed: failureMessages.length, total: failable.length })} ${failureMessages[0]}`,
      );
  };

  return (
    <div className="job-review-bar">
      <label>
        <Checkbox
          aria-label={t('queue.bulk.selectAllAria')}
          checked={allSelected}
          indeterminate={selected.length > 0 && !allSelected}
          onCheckedChange={() =>
            onSelectionChange(new Set(allSelected ? [] : jobs.map((job) => job.id)))
          }
        />
        <span>
          {selected.length > 0
            ? t('queue.bulk.selected', { count: selected.length })
            : t('queue.bulk.selectAll', { count: jobs.length })}
        </span>
      </label>
      {onResume && resumable.length > 0 ? (
        <Button variant="secondary" size="sm" type="button" disabled={isWorking} onClick={resume}>
          {t('queue.bulk.resume', { count: resumable.length })}
        </Button>
      ) : null}
      {failable.length > 0 ? (
        <Button
          variant="ghost"
          size="sm"
          type="button"
          disabled={isWorking}
          onClick={() => setMarkFailedState({ phase: 'confirming' })}
        >
          {isWorking ? t('queue.bulk.marking') : t('queue.bulk.mark', { count: failable.length })}
        </Button>
      ) : null}
      {error ? <p role="alert">{error}</p> : null}
      <ConfirmationModal
        isOpen={markFailedState.phase !== 'idle'}
        title={t('queue.bulk.confirmTitle', { count: confirmationCount })}
        description={t('queue.bulk.confirmBody')}
        details={[t('queue.bulk.confirmDetail1'), t('queue.bulk.confirmDetail2')]}
        confirmLabel={t('queue.bulk.mark', { count: confirmationCount })}
        cancelLabel={t('queue.bulk.keep')}
        confirmStatus={isWorking ? 'pending' : 'idle'}
        confirmPendingLabel={t('queue.bulk.marking')}
        tone="warning"
        onClose={() => setMarkFailedState({ phase: 'idle' })}
        onConfirm={markFailed}
      />
    </div>
  );
}
