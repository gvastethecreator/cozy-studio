/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import type { Job, JobDetailResponse } from '../packages/shared/src';
import { markStudioJobFailed } from '../services/studio-api/jobs';
import { JobInspectorDetail } from './JobInspectorDetail';

vi.mock('../services/studio-api/jobs', () => ({ markStudioJobFailed: vi.fn() }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function reviewJob(): Job {
  return {
    id: 'review-job',
    workspaceId: 'default',
    kind: 'image_generate',
    providerId: 'google',
    sourceSpec: null,
    status: 'needs_review',
    execution: null,
    remoteExecution: { providerId: 'google', phase: 'submitting', startedAt: 1 },
    finalization: null,
    originalPrompt: 'A lantern in the rain',
    expandedPrompt: null,
    finalPromptUsed: 'A lantern in the rain',
    error: null,
    createdAt: '2026-07-18T00:00:00.000Z',
    updatedAt: '2026-07-18T00:00:01.000Z',
    completedAt: null,
  };
}

function detail(): JobDetailResponse {
  const job = reviewJob();
  return {
    job,
    events: [],
    turn: null,
    transcriptEntries: [],
    catalogImages: [],
    metrics: { timings: [], tokenUsage: null, estimatedPromptTokens: 0 },
    traceSummary: {
      providerId: job.providerId,
      model: null,
      task: job.kind,
      status: job.status,
      durationMs: null,
      assetCount: 0,
      tokenUsage: null,
      transcriptPath: null,
      completedAt: null,
    },
  };
}

it('keeps the mark-failed confirmation open and locked while its request is in flight', async () => {
  let settle: (job: Job) => void = () => {
    throw new Error('The mark-failed request did not start.');
  };
  vi.mocked(markStudioJobFailed).mockImplementation(
    () =>
      new Promise<Job>((resolve) => {
        settle = resolve;
      }),
  );
  render(<JobInspectorDetail detail={detail()} />);

  fireEvent.click(screen.getByRole('button', { name: 'Mark as failed' }));
  const dialog = await screen.findByRole('dialog', { name: 'Mark this job as failed?' });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Mark as failed' }));

  expect(markStudioJobFailed).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('dialog', { name: 'Mark this job as failed?' })).toBeTruthy();
  expect(
    within(dialog)
      .getByRole('button', { name: /Marking/ })
      .getAttribute('aria-disabled'),
  ).toBe('true');

  settle(reviewJob());
  await waitFor(() => {
    expect(screen.queryByRole('dialog', { name: 'Mark this job as failed?' })).toBeNull();
  });
});
