/** @vitest-environment jsdom */
import React, { act } from 'react';
import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import {
  createDefaultOnboardingProgress,
  type EditableStudioSettings,
} from '../packages/shared/src';

vi.mock('../components/settings/SubscriptionAuthControls', () => ({
  useSubscriptionAuth: () => ({ status: null, isLoadingStatus: false }),
}));
vi.mock('../services/studio-api/extensions', () => ({
  requestDefaultStylePack: vi.fn(async () => ({})),
}));
vi.mock('../services/studio-api/http', () => ({
  getStudioApiBase: () => 'http://127.0.0.1:9',
  studioOfflineMessage: () => 'offline',
}));
vi.mock('../services/studio-api/outputSources', () => ({
  getExternalOutputSources: vi.fn(async () => ({ sources: [] })),
}));
vi.mock('../services/studioRuntime', () => ({
  resolveStudioRuntime: () => ({ isDesktop: false }),
}));
vi.mock('../lib/installedStylePackRegistry', () => ({
  getInstalledStylePacksVersion: () => 0,
  hasRegisteredInstalledStylePacks: () => true,
}));
vi.mock('../lib/installedStylePacks', () => ({
  INSTALLED_STYLE_PACK_SUMMARIES: [],
  reloadInstalledStylePacks: vi.fn(async () => {}),
  subscribeInstalledStylePacks: () => () => {},
}));
vi.mock('./useDefaultStylePack', () => ({
  useDefaultStylePack: () => null,
}));
vi.mock('./useLibrarySetup', () => ({
  useLibrarySetup: () => ({ status: 'idle', stage: null, log: [], error: null, create: vi.fn() }),
}));
const { useStudioOnboarding } = await import('./useStudioOnboarding');

afterEach(cleanup);

function makeSettings(progress = createDefaultOnboardingProgress()) {
  return {
    language: 'en',
    onboardingProgress: progress,
    disabledWorkflowModules: [],
    updatedAt: '2026-12-18T00:00:00.000Z',
  } as unknown as EditableStudioSettings;
}

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

function renderOnboarding(initialSettings: EditableStudioSettings) {
  const saveSettings = vi.fn(async () => true);
  const props = {
    addToast: vi.fn(),
    shouldAutoOpen: false,
    health: null,
    probe: null,
    healthError: null,
    isCheckingHealth: false,
    refreshHealth: vi.fn(async () => {}),
    chatgptUsage: null,
    saveSettings,
    providers: [],
  };
  const view = renderHook(({ settings }) => useStudioOnboarding({ ...props, settings }), {
    initialProps: { settings: initialSettings },
  });
  return { ...view, saveSettings };
}

it('skip after going back drops the step from visited so the skip counts', async () => {
  const { result } = renderOnboarding(makeSettings());
  act(() => result.current.advance('done'));
  expect(result.current.progress.visited).toContain('welcome');
  act(() => result.current.goTo('welcome'));
  act(() => result.current.advance('skip'));
  expect(result.current.progress.skipped).toContain('welcome');
  expect(result.current.progress.visited).not.toContain('welcome');
});

it('adopts fresh server progress after a reset instead of keeping the finished local copy', async () => {
  const first = makeSettings();
  const { result, rerender } = renderOnboarding(first);
  act(() => result.current.finish());
  expect(result.current.progress.finishedAt).not.toBeNull();
  // The save lands: the server echo reaches the page, still finished.
  const echoed = makeSettings(result.current.progress);
  await act(async () => {
    rerender({ settings: echoed });
    await Promise.resolve();
  });
  expect(result.current.progress.finishedAt).not.toBeNull();
  // Reset Studio wipes the Library; a resync brings fresh default progress.
  await act(async () => {
    rerender({ settings: makeSettings() });
    await Promise.resolve();
  });
  expect(result.current.progress.finishedAt).toBeNull();
});

it('keeps local progress while its save is still in flight', async () => {
  const first = makeSettings();
  let resolveSave!: (ok: boolean) => void;
  const saveSettings = vi.fn(() => new Promise<boolean>((resolve) => (resolveSave = resolve)));
  const props = {
    addToast: vi.fn(),
    shouldAutoOpen: false,
    health: null,
    probe: null,
    healthError: null,
    isCheckingHealth: false,
    refreshHealth: vi.fn(async () => {}),
    chatgptUsage: null,
    saveSettings,
    providers: [] as never[],
  };
  const { result, rerender } = renderHook(
    ({ settings }) => useStudioOnboarding({ ...props, settings }),
    { initialProps: { settings: first } },
  );
  act(() => result.current.finish());
  expect(result.current.progress.finishedAt).not.toBeNull();
  // A slower settings read from before the save lands must not undo the click.
  await act(async () => {
    rerender({ settings: makeSettings() });
    await Promise.resolve();
  });
  expect(result.current.progress.finishedAt).not.toBeNull();
  await act(async () => {
    resolveSave(true);
    await Promise.resolve();
  });
});

it('drops the workflow draft when its save fails so a close does not reload for nothing', async () => {
  const first = makeSettings();
  const saveSettings = vi.fn(async () => false);
  const props = {
    addToast: vi.fn(),
    shouldAutoOpen: false,
    health: null,
    probe: null,
    healthError: null,
    isCheckingHealth: false,
    refreshHealth: vi.fn(async () => {}),
    chatgptUsage: null,
    saveSettings,
    providers: [] as never[],
  };
  const { result } = renderHook(({ settings }) => useStudioOnboarding({ ...props, settings }), {
    initialProps: { settings: first },
  });
  act(() => result.current.workflows.setEnabled('sprite-atlas', false));
  expect(result.current.workflows.needsReload).toBe(true);
  // The save settles with a failure: nothing changed on the server, nothing to reload for.
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
  expect(result.current.workflows.needsReload).toBe(false);
});

it.each(['close', 'finish'] as const)(
  'does not schedule a reload when a workflow save fails after %s',
  async (action) => {
    const first = makeSettings();
    let resolveSave!: (saved: boolean) => void;
    const saveSettings = vi
      .fn(async () => true)
      .mockImplementationOnce(
        () =>
          new Promise<boolean>((resolve) => {
            resolveSave = resolve;
          }),
      );
    const props = {
      addToast: vi.fn(),
      shouldAutoOpen: false,
      health: null,
      probe: null,
      healthError: null,
      isCheckingHealth: false,
      refreshHealth: vi.fn(async () => {}),
      chatgptUsage: null,
      saveSettings,
      providers: [] as never[],
    };
    const { result } = renderHook(({ settings }) => useStudioOnboarding({ ...props, settings }), {
      initialProps: { settings: first },
    });
    act(() => result.current.workflows.setEnabled('sprite-atlas', false));
    const timeoutSpy = vi
      .spyOn(window, 'setTimeout')
      .mockImplementation(() => 0 as unknown as ReturnType<typeof window.setTimeout>);
    try {
      act(() => result.current[action]());
      await act(async () => {
        resolveSave(false);
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(props.addToast).not.toHaveBeenCalled();
      expect(timeoutSpy.mock.calls.filter(([, delay]) => delay === 600)).toHaveLength(0);
    } finally {
      timeoutSpy.mockRestore();
    }
  },
);

it('keeps the workflow draft after a successful save so the reload still happens', async () => {
  const first = makeSettings();
  const saveSettings = vi.fn(async () => true);
  const props = {
    addToast: vi.fn(),
    shouldAutoOpen: false,
    health: null,
    probe: null,
    healthError: null,
    isCheckingHealth: false,
    refreshHealth: vi.fn(async () => {}),
    chatgptUsage: null,
    saveSettings,
    providers: [] as never[],
  };
  const { result, rerender } = renderHook(
    ({ settings }) => useStudioOnboarding({ ...props, settings }),
    { initialProps: { settings: first } },
  );
  act(() => result.current.workflows.setEnabled('sprite-atlas', false));
  // The server echo lands with the module disabled, matching the draft.
  const echoed = makeSettings();
  (echoed as { disabledWorkflowModules: string[] }).disabledWorkflowModules = ['sprite-atlas'];
  await act(async () => {
    rerender({ settings: echoed });
    await Promise.resolve();
  });
  expect(result.current.workflows.needsReload).toBe(true);
  vi.useFakeTimers();
  try {
    saveSettings.mockResolvedValueOnce(false);
    await act(async () => result.current.finish());
    expect(props.addToast).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(1);
  } finally {
    vi.useRealTimers();
  }
});

it('ignores a stale quiet Comfy answer after a newer probe answer', async () => {
  const outputSources = await import('../services/studio-api/outputSources');
  const getExternalOutputSources = vi.mocked(outputSources.getExternalOutputSources);
  const quiet = createDeferred<never>();
  const probing = createDeferred<never>();
  getExternalOutputSources.mockImplementation(
    (options) => (options?.probe ? probing.promise : quiet.promise) as never,
  );
  const { result } = renderOnboarding(makeSettings());
  await act(async () => {
    void result.current.comfy.refresh(true);
    await Promise.resolve();
  });
  expect(getExternalOutputSources).toHaveBeenCalledTimes(2);
  const fresh = { fresh: true } as never;
  const stale = { stale: true } as never;
  await act(async () => {
    probing.resolve(fresh);
    await Promise.resolve();
    await Promise.resolve();
  });
  expect(result.current.comfy.data).toBe(fresh);
  await act(async () => {
    quiet.resolve(stale);
    await Promise.resolve();
    await Promise.resolve();
  });
  expect(result.current.comfy.data).toBe(fresh);
});
