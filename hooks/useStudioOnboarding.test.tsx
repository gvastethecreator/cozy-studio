/** @vitest-environment jsdom */
import React, { act } from 'react';
import { cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import {
  createDefaultOnboardingProgress,
  type EditableStudioSettings,
  type EditableStudioSettingsPatch,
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
const { AgentsStep } = await import('../components/onboarding/steps/AgentsStep');

afterEach(cleanup);

function makeSettings(progress = createDefaultOnboardingProgress()) {
  return {
    language: 'en',
    onboardingProgress: progress,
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
  const saveSettings = vi.fn(async (_patch: EditableStudioSettingsPatch) => true);
  const props = {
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

it('keeps a failed review open, records a later skip and asks before Full control', async () => {
  const settings = makeSettings();
  const { result, saveSettings } = renderOnboarding(settings);
  saveSettings.mockImplementation(async (patch) => {
    Object.assign(settings, patch);
    return true;
  });
  await act(async () => result.current.goTo('workflows'));
  const pending = createDeferred<boolean>();
  let confirmation!: Promise<void>;
  act(() => {
    confirmation = result.current.confirmWorkflows(() => pending.promise);
    result.current.goTo('agents');
  });
  expect(result.current.step).toBe('workflows');
  await act(async () => {
    pending.resolve(false);
    await confirmation;
  });
  expect(result.current.step).toBe('workflows');
  expect(result.current.progress.visited).not.toContain('workflows');
  await act(async () => result.current.confirmWorkflows(async () => true));
  expect(result.current.step).toBe('agents');
  expect(result.current.progress.visited).toContain('workflows');
  expect(result.current.model.steps.workflows.summary).toEqual({ key: 'onboarding.state.done' });
  await act(async () => result.current.goTo('workflows'));
  await act(async () => result.current.advance('skip'));
  expect(result.current.progress.skipped).toContain('workflows');
  expect(result.current.progress.visited).not.toContain('workflows');
  for (const call of saveSettings.mock.calls)
    expect(call[0]).not.toHaveProperty('disabledWorkflowModules');

  saveSettings.mockClear();
  render(<AgentsStep controller={{ ...result.current, setupPrompt: '' }} />);
  const choose = (name: RegExp) =>
    act(async () => fireEvent.click(screen.getByRole('radio', { name })));
  const answer = (name: string) =>
    act(async () => fireEvent.click(screen.getByRole('button', { name })));
  await choose(/^Full control/);
  await answer('Cancel');
  expect(saveSettings).not.toHaveBeenCalled();
  expect(screen.getByRole<HTMLInputElement>('radio', { name: /^Read only/ }).checked).toBe(true);
  await choose(/^Organize/);
  await choose(/^Full control/);
  await answer('Give full control');
  expect(saveSettings.mock.calls).toEqual([[{ mcpAccess: 'organize' }], [{ mcpAccess: 'write' }]]);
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
