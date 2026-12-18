/** @vitest-environment jsdom */
import React, { act } from 'react';
import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

const streamClose = vi.hoisted(() => vi.fn());
vi.mock('../services/studioEventSource', () => ({
  createStudioEventStream: () => ({
    onOnboardingStage: () => {},
    onLogAdded: () => {},
    close: streamClose,
  }),
}));
const runtimeApi = vi.hoisted(() => ({ setup: vi.fn() }));
vi.mock('../services/studio-api/runtime', () => ({
  runOnboardingSetup: runtimeApi.setup,
}));
vi.mock('../lib/onboardingInAppSetup', () => ({
  buildInAppSetupRequest: () => ({ consent: true }),
}));
const { useLibrarySetup } = await import('./useLibrarySetup');

afterEach(cleanup);

it('does not fail the finished library creation when saving or refreshing fails', async () => {
  streamClose.mockClear();
  runtimeApi.setup.mockResolvedValue({ ok: true });
  const saveSettings = vi.fn(async () => {
    throw new Error('save offline');
  });
  const refresh = vi.fn(async () => {
    throw new Error('health offline');
  });
  const { result } = renderHook(() => useLibrarySetup({ apiBase: '', saveSettings, refresh }));
  await act(async () => {
    await result.current.create({
      libraryPath: 'D:/Lib',
      imagesPath: 'D:/Images',
      confirmCloudSync: false,
    });
  });
  expect(result.current.status).not.toBe('failed');
  expect(saveSettings).toHaveBeenCalledWith({ outputDirectory: 'D:/Images' });
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(streamClose).toHaveBeenCalled();
});

it('closes the event stream when the component unmounts mid-create', async () => {
  streamClose.mockClear();
  runtimeApi.setup.mockReturnValue(new Promise(() => {}));
  const { result, unmount } = renderHook(() =>
    useLibrarySetup({ apiBase: '', saveSettings: async () => true, refresh: async () => {} }),
  );
  act(() => {
    void result.current.create({ libraryPath: 'D:/Lib', imagesPath: '', confirmCloudSync: false });
  });
  await act(async () => {
    await Promise.resolve();
  });
  unmount();
  expect(streamClose).toHaveBeenCalled();
});
