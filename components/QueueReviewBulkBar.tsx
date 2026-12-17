import { Checkbox } from '@/components/ui/checkbox';
import { Button } from '@/components/ui/button';
import React, { useState } from 'react';
import { ConfirmationModal } from './ConfirmationModal';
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
  const [isConfirming, setIsConfirming] = useState(false);
  const [isWorking, setIsWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const selected = jobs.filter((job) => selectedIds.has(job.id));
  const resumable = selected.filter((job) => canResumeStudioJob(job));
  const failable = selected.filter((job) => canMarkStudioJobFailed(job));
  const allSelected = jobs.length > 0 && selected.length === jobs.length;

  const resume = () => {
    for (const job of resumable) onResume?.(job.id, job.attempt);
    onSelectionChange(new Set(failable.map((job) => job.id)));
  };

  const markFailed = async () => {
    setIsConfirming(false);
    setIsWorking(true);
    setError(null);
    const remaining = new Set(selectedIds);
    const failures: string[] = [];
    // One request at a time, like the per-job action; each job.failed event refreshes the list.
    for (const job of failable) {
      try {
        await markStudioJobFailed(job.id);
        remaining.delete(job.id);
      } catch (caught) {
        failures.push(caught instanceof Error ? caught.message : t('queue.bulk.markFailedOne'));
      }
    }
    setIsWorking(false);
    onSelectionChange(remaining);
    if (failures.length > 0)
      setError(
        `${t('queue.bulk.markFailedSome', { failed: failures.length, total: failable.length })} ${failures[0]}`,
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
          onClick={() => setIsConfirming(true)}
        >
          {isWorking ? t('queue.bulk.marking') : t('queue.bulk.mark', { count: failable.length })}
        </Button>
      ) : null}
      {error ? <p role="alert">{error}</p> : null}
      <ConfirmationModal
        isOpen={isConfirming}
        title={t('queue.bulk.confirmTitle', { count: failable.length })}
        description={t('queue.bulk.confirmBody')}
        details={[t('queue.bulk.confirmDetail1'), t('queue.bulk.confirmDetail2')]}
        confirmLabel={t('queue.bulk.mark', { count: failable.length })}
        cancelLabel={t('queue.bulk.keep')}
        tone="warning"
        onClose={() => setIsConfirming(false)}
        onConfirm={markFailed}
      />
    </div>
  );
}
