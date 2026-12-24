import { AnimatePresence } from '../../lib/gsapMotion';
import React, { Suspense } from 'react';

import { ErrorBoundary } from '../ErrorBoundary';
import { t } from '../../lib/i18n';
import { LazySurfaceFallback } from '../ui/LazySurfaceFallback';
import type { StudioSystemOverlaysProps } from './types';
import { getMountedSystemSurfaceKeys } from './studioSystemOverlaysUtils';
import { requestStudioSettingsDomain } from '../../lib/studioSettingsDomains';
import { openStudioUpdateGuide, useStudioUpdateGuide } from '../../hooks/useStudioUpdateGuide';

const StudioUpdateGuide = React.lazy(() => import('../StudioUpdateGuide'));

const OnboardingWizard = React.lazy(() =>
  import('../onboarding/OnboardingWizard').then((m) => ({ default: m.OnboardingWizard })),
);
const StudioSettingsModal = React.lazy(() =>
  import('../StudioSettingsModal').then((m) => ({ default: m.StudioSettingsModal })),
);

export const StudioUpdateGuideHost: React.FC<{
  ready: boolean;
  openStudioView: StudioSystemOverlaysProps['openStudioView'];
  openSettings: () => void;
}> = ({ ready, openSettings }) => {
  const guide = useStudioUpdateGuide(ready);
  return (
    <AnimatePresence>
      {guide.isOpen ? (
        <ErrorBoundary
          key="update-guide"
          fallbackMessage={t('errorBoundary.highlights')}
          onDismiss={guide.close}
        >
          <Suspense fallback={null}>
            <StudioUpdateGuide
              onClose={guide.close}
              onConfigure={(target) => {
                guide.close();
                if (target === 'workflows')
                  requestStudioSettingsDomain('extensions', 'codeExtensions');
                else requestStudioSettingsDomain('maintenance', 'duplicates');
                openSettings();
              }}
            />
          </Suspense>
        </ErrorBoundary>
      ) : null}
    </AnimatePresence>
  );
};

export const StudioSystemOverlays: React.FC<StudioSystemOverlaysProps> = ({
  flags: { isOnboardingOpen, isSettingsModalOpen },
  handleExportLegacyWorkspaceSnapshot,
  onboarding,
  openStudioView,
  settingsModule,
}) => {
  const {
    close: closeSettings,
    settingsDomain: {
      settings,
      error: settingsError,
      retryError,
      isLoading: isLoadingSettings,
      isSaving: isSavingSettings,
      refresh: refreshSettings,
      update: updateSettings,
    },
    providerDomain: {
      capabilities: providerCapabilities,
      runtimePreflight: providerRuntimePreflight,
    },
    outputSourcesDomain: {
      outputSources,
      outputSourceFiles,
      isLoadingOutputSources,
      loadingOutputSourceFiles,
      isRegisteringOutputSource,
      importingOutputSources,
      refreshOutputSources,
      registerOutputSource,
      removeOutputSource,
      loadOutputSourceFiles,
      importOutputSourceFiles,
      importAllNewOutputSourceFiles,
    },
    maintenanceDomain,
    libraryDir: settingsLibraryDir,
    onRequestDeleteWorkspace,
    onRequestEmptyTrash,
    onResetStudio,
    isResettingStudio,
  } = settingsModule;

  const mountedSurfaces = getMountedSystemSurfaceKeys({
    isOnboardingOpen,
    isSettingsModalOpen,
  });

  // The registry root must survive the closing transition. It mounts only on first open.
  const [presentSurfaces, setPresentSurfaces] = React.useState(mountedSurfaces);
  const presentSurfaceSet = new Set(presentSurfaces);
  if (mountedSurfaces.some((key) => !presentSurfaceSet.has(key))) {
    setPresentSurfaces([...new Set([...presentSurfaces, ...mountedSurfaces])]);
  }
  const completed = (key: (typeof mountedSurfaces)[number], open: boolean) => {
    if (!open) setPresentSurfaces((current) => current.filter((value) => value !== key));
  };

  return (
    <AnimatePresence>
      {presentSurfaces.includes('onboarding') ? (
        <ErrorBoundary fallbackMessage={t('errorBoundary.setup')} onDismiss={onboarding.close}>
          <Suspense
            fallback={
              <LazySurfaceFallback
                label={t('ui.loading.setup')}
                className="pointer-events-none fixed inset-0 z-50 grid place-items-center studio-scrim"
              />
            }
          >
            <OnboardingWizard
              controller={onboarding}
              onOpenChangeComplete={(open) => completed('onboarding', open)}
              onOpenSettings={(section) => {
                requestStudioSettingsDomain(section);
                settingsModule.open();
                onboarding.close();
              }}
              onOpenStudioView={openStudioView}
            />
          </Suspense>
        </ErrorBoundary>
      ) : null}
      {presentSurfaces.includes('settings') ? (
        <ErrorBoundary fallbackMessage={t('errorBoundary.settings')} onDismiss={closeSettings}>
          <Suspense
            fallback={
              <LazySurfaceFallback
                label={t('ui.loading.settings')}
                className="fixed inset-0 z-50 grid place-items-center studio-scrim"
              />
            }
          >
            <StudioSettingsModal
              onExportLegacyWorkspaceSnapshot={handleExportLegacyWorkspaceSnapshot}
              isOpen={isSettingsModalOpen}
              onOpenChangeComplete={(open) => completed('settings', open)}
              onClose={closeSettings}
              onOpenNews={() => {
                closeSettings();
                openStudioUpdateGuide();
              }}
              onOpenSetup={() => {
                closeSettings();
                // Finished, it starts again; half way, it goes on where it was.
                onboarding.open(onboarding.model.leftCount > 0 ? undefined : { step: 'welcome' });
              }}
              setupStepsLeft={onboarding.isReady ? onboarding.model.leftCount : null}
              settings={settings}
              libraryDir={settingsLibraryDir}
              isLoading={isLoadingSettings}
              isSaving={isSavingSettings}
              providerCapabilities={providerCapabilities}
              providerRuntimePreflight={providerRuntimePreflight}
              outputSources={outputSources}
              outputSourceFiles={outputSourceFiles}
              isLoadingOutputSources={isLoadingOutputSources}
              loadingOutputSourceFiles={loadingOutputSourceFiles}
              isRegisteringOutputSource={isRegisteringOutputSource}
              importingOutputSources={importingOutputSources}
              error={settingsError}
              onRetryError={retryError}
              onRefresh={refreshSettings}
              onUpdate={updateSettings}
              onRegisterOutputSource={registerOutputSource}
              onRemoveOutputSource={removeOutputSource}
              onRefreshOutputSources={refreshOutputSources}
              onLoadOutputSourceFiles={loadOutputSourceFiles}
              onImportOutputSourceFiles={importOutputSourceFiles}
              onImportAllNewOutputSourceFiles={importAllNewOutputSourceFiles}
              maintenance={maintenanceDomain}
              onRequestDeleteWorkspace={onRequestDeleteWorkspace}
              onRequestEmptyTrash={onRequestEmptyTrash}
              onResetStudio={onResetStudio}
              isResettingStudio={isResettingStudio}
            />
          </Suspense>
        </ErrorBoundary>
      ) : null}
    </AnimatePresence>
  );
};
