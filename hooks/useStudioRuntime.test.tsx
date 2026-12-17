/** @vitest-environment jsdom */
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { HealthResponse } from '../packages/shared/src';
import type { ProviderPausedEventPayload } from '../packages/shared/src/workerContracts';
import { addToastToStore, getToastsSnapshot, removeToastFromStore } from '../contexts/toastStore';
import { useStudioRuntime } from './useStudioRuntime';

const mocks = vi.hoisted(() => ({
  onProviderPaused: null as ((pause: ProviderPausedEventPayload) => void) | null,
  onProviderResumed: null as ((payload: { providerId: string }) => void) | null,
  health: null as HealthResponse | null,
}));

vi.mock('../services/studioEventSource', () => ({
  createStudioEventStream: () => ({
    close: () => {},
    onProviderResumed: (cb: (payload: { providerId: string }) => void) => {
      mocks.onProviderResumed = cb;
      return () => {};
    },
  }),
}));

vi.mock('./useLocalStudioSync', () => ({
  useLocalStudioSync: (opts: { onProviderPaused?: (p: ProviderPausedEventPayload) => void }) => {
    mocks.onProviderPaused = opts.onProviderPaused ?? null;
    return {
      activity: {
        isBackendConnected: true,
        studioJobs: [],
        serverLogs: [],
        activeServerJobCount: 0,
      },
      refreshBackendState: vi.fn(),
    };
  },
}));

vi.mock('./useStudioReadiness', () => ({
  useStudioReadiness: () => ({
    health: mocks.health,
    error: null,
    isRefreshing: false,
    onboardingProbe: null,
    chatgptSession: null,
    refresh: vi.fn(),
  }),
}));

vi.mock('./useStudioOnboarding', () => ({
  useStudioOnboarding: () => ({ apiBase: '', runtime: { isDesktop: false } }),
}));

vi.mock('../lib/onboardingSetupPrompt', () => ({
  buildCozyStudioSetupPrompt: () => '',
}));

vi.mock('../lib/studioReadiness', () => ({
  buildStudioReadinessSnapshot: () => ({}),
}));

vi.mock('../lib/studioDiagnostics', () => ({
  buildStudioDiagnosticsSnapshot: () => ({}),
}));

afterEach(() => {
  cleanup();
  for (const item of getToastsSnapshot()) removeToastFromStore(item.id);
  mocks.health = null;
  mocks.onProviderPaused = null;
  mocks.onProviderResumed = null;
});

function healthSnapshot(checkedAt: string, pausedProviders: Record<string, never> = {}) {
  return {
    checkedAt,
    worker: {
      maxConcurrentJobs: 1,
      activeWorkerCount: 0,
      queuedJobs: 0,
      trackedJobs: 0,
      providerLimits: {},
      activeByProvider: {},
      pausedProviders,
      waiting: [],
      stopping: false,
    },
  } as unknown as HealthResponse;
}

describe('useStudioRuntime pause toast lifecycle', () => {
  it('ignores an older in-flight health snapshot and closes when a newer snapshot shows no pause', () => {
    mocks.health = healthSnapshot('2026-12-16T10:00:00.000Z');
    const addToast = (
      message: string,
      type?: 'info' | 'success' | 'error' | 'warning',
      duration?: number,
    ) => addToastToStore(message, type, duration);

    const { rerender } = renderHook(() =>
      useStudioRuntime({
        logs: [],
        log: () => {},
        addToast,
        shouldAutoOpen: false,
        setup: { settings: null, saveSettings: async () => true, providers: [] },
      }),
    );

    act(() => {
      mocks.onProviderPaused?.({
        providerId: 'grok',
        reason: 'session_rejected',
        message: 'Grok paused.',
        since: '2026-12-16T10:00:05.000Z',
      });
    });
    expect(getToastsSnapshot().map((item) => item.message)).toContain('Grok paused.');

    // An in-flight health snapshot checked BEFORE pause.since arrives late with empty pausedProviders.
    mocks.health = healthSnapshot('2026-12-16T10:00:02.000Z');
    rerender();
    expect(getToastsSnapshot().map((item) => item.message)).toContain('Grok paused.');

    // A fresh health snapshot checked AT/AFTER pause.since with empty pausedProviders closes the toast.
    mocks.health = healthSnapshot('2026-12-16T10:00:06.000Z');
    rerender();
    expect(getToastsSnapshot().map((item) => item.message)).not.toContain('Grok paused.');
  });
});
