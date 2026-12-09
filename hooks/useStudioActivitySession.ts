import { useCallback } from 'react';
import { useStudioJobInspector } from './useStudioJobInspector';
import type { ToastMessage } from './useToasts';
import { cancelStudioJob, retryStudioJobById } from '../services/studio-api/jobs';
import { withCreditSpendConfirmation } from '../services/creditSpendConfirmation';
import { useLazyRef } from './useLazyRef';
import type { ShellActivityJob } from '../lib/shellActivityJob';

interface UseStudioActivitySessionOptions {
  studioJobs: ShellActivityJob[];
  addToast: (message: string, type?: ToastMessage['type']) => void;
  isJobsRoute: boolean;
  openJobsRoute: () => void;
  closeJobsRoute: () => void;
}

export interface StudioActivitySessionController {
  selection: {
    selectedStudioJobId: string | null;
    selectedJobDetail: ReturnType<typeof useStudioJobInspector>['selectedJobDetail'];
    isLoadingSelectedJob: boolean;
    clearSelectedJob: () => void;
    inspectJob: (jobId: string) => void;
    retryJob: (jobId: string) => void;
    cancelJob: (jobId: string) => void;
  };
  debugPanel: {
    toggle: () => void;
  };
}

export function useStudioActivitySession({
  studioJobs,
  addToast,
  isJobsRoute,
  openJobsRoute,
  closeJobsRoute,
}: UseStudioActivitySessionOptions): StudioActivitySessionController {
  const retryingJobIdsRef = useLazyRef(() => new Set<string>());
  const {
    selectedStudioJobId,
    selectedJobDetail,
    isLoadingSelectedJob,
    inspectStudioJob,
    clearSelectedJob,
  } = useStudioJobInspector({
    studioJobs,
    addToast,
  });

  const handleInspectStudioJob = useCallback(
    (jobId: string) => {
      inspectStudioJob(jobId);
      openJobsRoute();
    },
    [inspectStudioJob, openJobsRoute],
  );

  const handleToggleDebugPanel = useCallback(() => {
    if (isJobsRoute) {
      closeJobsRoute();
      return;
    }

    openJobsRoute();
  }, [closeJobsRoute, isJobsRoute, openJobsRoute]);

  const handleRetryStudioJob = useCallback(
    (jobId: string) => {
      if (retryingJobIdsRef.current.has(jobId)) {
        return;
      }

      retryingJobIdsRef.current.add(jobId);
      addToast('Recovering backend job...', 'info');

      void withCreditSpendConfirmation((confirmCreditSpend) =>
        retryStudioJobById(jobId, confirmCreditSpend),
      )
        .then((createdJob) => {
          addToast(
            createdJob.remoteExecution ? 'Remote job resume queued' : 'Retry queued',
            'info',
          );

          if (isJobsRoute) {
            inspectStudioJob(createdJob.id);
          }
        })
        .catch((error) => {
          addToast(
            error instanceof Error ? error.message : 'Unable to retry the selected job',
            'error',
          );
        })
        .finally(() => {
          retryingJobIdsRef.current.delete(jobId);
        });
    },
    [addToast, inspectStudioJob, isJobsRoute, retryingJobIdsRef],
  );

  const handleCancelStudioJob = useCallback(
    (jobId: string) => {
      void cancelStudioJob(jobId)
        .then((job) => {
          addToast(
            job.status === 'needs_review'
              ? job.error || 'Review the remote job result'
              : job.status === 'cancelled'
                ? 'Backend job cancelled'
                : 'Cancellation requested',
            'info',
          );
        })
        .catch((error) => {
          addToast(error instanceof Error ? error.message : 'Unable to cancel the job', 'error');
        });
    },
    [addToast],
  );

  return {
    selection: {
      selectedStudioJobId,
      selectedJobDetail,
      isLoadingSelectedJob,
      clearSelectedJob,
      inspectJob: handleInspectStudioJob,
      retryJob: handleRetryStudioJob,
      cancelJob: handleCancelStudioJob,
    },
    debugPanel: {
      toggle: handleToggleDebugPanel,
    },
  };
}
