import { useCallback, useEffect, useRef } from 'react';

import type { LogEntry, Toast } from '../types';
import type {
  EditableStudioSettings,
  EditableStudioSettingsPatch,
  GenerationProviderCapability,
} from '../packages/shared/src';
import type { ProviderPausedEventPayload } from '../packages/shared/src/workerContracts';
import { getToastsSnapshot, removeToastFromStore } from '../contexts/toastStore';
import { createStudioEventStream } from '../services/studioEventSource';
import { buildCozyStudioSetupPrompt } from '../lib/onboardingSetupPrompt';
import { buildStudioReadinessSnapshot } from '../lib/studioReadiness';
import { buildStudioDiagnosticsSnapshot } from '../lib/studioDiagnostics';
import { useLocalStudioSync } from './useLocalStudioSync';
import { useStudioOnboarding, type StudioOnboardingController } from './useStudioOnboarding';
import { useStudioReadiness } from './useStudioReadiness';
import type { CatalogRefreshScope } from '../lib/catalogOperationResult';
import { t } from '../lib/i18n';
import { localizedServerText } from '../lib/serverText';

interface UseStudioRuntimeProps {
  logs: LogEntry[];
  log: (message: string) => void;
  addToast: (message: string, type?: Toast['type'] | 'warning', duration?: number) => void;
  shouldAutoOpen: boolean;
  setup: {
    settings: EditableStudioSettings | null;
    saveSettings: (patch: EditableStudioSettingsPatch) => Promise<boolean>;
    providers: readonly GenerationProviderCapability[];
  };
  onCatalogChanged?: (scope?: CatalogRefreshScope) => void;
}

/**
 * Studio Runtime Orchestrator — React hook that wires the full local-backend
 * lifecycle (readiness, diagnostics, onboarding, session verification, and
 * local studio sync) into a single consumer API consumed by `useStudioShell`.
 *
 * @file hooks/useStudioRuntime.ts
 *
 * This is a REACT ORCHESTRATOR. It depends on multiple sub-hooks and takes
 * external state sinks as props.
 *
 * DO NOT confuse with services/studioRuntime.ts, which is a STATIC CONFIG
 * ADAPTER that only resolves the backend API base and desktop-vs-web runtime kind.
 */
export function useStudioRuntime({
  logs,
  log,
  addToast,
  shouldAutoOpen,
  setup,
  onCatalogChanged,
}: UseStudioRuntimeProps) {
  const pausedToastsRef = useRef(new Map<string, { id: string; sinceMs: number }>());
  const dismissProviderPauseToast = useCallback((providerId: string) => {
    const entry = pausedToastsRef.current.get(providerId);
    if (!entry) return;
    pausedToastsRef.current.delete(providerId);
    removeToastFromStore(entry.id);
  }, []);
  const handleProviderPaused = useCallback(
    (pause: ProviderPausedEventPayload) => {
      dismissProviderPauseToast(pause.providerId);
      const message = localizedServerText(pause.messageText, pause.message);
      addToast(message, 'warning', 0);
      const created = [...getToastsSnapshot()]
        .reverse()
        .find((item) => item.message === message && item.type === 'warning');
      if (created) {
        pausedToastsRef.current.set(pause.providerId, {
          id: created.id,
          sinceMs: Date.parse(pause.since),
        });
      }
    },
    [addToast, dismissProviderPauseToast],
  );
  const sync = useLocalStudioSync({
    logs,
    log,
    onCatalogChanged,
    // Stays until dismissed or until the worker resumes the paused provider.
    onProviderPaused: handleProviderPaused,
  });
  const readinessState = useStudioReadiness();
  useEffect(() => {
    const stream = createStudioEventStream();
    const unsubscribe =
      stream.onProviderResumed?.((payload) => {
        dismissProviderPauseToast(payload.providerId);
      }) ?? (() => {});
    return () => {
      unsubscribe();
      stream.close();
    };
  }, [dismissProviderPauseToast]);
  useEffect(() => {
    const paused = readinessState.health?.worker?.pausedProviders;
    const checkedAtMs = readinessState.health?.checkedAt
      ? Date.parse(readinessState.health.checkedAt)
      : Number.NaN;
    if (!paused || !Number.isFinite(checkedAtMs)) return;
    for (const [providerId, entry] of [...pausedToastsRef.current.entries()]) {
      if (
        !(providerId in paused) &&
        Number.isFinite(entry.sinceMs) &&
        checkedAtMs >= entry.sinceMs
      ) {
        dismissProviderPauseToast(providerId);
      }
    }
  }, [dismissProviderPauseToast, readinessState.health]);
  const refreshHealth = useCallback(async () => {
    await readinessState.refresh();
  }, [readinessState.refresh]);
  const onboarding = useStudioOnboarding({
    addToast,
    shouldAutoOpen,
    health: readinessState.health,
    probe: readinessState.onboardingProbe,
    refreshHealth,
    healthError: readinessState.error,
    isCheckingHealth: readinessState.isRefreshing,
    chatgptUsage: readinessState.chatgptSession?.usageStatus ?? null,
    ...setup,
  });

  const readiness = buildStudioReadinessSnapshot({
    health: readinessState.health,
    isBackendConnected: sync.activity.isBackendConnected,
    localCodexSession: readinessState.localCodexSession,
    runtime: onboarding.runtime,
  });
  const diagnostics = buildStudioDiagnosticsSnapshot({
    health: readinessState.health,
    localCodexSession: readinessState.localCodexSession,
    chatgptSession: readinessState.chatgptSession,
    hasFetchedDiagnostics: readinessState.serverSnapshot !== null,
    isBackendConnected: sync.activity.isBackendConnected,
  });

  const setupController: StudioOnboardingController = {
    ...onboarding,
    setupPrompt: buildCozyStudioSetupPrompt({
      apiBase: onboarding.apiBase,
      health: readinessState.health,
      isDesktopRuntime: onboarding.runtime.isDesktop,
      localCodexSession: readinessState.localCodexSession,
      readiness,
    }),
  };

  const verifyCodexSession = useCallback(async () => {
    try {
      const response = await readinessState.refresh();
      const refreshed = buildStudioReadinessSnapshot({
        health: response.health,
        isBackendConnected: true,
        localCodexSession: response.readiness.localCodexSession,
        runtime: onboarding.runtime,
      });
      addToast(
        refreshed.isReady ? t('codex.localSessionAvailable') : refreshed.description,
        refreshed.isReady ? 'success' : 'error',
      );
      log(`Codex readiness: stage=${refreshed.stage}, revision=${response.readiness.revision}`);
    } catch (error) {
      addToast(error instanceof Error ? error.message : t('codex.localVerifyFailed'), 'error');
    }
  }, [addToast, log, onboarding.runtime, readinessState.refresh]);

  const refreshRuntime = useCallback(async () => {
    await Promise.allSettled([readinessState.refresh(), sync.refreshBackendState()]);
  }, [readinessState.refresh, sync.refreshBackendState]);

  return {
    activity: sync.activity,
    status: {
      diagnostics,
      localCodexSession: readinessState.localCodexSession,
      readiness,
      runtime: onboarding.runtime,
    },
    onboarding: setupController,
    maintenance: {
      verifyCodexSession,
      refreshDiagnostics: readinessState.refresh,
      refreshRuntime,
    },
  };
}
