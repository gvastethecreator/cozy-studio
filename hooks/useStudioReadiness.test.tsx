/** @vitest-environment jsdom */
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import type { StudioRuntimeSnapshotResponse } from '../packages/shared/src';

const runtimeApi = vi.hoisted(() => ({
  getSnapshot: vi.fn(),
  refresh: vi.fn(),
}));
vi.mock('../services/studio-api/runtime', () => ({
  getStudioRuntimeSnapshot: runtimeApi.getSnapshot,
  refreshStudioReadiness: runtimeApi.refresh,
}));
vi.mock('../lib/startupBootstrapCache', () => ({
  getBootstrapRuntimeSnapshot: () => null,
}));
const { useStudioReadiness } = await import('./useStudioReadiness');

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

function snapshot(marker: string) {
  return {
    health: { marker },
    onboarding: null,
    readiness: { marker },
  } as unknown as StudioRuntimeSnapshotResponse;
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it('does not let a slow passive snapshot overwrite a newer manual snapshot', async () => {
  const passiveRefresh = createDeferred<unknown>();
  const manualRefresh = createDeferred<unknown>();
  const passiveSnapshot = createDeferred<StudioRuntimeSnapshotResponse>();
  const manualSnapshot = createDeferred<StudioRuntimeSnapshotResponse>();
  runtimeApi.refresh.mockImplementation(({ force }: { force?: boolean }) =>
    force ? manualRefresh.promise : passiveRefresh.promise,
  );
  runtimeApi.getSnapshot.mockImplementation(({ bypassCache }: { bypassCache?: boolean }) =>
    bypassCache ? manualSnapshot.promise : passiveSnapshot.promise,
  );

  const { result } = renderHook(() => useStudioReadiness(60_000));
  expect(runtimeApi.refresh).toHaveBeenCalledTimes(1);

  let manualPromise!: Promise<StudioRuntimeSnapshotResponse>;
  await act(async () => {
    manualPromise = result.current.refresh();
  });
  expect(runtimeApi.refresh).toHaveBeenCalledTimes(2);

  await act(async () => {
    manualRefresh.resolve({});
    await Promise.resolve();
  });
  const fresh = snapshot('fresh');
  await act(async () => {
    manualSnapshot.resolve(fresh);
    await manualPromise;
  });
  expect(result.current.health).toBe(fresh.health);

  await act(async () => {
    passiveRefresh.resolve({});
    await Promise.resolve();
  });
  await act(async () => {
    passiveSnapshot.resolve(snapshot('stale'));
    await Promise.resolve();
  });

  expect(result.current.health).toBe(fresh.health);
});
