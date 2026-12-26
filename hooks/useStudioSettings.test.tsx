/** @vitest-environment jsdom */
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { createDefaultEditableStudioSettings } from '../packages/shared/src';
import { useStudioSettings } from './useStudioSettings';

const api = vi.hoisted(() => ({
  settings: vi.fn(),
  update: vi.fn(),
  capabilities: vi.fn(),
  preflight: vi.fn(),
  sources: vi.fn(),
}));
vi.mock('../services/studio-api/settings', () => ({
  getEditableStudioSettings: api.settings,
  updateEditableStudioSettings: api.update,
}));
vi.mock('../services/studio-api/providers', () => ({
  getGenerationProviderCapabilities: api.capabilities,
  getGenerationProviderRuntimePreflight: api.preflight,
  invalidateGenerationProviderReads: vi.fn(),
}));
vi.mock('./useComfyServer', () => ({ useComfyServer: () => null }));
vi.mock('../services/studio-api/outputSources', () => ({
  getExternalOutputSources: api.sources,
  importExternalOutputSourceFiles: vi.fn(),
  listExternalOutputSourceFiles: vi.fn(),
  registerExternalOutputSource: vi.fn(),
}));
vi.mock('../services/studioEventSource', () => ({
  createStudioEventStream: () => ({ onAuthUpdated: () => () => {}, close: () => {} }),
}));
vi.mock('../services/studio-api/maintenance', () => ({
  getStorageMaintenanceAudit: vi.fn(async () => ({ checkedAt: 'now' })),
  pruneToolingLogsMaintenance: vi.fn(async () => ({ pruned: 0, retainPerTask: 20 })),
  runStorageCompactMaintenance: vi.fn(),
  runThumbnailBackfillMaintenance: vi.fn(),
}));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

it('keeps loaded settings and confirms a saved PATCH when provider diagnostics fail', async () => {
  const settings = createDefaultEditableStudioSettings();
  api.settings.mockResolvedValue(settings);
  api.capabilities.mockResolvedValue({ providers: [] });
  api.preflight.mockRejectedValue(new Error('Diagnostic offline'));
  api.sources.mockResolvedValue({ registry: { sources: [] }, candidates: [] });
  const saved = { ...settings, commandCenterCompactMode: true };
  api.update.mockResolvedValue(saved);
  const addToast = vi.fn();
  const { result } = renderHook(() => useStudioSettings({ addToast }));
  await waitFor(() => expect(result.current.data.settingsDomain.isLoading).toBe(false));
  expect(result.current.data.settingsDomain.settings).toEqual(settings);
  expect(result.current.data.settingsDomain.error).toContain('Diagnostic offline');
  await act(async () => {
    await result.current.data.settingsDomain.update({ commandCenterCompactMode: true });
  });
  expect(result.current.data.settingsDomain.settings).toEqual(saved);
  // Settings shows the result of its own changes.
  expect(addToast).not.toHaveBeenCalled();
});

it('does not let an older settings read replace a confirmed save', async () => {
  const settings = createDefaultEditableStudioSettings();
  let resolveOld!: (value: typeof settings) => void;
  api.settings.mockImplementation(
    () =>
      new Promise((done) => {
        resolveOld = done;
      }),
  );
  api.capabilities.mockResolvedValue({ providers: [] });
  api.preflight.mockResolvedValue({ providers: [] });
  api.sources.mockResolvedValue({ registry: { sources: [] }, candidates: [] });
  const saved = { ...settings, commandCenterCompactMode: true };
  api.update.mockResolvedValue(saved);
  const { result } = renderHook(() => useStudioSettings());
  await act(async () => {
    await result.current.data.settingsDomain.update({ commandCenterCompactMode: true });
  });
  await act(async () => {
    resolveOld(settings);
  });
  expect(result.current.data.settingsDomain.settings).toEqual(saved);
});

it('serializes a full save and a patch instead of overwriting settings concurrently', async () => {
  const settings = createDefaultEditableStudioSettings();
  api.settings.mockResolvedValue(settings);
  api.capabilities.mockResolvedValue({ providers: [] });
  api.preflight.mockResolvedValue({ providers: [] });
  api.sources.mockResolvedValue({ registry: { sources: [] }, candidates: [] });
  let concurrent = 0;
  let maxConcurrent = 0;
  api.update.mockImplementation(async () => {
    concurrent += 1;
    maxConcurrent = Math.max(maxConcurrent, concurrent);
    await new Promise((resolve) => setTimeout(resolve, 15));
    concurrent -= 1;
    return settings;
  });
  const { result } = renderHook(() => useStudioSettings());
  await waitFor(() => expect(result.current.data.settingsDomain.isLoading).toBe(false));
  await act(async () => {
    const patched = result.current.data.settingsDomain.patch({ commandCenterCompactMode: true });
    const saved = result.current.data.settingsDomain.update({ notifyOnUpdates: true });
    await Promise.all([patched, saved]);
  });
  expect(maxConcurrent).toBe(1);
});

it('keeps a settings save error when a maintenance refresh finishes', async () => {
  const settings = createDefaultEditableStudioSettings();
  api.settings.mockResolvedValue(settings);
  api.capabilities.mockResolvedValue({ providers: [] });
  api.preflight.mockResolvedValue({ providers: [] });
  api.sources.mockResolvedValue({ registry: { sources: [] }, candidates: [] });
  api.update.mockRejectedValue(new Error('Save refused'));
  const { result } = renderHook(() => useStudioSettings());
  await waitFor(() => expect(result.current.data.settingsDomain.isLoading).toBe(false));
  await act(async () => {
    await expect(
      result.current.data.settingsDomain.update({ notifyOnUpdates: true }),
    ).rejects.toThrow('Save refused');
    expect(await result.current.data.settingsDomain.patch({ notifyOnUpdates: true })).toBe(false);
  });
  expect(result.current.data.settingsDomain.error).toContain('Save refused');
  await act(async () => {
    await result.current.data.maintenanceDomain.refreshAudit();
  });
  expect(result.current.data.settingsDomain.error).toContain('Save refused');
  await act(async () => {
    await result.current.data.settingsDomain.refresh();
  });
  expect(result.current.data.settingsDomain.error).toContain('Save refused');
  // A successful response that omits the requested permission is not a saved folder.
  api.update.mockResolvedValueOnce(settings);
  await act(async () => {
    await expect(
      result.current.data.settingsDomain.update({ mcpAllowedImportRoots: ['C:/References'] }),
    ).rejects.toThrow();
  });
  api.update.mockResolvedValueOnce({ ...settings, notifyOnUpdates: true });
  await act(async () => {
    await result.current.data.settingsDomain.patch({ notifyOnUpdates: true });
  });
  expect(result.current.data.settingsDomain.error).toBeNull();
});

it('ignores a second maintenance action while one is running', async () => {
  const settings = createDefaultEditableStudioSettings();
  api.settings.mockResolvedValue(settings);
  api.capabilities.mockResolvedValue({ providers: [] });
  api.preflight.mockResolvedValue({ providers: [] });
  api.sources.mockResolvedValue({ registry: { sources: [] }, candidates: [] });
  const maintenance = await import('../services/studio-api/maintenance');
  const compact = vi.mocked(maintenance.runStorageCompactMaintenance);
  const prune = vi.mocked(maintenance.pruneToolingLogsMaintenance);
  let release!: () => void;
  compact.mockImplementation(
    () =>
      new Promise((resolve) => {
        release = () => resolve({ mode: 'dry-run' } as never);
      }),
  );
  const { result } = renderHook(() => useStudioSettings());
  await waitFor(() => expect(result.current.data.settingsDomain.isLoading).toBe(false));
  await act(async () => {
    const running = result.current.data.maintenanceDomain.compactStorage();
    const overlapping = result.current.data.maintenanceDomain.pruneToolingLogs({});
    release();
    await Promise.all([running, overlapping]);
  });
  expect(compact).toHaveBeenCalledTimes(1);
  expect(prune).not.toHaveBeenCalled();
});
