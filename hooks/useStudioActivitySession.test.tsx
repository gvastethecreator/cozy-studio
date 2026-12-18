/** @vitest-environment jsdom */
import { act, renderHook, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

import type { Job, JobStatus } from '../packages/shared/src';
import { cancelStudioJob } from '../services/studio-api/jobs';
import { useStudioActivitySession } from './useStudioActivitySession';

vi.mock('./useStudioJobInspector', () => ({
  useStudioJobInspector: () => ({
    selectedStudioJobId: null,
    selectedJobDetail: null,
    isLoadingSelectedJob: false,
    inspectStudioJob: vi.fn(),
    clearSelectedJob: vi.fn(),
  }),
}));
vi.mock('../services/studio-api/jobs', () => ({
  cancelStudioJob: vi.fn(),
  retryStudioJobById: vi.fn(),
}));

function jobWithStatus(status: JobStatus): Job {
  return {
    id: `job-${status}`,
    workspaceId: 'default',
    kind: 'image_generate',
    providerId: 'google',
    sourceSpec: null,
    status,
    execution: null,
    originalPrompt: 'Prompt',
    expandedPrompt: null,
    finalPromptUsed: 'Prompt',
    error: null,
    createdAt: '2026-07-18T00:00:00.000Z',
    updatedAt: '2026-07-18T00:00:01.000Z',
    completedAt: null,
  };
}

it('reports the returned job status instead of calling every cancel response a request', async () => {
  const statuses: JobStatus[] = [
    'queued',
    'running',
    'needs_review',
    'completed',
    'failed',
    'cancelled',
  ];
  vi.mocked(cancelStudioJob).mockImplementation((jobId) =>
    Promise.resolve(jobWithStatus(jobId.replace('job-', '') as JobStatus)),
  );
  const addToast = vi.fn();
  const { result } = renderHook(() =>
    useStudioActivitySession({
      studioJobs: [],
      addToast,
      isJobsRoute: true,
      openJobsRoute: vi.fn(),
      closeJobsRoute: vi.fn(),
    }),
  );

  for (const status of statuses) {
    act(() => result.current.selection.cancelJob(`job-${status}`));
  }

  await waitFor(() => expect(addToast).toHaveBeenCalledTimes(statuses.length));
  const messages = addToast.mock.calls.map(([message]) => message);
  expect(messages).toEqual([
    'Cancellation requested',
    'Cancellation requested',
    'Review the remote job result',
    'Job already completed',
    'Job already failed',
    'Job cancelled',
  ]);
});
