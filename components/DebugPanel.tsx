import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import React, { useEffect, useRef } from 'react';
import { IconBrain as BrainCircuit, IconX as X } from '@tabler/icons-react';

import type { JobDetailResponse } from '../packages/shared/src';
import type { ShellActivityJob as StudioJob } from '../lib/shellActivityJob';
import type { LogEntry, Workspace } from '../types';
import { JobInspectorDetail } from './JobInspectorDetail';
import { SessionOverview } from './SessionOverview';

interface DebugPanelProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenChangeComplete?: (open: boolean) => void;
  logs: LogEntry[];
  workspaces: Workspace[];
  studioJobs: StudioJob[];
  visualGroupsCount: number;
  imagesCount: number;
  selectedJobDetail: JobDetailResponse | null;
  isLoadingSelectedJob: boolean;
  onInspectJob: (jobId: string) => void;
  onClearSelectedJob: () => void;
  onRetryJob?: (jobId: string) => void;
}

export const DebugPanel: React.FC<DebugPanelProps> = ({
  isOpen,
  onClose,
  onOpenChangeComplete,
  logs,
  workspaces,
  studioJobs,
  visualGroupsCount,
  imagesCount,
  selectedJobDetail,
  isLoadingSelectedJob,
  onInspectJob,
  onClearSelectedJob,
  onRetryJob,
}) => {
  const autoSelectedOnOpenRef = useRef(false);
  useEffect(() => {
    if (!isOpen) {
      autoSelectedOnOpenRef.current = false;
      return;
    }
    if (
      !autoSelectedOnOpenRef.current &&
      !selectedJobDetail &&
      !isLoadingSelectedJob &&
      studioJobs.length > 0
    ) {
      autoSelectedOnOpenRef.current = true;
      onInspectJob(studioJobs[0].id);
    }
  }, [isOpen, isLoadingSelectedJob, onInspectJob, selectedJobDetail, studioJobs]);

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      onOpenChangeComplete={onOpenChangeComplete}
    >
      <DialogContent
        showCloseButton={false}
        aria-label="Studio activity inspector"
        className="inset-y-3 right-3 left-auto h-[calc(100dvh-1.5rem)] w-[min(960px,calc(100vw-1.5rem))] max-w-none sm:max-w-none overflow-hidden gap-0 p-0 flex flex-col"
      >
        <div className="flex items-center justify-between border-b border-[color:var(--wb-line)] px-5 py-3.5 shrink-0">
          <div className="flex items-baseline gap-2.5">
            <h2 className="text-base font-semibold text-[color:var(--wb-ink)]">Job activity</h2>
            <span className="text-xs text-[color:var(--wb-muted)]">
              {studioJobs.length} {studioJobs.length === 1 ? 'job' : 'jobs'}
            </span>
          </div>
          <Button
            variant="ghost"
            type="button"
            aria-label="Close job inspector"
            onClick={onClose}
            className="rounded-full border border-[color:var(--wb-line)] bg-[color-mix(in_srgb,var(--wb-ink)_6%,transparent)] p-2.5 text-[color:var(--wb-ink)] transition-colors hover:border-[color:var(--wb-border)] hover:bg-[color-mix(in_srgb,var(--wb-ink)_8%,transparent)] hover:text-[color:var(--wb-ink)]"
          >
            <X width={18} height={18} />
          </Button>
        </div>

        <div className="grid min-h-0 flex-1 grid-cols-[minmax(260px,1fr)_minmax(0,1.65fr)] overflow-hidden">
          <aside
            aria-label="Job list"
            className="custom-scrollbar min-h-0 overflow-y-auto border-r border-[color:var(--wb-line)] bg-[color:var(--wb-well)] p-4"
          >
            <SessionOverview
              variant="drawer"
              workspaces={workspaces}
              logs={logs}
              studioJobs={studioJobs}
              visualGroupsCount={visualGroupsCount}
              imagesCount={imagesCount}
              selectedJobId={selectedJobDetail?.job.id ?? null}
              onInspectJob={onInspectJob}
            />
          </aside>

          <main className="custom-scrollbar min-h-0 min-w-0 overflow-y-auto p-5">
            {selectedJobDetail ? (
              <JobInspectorDetail
                detail={selectedJobDetail}
                onClearSelectedJob={onClearSelectedJob}
                onRetryJob={onRetryJob}
              />
            ) : isLoadingSelectedJob ? (
              <div className="flex h-full min-h-80 items-center justify-center rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color-mix(in_srgb,var(--wb-ink)_3%,transparent)] text-[color:var(--wb-muted)]">
                Loading job detail…
              </div>
            ) : (
              <div className="flex h-full min-h-80 flex-col items-center justify-center rounded-[var(--wb-radius)] border border-dashed border-[color:var(--wb-line)] bg-[color-mix(in_srgb,var(--wb-ink)_3%,transparent)] p-8 text-center">
                <BrainCircuit width={30} height={30} className="mb-4 text-accent-400" />
                <h3 className="text-xl font-semibold text-[color:var(--wb-ink)]">
                  Pick a job to inspect
                </h3>
                <p className="mt-3 max-w-2xl text-sm leading-7 text-[color:var(--wb-muted)]">
                  Choose a job from the list on the left to inspect its timeline, transcript, events
                  and available image or file references.
                </p>
              </div>
            )}
          </main>
        </div>
      </DialogContent>
    </Dialog>
  );
};
