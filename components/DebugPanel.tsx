import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import React from 'react';
import { Brain as BrainCircuit, Xmark as X } from 'iconoir-react';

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
        className="inset-y-3 right-3 left-auto h-[calc(100dvh-1.5rem)] w-[min(960px,calc(100vw-1.5rem))] max-w-none sm:max-w-none overflow-hidden gap-0 p-0"
      >
        <div className="flex items-center justify-between border-b border-[color:var(--wb-line)] px-6 py-5">
          <div>
            <div className="text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-muted)]">
              Studio activity
            </div>
            <h2 className="mt-1 text-xl font-semibold text-[color:var(--wb-ink)]">Job details</h2>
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

        <div className="flex h-[calc(100%-88px)] flex-col overflow-y-auto">
          <details className="custom-scrollbar overflow-y-auto border-b border-[color:var(--wb-line)] bg-[color:var(--wb-well)] px-5 py-5 xl:border-b-0 xl:border-r xl:px-6">
            <summary className="cursor-pointer text-sm">Workspace activity and logs</summary>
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
          </details>

          <main className="custom-scrollbar overflow-y-auto px-5 py-5 xl:px-6">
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
                  Select any backend job from the session rail to open a readable timeline with
                  formatted transcript steps, structured event facts, and any images or file
                  references we can detect from the recorded payloads.
                </p>
              </div>
            )}
          </main>
        </div>
      </DialogContent>
    </Dialog>
  );
};
