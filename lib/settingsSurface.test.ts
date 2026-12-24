import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { buildSettingsSurfaceModule, shouldHydrateSettingsSurface } from './settingsSurface';

const noop = () => {};
const noopAsync = async () => {};

function createSettingsSurfaceArgs() {
  return {
    close: noop,
    open: noop,
    settingsDomain: {
      settings: null,
      error: null,
      isLoading: false,
      isSaving: false,
      refresh: noopAsync,
      update: noopAsync,
    },
    providerDomain: {
      capabilities: null,
      runtimePreflight: null,
    },
    outputSourcesDomain: {
      outputSources: null,
      outputSourceFiles: {},
      isLoadingOutputSources: false,
      loadingOutputSourceFiles: {},
      isRegisteringOutputSource: false,
      importingOutputSources: {},
      registerOutputSource: noopAsync,
      removeOutputSource: noopAsync,
      loadOutputSourceFiles: noopAsync,
      importOutputSourceFiles: noopAsync,
    },
    maintenanceDomain: {
      audit: null,
      thumbnailBackfillResult: null,
      isLoadingAudit: false,
      runningAction: null,
      refreshAudit: noopAsync,
      compactStorage: async () => null,
      backfillThumbnails: async () => null,
      pruneToolingLogs: noopAsync,
    },
    libraryDir: null,
    fallbackLibraryDir: 'D:/Studio Library',
    onRequestDeleteWorkspace: noopAsync,
    onRequestEmptyTrash: noopAsync,
    onResetStudio: noopAsync,
    isResettingStudio: false,
  };
}

describe('settingsSurface', () => {
  it('owns open-time hydration intent', () => {
    expect(shouldHydrateSettingsSurface(false)).toBe(false);
    expect(shouldHydrateSettingsSurface(true)).toBe(true);
  });

  it('hydrates from the stable refresh command instead of the changing domain object', () => {
    const source = readFileSync(
      fileURLToPath(new URL('../hooks/useSettingsSurface.ts', import.meta.url)),
      'utf8',
    );

    expect(source).toContain('[isOpen, settingsDomain.refresh]');
    expect(source).not.toContain('[isOpen, settingsDomain]');
  });

  it('materializes the settings overlay module with library fallback', () => {
    const args = createSettingsSurfaceArgs();
    const module = buildSettingsSurfaceModule(args);

    expect(module.libraryDir).toBe('D:/Studio Library');
    expect(module.settingsDomain).toBe(args.settingsDomain);
    expect(module.providerDomain).toBe(args.providerDomain);
    expect(module.outputSourcesDomain).toBe(args.outputSourcesDomain);
    expect(module.maintenanceDomain).toBe(args.maintenanceDomain);
  });
});
