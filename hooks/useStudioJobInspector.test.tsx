/** @vitest-environment jsdom */
import { act, renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { toShellActivityJob } from '../lib/shellActivityJob';
import { useStudioJobInspector } from './useStudioJobInspector';

const read = vi.hoisted(() => vi.fn());
vi.mock('../services/studio-api/jobs', () => ({ getStudioJobDetail: read }));

it('keeps detail through progress and retries a failed selection without resubmitting a job', async () => {
  const detail = { job: { id: 'one' } };
  const update = Promise.withResolvers<unknown>();
  read
    .mockResolvedValueOnce(detail)
    .mockReturnValueOnce(update.promise)
    .mockRejectedValueOnce(new Error('Offline'))
    .mockResolvedValueOnce({ job: { id: 'two' } });
  const addToast = vi.fn();
  const job = toShellActivityJob({
    id: 'one',
    kind: 'image_generate',
    status: 'running',
    providerId: 'codex',
    workspaceId: 'a',
    recipeId: null,
    aspectRatio: null,
    promptPreview: 'First job',
    execution: null,
    error: null,
    createdAt: '2026-01-01',
    updatedAt: '2026-01-01',
    completedAt: null,
  });
  const { result, rerender, unmount } = renderHook(
    (updatedAt) => useStudioJobInspector({ studioJobs: [{ ...job, updatedAt }], addToast }),
    { initialProps: job.updatedAt },
  );
  await act(async () => result.current.inspectStudioJob('one'));
  rerender('2026-01-02');
  expect(read).toHaveBeenCalledTimes(2);
  expect(result.current.selectedJobDetail).toBe(detail);
  await act(async () => result.current.inspectStudioJob('two'));
  await act(async () => update.resolve(detail));
  expect(result.current.selectedJobDetail).toBeNull();
  expect(result.current.selectedStudioJobId).toBe('two');
  expect(result.current.isLoadingSelectedJob).toBe(false);
  await act(async () => result.current.inspectStudioJob('two'));
  expect(result.current.selectedJobDetail?.job.id).toBe('two');
  unmount();
});
