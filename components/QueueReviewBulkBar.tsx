import { Checkbox } from '@/components/ui/checkbox';
import { Button } from '@/components/ui/button';
import React, { useState } from 'react';
import { ConfirmationModal } from './ConfirmationModal';
import { canResumeStudioJob } from '../lib/studioJobRetry';
import type { ShellActivityJob as StudioJob } from '../lib/shellActivityJob';
import { markStudioJobFailed } from '../services/studio-api/jobs';

export function QueueReviewBulkBar({
  jobs,
  selectedIds,
  onSelectionChange,
  onResume,
}: {
  jobs: readonly StudioJob[];
  selectedIds: ReadonlySet<string>;
  onSelectionChange: (ids: Set<string>) => void;
  onResume?: (jobId: string) => void;
}) {
  const [isConfirming, setIsConfirming] = useState(false);
  const [isWorking, setIsWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const selected = jobs.filter((job) => selectedIds.has(job.id));
  const resumable = selected.filter((job) => canResumeStudioJob(job));
  const failable = selected.filter((job) => !canResumeStudioJob(job));
  const allSelected = jobs.length > 0 && selected.length === jobs.length;

  const resume = () => {
    for (const job of resumable) onResume?.(job.id);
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
        failures.push(caught instanceof Error ? caught.message : 'Studio could not mark this job.');
      }
    }
    setIsWorking(false);
    onSelectionChange(remaining);
    if (failures.length > 0)
      setError(
        `Studio could not mark ${failures.length} of ${failable.length} jobs. ${failures[0]}`,
      );
  };

  return (
    <div className="batch-actions-bar flex flex-wrap items-center gap-2 rounded-[var(--wb-radius)] border border-[color:var(--wb-border)] bg-[color:var(--wb-panel)] px-2.5 py-2 text-xs text-[color:var(--wb-ink)]">
      <label className="flex min-h-8 items-center gap-2">
        <Checkbox
          aria-label="Select all jobs in Review"
          checked={allSelected}
          indeterminate={selected.length > 0 && !allSelected}
          onCheckedChange={() =>
            onSelectionChange(new Set(allSelected ? [] : jobs.map((job) => job.id)))
          }
        />
        <span>
          {selected.length > 0 ? `${selected.length} selected` : `Select all ${jobs.length}`}
        </span>
      </label>
      <span className="flex-1" />
      {onResume && resumable.length > 0 ? (
        <Button
          variant="ghost"
          type="button"
          disabled={isWorking}
          onClick={resume}
          className="studio-ghost-control min-h-8 px-2.5 text-xs"
        >
          Resume {resumable.length}
        </Button>
      ) : null}
      {failable.length > 0 ? (
        <Button
          variant="ghost"
          type="button"
          disabled={isWorking}
          onClick={() => setIsConfirming(true)}
          className="studio-ghost-control min-h-8 px-2.5 text-xs"
        >
          {isWorking ? 'Marking…' : `Mark ${failable.length} as failed`}
        </Button>
      ) : null}
      {error ? (
        <p role="alert" className="basis-full text-[color:var(--wb-danger)]">
          {error}
        </p>
      ) : null}
      <ConfirmationModal
        isOpen={isConfirming}
        title={`Mark ${failable.length} job${failable.length === 1 ? '' : 's'} as failed?`}
        description="These jobs are in Review because Studio could not confirm their results. The provider may already have made the images."
        details={[
          'Only do this if no image from these jobs arrived in the Library.',
          'After this, Retry sends each job again. If the provider did make an image, its retry uses your provider usage a second time.',
        ]}
        confirmLabel={`Mark ${failable.length} as failed`}
        cancelLabel="Keep in Review"
        tone="warning"
        onClose={() => setIsConfirming(false)}
        onConfirm={markFailed}
      />
    </div>
  );
}
