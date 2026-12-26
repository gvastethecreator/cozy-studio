import { AnimatePresence } from '../../lib/gsapMotion';
import React from 'react';

import type { ShellActivityJob as StudioJob } from '../../lib/shellActivityJob';
import type { StudioJobsListState } from '../../hooks/useStudioJobsListClearedAt';
import type { QueueLink } from '../../hooks/useJobsDeepLink';

const QueuePanel = React.lazy(() =>
  import('../QueuePanel').then((module) => ({ default: module.QueuePanel })),
);

export interface StudioOperationsRailProps {
  hasGenerationDock?: boolean;
  suppressed?: boolean;
  isModalOpen: boolean;
  isQueueOpen: boolean;
  setIsQueueOpen: React.Dispatch<React.SetStateAction<boolean>>;
  jobsList: StudioJobsListState;
  studioJobs: StudioJob[];
  selectedStudioJobId: string | null;
  retryPersistentJob?: (jobId: string) => void;
  cancelPersistentJobs: (jobIds: readonly string[]) => void;
  onInspectJob: (jobId: string) => void;
  onOpenJobsView?: () => void;
  queueLink: QueueLink | null;
  clearQueueLink: () => void;
}

export const StudioOperationsRail: React.FC<StudioOperationsRailProps> = ({
  hasGenerationDock = false,
  suppressed = false,
  isModalOpen,
  isQueueOpen,
  setIsQueueOpen,
  jobsList,
  studioJobs,
  selectedStudioJobId,
  retryPersistentJob,
  cancelPersistentJobs,
  onInspectJob,
  onOpenJobsView,
  queueLink,
  clearQueueLink,
}) => {
  return (
    <AnimatePresence>
      {!isModalOpen && !suppressed && isQueueOpen && (
        <div
          className="studio-operations-rail studio-surface absolute z-40 flex overflow-hidden rounded-[var(--wb-radius)] border border-border sm:static sm:w-[304px] sm:self-stretch"
          style={{
            // Narrow: over the page and under the header, which can have one or two rows.
            top: 'var(--gutter)',
            bottom: hasGenerationDock
              ? 'calc(var(--studio-mobile-dock-height) + var(--gutter))'
              : 'max(var(--gutter), var(--studio-mobile-safe-bottom))',
          }}
        >
          <React.Suspense
            fallback={<div className="studio-panel jobs-rail-panel h-full w-full sm:w-[304px]" />}
          >
            <QueuePanel
              jobsList={jobsList}
              serverJobs={studioJobs}
              selectedJobId={selectedStudioJobId}
              onRetryServerJob={retryPersistentJob}
              onCancelServerJobs={cancelPersistentJobs}
              onInspectJob={onInspectJob}
              onClose={() => setIsQueueOpen(false)}
              onOpenJobsView={onOpenJobsView}
              link={queueLink}
              onDismissLink={clearQueueLink}
            />
          </React.Suspense>
        </div>
      )}
    </AnimatePresence>
  );
};
