import { useCallback, useEffect, useReducer, useMemo } from 'react';
import { useLatestRef } from './useLatestRef';
import { getStudioJobDetail } from '../services/studio-api/jobs';
import type { JobDetailResponse } from '../packages/shared/src';
import type { ShellActivityJob as StudioJob } from '../lib/shellActivityJob';
import { t } from '../lib/i18n';

interface UseStudioJobInspectorProps {
  studioJobs: StudioJob[];
  addToast: (message: string, type?: 'success' | 'error' | 'info' | 'warning') => void;
}

/**
 * Keep the selected backend job detail synchronized with the live job list so
 * debug surfaces can inspect one persistent job without embedding fetch logic
 * inside AppContent.
 */
type Selection = { id: string };
type JobDetailState =
  | { phase: 'none'; selection: null; detail: null }
  | { phase: 'loading' | 'error'; selection: Selection; detail: null }
  | { phase: 'ready' | 'refreshing'; selection: Selection; detail: JobDetailResponse };

type JobDetailAction =
  | { type: 'reset' }
  | { type: 'select'; id: string }
  | { type: 'loading' }
  | { type: 'loaded'; detail: JobDetailResponse }
  | { type: 'error' };

const INITIAL_JOB_DETAIL: JobDetailState = { phase: 'none', selection: null, detail: null };

function jobDetailReducer(state: JobDetailState, action: JobDetailAction): JobDetailState {
  if (action.type === 'select') {
    if (action.id === state.selection?.id && state.phase !== 'error') return state;
    return { phase: 'loading', selection: { id: action.id }, detail: null };
  }
  if (!state.selection) return state;
  switch (action.type) {
    case 'reset':
      return INITIAL_JOB_DETAIL;
    case 'loading':
      return state.detail ? { ...state, phase: 'refreshing' } : { ...state, phase: 'loading' };
    case 'loaded':
      return { selection: state.selection, phase: 'ready', detail: action.detail };
    case 'error':
      return { selection: state.selection, phase: 'error', detail: null };
  }
}

export function useStudioJobInspector({ studioJobs, addToast }: UseStudioJobInspectorProps) {
  const [jobDetailState, dispatchJobDetail] = useReducer(jobDetailReducer, INITIAL_JOB_DETAIL);
  const { selection } = jobDetailState;
  const selectedStudioJobId = selection?.id ?? null;
  const addToastRef = useLatestRef(addToast);

  const selectedStudioJobUpdatedAt = useMemo(
    () => studioJobs.find((job) => job.id === selectedStudioJobId)?.updatedAt ?? null,
    [selectedStudioJobId, studioJobs],
  );

  useEffect(() => {
    if (!selection) return;
    let cancelled = false;

    dispatchJobDetail({ type: 'loading' });

    void getStudioJobDetail(selection.id)
      .then((detail) => {
        if (!cancelled) {
          dispatchJobDetail({ type: 'loaded', detail });
        }
      })
      .catch((error) => {
        if (!cancelled) {
          dispatchJobDetail({ type: 'error' });
          addToastRef.current(
            error instanceof Error ? error.message : t('jobs.detailLoadFailed'),
            'error',
          );
        }
      });

    return () => {
      cancelled = true;
    };
  }, [addToastRef, selection, selectedStudioJobUpdatedAt]);

  const inspectStudioJob = useCallback((jobId: string) => {
    dispatchJobDetail({ type: 'select', id: jobId });
  }, []);

  const clearSelectedJob = useCallback(() => {
    dispatchJobDetail({ type: 'reset' });
  }, []);

  return {
    selectedStudioJobId,
    selectedJobDetail: jobDetailState.detail,
    isLoadingSelectedJob: jobDetailState.phase === 'loading',
    inspectStudioJob,
    clearSelectedJob,
  };
}
