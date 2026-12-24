import { useEffect, useMemo } from 'react';

import {
  buildSettingsSurfaceModule,
  shouldHydrateSettingsSurface,
  type BuildSettingsSurfaceModuleArgs,
  type SettingsSurfaceModule,
} from '../lib/settingsSurface';

export interface UseSettingsSurfaceArgs extends BuildSettingsSurfaceModuleArgs {
  isOpen: boolean;
}

export function useSettingsSurface({
  isOpen,
  close,
  open,
  settingsDomain,
  providerDomain,
  outputSourcesDomain,
  maintenanceDomain,
  libraryDir,
  fallbackLibraryDir,
  onRequestDeleteWorkspace,
  onRequestEmptyTrash,
  onResetStudio,
  isResettingStudio,
}: UseSettingsSurfaceArgs): SettingsSurfaceModule {
  useEffect(() => {
    if (!shouldHydrateSettingsSurface(isOpen)) return;
    void settingsDomain.refresh();
  }, [isOpen, settingsDomain.refresh]);

  return useMemo(
    () =>
      buildSettingsSurfaceModule({
        close,
        open,
        settingsDomain,
        providerDomain,
        outputSourcesDomain,
        maintenanceDomain,
        libraryDir,
        fallbackLibraryDir,
        onRequestDeleteWorkspace,
        onRequestEmptyTrash,
        onResetStudio,
        isResettingStudio,
      }),
    [
      close,
      open,
      fallbackLibraryDir,
      isResettingStudio,
      libraryDir,
      maintenanceDomain,
      onRequestDeleteWorkspace,
      onRequestEmptyTrash,
      onResetStudio,
      outputSourcesDomain,
      providerDomain,
      settingsDomain,
    ],
  );
}
