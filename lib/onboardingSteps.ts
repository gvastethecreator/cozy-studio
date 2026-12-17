// The guided setup's step model: what each step's rail row says and where the setup resumes.
// Pure, so the wizard and the status bar reminder always agree.
import { isWorkflowModuleHidden, listVisibleWorkflowModules } from './workflowModuleState';
import {
  deriveOnboardingStepStates,
  isComfyConnected,
  isOnboardingProviderReady,
  ONBOARDING_SETUP_STEP_IDS,
  type OnboardingProbe,
  type OnboardingProgress,
  type OnboardingSetupStepId,
  type OnboardingStepId,
  type OnboardingStepState,
} from '../packages/shared/src/onboardingContracts';
import type { ExternalOutputSourcesResponse } from '../packages/shared/src/outputSources';
import type { GenerationProviderCapability } from '../packages/shared/src/providerCapabilities';
import type { ChatgptUsageState } from '../packages/shared/src/chatgptUsage';
import type { SubscriptionAuthStatus } from '../packages/shared/src/subscriptionAuth';
import type { EditableStudioSettings } from '../packages/shared/src/studioSettings';
import type { MessageKey } from './i18n/en';

export interface OnboardingLiveFacts {
  probe: OnboardingProbe | null;
  libraryRunning?: boolean;
  libraryFailed?: boolean;
  settings: EditableStudioSettings | null;
  chatgptStatus: SubscriptionAuthStatus | null;
  chatgptUsage: ChatgptUsageState | null;
  providers: readonly GenerationProviderCapability[];
  outputSources: ExternalOutputSourcesResponse | null;
  /** Null until Studio has listed its extensions. */
  styles: { packs: number; styles: number } | null;
  stylesInstalling: boolean;
  progress: OnboardingProgress;
}

export type OnboardingSummary =
  | { text: string }
  | { key: MessageKey; params?: Record<string, string | number> };

export interface OnboardingStepView {
  id: OnboardingSetupStepId;
  state: OnboardingStepState;
  summary: OnboardingSummary;
}

export interface OnboardingStepsModel {
  steps: Record<OnboardingSetupStepId, OnboardingStepView>;
  doneCount: number;
  leftCount: number;
  /** Where the setup opens when the user comes back to it. */
  resumeStep: OnboardingStepId;
  /** A problem that is worth a reminder even after setup was finished. */
  attention: 'library' | 'providers' | null;
}

/** The last two folders of a path, enough to recognise it in a narrow row. */
export function shortFolderPath(path: string) {
  const separator = path.includes('\\') ? '\\' : '/';
  const parts = path.split(/[\\/]+/).filter(Boolean);
  return parts.length <= 2 ? path : parts.slice(-2).join(separator);
}

export function imagesFolderOf(settings: EditableStudioSettings | null, libraryDir: string | null) {
  if (settings?.outputDirectory) return settings.outputDirectory;
  if (!libraryDir) return '';
  return `${libraryDir}${libraryDir.includes('\\') ? '\\' : '/'}outputs`;
}

const ACCESS_SUMMARY: Record<EditableStudioSettings['mcpAccess'], MessageKey> = {
  off: 'onboarding.agents.offSummary',
  read: 'onboarding.agents.read',
  organize: 'onboarding.agents.org',
  write: 'onboarding.agents.full',
};

export function deriveOnboardingSteps(facts: OnboardingLiveFacts): OnboardingStepsModel {
  const { probe, settings, progress } = facts;
  const libraryReady = Boolean(probe?.facts.studioLibraryReady && probe.facts.bootstrapConfigReady);
  const chatgptSignedIn =
    facts.chatgptStatus === 'logged_in' ||
    (facts.chatgptStatus === null && Boolean(probe?.facts.codexSubscriptionReady));
  const comfyConnected = isComfyConnected(facts.outputSources);
  const states = deriveOnboardingStepStates(
    {
      libraryReady,
      libraryRunning: facts.libraryRunning,
      libraryFailed: facts.libraryFailed,
      providerReady: isOnboardingProviderReady({
        chatgptSignedIn,
        providers: facts.providers,
        comfyConnected,
      }),
      providerExpired: facts.chatgptStatus === 'refresh_failed',
      stylePacks: facts.styles?.packs ?? 0,
      stylesInstalling: facts.stylesInstalling,
    },
    progress,
  );

  const fallback = (state: OnboardingStepState): OnboardingSummary => ({
    key:
      state === 'skipped'
        ? 'onboarding.skipped'
        : state === 'attention'
          ? 'onboarding.attention'
          : 'onboarding.todo',
  });

  const usedUp = facts.chatgptUsage === 'credits' || facts.chatgptUsage === 'exhausted';
  const providerNames = [
    chatgptSignedIn ? 'ChatGPT' : null,
    comfyConnected ? 'ComfyUI' : null,
  ].filter((name): name is string => name !== null);
  if (providerNames.length === 0) {
    const other = facts.providers.find(
      (provider) =>
        (provider.canExecute || provider.status === 'off') &&
        provider.providerId !== 'dry_run' &&
        provider.providerId !== 'chatgpt' &&
        (provider.providerId !== 'codex' || provider.isDefault),
    );
    if (other) providerNames.push(other.label);
  }
  const modules = listVisibleWorkflowModules();
  const disabled =
    settings?.disabledWorkflowModules.filter((id) => !isWorkflowModuleHidden(id)).length ?? 0;

  const summaries: Record<OnboardingSetupStepId, OnboardingSummary> = {
    library: libraryReady
      ? { text: shortFolderPath(imagesFolderOf(settings, probe?.studioLibraryPath ?? null)) }
      : fallback(states.library),
    providers:
      facts.chatgptStatus === 'refresh_failed'
        ? { key: 'onboarding.providers.status.exp' }
        : states.providers === 'done'
          ? chatgptSignedIn && usedUp
            ? { key: 'onboarding.providers.summaryUsed' }
            : { text: providerNames.join(' + ') }
          : fallback(states.providers),
    styles:
      states.styles === 'done'
        ? { key: 'onboarding.styles.summary', params: { count: facts.styles?.styles ?? 0 } }
        : states.styles === 'running'
          ? { key: 'onboarding.styles.summaryInstalling' }
          : fallback(states.styles),
    workflows:
      states.workflows === 'done'
        ? {
            key: 'onboarding.workflows.count',
            params: { on: modules.length - disabled, n: modules.length },
          }
        : fallback(states.workflows),
    agents:
      states.agents === 'done'
        ? { key: ACCESS_SUMMARY[settings?.mcpAccess ?? 'read'] }
        : fallback(states.agents),
  };

  const steps = Object.fromEntries(
    ONBOARDING_SETUP_STEP_IDS.map((id) => [id, { id, state: states[id], summary: summaries[id] }]),
  ) as Record<OnboardingSetupStepId, OnboardingStepView>;
  const doneCount = ONBOARDING_SETUP_STEP_IDS.filter((id) => states[id] === 'done').length;
  const open = ONBOARDING_SETUP_STEP_IDS.find(
    (id) => states[id] !== 'done' && states[id] !== 'skipped',
  );

  return {
    steps,
    doneCount,
    leftCount: ONBOARDING_SETUP_STEP_IDS.length - doneCount,
    resumeStep: progress.startedAt === null ? 'welcome' : (open ?? progress.lastStep),
    attention:
      probe && !libraryReady && progress.finishedAt !== null
        ? 'library'
        : states.providers === 'attention'
          ? 'providers'
          : null,
  };
}
