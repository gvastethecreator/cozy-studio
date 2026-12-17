import { AnimatePresence } from '../../lib/gsapMotion';
import React from 'react';

import type { StudioQueueResultPreview } from '../../lib/studioQueueResults';
import type { ShellActivityJob as StudioJob } from '../../lib/shellActivityJob';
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
  queueResults: StudioQueueResultPreview[];
  studioJobs: StudioJob[];
  selectedStudioJobId: string | null;
  retryPersistentJob?: (jobId: string) => void;
  cancelPersistentJob: (jobId: string) => void;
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
  queueResults,
  studioJobs,
  selectedStudioJobId,
  retryPersistentJob,
  cancelPersistentJob,
  onInspectJob,
  onOpenJobsView,
  queueLink,
  clearQueueLink,
}) => {
  return (
    <AnimatePresence>
      {!isModalOpen && !suppressed && isQueueOpen && (
        <div
          className="studio-operations-rail studio-surface absolute inset-x-2 z-40 flex overflow-hidden rounded-md border border-[color:var(--wb-line)] shadow-2xl sm:static sm:inset-auto sm:h-full sm:w-[304px] sm:shrink-0 sm:rounded-none sm:border-none sm:shadow-none"
          style={{
            // Narrow: over the page and under the header, which can have one or two rows.
            top: '0.5rem',
            bottom: hasGenerationDock
              ? 'calc(var(--studio-mobile-dock-height) + 0.5rem)'
              : 'max(0.75rem, var(--studio-mobile-safe-bottom))',
          }}
        >
          <React.Suspense
            fallback={<div className="studio-panel jobs-rail-panel h-full w-full sm:w-[304px]" />}
          >
            <QueuePanel
              mode="rail"
              results={queueResults}
              serverJobs={studioJobs}
              selectedJobId={selectedStudioJobId}
              onRetryServerJob={retryPersistentJob}
              onCancelServerJob={cancelPersistentJob}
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
