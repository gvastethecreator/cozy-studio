/** @vitest-environment jsdom */
import React from 'react';
import { act, cleanup, fireEvent, render, screen, within, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { QueuePanel } from './QueuePanel';
import { QueueBatchCard } from './QueueBatchCard';
import { useJobHistory } from '../hooks/useJobHistory';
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
vi.mock('../services/studio-api/jobs', () => ({
  getStudioJobBatchSummary: vi.fn(),
  markStudioJobFailed: vi.fn(async () => ({})),
  retryStudioJobBatch: vi.fn(),
}));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  window.sessionStorage.removeItem('cozy-studio-jobs-view');
  window.localStorage.removeItem('studio-jobs-history-cleared-at');
  window.localStorage.removeItem('studio-jobs-attention-cleared-at');
});

import { summarizePersistentJobs } from '../lib/persistentJobSummary';
import type { ShellActivityJob } from '../lib/shellActivityJob';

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
        onCancelServerJob: cancel,
      }),
    );
    expect(screen.getByText('Queued image')).toBeTruthy();
    expect(screen.queryByText('Review image 0')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel job: Queued image' }));
    expect(cancel).toHaveBeenCalledWith('queued');
    fireEvent.click(screen.getByRole('button', { name: /Review\s*25/ }));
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
    fireEvent.click(
      within(confirm).getByRole('button', { name: 'Mark 25 as failed', hidden: true }),
    );
    await vi.waitFor(() => expect(markStudioJobFailed).toHaveBeenCalledTimes(25));
    expect(vi.mocked(markStudioJobFailed).mock.calls.map(([id]) => id)).toEqual(
      review.map(({ id }) => id),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Inspect job: Review image 0' }));
    expect(inspect).toHaveBeenCalledWith('review-0');
    fireEvent.click(screen.getByRole('button', { name: 'History' }));
    fireEvent.click(screen.getByRole('button', { name: 'Retry job: Failed image' }));
    expect(retry).toHaveBeenCalledWith('failed', 3);
    fireEvent.click(screen.getByRole('button', { name: 'Load older jobs' }));
    expect(state.loadMore).toHaveBeenCalledOnce();
    state.error = 'Connection lost';
    fireEvent.click(screen.getByRole('button', { name: /Active\s*1/ }));
    rerender(React.createElement(QueuePanel, { onInspectJob: inspect, onCancelServerJob: cancel }));
    expect(screen.getByRole('alert').textContent).toContain('Connection lost');
    expect(screen.getByText('Queued image')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Refresh jobs' }));
    expect(state.retry).toHaveBeenCalledOnce();
  });

  it('opens Review when nothing is running and jobs need a decision', () => {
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
      knownAtRequest: [],
      workspaces: [],
      loading: false,
      error: null,
      loadMore: vi.fn(),
      retry: vi.fn(),
    });
    render(
      React.createElement(QueuePanel, {
        onInspectJob: vi.fn(),
        onCancelServerJob: vi.fn(),
      }),
    );
    expect(screen.getByRole('button', { name: /Review\s*1/ }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    expect(screen.getByText('Review image only')).toBeTruthy();
    expect(screen.queryByText('1 need review')).toBeNull();
    expect(screen.queryByText('No jobs running or queued')).toBeNull();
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
        onCancelServerJob: vi.fn(),
      }),
    );
    expect(screen.getByText('Review image only')).toBeTruthy();
    expect(screen.queryByLabelText('Job list options')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Clear finished and review jobs' }));
    expect(screen.queryByText('Review image only')).toBeNull();
    unmount();
    render(React.createElement(QueuePanel, { onInspectJob: vi.fn(), onCancelServerJob: vi.fn() }));
    fireEvent.click(screen.getByRole('button', { name: /Review\s*0/ }));
    expect(screen.queryByText('Review image only')).toBeNull();
  });

  it('hides prior finished jobs, preserves later results, and restores history', () => {
    const state: ReturnType<typeof useJobHistory> = {
      key: '',
      page: null,
      open: [{ ...job('running', 'running'), originalPrompt: 'Future result' }],
      history: [job('failed', 'failed')],
      nextCursor: null,
      seenHistoryIds: ['failed'],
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
        onCancelServerJob: vi.fn(),
      }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'History' }));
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
        onCancelServerJob: vi.fn(),
      }),
    );
    expect(screen.getByRole('button', { name: 'Inspect job: Future result' })).toBeTruthy();
    state.open = [{ ...result, status: 'needs_review' }];
    state.history.pop();
    rerender(
      React.createElement(QueuePanel, {
        onInspectJob: vi.fn(),
        onCancelServerJob: vi.fn(),
      }),
    );
    fireEvent.click(screen.getByRole('button', { name: /Review\s*1/ }));
    expect(screen.getByRole('button', { name: 'Inspect job: Future result' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Show cleared jobs' }));
    fireEvent.click(screen.getByRole('button', { name: 'History' }));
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
      knownAtRequest: [],
      workspaces: [],
      loading: false,
      error: null,
      loadMore: vi.fn(),
      retry: vi.fn(),
    });
    render(
      React.createElement(QueuePanel, {
        onInspectJob: vi.fn(),
        onCancelServerJob: vi.fn(),
      }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Clear finished and review jobs' }));
    expect(screen.getByText('Running image')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Review\s*0/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'History' }));
    expect(screen.queryByText('Completed image')).toBeNull();
    expect(screen.queryByText('Failed image')).toBeNull();
    expect(window.localStorage.getItem('studio-jobs-attention-cleared-at')).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Show cleared jobs' }));
    expect(screen.getByText('Failed image')).toBeTruthy();
    expect(screen.getByText('Completed image')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Review\s*1/ }));
    expect(screen.getByText('Review image')).toBeTruthy();
  });

  it('keeps the recent-result viewer keyboard-contained and closes it with Escape', async () => {
    vi.mocked(useJobHistory).mockReturnValue({
      key: '',
      page: null,
      open: [],
      history: [],
      nextCursor: null,
      seenHistoryIds: [],
      knownAtRequest: [],
      workspaces: [],
      loading: false,
      error: null,
      loadMore: vi.fn(),
      retry: vi.fn(),
    });
    const closePanel = vi.fn();
    render(
      React.createElement(QueuePanel, {
        results: [
          {
            id: 'first',
            src: '/first.png',
            fullSrc: '/first.png',
            prompt: 'First result',
            jobId: null,
            recipeId: null,
            createdAt: '',
          },
          {
            id: 'second',
            src: '/second.png',
            fullSrc: '/second.png',
            prompt: 'Second result',
            jobId: null,
            recipeId: null,
            createdAt: '',
          },
        ],
        onInspectJob: vi.fn(),
        onCancelServerJob: vi.fn(),
        onClose: closePanel,
      }),
    );

    const jobsPanel = screen.getByRole('region', { name: 'Activity' });
    expect(document.activeElement).toBe(jobsPanel);

    fireEvent.click(screen.getByRole('button', { name: 'History' }));
    fireEvent.click(screen.getByText('Recent images · current workspace'));
    fireEvent.click(screen.getByRole('button', { name: 'First result' }));
    const viewer = screen.getByRole('dialog', { name: 'Recent result viewer' });
    expect(viewer.getAttribute('aria-modal')).toBe('true');
    expect(viewer.hasAttribute('data-open')).toBe(true);
    viewer.focus();
    fireEvent.keyDown(viewer, { key: 'ArrowRight' });
    expect(screen.getByText('2 / 2')).toBeTruthy();
    fireEvent.keyDown(viewer, { key: 'Escape' });
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Recent result viewer' })).toBeNull(),
    );
    expect(closePanel).not.toHaveBeenCalled();
    jobsPanel.focus();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(closePanel).toHaveBeenCalledOnce();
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
        onCancelServerJob: vi.fn(),
      }),
    );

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
    knownAtRequest: [],
    workspaces: [],
    loading: false,
    error: null,
    loadMore: vi.fn(),
    retry: vi.fn(),
    ...overrides,
  } as ReturnType<typeof useJobHistory>;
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
      onCancelServerJob: vi.fn(),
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

  it('reads a saved History view as Active in the rail', async () => {
    window.sessionStorage.setItem('cozy-studio-jobs-view', 'history');
    vi.mocked(useJobHistory).mockReturnValue(
      historyState({ open: [{ ...job('active', 'running'), originalPrompt: 'Rail image' }] }),
    );
    render(
      React.createElement(QueuePanel, {
        mode: 'rail',
        onInspectJob: vi.fn(),
        onCancelServerJob: vi.fn(),
      }),
    );
    expect(screen.getByRole('button', { name: /Active/ }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    expect(await screen.findByText('Rail image')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'History' })).toBeNull();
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
        onCancelServerJob: vi.fn(),
      }),
    );
    const tab = screen.getByRole('button', { name: /Failed\s*25/ });
    expect(tab.getAttribute('aria-pressed')).toBe('true');
  });
});
