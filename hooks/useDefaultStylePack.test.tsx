/** @vitest-environment jsdom */
import React, { act } from 'react';
import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const extensionsApi = vi.hoisted(() => ({ getState: vi.fn() }));
vi.mock('../services/studio-api/extensions', () => ({
  getDefaultStylePackState: extensionsApi.getState,
  requestDefaultStylePack: vi.fn(),
}));
const { useDefaultStylePack } = await import('./useDefaultStylePack');

beforeEach(() => {
  vi.useFakeTimers();
  extensionsApi.getState.mockReset();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it('keeps polling after a dropped poll instead of freezing on installing', async () => {
  extensionsApi.getState
    .mockResolvedValueOnce({ state: 'installing' })
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValue({ state: 'installed' });
  const { result } = renderHook(() => useDefaultStylePack(true));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(result.current).toEqual({ state: 'installing' });
  // The first retry poll fails. Polling must survive it.
  await act(async () => {
    await vi.advanceTimersByTimeAsync(2100);
  });
  expect(extensionsApi.getState).toHaveBeenCalledTimes(2);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(30_000);
  });
  expect(result.current).toEqual({ state: 'installed' });
});
