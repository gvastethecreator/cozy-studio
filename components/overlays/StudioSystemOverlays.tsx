import { AnimatePresence } from '../../lib/gsapMotion';
import React, { Suspense, useMemo } from 'react';

import { ErrorBoundary } from '../ErrorBoundary';
import { LazySurfaceFallback } from '../ui/LazySurfaceFallback';
import type { StudioSystemOverlaysProps } from './types';
import { getMountedSystemSurfaceKeys } from './studioSystemOverlaysUtils';
import { useRuntimeLogs } from '../../contexts/RuntimeLogContext';
import { requestStudioSettingsDomain } from '../../lib/studioSettingsDomains';

const OnboardingWizard = React.lazy(() =>
  import('../onboarding/OnboardingWizard').then((m) => ({ default: m.OnboardingWizard })),
);
const StudioSettingsModal = React.lazy(() =>
  import('../StudioSettingsModal').then((m) => ({ default: m.StudioSettingsModal })),
);
const StudioChatPanel = React.lazy(() =>
  import('../StudioChatPanel').then((m) => ({ default: m.StudioChatPanel })),
);

export const StudioSystemOverlays: React.FC<StudioSystemOverlaysProps> = ({
  flags: { isChatPanelOpen, isOnboardingOpen, isSettingsModalOpen },
  closeChatPanel,
  mergedLogs: backendMergedLogs,
  workspaces,
  studioJobs,
  handleGenerate,
  isGenerating,
  activeProviderId,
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

  // Client session logs subscribe here only — not in useStudioShell — so log
  // updates do not invalidate workspace/header chrome.
  const { logs: clientSessionLogs } = useRuntimeLogs();
  const mergedLogs = useMemo(() => {
    return [...backendMergedLogs, ...clientSessionLogs]
      .sort((a, b) => b.timestamp - a.timestamp)
      .slice(0, 100);
  }, [backendMergedLogs, clientSessionLogs]);

  const mountedSurfaces = getMountedSystemSurfaceKeys({
    isOnboardingOpen,
    isSettingsModalOpen,
    isChatPanelOpen,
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
        <ErrorBoundary fallbackMessage="Could not load setup." onDismiss={onboarding.close}>
          <Suspense
            fallback={
              <LazySurfaceFallback
                label="Loading setup"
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
        <ErrorBoundary fallbackMessage="Could not load studio settings." onDismiss={closeSettings}>
          <Suspense
            fallback={
              <LazySurfaceFallback
                label="Loading settings"
                className="fixed inset-0 z-50 grid place-items-center studio-scrim"
              />
            }
          >
            <StudioSettingsModal
              onExportLegacyWorkspaceSnapshot={handleExportLegacyWorkspaceSnapshot}
              isOpen={isSettingsModalOpen}
              onOpenChangeComplete={(open) => completed('settings', open)}
              onClose={closeSettings}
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
      {presentSurfaces.includes('chat') ? (
        <ErrorBoundary fallbackMessage="Could not load Codex chat.">
          <Suspense
            fallback={
              <LazySurfaceFallback
                label="Loading chat"
                className="fixed inset-0 z-50 grid place-items-center studio-scrim"
              />
            }
          >
            <StudioChatPanel
              isOpen={isChatPanelOpen}
              onOpenChangeComplete={(open) => completed('chat', open)}
              onClose={closeChatPanel}
              onGenerate={handleGenerate}
              isGenerating={isGenerating}
              providerId={activeProviderId}
              studioJobs={studioJobs}
              logs={mergedLogs}
            />
          </Suspense>
        </ErrorBoundary>
      ) : null}
    </AnimatePresence>
  );
};
