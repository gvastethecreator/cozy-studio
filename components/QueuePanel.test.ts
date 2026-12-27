/** @vitest-environment jsdom */
import React from 'react';
import { act, cleanup, fireEvent, render, screen, within, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { QueuePanel as ActivityPanel } from './QueuePanel';
import { useStudioJobsListClearedAt } from '../hooks/useStudioJobsListClearedAt';
import { QueueBatchCard } from './QueueBatchCard';
import { useJobHistory } from '../hooks/useJobHistory';
import type { CatalogImage } from '../packages/shared/src';
import { queryCatalog } from '../services/studio-api/catalog';
import {
  getStudioJobBatchSummary,
  markStudioJobFailed,
  retryStudioJobBatch,
} from '../services/studio-api/jobs';
import { StudioApiError } from '../services/studio-api/http';

vi.mock('../hooks/useJobHistory', () => ({ useJobHistory: vi.fn() }));
vi.mock('../hooks/useWorkerDiagnostics', () => ({
  useWorkerDiagnostics: () => ({ status: null, error: false }),
}));
vi.mock('../services/studio-api/catalog', () => ({
  queryCatalog: vi.fn(async () => ({ images: [], total: 0, hasMore: false })),
}));
vi.mock('../services/studio-api/jobs', () => ({
  getStudioJobBatchSummary: vi.fn(),
  markStudioJobFailed: vi.fn(async () => ({})),
  retryStudioJobBatch: vi.fn(),
}));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  window.sessionStorage.removeItem('cozy-studio-activity-view');
  window.localStorage.removeItem('studio-jobs-history-cleared-at');
  window.localStorage.removeItem('studio-jobs-attention-cleared-at');
});

import { summarizePersistentJobs } from '../lib/persistentJobSummary';
import type { ShellActivityJob } from '../lib/shellActivityJob';

function QueuePanel({
  clearOnStartup,
  ...props
}: Omit<React.ComponentProps<typeof ActivityPanel>, 'jobsList'> & { clearOnStartup?: boolean }) {
  const jobsList = useStudioJobsListClearedAt(clearOnStartup);
  return React.createElement(ActivityPanel, { ...props, jobsList });
}

function job(id: string, status: ShellActivityJob['status']): ShellActivityJob {
  return {
    id,
    workspaceId: 'default',
    kind: 'image_generate',
    providerId: 'codex',
    status,
    execution: null,
    originalPrompt: 'Prompt',
    error: null,
    promptPreview: 'Prompt',
    recipeId: null,
    aspectRatio: '1:1',
    createdAt: '2026-07-18T00:00:00.000Z',
    updatedAt: '2026-07-18T00:00:00.000Z',
    completedAt: status === 'completed' ? '2026-07-18T00:00:01.000Z' : null,
    source: 'backend_summary',
  };
}

describe('summarizePersistentJobs', () => {
  it('projects backend lifecycle states without browser queue state', () => {
    expect(
      summarizePersistentJobs([
        job('queued', 'queued'),
        job('running', 'running'),
        job('completed', 'completed'),
        job('failed', 'failed'),
        job('review', 'needs_review'),
      ]),
    ).toEqual({
      total: 5,
      queued: 1,
      running: 1,
      completed: 1,
      attention: 2,
    });
  });
});

/** Chooses what the list shows, in the filter menu. */
async function show(view: string) {
  fireEvent.click(screen.getByRole('button', { name: 'Filter activity' }));
  fireEvent.click(await screen.findByRole('menuitemradio', { name: new RegExp('^' + view) }));
  await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
}

describe('QueuePanel views', () => {
  it('keeps review backlog separate and preserves job inspection and recovery', async () => {
    const review = Array.from({ length: 25 }, (_, index) => ({
      ...job(`review-${index}`, 'needs_review'),
      batchId: `batch-${index}`,
      originalPrompt: `Review image ${index}`,
    }));
    const queued = { ...job('queued', 'queued'), originalPrompt: 'Queued image' };
    const failed = {
      ...job('failed', 'failed'),
      attempt: 3,
      providerId: 'google' as const,
      originalPrompt: 'Failed image',
    };
    const state: ReturnType<typeof useJobHistory> = {
      key: '',
      page: null,
      open: [queued, ...review],
      history: [failed],
      nextCursor: 'older',
      seenHistoryIds: [],
      loadedOlder: false,
      knownAtRequest: [],
      workspaces: [],
      loading: false,
      error: null,
      loadMore: vi.fn(),
      retry: vi.fn(),
    };
    vi.mocked(useJobHistory).mockReturnValue(state);
    const inspect = vi.fn();
    const retry = vi.fn();
    const cancel = vi.fn();
    const { rerender } = render(
      React.createElement(QueuePanel, {
        onInspectJob: inspect,
        onRetryServerJob: retry,
        onCancelServerJobs: cancel,
      }),
    );
    expect(screen.getByText('Queued image')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel job: Queued image' }));
    expect(cancel).toHaveBeenCalledWith(['queued']);
    // One request in Review leads to the whole Review list, where nothing is asked for again.
    fireEvent.click(screen.getAllByRole('button', { name: 'Review' })[0]!);
    expect(screen.queryByText('Queued image')).toBeNull();
    expect(screen.getAllByRole('article')).toHaveLength(20);
    expect(getStudioJobBatchSummary).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Show more · 20 of 25' }));
    expect(screen.getAllByRole('article')).toHaveLength(25);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select job: Review image 1' }));
    expect(screen.getByText('1 selected')).toBeTruthy();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select all jobs in Review' }));
    fireEvent.click(screen.getByRole('button', { name: 'Mark 25 as failed' }));
    const confirm = screen.getByRole('dialog', { name: 'Mark 25 jobs as failed?', hidden: true });
    await act(async () => {
      fireEvent.click(
        within(confirm).getByRole('button', { name: 'Mark 25 as failed', hidden: true }),
      );
    });
    expect(markStudioJobFailed).toHaveBeenCalledTimes(25);
    expect(vi.mocked(markStudioJobFailed).mock.calls.map(([id]) => id)).toEqual(
      review.map(({ id }) => id),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Inspect job: Review image 0' }));
    expect(inspect).toHaveBeenCalledWith('review-0');
    await show('Failed');
    fireEvent.click(screen.getByRole('button', { name: 'Retry 1 image' }));
    expect(retry).toHaveBeenCalledWith('failed', 3);
    fireEvent.click(screen.getByRole('button', { name: 'Load older jobs' }));
    expect(state.loadMore).toHaveBeenCalledOnce();
    state.error = 'Connection lost';
    await show('In progress');
    rerender(
      React.createElement(QueuePanel, { onInspectJob: inspect, onCancelServerJobs: cancel }),
    );
    expect(screen.getByRole('alert').textContent).toContain('Connection lost');
    expect(screen.getByText('Queued image')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Refresh jobs' }));
    expect(state.retry).toHaveBeenCalledOnce();
  });

  it('keeps cleared review requests hidden after reopening the panel', () => {
    const review = {
      ...job('review-only', 'needs_review'),
      originalPrompt: 'Review image only',
    };
    vi.mocked(useJobHistory).mockReturnValue({
      key: '',
      page: null,
      open: [review],
      history: [],
      nextCursor: null,
      seenHistoryIds: [],
      loadedOlder: false,
      knownAtRequest: [],
      workspaces: [],
      loading: false,
      error: null,
      loadMore: vi.fn(),
      retry: vi.fn(),
    });
    const { unmount } = render(
      React.createElement(QueuePanel, {
        onInspectJob: vi.fn(),
        onCancelServerJobs: vi.fn(),
      }),
    );
    expect(screen.getByText('Review image only')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Clear finished and review jobs' }));
    expect(screen.queryByText('Review image only')).toBeNull();
    unmount();
    render(React.createElement(QueuePanel, { onInspectJob: vi.fn(), onCancelServerJobs: vi.fn() }));
    expect(screen.queryByText('Review image only')).toBeNull();
    expect(screen.getByText('No activity yet')).toBeTruthy();
  });

  it('hides prior finished jobs, preserves later results, and restores history', async () => {
    const state: ReturnType<typeof useJobHistory> = {
      key: '',
      page: null,
      open: [{ ...job('running', 'running'), originalPrompt: 'Future result' }],
      history: [job('failed', 'failed')],
      nextCursor: null,
      seenHistoryIds: ['failed'],
      loadedOlder: false,
      knownAtRequest: [],
      workspaces: [],
      loading: false,
      error: null,
      loadMore: vi.fn(),
      retry: vi.fn(),
    };
    vi.mocked(useJobHistory).mockReturnValue(state);
    const { rerender } = render(
      React.createElement(QueuePanel, {
        onInspectJob: vi.fn(),
        onCancelServerJobs: vi.fn(),
      }),
    );
    expect(screen.getByRole('button', { name: 'Inspect job: Prompt' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Clear finished and review jobs' }));
    expect(screen.queryByRole('button', { name: 'Inspect job: Prompt' })).toBeNull();
    const cutoff = Number(window.localStorage.getItem('studio-jobs-history-cleared-at'));
    const result = {
      ...job('running', 'completed'),
      originalPrompt: 'Future result',
      updatedAt: new Date(cutoff + 1).toISOString(),
    };
    state.open = [];
    state.history.push(result);
    rerender(
      React.createElement(QueuePanel, {
        onInspectJob: vi.fn(),
        onCancelServerJobs: vi.fn(),
      }),
    );
    expect(screen.getByRole('button', { name: 'Inspect job: Future result' })).toBeTruthy();
    state.open = [{ ...result, status: 'needs_review' }];
    state.history.pop();
    rerender(
      React.createElement(QueuePanel, {
        onInspectJob: vi.fn(),
        onCancelServerJobs: vi.fn(),
      }),
    );
    await show('To review');
    expect(screen.getByRole('button', { name: 'Inspect job: Future result' })).toBeTruthy();
    await show('Everything');
    fireEvent.click(screen.getByRole('button', { name: 'Show cleared jobs' }));
    expect(screen.getByRole('button', { name: 'Inspect job: Prompt' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Show cleared jobs' })).toBeNull();
  });

  it('clears finished and review jobs without hiding active jobs and can restore them', () => {
    vi.mocked(useJobHistory).mockReturnValue({
      key: '',
      page: null,
      open: [
        { ...job('running', 'running'), originalPrompt: 'Running image' },
        { ...job('review', 'needs_review'), originalPrompt: 'Review image' },
      ],
      history: [
        { ...job('failed', 'failed'), originalPrompt: 'Failed image' },
        { ...job('completed', 'completed'), originalPrompt: 'Completed image' },
      ],
      nextCursor: null,
      seenHistoryIds: ['failed', 'completed'],
      loadedOlder: false,
      knownAtRequest: [],
      workspaces: [],
      loading: false,
      error: null,
      loadMore: vi.fn(),
      retry: vi.fn(),
    });
    render(
      React.createElement(QueuePanel, {
        clearOnStartup: true,
        onInspectJob: vi.fn(),
        onCancelServerJobs: vi.fn(),
      }),
    );
    expect(screen.queryByText('Review image')).toBeNull();
    expect(screen.queryByText('Failed image')).toBeNull();
    expect(screen.getByText('Completed image')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Show cleared jobs' }));
    expect(screen.getByText('Review image')).toBeTruthy();
    expect(screen.getByText('Failed image')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Clear finished and review jobs' }));
    expect(screen.getByText('Running image')).toBeTruthy();
    expect(screen.queryByText('Review image')).toBeNull();
    expect(screen.queryByText('Completed image')).toBeNull();
    expect(screen.queryByText('Failed image')).toBeNull();
    expect(window.localStorage.getItem('studio-jobs-attention-cleared-at')).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Show cleared jobs' }));
    expect(screen.getByText('Failed image')).toBeTruthy();
    expect(screen.getByText('Completed image')).toBeTruthy();
    expect(screen.getByText('Review image')).toBeTruthy();
  });

  it('takes the focus when it opens and closes with Escape', () => {
    vi.mocked(useJobHistory).mockReturnValue(historyState());
    const onClose = vi.fn();
    render(
      React.createElement(QueuePanel, {
        onInspectJob: vi.fn(),
        onCancelServerJobs: vi.fn(),
        onClose,
      }),
    );
    expect(document.activeElement).toBe(screen.getByRole('region', { name: 'Activity' }));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('keeps bulk mark-failed open while settling and preserves selection changes made meanwhile', async () => {
    const reviews = ['review-a', 'review-b', 'review-c', 'review-d'].map((id) => ({
      ...job(id, 'needs_review'),
      originalPrompt: `Review ${id}`,
    }));
    vi.mocked(useJobHistory).mockReturnValue(historyState({ open: reviews }));
    const settlements = new Map<string, () => void>();
    vi.mocked(markStudioJobFailed).mockImplementation(
      (id) =>
        new Promise((resolve) => {
          settlements.set(id, () => resolve({ id } as never));
        }) as never,
    );
    render(
      React.createElement(QueuePanel, {
        onInspectJob: vi.fn(),
        onCancelServerJobs: vi.fn(),
      }),
    );

    await show('To review');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select all jobs in Review' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select job: Review review-d' }));
    fireEvent.click(screen.getByRole('button', { name: 'Mark 3 as failed' }));
    const dialog = screen.getByRole('dialog', { name: 'Mark 3 jobs as failed?', hidden: true });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Mark 3 as failed', hidden: true }));
    await waitFor(() => expect(markStudioJobFailed).toHaveBeenCalledTimes(1));

    const pendingDialog = screen.getByRole('dialog', {
      name: 'Mark 3 jobs as failed?',
      hidden: true,
    });
    expect(
      within(pendingDialog)
        .getByRole('button', { name: /Marking/, hidden: true })
        .getAttribute('aria-disabled'),
    ).toBe('true');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select job: Review review-d' }));

    settlements.get('review-a')?.();
    await waitFor(() => expect(markStudioJobFailed).toHaveBeenCalledTimes(2));
    settlements.get('review-b')?.();
    await waitFor(() => expect(markStudioJobFailed).toHaveBeenCalledTimes(3));
    settlements.get('review-c')?.();

    await screen.findByText('1 selected');
    expect(
      screen
        .getByRole('checkbox', { name: 'Select job: Review review-d' })
        .getAttribute('aria-checked'),
    ).toBe('true');
  });
});

function historyState(overrides: Partial<ReturnType<typeof useJobHistory>> = {}) {
  return {
    key: '',
    page: null,
    open: [],
    history: [],
    nextCursor: null,
    seenHistoryIds: [],
    loadedOlder: false,
    knownAtRequest: [],
    workspaces: [],
    loading: false,
    error: null,
    loadMore: vi.fn(),
    retry: vi.fn(),
    ...overrides,
  } satisfies ReturnType<typeof useJobHistory>;
}

function batch(id: string, retryable: Array<{ jobId: string; attempt: number }>) {
  return {
    id,
    workspaceId: 'default',
    requestedCount: retryable.length + 1,
    createdAt: '2026-07-18T00:00:00.000Z',
    status: 'partial' as const,
    counts: {
      completed: 1,
      failed: retryable.length,
      queued: 0,
      running: 0,
      cancelled: 0,
      needs_review: 0,
    },
    retryable,
  };
}

describe('QueuePanel batch and rail state', () => {
  it("never sends one batch's retry items to another batch, and drops the card on a 404", async () => {
    vi.mocked(useJobHistory).mockReturnValue(historyState());
    const one = batch('batch-one', [{ jobId: 'job-a', attempt: 1 }]);
    const two = batch('batch-two', [
      { jobId: 'job-b1', attempt: 1 },
      { jobId: 'job-b2', attempt: 1 },
    ]);
    vi.mocked(getStudioJobBatchSummary).mockImplementation((id: string) =>
      Promise.resolve(id === 'batch-one' ? one : two),
    );
    vi.mocked(retryStudioJobBatch).mockRejectedValueOnce(new Error('Network lost'));
    const props = {
      onInspectJob: vi.fn(),
      onCancelServerJobs: vi.fn(),
      serverJobs: [],
    };
    const { rerender } = render(
      React.createElement(QueuePanel, { ...props, link: { kind: 'batch', batchId: 'batch-one' } }),
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Retry failed (1)' }));
    expect(await screen.findByText('Network lost')).toBeTruthy();
    rerender(
      React.createElement(QueuePanel, { ...props, link: { kind: 'batch', batchId: 'batch-two' } }),
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Retry failed (2)' }));
    await waitFor(() => expect(retryStudioJobBatch).toHaveBeenCalledTimes(2));
    expect(vi.mocked(retryStudioJobBatch).mock.calls[1][0]).toBe('batch-two');
    expect(vi.mocked(retryStudioJobBatch).mock.calls[1][1].items).toEqual(two.retryable);

    vi.mocked(getStudioJobBatchSummary).mockImplementation((id: string) =>
      id === 'batch-two'
        ? Promise.reject(new StudioApiError('Not found', { status: 404 }))
        : Promise.resolve(one),
    );
    rerender(
      React.createElement(QueuePanel, {
        ...props,
        serverJobs: [{ ...job('member', 'failed'), batchId: 'batch-two' }],
        link: { kind: 'batch', batchId: 'batch-two' },
      }),
    );
    await waitFor(() => expect(screen.queryByText('Network lost')).toBeNull());
    expect(screen.queryByRole('button', { name: /Retry failed/ })).toBeNull();

    // The bare card isolates batches too, without any key at the usage site.
    cleanup();
    vi.mocked(getStudioJobBatchSummary).mockImplementation((id: string) =>
      Promise.resolve(id === 'batch-one' ? one : two),
    );
    vi.mocked(retryStudioJobBatch).mockClear();
    const bare = render(
      React.createElement(QueueBatchCard, { batchId: 'batch-one', revision: '1' }),
    );
    fireEvent.click(
      await within(bare.container).findByRole('button', { name: 'Retry failed (1)' }),
    );
    await waitFor(() => expect(retryStudioJobBatch).toHaveBeenCalledTimes(1));
    expect(vi.mocked(retryStudioJobBatch).mock.calls[0][0]).toBe('batch-one');
    bare.rerender(React.createElement(QueueBatchCard, { batchId: 'batch-two', revision: '1' }));
    fireEvent.click(
      await within(bare.container).findByRole('button', { name: 'Retry failed (2)' }),
    );
    await waitFor(() => expect(retryStudioJobBatch).toHaveBeenCalledTimes(2));
    expect(vi.mocked(retryStudioJobBatch).mock.calls[1][0]).toBe('batch-two');
    expect(vi.mocked(retryStudioJobBatch).mock.calls[1][1].items).toEqual(two.retryable);

    // A failed re-read keeps the error and the disabled retry while the refresh is pending.
    // Settle the post-retry re-read first so no late dispatch consumes the mock chain.
    await act(async () => {
      await Promise.resolve();
    });
    await act(async () => {
      await Promise.resolve();
    });
    const three = batch('batch-three', [{ jobId: 'job-c1', attempt: 1 }]);
    vi.mocked(getStudioJobBatchSummary).mockReset();
    vi.mocked(getStudioJobBatchSummary)
      .mockImplementationOnce(() => Promise.resolve(three))
      .mockRejectedValueOnce(new Error('Counts unavailable'))
      .mockImplementationOnce(() => new Promise(() => {}));
    bare.rerender(React.createElement(QueueBatchCard, { batchId: 'batch-three', revision: '1' }));
    await within(bare.container).findByRole('button', { name: 'Retry failed (1)' });
    bare.rerender(React.createElement(QueueBatchCard, { batchId: 'batch-three', revision: '2' }));
    fireEvent.click(await within(bare.container).findByRole('button', { name: 'Refresh batch' }));
    expect(within(bare.container).getByText(/Counts unavailable/)).toBeTruthy();
    expect(
      within(bare.container)
        .getByRole('button', { name: 'Retry failed (1)' })
        .hasAttribute('disabled'),
    ).toBe(true);
  });

  it('shows one card per batch and retries only what failed', async () => {
    const jobs = (['completed', 'failed', 'failed', 'needs_review'] as const).map(
      (status, index) => ({
        ...job(`member-${index}`, status),
        batchId: 'batch-mixed',
        originalPrompt: 'A paper dragon',
        error: status === 'completed' ? null : 'The service is off. It answered 503.',
        createdAt: `2026-07-18T00:00:0${index}.000Z`,
      }),
    );
    vi.mocked(useJobHistory).mockReturnValue(
      historyState({ open: [jobs[3]!], history: jobs.slice(0, 3) }),
    );
    const retryable = [
      { jobId: 'member-1', attempt: 1 },
      { jobId: 'member-2', attempt: 1 },
    ];
    const summary = batch('batch-mixed', retryable);
    vi.mocked(getStudioJobBatchSummary).mockResolvedValue({
      ...summary,
      requestedCount: 4,
      counts: { ...summary.counts, needs_review: 1 },
    });
    vi.mocked(queryCatalog).mockResolvedValue({
      images: [{ id: 'image-0', jobId: 'member-0', publicUrl: '/image-0.png' } as CatalogImage],
      total: 1,
      hasMore: false,
    });
    vi.mocked(retryStudioJobBatch).mockResolvedValue({} as never);
    render(React.createElement(QueuePanel, { onInspectJob: vi.fn(), onCancelServerJobs: vi.fn() }));
    const card = within(screen.getByRole('article'));
    expect(await card.findByRole('button', { name: 'Open the image' })).toBeTruthy();
    // One reason for the whole request, in its first sentence.
    expect(card.getAllByText(/The service is off/)).toHaveLength(1);
    expect(card.getByText(/2 of 4 failed/)).toBeTruthy();
    expect(card.getByText('1 to review')).toBeTruthy();
    fireEvent.click(await card.findByRole('button', { name: 'Retry 2 images' }));
    await waitFor(() => expect(retryStudioJobBatch).toHaveBeenCalledOnce());
    expect(vi.mocked(retryStudioJobBatch).mock.calls[0]![1].items).toEqual(retryable);
  });

  it('counts failed jobs from the history counts, not the recent job cap', () => {
    const completed = Array.from({ length: 20 }, (_, index) => job(`done-${index}`, 'completed'));
    vi.mocked(useJobHistory).mockReturnValue(
      historyState({
        page: {
          open: [],
          history: [],
          nextCursor: null,
          globalOpenCount: 0,
          workspaces: [],
          counts: {
            queued: 0,
            running: 0,
            needs_review: 0,
            completed: 20,
            failed: 25,
            cancelled: 0,
            open: 0,
            history: 45,
            total: 45,
          },
        },
      }),
    );
    render(
      React.createElement(QueuePanel, {
        serverJobs: completed,
        onInspectJob: vi.fn(),
        onCancelServerJobs: vi.fn(),
      }),
    );
    fireEvent.click(screen.getByRole('button', { name: '25 older failures' }));
    expect(screen.getByRole('button', { name: 'Remove filter: Failed' })).toBeTruthy();
  });
});
