/** @vitest-environment jsdom */
import {
  act,
  cleanup,
  renderHook,
  waitFor,
  render,
  screen,
  fireEvent,
} from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { JobListPage, JobSummary } from '../packages/shared/src';
import { toShellActivityJob, type ShellActivityJob } from '../lib/shellActivityJob';
import { mergeJobHistory, useJobHistory } from './useJobHistory';
import { QueueBatchCard } from '../components/QueueBatchCard';
import { JobsView } from '../components/jobs/JobsView';

const api = vi.hoisted(() => ({ list: vi.fn(), batch: vi.fn(), retry: vi.fn() }));
const stream = vi.hoisted(() => ({ gaps: new Set<() => void>(), close: vi.fn() }));
vi.mock('../services/studioEventSource', () => ({
  createStudioEventStream: () => ({
    onRevisionGap: (callback: () => void) => {
      stream.gaps.add(callback);
      return () => stream.gaps.delete(callback);
    },
    close: stream.close,
  }),
}));
vi.mock('../services/studio-api/jobs', () => ({
  listStudioJobs: api.list,
  getStudioJobBatchSummary: api.batch,
  retryStudioJobBatch: api.retry,
}));
vi.mock('../contexts/GlobalContext', () => ({ useRuntimeLogs: () => ({ logs: [] }) }));
vi.mock('./useWorkerDiagnostics', () => ({
  useWorkerDiagnostics: () => ({ status: null, error: false }),
}));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

const noJobs: ShellActivityJob[] = [];
it('reconciles a fast terminal retry instead of applying a delayed queued acknowledgement', async () => {
  const snapshot = {
    id: 'batch-one',
    requestedCount: 2,
    status: 'partial',
    counts: { completed: 1, failed: 1, queued: 0, running: 0, cancelled: 0, needs_review: 0 },
    retryable: [{ jobId: 'retry-one', attempt: 1 }],
  };
  const next = { ...snapshot, retryable: [{ jobId: 'retry-one', attempt: 2 }] };
  api.batch.mockResolvedValueOnce(snapshot).mockResolvedValue(next);
  let acknowledge!: (value: unknown) => void;
  api.retry.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        acknowledge = resolve;
      }),
  );
  const view = render(<QueueBatchCard batchId="batch-one" revision="1" />);
  fireEvent.click(await screen.findByRole('button', { name: 'Retry failed (1)' }));
  view.rerender(<QueueBatchCard batchId="batch-one" revision="2" />);
  await waitFor(() => expect(api.batch).toHaveBeenCalledTimes(2));
  await act(async () => acknowledge({ ...snapshot, status: 'queued', retryable: [] }));
  await waitFor(() => expect(api.batch).toHaveBeenCalledTimes(3));
  expect(screen.getByRole('button', { name: 'Retry failed (1)' })).toBeTruthy();
  expect(screen.getByText('Completed').nextElementSibling?.textContent).toBe('1 / 2');
  expect(screen.getByText('Failed').nextElementSibling?.textContent).toBe('1');
});

it('reports only the batch jobs the retry route queued', async () => {
  const failedOne: JobSummary = {
    ...job('failed-one'),
    providerId: 'google',
    batchId: 'batch-one',
    attempt: 1,
  };
  const failedTwo: JobSummary = {
    ...job('failed-two'),
    providerId: 'google',
    batchId: 'batch-one',
    attempt: 1,
  };
  const completed: JobSummary = {
    ...job('completed-one', 'completed'),
    providerId: 'google',
    batchId: 'batch-one',
    attempt: 1,
  };
  const counts = {
    completed: 1,
    failed: 2,
    queued: 0,
    running: 0,
    cancelled: 0,
    needs_review: 0,
  };
  api.list.mockResolvedValue({ ...emptyPage, history: [failedOne, failedTwo] });
  api.batch.mockResolvedValueOnce({
    id: 'batch-one',
    workspaceId: 'a',
    requestedCount: 3,
    createdAt: '2026-09-01T00:00:00.000Z',
    status: 'partial',
    counts,
    retryable: [
      { jobId: 'failed-one', attempt: 1 },
      { jobId: 'failed-two', attempt: 1 },
    ],
  });
  api.retry.mockResolvedValueOnce({
    id: 'batch-one',
    workspaceId: 'a',
    requestedCount: 3,
    createdAt: '2026-09-01T00:00:00.000Z',
    status: 'queued',
    counts,
    retryable: [],
    jobs: [completed, failedOne, failedTwo],
    queuedJobIds: ['failed-one', 'failed-two'],
  });
  const inspect = vi.fn();
  render(
    <JobsView
      studioJobs={[]}
      queueResults={[]}
      selectedJobId={null}
      selectedJobDetail={null}
      isLoadingSelectedJob={false}
      onInspectJob={inspect}
      onClearSelectedJob={vi.fn()}
      onRetryJob={vi.fn()}
      onCancelJob={vi.fn()}
      onOpenInLibrary={vi.fn()}
    />,
  );
  const retryButton = await screen.findByRole('button', { name: 'Retry 2 failed' });
  inspect.mockClear();
  fireEvent.click(retryButton);
  expect(await screen.findByText('Queued 2 batch retry jobs.')).toBeTruthy();
  expect(inspect).toHaveBeenCalledWith('failed-one');
});

it('refetches terminal history through the failed filter when Failed is selected automatically', async () => {
  const failed = { ...job('failed-auto'), providerId: 'google' as const };
  const counts = { ...emptyPage.counts, failed: 1, history: 1, total: 1 };
  api.list.mockImplementation((query) => {
    if (query.status === 'failed') return new Promise<JobListPage>(() => {});
    return Promise.resolve({ ...emptyPage, counts, history: [failed] });
  });
  render(
    <JobsView
      studioJobs={[]}
      queueResults={[]}
      selectedJobId={null}
      selectedJobDetail={null}
      isLoadingSelectedJob={false}
      onInspectJob={vi.fn()}
      onClearSelectedJob={vi.fn()}
      onRetryJob={vi.fn()}
      onCancelJob={vi.fn()}
      onOpenInLibrary={vi.fn()}
    />,
  );

  await waitFor(() => {
    expect(api.list.mock.calls.some(([query]) => query.status === 'failed')).toBe(true);
  });
  const firstFailedRead = api.list.mock.calls.findIndex(([query]) => query.status === 'failed');
  expect(
    api.list.mock.calls.slice(firstFailedRead).every(([query]) => query.status === 'failed'),
  ).toBe(true);
});

it('keeps every concurrent batch retry in progress instead of keeping only the latest one', async () => {
  const batchJobs = ['batch-a', 'batch-b'].flatMap((batchId) => [
    { ...job(`${batchId}-1`), providerId: 'google' as const, batchId, attempt: 1 },
    { ...job(`${batchId}-2`), providerId: 'google' as const, batchId, attempt: 1 },
  ]);
  api.list.mockResolvedValue({ ...emptyPage, history: batchJobs });
  api.batch.mockImplementation(() => new Promise(() => {}));
  render(
    <JobsView
      studioJobs={[]}
      queueResults={[]}
      selectedJobId={null}
      selectedJobDetail={null}
      isLoadingSelectedJob={false}
      onInspectJob={vi.fn()}
      onClearSelectedJob={vi.fn()}
      onRetryJob={vi.fn()}
      onCancelJob={vi.fn()}
      onOpenInLibrary={vi.fn()}
    />,
  );

  expect(await screen.findAllByRole('button', { name: 'Retry 2 failed' })).toHaveLength(2);
  fireEvent.click(screen.getAllByRole('button', { name: 'Retry 2 failed' })[0]);
  await waitFor(() => {
    expect(screen.getAllByRole('button', { name: 'Retrying batch…' })).toHaveLength(1);
  });
  fireEvent.click(screen.getByRole('button', { name: 'Retry 2 failed' }));

  await waitFor(() => {
    expect(screen.getAllByRole('button', { name: 'Retrying batch…' })).toHaveLength(2);
  });
  expect(api.retry).not.toHaveBeenCalled();
});

const emptyPage: JobListPage = {
  open: [],
  history: [],
  nextCursor: null,
  globalOpenCount: 0,
  workspaces: [{ id: 'a', name: 'A' }],
  counts: {
    queued: 0,
    running: 0,
    needs_review: 0,
    completed: 0,
    failed: 0,
    cancelled: 0,
    open: 0,
    history: 0,
    total: 0,
  },
};
function job(
  id: string,
  status: JobSummary['status'] = 'failed',
  updatedAt = '2026-09-05T00:00:00.000Z',
): JobSummary {
  return {
    id,
    status,
    updatedAt,
    createdAt: '2026-09-01T00:00:00.000Z',
    completedAt: null,
    workspaceId: 'a',
    kind: 'image_generate',
    providerId: 'codex',
    execution: null,
    error: null,
    recipeId: null,
    aspectRatio: null,
    promptPreview: id,
  };
}

it('keeps loaded pages on an older-page failure and retries the same cursor', async () => {
  api.list
    .mockResolvedValueOnce({ ...emptyPage, history: [job('first')], nextCursor: 'page-2' })
    .mockRejectedValueOnce(new Error('History unavailable'))
    .mockResolvedValueOnce({
      ...emptyPage,
      history: [job('older', 'cancelled')],
      nextCursor: 'page-3',
    })
    .mockResolvedValueOnce({ ...emptyPage, history: [job('first')], nextCursor: 'page-2' })
    .mockResolvedValueOnce({ ...emptyPage, history: [job('oldest')] });
  const known = [toShellActivityJob(job('active', 'running'))];
  const { result, rerender } = renderHook(({ jobs }) => useJobHistory(jobs, '', ''), {
    initialProps: { jobs: known },
  });
  await waitFor(() => expect(result.current.history).toHaveLength(1));
  act(() => result.current.loadMore());
  await waitFor(() => expect(result.current.error).toBe('History unavailable'));
  expect(result.current.history.map((row) => row.id)).toEqual(['first']);
  act(() => result.current.retry());
  await waitFor(() => expect(result.current.history).toHaveLength(2));
  expect(api.list.mock.calls[2][0].cursor).toBe('page-2');
  const updated = known.map((row) => ({ ...row, updatedAt: '2026-09-06' }));
  rerender({ jobs: updated });
  await waitFor(() => {
    expect(api.list).toHaveBeenCalledTimes(4);
    expect(result.current.loading).toBe(false);
  });
  expect(api.list.mock.calls[3][0].cursor).toBeUndefined();
  expect(result.current.nextCursor).toBe('page-3');
  act(() => result.current.loadMore());
  await waitFor(() => expect(result.current.history).toHaveLength(3));
  expect(api.list.mock.calls[4][0].cursor).toBe('page-3');
  expect(result.current.nextCursor).toBeNull();
  vi.useFakeTimers();
  rerender({ jobs: updated.map((row) => ({ ...row })) });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(150);
  });
  vi.useRealTimers();
  expect(api.list).toHaveBeenCalledTimes(5);
  expect(result.current.history).toHaveLength(3);
  expect(result.current.nextCursor).toBeNull();
});

it('keeps the older position only while the head overlaps and replays a failed live read as live', async () => {
  const headPage = { ...emptyPage, history: [job('first')], nextCursor: 'page-2' };
  const crowd = Array.from({ length: 25 }, (_, index) => job(`crowd-${index}`));
  api.list
    .mockResolvedValueOnce({
      ...headPage,
      history: [job('first'), job('displaced')],
      nextCursor: 'old',
    })
    .mockResolvedValueOnce(headPage)
    .mockResolvedValueOnce({ ...emptyPage, history: [job('older')], nextCursor: 'page-3' })
    .mockRejectedValueOnce(new Error('Offline'))
    .mockResolvedValueOnce(headPage)
    .mockResolvedValueOnce({ ...emptyPage, history: crowd.slice(0, 20), nextCursor: 'crowd-2' });
  const known = [toShellActivityJob(job('active', 'running'))];
  const { result, rerender } = renderHook(({ jobs }) => useJobHistory(jobs, '', ''), {
    initialProps: { jobs: known },
  });
  await waitFor(() => expect(result.current.history).toHaveLength(2));
  // Until someone asks for older jobs, a live head replaces the previous page.
  rerender({ jobs: known.map((row) => ({ ...row, updatedAt: '2026-09-05T12:00:00.000Z' })) });
  await waitFor(() => expect(result.current.nextCursor).toBe('page-2'));
  expect(result.current.history.map((row) => row.id)).toEqual(['first']);
  act(() => result.current.loadMore());
  await waitFor(() => expect(result.current.history).toHaveLength(2));
  expect(result.current.nextCursor).toBe('page-3');

  // A failed live read retries as a live read: the older position does not move back.
  const updated = known.map((row) => ({ ...row, updatedAt: '2026-09-06' }));
  rerender({ jobs: updated });
  await waitFor(() => expect(result.current.error).toBe('Offline'));
  act(() => result.current.retry());
  await waitFor(() => expect(result.current.error).toBeNull());
  expect(api.list.mock.calls[4][0].cursor).toBeUndefined();
  expect(result.current.nextCursor).toBe('page-3');

  // More than a page of jobs ends before the next read: the head no longer overlaps what is
  // loaded, so the position resets and Load older can walk forward through the missing rows.
  rerender({ jobs: updated.map((row) => ({ ...row, updatedAt: '2026-09-07' })) });
  await waitFor(() => {
    expect(api.list).toHaveBeenCalledTimes(6);
    expect(result.current.loading).toBe(false);
    expect(result.current.nextCursor).toBe('crowd-2');
  });
  expect(result.current.history.map((row) => row.id)).toContain('older');
});

it('ignores an old filter response and keeps known open work on a failed first read', async () => {
  let resolveOld!: (value: JobListPage) => void;
  api.list
    .mockImplementationOnce(
      () =>
        new Promise<JobListPage>((done) => {
          resolveOld = done;
        }),
    )
    .mockRejectedValue(new Error('Offline'));
  const known = [toShellActivityJob({ ...job('active', 'running'), workspaceId: 'b' })];
  const { result, rerender } = renderHook(({ workspace }) => useJobHistory(known, workspace, ''), {
    initialProps: { workspace: 'a' },
  });
  act(() => stream.gaps.forEach((callback) => callback()));
  rerender({ workspace: 'b' });
  await waitFor(() => expect(result.current.error).toBe('Offline'));
  await act(async () => resolveOld({ ...emptyPage, history: [job('wrong-filter')] }));
  expect(result.current.history).toEqual([]);
  expect(result.current.open.map((row) => row.id)).toEqual(['active']);
  expect(api.list).toHaveBeenCalledTimes(2);
  expect(stream.close).not.toHaveBeenCalled();
});

it('deduplicates terminal events and never replaces a newer open snapshot with old history', () => {
  const terminal = toShellActivityJob(
    job('active', 'completed', '2026-09-05T00:01:00.000Z'),
    'backend_event',
  );
  const first = mergeJobHistory(
    [],
    { ...emptyPage, history: [job('active', 'completed')] },
    [terminal],
    '',
    '',
  );
  expect(first).toHaveLength(1);
  expect(first[0].updatedAt).toBe(terminal.updatedAt);
  const resumed = { ...emptyPage, open: [job('active', 'running', '2026-09-05T00:02:00.000Z')] };
  expect(mergeJobHistory(first, resumed, [terminal], '', '')).toEqual([]);
});

it('projects new and completed events even when refreshing an existing page fails', async () => {
  api.list
    .mockResolvedValueOnce({ ...emptyPage, open: [job('old-active', 'running')] })
    .mockRejectedValue(new Error('Refresh unavailable'));
  const { result, rerender } = renderHook(({ jobs }) => useJobHistory(jobs, '', ''), {
    initialProps: { jobs: noJobs },
  });
  await waitFor(() => expect(result.current.open).toHaveLength(1));
  rerender({
    jobs: [
      toShellActivityJob(job('new-active', 'queued'), 'backend_event'),
      toShellActivityJob(
        job('old-active', 'completed', '2026-09-05T00:01:00.000Z'),
        'backend_event',
      ),
    ],
  });
  await waitFor(() => expect(result.current.error).toBe('Refresh unavailable'));
  expect(result.current.open.map((row) => row.id)).toEqual(['new-active']);
  expect(result.current.history.map((row) => row.id)).toEqual(['old-active']);
});

it('reconciles older terminal changes after a revision gap with an identical recent summary', async () => {
  const head = { ...emptyPage, history: [job('recent')], nextCursor: 'page-2' };
  const changedCounts = { ...emptyPage.counts, cancelled: 1, failed: 1, history: 2, total: 2 };
  api.list
    .mockResolvedValueOnce(head)
    .mockResolvedValueOnce({ ...emptyPage, history: [job('older')] })
    .mockResolvedValueOnce({ ...head, counts: changedCounts })
    .mockResolvedValueOnce({
      ...emptyPage,
      counts: changedCounts,
      history: [job('older', 'cancelled', '2026-09-05T00:02:00.000Z')],
    });
  const known = [toShellActivityJob(job('recent'))];
  const { result, unmount } = renderHook(() => useJobHistory(known, '', ''));
  await waitFor(() => expect(result.current.history).toHaveLength(1));
  act(() => result.current.loadMore());
  await waitFor(() => expect(result.current.history).toHaveLength(2));
  expect(result.current.nextCursor).toBeNull();
  act(() => stream.gaps.forEach((callback) => callback()));
  await waitFor(() => expect(result.current.nextCursor).toBe('page-2'));
  expect(result.current.page?.counts).toEqual(changedCounts);
  // A gap drops the older rows until their pages are read again: their content may have changed.
  expect(result.current.history.map((row) => row.id)).toEqual(['recent']);
  act(() => result.current.loadMore());
  await waitFor(() =>
    expect(result.current.history.find((row) => row.id === 'older')?.status).toBe('cancelled'),
  );
  expect(api.list.mock.calls[3][0].cursor).toBe('page-2');
  expect(result.current.nextCursor).toBeNull();
  unmount();
  expect(stream.gaps.size).toBe(0);
  expect(stream.close).toHaveBeenCalledOnce();
});
