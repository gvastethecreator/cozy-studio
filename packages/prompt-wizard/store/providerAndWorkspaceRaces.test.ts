/** @vitest-environment jsdom */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const storage = vi.hoisted(() => ({
  callLibrary: vi.fn(),
  readLibrarySettings: vi.fn(),
  saveLibrarySettings: vi.fn(),
  getWorkspacesFromDB: vi.fn(),
  getTrashItemsFromDB: vi.fn(),
  deleteFromTrash: vi.fn(),
  clearTrashStore: vi.fn(),
}));

vi.mock('../services/storage', () => storage);

import { adoptLibrarySettings, useSettingsStore } from './settingsStore';
import { useUIStore } from './uiStore';
import { useCozyStore } from './cozyStore';
import { useWorkspaceStore } from './workspaceStore';
import type { Workspace } from '../types';

const originalPatchSession = useWorkspaceStore.getState().patchSession;
const originalUpdateSettings = useSettingsStore.getState().updateGlobalSettings;

function deferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  vi.clearAllMocks();
  useWorkspaceStore.setState({
    workspaces: [],
    activeWorkspaceId: null,
    currentSessionId: null,
    patchSession: originalPatchSession,
  });
  useSettingsStore.setState({
    globalSettings: { enableHighFidelity: true },
    settingsStatus: 'idle',
    settingsError: null,
    updateGlobalSettings: originalUpdateSettings,
  });
  useUIStore.setState({ sessionProviders: {}, toasts: [] });
  useCozyStore.setState({ sessionProviders: {} });
  storage.readLibrarySettings.mockResolvedValue({ enableHighFidelity: true });
  storage.saveLibrarySettings.mockImplementation(async (settings) => settings);
  storage.callLibrary.mockImplementation(
    async (_operation: string, input?: unknown) => input ?? null,
  );
});

describe('settings adoption races', () => {
  it('does not overwrite a newer local edit when the first library read finishes', async () => {
    const remote = deferred<Record<string, unknown>>();
    const patchWrite = deferred<unknown>();
    storage.readLibrarySettings.mockReturnValue(remote.promise);
    storage.callLibrary.mockImplementation((operation: string, input?: unknown) => {
      if (operation === 'settings.patch') return patchWrite.promise;
      return Promise.resolve(input ?? null);
    });

    const adopting = adoptLibrarySettings();
    await vi.waitFor(() => expect(storage.readLibrarySettings).toHaveBeenCalled());
    useSettingsStore.getState().updateGlobalSettings({ enableHighFidelity: false });
    await vi.waitFor(() =>
      expect(storage.callLibrary).toHaveBeenCalledWith(
        'settings.patch',
        expect.objectContaining({ enableHighFidelity: false }),
      ),
    );
    remote.resolve({ enableHighFidelity: true });
    await adopting;

    expect(useSettingsStore.getState().globalSettings.enableHighFidelity).toBe(false);
    expect(useSettingsStore.getState().settingsStatus).toBe('ready');
    patchWrite.resolve({ enableHighFidelity: false });
  });
});

describe('provider write races', () => {
  it('keeps the newest analysis provider optimistic while its older save finishes', async () => {
    const writes = [deferred(), deferred()];
    const patchSession = vi
      .fn()
      .mockImplementationOnce(() => writes[0].promise)
      .mockImplementationOnce(() => writes[1].promise);
    useWorkspaceStore.setState({ patchSession });
    const sessionId = 'analysis-race-session';

    const first = useUIStore.getState().setSessionProvider(sessionId, 'claude-code');
    const second = useUIStore.getState().setSessionProvider(sessionId, 'ollama');
    writes[0].resolve();
    await first;

    expect(useUIStore.getState().sessionProviders[sessionId]).toBe('ollama');
    writes[1].resolve();
    await second;
    expect(useUIStore.getState().sessionProviders[sessionId]).toBeUndefined();
  });

  it('keeps the newest image provider optimistic while its older save finishes', async () => {
    const writes = [deferred(), deferred()];
    const patchSession = vi
      .fn()
      .mockImplementationOnce(() => writes[0].promise)
      .mockImplementationOnce(() => writes[1].promise);
    useWorkspaceStore.setState({ patchSession });
    useSettingsStore.setState({ updateGlobalSettings: vi.fn() });
    const sessionId = 'image-race-session';

    const first = useCozyStore.getState().setSessionProvider(sessionId, 'chatgpt');
    const second = useCozyStore.getState().setSessionProvider(sessionId, 'dry_run');
    writes[0].resolve();
    await first;

    expect(useCozyStore.getState().sessionProviders[sessionId]).toBe('dry_run');
    writes[1].resolve();
    await second;
    expect(useCozyStore.getState().sessionProviders[sessionId]).toBeUndefined();
  });
});

describe('inbox creation races', () => {
  it('checks again inside the serialized write so concurrent callers share one inbox', async () => {
    storage.callLibrary.mockImplementation(async (operation: string, input?: unknown) => {
      if (operation !== 'workspace.save') throw new Error(`Unexpected ${operation}`);
      return { ...(input as object), sessions: [] } as unknown as Workspace;
    });

    const [first, second] = await Promise.all([
      useWorkspaceStore.getState().ensureInboxWorkspace(),
      useWorkspaceStore.getState().ensureInboxWorkspace(),
    ]);

    expect(first).toBe(second);
    expect(
      storage.callLibrary.mock.calls.filter(([operation]) => operation === 'workspace.save'),
    ).toHaveLength(1);
  });
});
