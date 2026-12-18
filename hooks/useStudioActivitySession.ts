import { readableJobError } from '../lib/studioJobRetry';
import { useCallback } from 'react';
import { useStudioJobInspector } from './useStudioJobInspector';
import type { ToastMessage } from './useToasts';
import { cancelStudioJob, retryStudioJobById } from '../services/studio-api/jobs';
import { withCreditSpendConfirmation } from '../services/creditSpendConfirmation';
import { useLazyRef } from './useLazyRef';
import { useLatestRef } from './useLatestRef';
import { confirmJobCancel } from '../lib/jobCancelConfirmation';
import type { ShellActivityJob } from '../lib/shellActivityJob';
import { t } from '../lib/i18n';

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
    retryJob: (jobId: string, attempt?: number) => void;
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

  const studioJobsRef = useLatestRef(studioJobs);
  const handleRetryStudioJob = useCallback(
    (jobId: string, attempt?: number) => {
      if (retryingJobIdsRef.current.has(jobId)) {
        return;
      }

      const knownAttempt =
        attempt ??
        (selectedJobDetail?.job.id === jobId
          ? selectedJobDetail.job.attempt
          : studioJobsRef.current.find((job) => job.id === jobId)?.attempt);

      retryingJobIdsRef.current.add(jobId);
      addToast(t('jobs.toast.retrying'), 'info');

      void withCreditSpendConfirmation((confirmCreditSpend) =>
        retryStudioJobById(jobId, confirmCreditSpend, knownAttempt),
      )
        .then((createdJob) => {
          addToast(
            createdJob.remoteExecution ? t('jobs.toast.resumeQueued') : t('jobs.toast.retryQueued'),
            'info',
          );

          if (isJobsRoute) {
            inspectStudioJob(createdJob.id);
          }
        })
        .catch((error) => {
          addToast(error instanceof Error ? error.message : t('jobs.toast.retryFailed'), 'error');
        })
        .finally(() => {
          retryingJobIdsRef.current.delete(jobId);
        });
    },
    [addToast, inspectStudioJob, isJobsRoute, retryingJobIdsRef, selectedJobDetail, studioJobsRef],
  );
  const handleCancelStudioJob = useCallback(
    (jobId: string) => {
      const known = studioJobsRef.current.find((job) => job.id === jobId);
      const confirmed =
        known?.status === 'running'
          ? confirmJobCancel({ prompt: known.originalPrompt })
          : Promise.resolve(true);
      void confirmed
        .then((go) => (go ? cancelStudioJob(jobId) : null))
        .then((job) => {
          if (!job) return;
          let message: string;
          switch (job.status) {
            case 'needs_review':
              message = (job.error && readableJobError(job)) || t('jobs.toast.reviewRemote');
              break;
            case 'cancelled':
              message = t('jobs.toast.cancelled');
              break;
            case 'completed':
              message = t('jobs.toast.alreadyCompleted');
              break;
            case 'failed':
              message = t('jobs.toast.alreadyFailed');
              break;
            case 'queued':
            case 'running':
              message = t('jobs.toast.cancelRequested');
              break;
          }
          addToast(message, 'info');
        })
        .catch((error) => {
          addToast(error instanceof Error ? error.message : t('jobs.toast.cancelFailed'), 'error');
        });
    },
    [addToast, studioJobsRef],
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
