import { AnimatePresence } from '../../lib/gsapMotion';
import React, { Suspense, useMemo } from 'react';

import { ErrorBoundary } from '../ErrorBoundary';
import { LazySurfaceFallback } from '../ui/LazySurfaceFallback';
import type { StudioSystemOverlaysProps } from './types';
import { getMountedSystemSurfaceKeys } from './studioSystemOverlaysUtils';
import { useRuntimeLogs } from '../../contexts/RuntimeLogContext';
import { requestStudioSettingsDomain } from '../../lib/studioSettingsDomains';

const DebugPanel = React.lazy(() =>
  import('../DebugPanel').then((m) => ({ default: m.DebugPanel })),
);
const DashboardModal = React.lazy(() =>
  import('../DashboardModal').then((m) => ({ default: m.DashboardModal })),
);
const OnboardingModal = React.lazy(() =>
  import('../OnboardingModal').then((m) => ({ default: m.OnboardingModal })),
);
const StudioSettingsModal = React.lazy(() =>
  import('../StudioSettingsModal').then((m) => ({ default: m.StudioSettingsModal })),
);
const StudioChatPanel = React.lazy(() =>
  import('../StudioChatPanel').then((m) => ({ default: m.StudioChatPanel })),
);

export const StudioSystemOverlays: React.FC<StudioSystemOverlaysProps> = ({
  flags: {
    isDebugPanelOpen,
    isDashboardModalOpen,
    isChatPanelOpen,
    isLoadingSelectedJob,
    isCheckingOnboarding,
    isDesktopRuntime,
    isOnboardingOpen,
    isOnboardingReady,
    isStartingAppServer,
    isSettingsModalOpen,
  },
  closeDebugPanel,
  closeChatPanel,
  mergedLogs: backendMergedLogs,
  closeDashboard,
  visualGroupsCount,
  workspaces,
  studioJobs,
  imagesCount,
  selectedJobDetail,
  onInspectJob,
  onClearSelectedJob,
  onRetryJob,
  handleGenerate,
  isGenerating,
  activeProviderId,
  handleExportLegacyWorkspaceSnapshot,
  apiBase,
  onboardingError,
  onboardingHealth,
  onboardingProbe,
  localCodexSession,
  chatgptUsage,
  readiness,
  closeOnboarding,
  completeOnboarding,
  refreshOnboardingHealth,
  ensureAppServer,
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
    isDebugPanelOpen,
    isDashboardModalOpen,
    isOnboardingOpen,
    isSettingsModalOpen,
    isChatPanelOpen,
  });

  // The registry root must survive the closing transition. It mounts only on first open.
  const [presentSurfaces, setPresentSurfaces] = React.useState(mountedSurfaces);
  if (mountedSurfaces.some((key) => !presentSurfaces.includes(key))) {
    setPresentSurfaces([...new Set([...presentSurfaces, ...mountedSurfaces])]);
  }
  const completed = (key: (typeof mountedSurfaces)[number], open: boolean) => {
    if (!open) setPresentSurfaces((current) => current.filter((value) => value !== key));
  };

  return (
    <AnimatePresence>
      {presentSurfaces.includes('debug') ? (
        <ErrorBoundary fallbackMessage="Could not load studio activity.">
          <Suspense
            fallback={
              <LazySurfaceFallback
                label="Loading activity"
                className="fixed inset-y-0 left-0 z-50 grid w-96 max-w-full place-items-center border-r border-[color:var(--wb-line)] studio-dialog"
              />
            }
          >
            <DebugPanel
              isOpen={isDebugPanelOpen}
              onOpenChangeComplete={(open) => completed('debug', open)}
              onClose={closeDebugPanel}
              logs={mergedLogs}
              workspaces={workspaces}
              studioJobs={studioJobs}
              visualGroupsCount={visualGroupsCount}
              imagesCount={imagesCount}
              selectedJobDetail={selectedJobDetail}
              isLoadingSelectedJob={isLoadingSelectedJob}
              onInspectJob={onInspectJob}
              onClearSelectedJob={onClearSelectedJob}
              onRetryJob={onRetryJob}
            />
          </Suspense>
        </ErrorBoundary>
      ) : null}
      {presentSurfaces.includes('dashboard') ? (
        <ErrorBoundary fallbackMessage="Could not load the dashboard.">
          <Suspense
            fallback={
              <LazySurfaceFallback
                label="Loading dashboard"
                className="fixed inset-0 z-50 grid place-items-center studio-scrim"
              />
            }
          >
            <DashboardModal
              isOpen={isDashboardModalOpen}
              onOpenChangeComplete={(open) => completed('dashboard', open)}
              onClose={closeDashboard}
              imagesCount={imagesCount}
              workspaces={workspaces}
            />
          </Suspense>
        </ErrorBoundary>
      ) : null}
      {presentSurfaces.includes('onboarding') ? (
        <ErrorBoundary fallbackMessage="Could not load setup." onDismiss={closeOnboarding}>
          <Suspense
            fallback={
              <LazySurfaceFallback
                label="Loading setup"
                className="pointer-events-none fixed inset-0 z-50 grid place-items-center studio-scrim"
              />
            }
          >
            <OnboardingModal
              apiBase={apiBase}
              error={onboardingError}
              health={onboardingHealth}
              probe={onboardingProbe}
              localCodexSession={localCodexSession}
              chatgptUsage={chatgptUsage}
              readiness={readiness}
              status={
                isOnboardingReady
                  ? 'ready'
                  : isCheckingOnboarding
                    ? 'checking'
                    : isStartingAppServer
                      ? 'starting'
                      : 'idle'
              }
              isDesktopRuntime={isDesktopRuntime}
              isOpen={isOnboardingOpen}
              onOpenChangeComplete={(open) => completed('onboarding', open)}
              onClose={closeOnboarding}
              onComplete={completeOnboarding}
              onRefresh={refreshOnboardingHealth}
              onStartAppServer={ensureAppServer}
              onOpenSettings={() => {
                requestStudioSettingsDomain('providers');
                settingsModule.open();
                closeOnboarding();
              }}
              onOpenStylePacks={() => {
                requestStudioSettingsDomain('extensions');
                settingsModule.open();
                closeOnboarding();
              }}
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
