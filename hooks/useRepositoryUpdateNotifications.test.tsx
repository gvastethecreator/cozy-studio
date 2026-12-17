/** @vitest-environment jsdom */
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useRepositoryUpdateNotifications } from './useRepositoryUpdateNotifications';
import { useRepositoryUpdateStatus } from './useRepositoryUpdateStatus';
import {
  claimStudioUpdateGuide,
  rememberAppliedCommit,
  studioUpdateGuide,
} from '../lib/studioUpdateGuide';

const api = vi.hoisted(() => ({
  check: vi.fn(),
  status: vi.fn(),
  pending: vi.fn(() => null as { instanceId: string; startedAt: number } | null),
  forget: vi.fn(),
}));
vi.mock('../services/studio-api/updates', () => ({
  checkRepositoryUpdates: api.check,
  getRepositoryUpdateStatus: api.status,
  readPendingStudioRestart: api.pending,
  forgetStudioRestart: api.forget,
}));
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
  api.pending.mockReturnValue(null);
});

const checked = (behind: number, latestCommit: string) => ({
  phase: 'idle',
  checkedAt: '2026-11-01T00:00:00.000Z',
  behind,
  latestCommit,
  error: null,
});

it('polls startup update status into the shared store without emitting toasts when hourly checks are off', async () => {
  vi.useFakeTimers();
  api.status
    .mockResolvedValueOnce({
      phase: 'checking',
      checkedAt: null,
      behind: 0,
      latestCommit: null,
      error: null,
    })
    .mockResolvedValue(checked(2, 'first'));
  const addToast = vi.fn();
  const { result } = renderHook(() => {
    useRepositoryUpdateNotifications(false, addToast);
    return useRepositoryUpdateStatus();
  });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(result.current.status?.phase).toBe('checking');
  expect(addToast).not.toHaveBeenCalled();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(3000);
  });
  expect(result.current.status).toMatchObject({ behind: 2, latestCommit: 'first' });
  expect(addToast).not.toHaveBeenCalled();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(60 * 1000);
  });
  expect(api.status).toHaveBeenCalledTimes(2);
  expect(api.check).not.toHaveBeenCalled();
});

it('adds hourly checks when enabled, refreshes shared status, and stops when disabled', async () => {
  vi.useFakeTimers();
  api.status.mockResolvedValue(checked(2, 'first'));
  api.check.mockResolvedValue(checked(2, 'first'));
  const addToast = vi.fn();
  const { result, rerender } = renderHook(
    ({ enabled }) => {
      useRepositoryUpdateNotifications(enabled, addToast);
      return useRepositoryUpdateStatus();
    },
    { initialProps: { enabled: true } },
  );
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(result.current.status).toMatchObject({ behind: 2, latestCommit: 'first' });
  expect(addToast).not.toHaveBeenCalled();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(60 * 60 * 1000);
  });
  expect(api.check).toHaveBeenCalledTimes(1);
  expect(addToast).not.toHaveBeenCalled();
  api.status.mockResolvedValue(checked(3, 'second'));
  api.check.mockResolvedValue(checked(3, 'second'));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(60 * 60 * 1000);
  });
  expect(api.check).toHaveBeenCalledTimes(2);
  expect(result.current.status).toMatchObject({ behind: 3, latestCommit: 'second' });
  expect(addToast).not.toHaveBeenCalled();
  rerender({ enabled: false });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(60 * 60 * 1000);
  });
  expect(api.check).toHaveBeenCalledTimes(2);
});

it('populates release version status without toast and reports pending restart errors', async () => {
  vi.useFakeTimers();
  api.status.mockResolvedValue({
    ...checked(1, 'digest'),
    source: 'release',
    channel: 'releases',
    instanceId: 'new-process',
    currentVersion: studioUpdateGuide.version,
    latestVersion: '0.1.2',
  });
  const addToast = vi.fn();
  const { result, unmount } = renderHook(() => {
    useRepositoryUpdateNotifications(false, addToast);
    return useRepositoryUpdateStatus();
  });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(result.current.status).toMatchObject({
    source: 'release',
    channel: 'releases',
    latestVersion: '0.1.2',
  });
  expect(addToast).not.toHaveBeenCalled();
  const installed = result.current.status!;
  const portable = { ...installed, phase: 'error' as const, installedOnStartup: true };
  const git = { ...installed, source: 'git' as const, currentCommit: 'new-head' };
  try {
    expect(claimStudioUpdateGuide(installed)).toBe(false);
    localStorage.removeItem('cozy-studio-installed-release');
    expect(claimStudioUpdateGuide({ ...portable, phase: 'restarting' })).toBe(false);
    expect(claimStudioUpdateGuide(portable)).toBe(true);
    expect(claimStudioUpdateGuide(portable)).toBe(false);
    localStorage.setItem('cozy-studio-installed-release', JSON.stringify({ version: '99.0.0' }));
    expect(claimStudioUpdateGuide(portable)).toBe(false);

    // Another tab observes this process first. Only the reconnecting tab has a receipt.
    expect(claimStudioUpdateGuide(git)).toBe(false);
    rememberAppliedCommit(git.instanceId, 'unexpected');
    expect(claimStudioUpdateGuide(git)).toBe(false);
    rememberAppliedCommit(git.instanceId, 'new-head');
    expect(claimStudioUpdateGuide(git)).toBe(true);
    expect(claimStudioUpdateGuide(git)).toBe(false);
  } finally {
    localStorage.removeItem('cozy-studio-installed-release');
    localStorage.removeItem('cozy-studio-installed-git');
    sessionStorage.removeItem('cozy-studio-applied-commit');
  }
  unmount();

  api.pending.mockReturnValue({ instanceId: 'inst-1', startedAt: Date.now() });
  api.status.mockResolvedValue({
    ...checked(1, 'digest'),
    instanceId: 'inst-1',
    phase: 'error',
    error: 'Update verification failed.',
  });
  renderHook(() => useRepositoryUpdateNotifications(false, addToast));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(api.forget).toHaveBeenCalledTimes(1);
  expect(addToast).toHaveBeenCalledWith('Update verification failed.', 'error');
});

it('keeps one fast poll for all callers and drops a request error once the status is good', async () => {
  vi.useFakeTimers();
  api.status.mockResolvedValue(checked(0, 'same'));
  const { result, unmount } = renderHook(() => {
    useRepositoryUpdateStatus();
    return useRepositoryUpdateStatus();
  });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
  const idleTimers = vi.getTimerCount();

  api.status.mockResolvedValue({ ...checked(0, 'same'), phase: 'updating' });
  await act(async () => {
    await result.current.refresh();
  });
  // Two callers share one interval; each used to start its own.
  expect(vi.getTimerCount()).toBe(idleTimers + 1);

  api.check.mockRejectedValue(new Error('Update failed'));
  await act(async () => {
    await result.current.check().catch(() => undefined);
  });
  expect(result.current.error).toBe('Update failed');
  expect(result.current.action).toBe('idle');
  api.status.mockResolvedValue(checked(0, 'same'));
  await act(async () => {
    await result.current.refresh();
  });
  expect(result.current.error).toBeNull();
  expect(vi.getTimerCount()).toBe(idleTimers);
  unmount();
});
