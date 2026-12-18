import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';

import {
  createDefaultOnboardingProgress,
  ONBOARDING_SETUP_STEP_IDS,
  ONBOARDING_STEP_IDS,
  type ChatgptUsageStatus,
  type EditableStudioSettings,
  type EditableStudioSettingsPatch,
  type ExternalOutputSourcesResponse,
  type GenerationProviderCapability,
  type HealthResponse,
  type OnboardingProbe,
  type OnboardingProgress,
  type OnboardingStepId,
} from '../packages/shared/src';
import { type WorkflowModuleId } from '../packages/shared/src/workflowModules';
import { t } from '../lib/i18n';
import {
  getInstalledStylePacksVersion,
  hasRegisteredInstalledStylePacks,
} from '../lib/installedStylePackRegistry';
import {
  INSTALLED_STYLE_PACK_SUMMARIES,
  reloadInstalledStylePacks,
  subscribeInstalledStylePacks,
} from '../lib/installedStylePacks';
import { deriveOnboardingSteps, type OnboardingStepsModel } from '../lib/onboardingSteps';
import { isWorkflowModuleEnabled, listVisibleWorkflowModules } from '../lib/workflowModuleState';
import { useSubscriptionAuth } from '../components/settings/SubscriptionAuthControls';
import { requestDefaultStylePack } from '../services/studio-api/extensions';
import { getStudioApiBase, studioOfflineMessage } from '../services/studio-api/http';
import { getExternalOutputSources } from '../services/studio-api/outputSources';
import { resolveStudioRuntime } from '../services/studioRuntime';
import type { Toast } from '../types';
import { useDefaultStylePack } from './useDefaultStylePack';
import { useLibrarySetup } from './useLibrarySetup';

/** Set by the guided setup this one replaced; such users finished setup already. */
const LEGACY_DONE_KEY = 'studio-onboarding-complete';
/** "Finish later" holds for the browser tab, so a reload does not bring the dialog back. */
const DISMISSED_KEY = 'cozy-studio-setup-dismissed';

function readStorage(storage: 'localStorage' | 'sessionStorage', key: string) {
  try {
    return window[storage].getItem(key) === 'true';
  } catch {
    return false;
  }
}

function setDismissed(dismissed: boolean) {
  try {
    window.sessionStorage.setItem(DISMISSED_KEY, String(dismissed));
  } catch {
    // Without storage the dialog may open again after a reload.
  }
}

const withStep = (list: OnboardingStepId[], step: OnboardingStepId) =>
  list.includes(step) ? list : [...list, step];

const sameStepList = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((entry) => b.includes(entry));

function requiresWorkflowReload(disabled: readonly WorkflowModuleId[]) {
  return listVisibleWorkflowModules().some(
    (module) => disabled.includes(module.id) === isWorkflowModuleEnabled(module.id),
  );
}

function sameOnboardingProgress(a: OnboardingProgress, b: OnboardingProgress) {
  return (
    a.startedAt === b.startedAt &&
    a.finishedAt === b.finishedAt &&
    a.lastStep === b.lastStep &&
    a.reminderHidden === b.reminderHidden &&
    sameStepList(a.skipped, b.skipped) &&
    sameStepList(a.visited, b.visited)
  );
}

export type OnboardingReminder =
  | { kind: 'finish'; left: number }
  | { kind: 'attention'; step: 'library' | 'providers' };

interface UseStudioOnboardingProps {
  addToast: (message: string, type?: Toast['type']) => void;
  /** True only once Studio knows it has no images and shows the Library view. */
  shouldAutoOpen: boolean;
  health: HealthResponse | null;
  probe: OnboardingProbe | null;
  healthError: string | null;
  isCheckingHealth: boolean;
  refreshHealth: () => Promise<void>;
  chatgptUsage: ChatgptUsageStatus | null;
  settings: EditableStudioSettings | null;
  saveSettings: (patch: EditableStudioSettingsPatch) => Promise<boolean>;
  providers: readonly GenerationProviderCapability[];
}

export function useStudioOnboarding({
  addToast,
  shouldAutoOpen,
  health,
  probe,
  healthError,
  isCheckingHealth,
  refreshHealth,
  chatgptUsage,
  settings,
  saveSettings,
  providers,
}: UseStudioOnboardingProps) {
  const runtime = useMemo(() => resolveStudioRuntime(), []);
  const apiBase = useMemo(() => getStudioApiBase(), []);
  const [isOpen, setOpen] = useState(false);
  const [step, setStep] = useState<OnboardingStepId>('welcome');
  const [direction, setDirection] = useState<1 | -1>(1);

  // Local copies of what this tab writes cover the save in flight; the count says when it ends.
  const [savesInFlight, setSavesInFlight] = useState(0);
  const save = useCallback(
    (patch: EditableStudioSettingsPatch) => {
      setSavesInFlight((count) => count + 1);
      const saved = saveSettings(patch);
      const settle = () => setSavesInFlight((count) => count - 1);
      // `finally` would create a second rejected promise when the save itself fails.
      void saved.then(settle, settle);
      return saved;
    },
    [saveSettings],
  );

  // This tab is the only writer while it is open, so its copy wins over a slower settings read.
  const [localProgress, setLocalProgress] = useState<OnboardingProgress | null>(null);
  const progress = useMemo(
    () => localProgress ?? settings?.onboardingProgress ?? createDefaultOnboardingProgress(),
    [localProgress, settings?.onboardingProgress],
  );
  const progressRef = useRef(progress);
  progressRef.current = progress;

  const hasSettings = settings !== null;
  const updateProgress = useCallback(
    (change: (current: OnboardingProgress) => OnboardingProgress) => {
      // Before settings arrive there is nothing to build on; saving would erase real progress.
      if (!hasSettings) return;
      const next = change(progressRef.current);
      progressRef.current = next;
      setLocalProgress(next);
      void save({ onboardingProgress: next });
    },
    [hasSettings, save],
  );

  const chatgptAuth = useSubscriptionAuth('codex');
  const chatgptStatus = chatgptAuth.status?.status ?? null;
  const lastChatgptStatus = useRef(chatgptStatus);
  useEffect(() => {
    const previous = lastChatgptStatus.current;
    lastChatgptStatus.current = chatgptStatus;
    if (previous !== null && previous !== chatgptStatus) void refreshHealth();
  }, [chatgptStatus, refreshHealth]);

  const [comfy, setComfy] = useState<{
    data: ExternalOutputSourcesResponse | null;
    isChecking: boolean;
    isLoaded: boolean;
  }>({ data: null, isChecking: false, isLoaded: false });
  const comfyRequest = useRef(0);
  const refreshComfy = useCallback(async (probeServers: boolean) => {
    // A probe request overlaps the quiet one; only the newest answer may write the state.
    const request = ++comfyRequest.current;
    setComfy((current) => ({ ...current, isChecking: true }));
    try {
      const data = await getExternalOutputSources({ probe: probeServers });
      if (request === comfyRequest.current) setComfy({ data, isChecking: false, isLoaded: true });
    } catch {
      if (request === comfyRequest.current)
        setComfy((current) => ({ ...current, isChecking: false, isLoaded: true }));
    }
  }, []);
  useEffect(() => {
    void refreshComfy(false);
  }, [refreshComfy]);
  const isProvidersStepOpen = isOpen && step === 'providers';
  useEffect(() => {
    if (isProvidersStepOpen) void refreshComfy(true);
  }, [isProvidersStepOpen, refreshComfy]);

  const packsVersion = useSyncExternalStore(
    subscribeInstalledStylePacks,
    getInstalledStylePacksVersion,
  );
  const listing = useMemo(
    () => {
      if (!hasRegisteredInstalledStylePacks()) return null;
      return {
        packs: INSTALLED_STYLE_PACK_SUMMARIES.length,
        styles: INSTALLED_STYLE_PACK_SUMMARIES.reduce((total, pack) => total + pack.presetCount, 0),
        ids: INSTALLED_STYLE_PACK_SUMMARIES.map((pack) => pack.id),
      };
    },
    // The summaries array is filled in place; its version says when it changed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [packsVersion],
  );
  const [installAttempt, setInstallAttempt] = useState(0);
  const hasNoPacks = listing?.packs === 0;
  const defaultPack = useDefaultStylePack(isOpen && hasNoPacks, installAttempt);
  useEffect(() => {
    if (defaultPack?.state === 'installed') void reloadInstalledStylePacks().catch(() => undefined);
  }, [defaultPack?.state]);
  const retryStyles = useCallback(async () => {
    await requestDefaultStylePack().catch(() => undefined);
    setInstallAttempt((attempt) => attempt + 1);
  }, []);
  const stylesInstalling =
    hasNoPacks && (defaultPack?.state === 'installing' || defaultPack?.state === 'idle');

  const librarySetup = useLibrarySetup({ apiBase, saveSettings: save, refresh: refreshHealth });

  const [workflowDraft, setWorkflowDraft] = useState<WorkflowModuleId[] | null>(null);
  // Once no save is in flight the settings prop is the server truth. A progress or a workflow
  // choice that no longer matches it was written elsewhere (a reset, another tab) or never
  // landed: adopt the truth instead of keeping the local copy.
  useEffect(() => {
    if (savesInFlight !== 0 || !settings) return;
    setLocalProgress((local) =>
      local && !sameOnboardingProgress(local, settings.onboardingProgress) ? null : local,
    );
    setWorkflowDraft((draft) =>
      draft && !sameStepList(draft, settings.disabledWorkflowModules) ? null : draft,
    );
  }, [savesInFlight, settings]);

  const disabledWorkflows = workflowDraft ?? settings?.disabledWorkflowModules ?? [];
  const setWorkflowEnabled = (id: WorkflowModuleId, enabled: boolean) => {
    const next = enabled
      ? disabledWorkflows.filter((entry) => entry !== id)
      : [...disabledWorkflows, id];
    setWorkflowDraft(next);
    void save({ disabledWorkflowModules: next });
  };
  // Workflow modules are read once before React mounts, so a change needs a reload.
  const needsReload = workflowDraft !== null && requiresWorkflowReload(workflowDraft);
  const [reloadRequested, setReloadRequested] = useState(false);
  const reloadIfNeeded = () => {
    if (needsReload) setReloadRequested(true);
  };
  // Finish may queue a progress save after the workflow change. Only the persisted modules
  // tell us whether a reload is needed once both writes have settled.
  useEffect(() => {
    if (!reloadRequested || savesInFlight !== 0) return;
    setReloadRequested(false);
    if (!settings || !requiresWorkflowReload(settings.disabledWorkflowModules)) return;
    addToast(t('onboarding.workflows.reloadToast'), 'info');
    window.setTimeout(() => window.location.reload(), 600);
  }, [addToast, reloadRequested, savesInFlight, settings]);

  const model: OnboardingStepsModel = deriveOnboardingSteps({
    probe,
    libraryRunning: librarySetup.status === 'running',
    libraryFailed: librarySetup.status === 'failed',
    settings: settings && { ...settings, disabledWorkflowModules: disabledWorkflows },
    chatgptStatus,
    chatgptUsage: chatgptUsage?.state ?? null,
    providers,
    outputSources: comfy.data,
    styles: listing,
    stylesInstalling,
    progress,
  });
  const modelRef = useRef(model);
  modelRef.current = model;

  const goTo = useCallback(
    (next: OnboardingStepId) => {
      setStep((current) => {
        setDirection(
          ONBOARDING_STEP_IDS.indexOf(next) >= ONBOARDING_STEP_IDS.indexOf(current) ? 1 : -1,
        );
        return next;
      });
      updateProgress((current) => ({
        ...current,
        lastStep: next,
        startedAt: current.startedAt ?? (next === 'welcome' ? null : new Date().toISOString()),
      }));
    },
    [updateProgress],
  );

  /** Leaves the current step for the next one, remembering whether the user did it or skipped it. */
  const advance = (how: 'done' | 'skip') => {
    const next = ONBOARDING_STEP_IDS[ONBOARDING_STEP_IDS.indexOf(step) + 1] ?? 'done';
    setDirection(1);
    setStep(next);
    updateProgress((current) => ({
      ...current,
      startedAt: current.startedAt ?? new Date().toISOString(),
      lastStep: next,
      visited:
        how === 'done'
          ? withStep(current.visited, step)
          : current.visited.filter((entry) => entry !== step),
      skipped:
        how === 'skip'
          ? withStep(current.skipped, step)
          : current.skipped.filter((entry) => entry !== step),
    }));
  };

  const open = useCallback(
    (options?: { step?: OnboardingStepId }) => {
      setDirection(1);
      setStep(options?.step ?? modelRef.current.resumeStep);
      setOpen(true);
      void refreshHealth();
    },
    [refreshHealth],
  );

  /** Finish later, Escape and the close button: progress stays, the status bar keeps a reminder. */
  const close = () => {
    setDismissed(true);
    setOpen(false);
    reloadIfNeeded();
  };

  /** Hand over to Settings: a pending workflow reload waits until Settings closes or setup finishes. */
  const closeForSettings = () => {
    setDismissed(true);
    setOpen(false);
  };

  const finish = () => {
    updateProgress((current) => ({
      ...current,
      lastStep: 'done',
      startedAt: current.startedAt ?? new Date().toISOString(),
      finishedAt: current.finishedAt ?? new Date().toISOString(),
    }));
    setOpen(false);
    reloadIfNeeded();
  };

  const hideReminder = () => updateProgress((current) => ({ ...current, reminderHidden: true }));

  const isReady = Boolean(
    settings && probe && !chatgptAuth.isLoadingStatus && comfy.isLoaded && listing,
  );

  const migrated = useRef(false);
  useEffect(() => {
    if (!settings || migrated.current) return;
    migrated.current = true;
    if (settings.onboardingProgress.finishedAt !== null) return;
    if (!readStorage('localStorage', LEGACY_DONE_KEY)) return;
    const now = new Date().toISOString();
    updateProgress(() => ({
      version: 2,
      startedAt: now,
      finishedAt: now,
      lastStep: 'done',
      skipped: [],
      visited: [...ONBOARDING_STEP_IDS],
      reminderHidden: true,
    }));
  }, [settings, updateProgress]);

  const autoOpened = useRef(false);
  useEffect(() => {
    if (autoOpened.current || !isReady || !shouldAutoOpen) return;
    autoOpened.current = true;
    if (progressRef.current.finishedAt !== null) return;
    if (readStorage('localStorage', LEGACY_DONE_KEY)) return;
    if (readStorage('sessionStorage', DISMISSED_KEY)) return;
    open();
  }, [isReady, shouldAutoOpen, open]);

  const reminder: OnboardingReminder | null = !isReady
    ? null
    : model.attention
      ? { kind: 'attention', step: model.attention }
      : !progress.reminderHidden && model.leftCount > 0
        ? { kind: 'finish', left: model.leftCount }
        : null;

  return {
    isOpen,
    isReady,
    step,
    direction,
    open,
    close,
    closeForSettings,
    reloadIfNeeded,
    finish,
    goTo,
    advance,
    progress,
    model,
    stepCount: ONBOARDING_SETUP_STEP_IDS.length,
    reminder,
    hideReminder,
    runtime,
    apiBase,
    health,
    probe,
    isOffline: healthError === studioOfflineMessage(),
    isChecking: isCheckingHealth,
    refresh: refreshHealth,
    settings,
    saveSettings: save,
    providers,
    chatgptAuth,
    chatgptUsage,
    comfy: { ...comfy, refresh: refreshComfy },
    styles: { listing, install: defaultPack, installing: stylesInstalling, retry: retryStyles },
    librarySetup,
    workflows: { disabled: disabledWorkflows, setEnabled: setWorkflowEnabled, needsReload },
  };
}

export type StudioOnboardingController = ReturnType<typeof useStudioOnboarding> & {
  /** The prompt a coding agent needs to run setup for the user. */
  setupPrompt: string;
};
