import { AnimatePresence } from '../../lib/gsapMotion';
import React, { Suspense } from 'react';

import { ErrorBoundary } from '../ErrorBoundary';
import { t } from '../../lib/i18n';
import { LazySurfaceFallback } from '../ui/LazySurfaceFallback';
import type { StudioSystemOverlaysProps } from './types';
import { getMountedSystemSurfaceKeys } from './studioSystemOverlaysUtils';
import { requestStudioSettingsDomain } from '../../lib/studioSettingsDomains';
import { useStudioUpdateGuide } from '../../hooks/useStudioUpdateGuide';
import { useWorkspaceState } from '../../contexts/WorkspaceContext';

const StudioUpdateGuide = React.lazy(() => import('../StudioUpdateGuide'));

const OnboardingWizard = React.lazy(() =>
  import('../onboarding/OnboardingWizard').then((m) => ({ default: m.OnboardingWizard })),
);
const StudioSettingsModal = React.lazy(() =>
  import('../StudioSettingsModal').then((m) => ({ default: m.StudioSettingsModal })),
);

export const StudioSystemOverlays: React.FC<
  StudioSystemOverlaysProps & { updateGuideBlocked: boolean }
> = ({
  updateGuideBlocked,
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
      loadOutputSourceFiles,
      importOutputSourceFiles,
      importAllNewOutputSourceFiles,
    },
    maintenanceDomain,
    libraryDir: settingsLibraryDir,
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
  const { activeWorkspaceId, libraryFilters, setLibraryFilters, setSimilarityRequest } =
    useWorkspaceState();
  const guide = useStudioUpdateGuide(
    onboarding.isReady &&
      !onboarding.isOffline &&
      !updateGuideBlocked &&
      !isOnboardingOpen &&
      !isSettingsModalOpen &&
      !presentSurfaces.length,
  );
  const requestedGuide = React.useRef(false);
  const completed = (key: (typeof mountedSurfaces)[number], open: boolean) => {
    if (!open) setPresentSurfaces((current) => current.filter((value) => value !== key));
    if (!open && key === 'settings' && requestedGuide.current) {
      requestedGuide.current = false;
      guide.open();
    }
  };

  return (
    <AnimatePresence>
      {guide.isOpen ? (
        <ErrorBoundary fallbackMessage={t('errorBoundary.highlights')} onDismiss={guide.close}>
          <Suspense fallback={null}>
            <StudioUpdateGuide
              onClose={guide.close}
              onConfigure={(target) => {
                guide.close();
                if (target === 'similarity') {
                  setLibraryFilters({
                    scope: null,
                    trashWorkspace: null,
                    origin: 'outputs',
                    ...(libraryFilters.sort === 'deleted_desc' ? { sort: 'desc' } : {}),
                  });
                  setSimilarityRequest(activeWorkspaceId);
                  // A request nobody consumed must not open the panel later by itself.
                  window.setTimeout(() => setSimilarityRequest(null), 15_000);
                  openStudioView('studio');
                  return;
                }
                if (target === 'workflows')
                  requestStudioSettingsDomain('extensions', 'codeExtensions');
                else requestStudioSettingsDomain('maintenance', 'duplicates');
                settingsModule.open();
              }}
            />
          </Suspense>
        </ErrorBoundary>
      ) : null}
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
                onboarding.closeForSettings();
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
              onClose={() => {
                closeSettings();
                onboarding.reloadIfNeeded();
              }}
              onOpenNews={() => {
                requestedGuide.current = true;
                closeSettings();
              }}
              onOpenSetup={() => {
                closeSettings();
                onboarding.open({ step: 'welcome' });
              }}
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
              onRefresh={refreshSettings}
              onUpdate={updateSettings}
              onRegisterOutputSource={registerOutputSource}
              onRefreshOutputSources={refreshOutputSources}
              onLoadOutputSourceFiles={loadOutputSourceFiles}
              onImportOutputSourceFiles={importOutputSourceFiles}
              onImportAllNewOutputSourceFiles={importAllNewOutputSourceFiles}
              maintenance={maintenanceDomain}
              onResetStudio={onResetStudio}
              isResettingStudio={isResettingStudio}
            />
          </Suspense>
        </ErrorBoundary>
      ) : null}
    </AnimatePresence>
  );
};
