/** @vitest-environment jsdom */
import React from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { QueuePanel } from './QueuePanel';
import { useJobHistory } from '../hooks/useJobHistory';
import { getStudioJobBatchSummary, markStudioJobFailed } from '../services/studio-api/jobs';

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
    fireEvent.click(screen.getByRole('button', { name: 'Cancel backend job queued' }));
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
    fireEvent.click(screen.getByRole('button', { name: 'Retry backend job failed' }));
    expect(retry).toHaveBeenCalledWith('failed');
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

  it('keeps the recent-result viewer keyboard-contained and closes it with Escape', () => {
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

    const jobsPanel = screen.getByRole('region', { name: 'Jobs' });
    expect(document.activeElement).toBe(jobsPanel);

    fireEvent.click(screen.getByRole('button', { name: 'History' }));
    fireEvent.click(screen.getByText('Recent images · current workspace'));
    fireEvent.click(screen.getByRole('button', { name: 'First result' }));
    const viewer = screen.getByRole('dialog', { name: 'Recent result viewer' });
    expect(viewer).toBeInstanceOf(HTMLDialogElement);
    expect(viewer).toHaveProperty('open', true);
    // jsdom implements neither modal focus nor Escape's default cancel action.
    viewer.focus();
    fireEvent.keyDown(viewer, { key: 'ArrowRight' });
    expect(screen.getByText('2 / 2')).toBeTruthy();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(closePanel).not.toHaveBeenCalled();
    fireEvent(viewer, new Event('cancel', { cancelable: true }));
    expect(screen.queryByRole('dialog', { name: 'Recent result viewer' })).toBeNull();
    expect(closePanel).not.toHaveBeenCalled();
    jobsPanel.focus();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(closePanel).toHaveBeenCalledOnce();
  });
});
