import type { GenerationProviderId } from './generationContracts';
import { type ServerText } from './serverMessages';

export type OnboardingPrimaryCta =
  | 'open_bun_install'
  | 'open_codex_install'
  | 'connect_chatgpt'
  | 'codex_login'
  | 'in_app_setup'
  | 'start_app_server'
  | 'ready';

export const ONBOARDING_STAGE_IDS = [
  'setup_start',
  'write_bootstrap',
  'init_library',
  'install_deps',
  'spawn_host',
  'reprobe',
  'complete',
  'failed',
] as const;

export type OnboardingStageId = (typeof ONBOARDING_STAGE_IDS)[number];
export type OnboardingStreamAction = 'setup';

export interface OnboardingStagePayload {
  action: OnboardingStreamAction;
  stage: OnboardingStageId;
  message: string;
  messageText?: ServerText;
}

export type OnboardingProgressEvent =
  | { kind: 'stage'; stage: OnboardingStageId; message: string; messageText?: ServerText }
  | { kind: 'log'; message: string; messageText?: ServerText; level?: 'info' | 'warn' | 'error' };

export type OnboardingCheckId =
  | 'bun'
  | 'codex_cli'
  | 'chatgpt_login'
  | 'studio_library'
  | 'bootstrap_config'
  | 'app_server';

export const ONBOARDING_BUN_INSTALL_URL = 'https://bun.sh/docs/installation';
export const ONBOARDING_CODEX_INSTALL_URL = 'https://github.com/openai/codex';
export const ONBOARDING_GROK_INSTALL_URL = 'https://docs.grok.com/build/overview';

export const ONBOARDING_PRIMARY_CTA_LABEL: Record<OnboardingPrimaryCta, string> = {
  open_bun_install: 'Install Bun',
  open_codex_install: 'Install Codex CLI',
  connect_chatgpt: 'Sign in with ChatGPT',
  codex_login: 'Log in with ChatGPT',
  in_app_setup: 'Set up Studio',
  start_app_server: 'Start app-server',
  ready: 'Open Studio',
};

export interface OnboardingFacts {
  bunAvailable: boolean;
  codexCliAvailable: boolean;
  chatgptLoggedIn: boolean;
  codexSubscriptionReady?: boolean;
  selectedProviderId?: GenerationProviderId;
  localCodexSessionReady?: boolean;
  studioLibraryReady: boolean;
  studioLibraryPath: string;
  bootstrapConfigReady: boolean;
  appServerReady: boolean;
  grokCliAvailable: boolean;
  grokLoggedIn: boolean;
}

export type OnboardingCheckRequirement = 'required' | 'not_required';

export interface OnboardingCheck {
  id: OnboardingCheckId;
  ready: boolean;
  requirement: OnboardingCheckRequirement;
  label: string;
  detail: string;
  meta: string | null;
}

export interface OnboardingGrokRow {
  cliAvailable: boolean;
  loggedIn: boolean;
  label: string;
  detail: string;
}

export interface OnboardingProbe {
  facts: OnboardingFacts;
  checks: OnboardingCheck[];
  primaryCta: OnboardingPrimaryCta;
  studioLibraryPath: string;
  grok: OnboardingGrokRow;
}

function selectedProvider(facts: OnboardingFacts): GenerationProviderId {
  return facts.selectedProviderId ?? 'chatgpt';
}

function chatgptConnected(facts: OnboardingFacts) {
  return Boolean(facts.codexSubscriptionReady || facts.chatgptLoggedIn);
}

export function resolvePrimaryCta(facts: OnboardingFacts): OnboardingPrimaryCta {
  if (!facts.bunAvailable) return 'open_bun_install';
  if (!facts.studioLibraryReady || !facts.bootstrapConfigReady) return 'in_app_setup';
  if (selectedProvider(facts) === 'codex') {
    if (!facts.codexCliAvailable) return 'open_codex_install';
    if (!facts.appServerReady) return 'start_app_server';
    if (!facts.localCodexSessionReady && !chatgptConnected(facts)) return 'codex_login';
    return 'ready';
  }
  if (selectedProvider(facts) === 'chatgpt' && !chatgptConnected(facts)) return 'connect_chatgpt';
  return 'ready';
}

function check(
  id: OnboardingCheckId,
  ready: boolean,
  label: string,
  detail: string,
  meta: string | null,
  requirement: OnboardingCheckRequirement = 'required',
): OnboardingCheck {
  return { id, ready, requirement, label, detail, meta };
}

export function buildOnboardingProbe(facts: OnboardingFacts): OnboardingProbe {
  const studioLibraryPath = facts.studioLibraryPath.trim();
  return {
    facts: {
      ...facts,
      studioLibraryPath,
    },
    studioLibraryPath,
    primaryCta: resolvePrimaryCta(facts),
    checks: [
      check(
        'bun',
        facts.bunAvailable,
        'Bun',
        facts.bunAvailable
          ? 'The local Bun runtime is available.'
          : 'Install Bun from the official installer, then restart Cozy Studio.',
        null,
      ),
      check(
        'codex_cli',
        facts.codexCliAvailable,
        'Codex CLI',
        facts.codexCliAvailable
          ? 'Codex CLI is on this machine.'
          : selectedProvider(facts) === 'codex'
            ? 'Install Codex CLI, then return here.'
            : 'Not required for ChatGPT. Codex CLI is required only for the Codex connection.',
        null,
        selectedProvider(facts) === 'codex' ? 'required' : 'not_required',
      ),
      check(
        'chatgpt_login',
        chatgptConnected(facts),
        'ChatGPT login',
        chatgptConnected(facts)
          ? 'ChatGPT is connected. Availability is checked when you generate.'
          : 'Sign in with ChatGPT. Codex CLI is only for the Codex connection.',
        null,
      ),
      check(
        'studio_library',
        facts.studioLibraryReady,
        'Studio data folder',
        facts.studioLibraryReady
          ? 'Assets and generations stay in this folder.'
          : 'Create or repair the Studio data folder.',
        studioLibraryPath || null,
      ),
      check(
        'bootstrap_config',
        facts.bootstrapConfigReady,
        'Bootstrap Configuration',
        facts.bootstrapConfigReady
          ? '.env.local is present.'
          : 'Run Setup to write Bootstrap Configuration.',
        null,
      ),
      check(
        'app_server',
        facts.appServerReady,
        'Codex Product Runtime',
        facts.appServerReady
          ? 'codex app-server is running.'
          : selectedProvider(facts) === 'codex'
            ? 'Start app-server after Codex CLI is ready.'
            : 'Not required for ChatGPT. codex app-server is required only for the Codex connection.',
        null,
        selectedProvider(facts) === 'codex' ? 'required' : 'not_required',
      ),
    ],
    grok: {
      cliAvailable: facts.grokCliAvailable,
      loggedIn: facts.grokLoggedIn,
      label: 'Grok Imagine',
      detail: facts.grokLoggedIn
        ? 'Grok Imagine is signed in.'
        : facts.grokCliAvailable
          ? 'Optional. Sign in from Studio Settings, or run grok login.'
          : 'Optional. Sign in from Studio Settings, or install Grok Build.',
    },
  };
}

export function onboardingFactsFromHealth(input: {
  bunVersion: string | null;
  codexCliAvailable: boolean;
  chatgptLoggedIn: boolean;
  codexSubscriptionReady?: boolean;
  studioLibraryReady: boolean;
  studioLibraryPath: string;
  bootstrapConfigReady: boolean;
  appServerReady: boolean;
  grokCliAvailable?: boolean;
  grokLoggedIn?: boolean;
  selectedProviderId?: GenerationProviderId;
  localCodexSessionReady?: boolean;
}): OnboardingFacts {
  return {
    bunAvailable: Boolean(input.bunVersion),
    codexCliAvailable: input.codexCliAvailable,
    chatgptLoggedIn: input.chatgptLoggedIn,
    codexSubscriptionReady: Boolean(input.codexSubscriptionReady),
    selectedProviderId: input.selectedProviderId,
    localCodexSessionReady: Boolean(input.localCodexSessionReady),
    studioLibraryReady: input.studioLibraryReady,
    studioLibraryPath: input.studioLibraryPath,
    bootstrapConfigReady: input.bootstrapConfigReady,
    appServerReady: input.appServerReady,
    grokCliAvailable: Boolean(input.grokCliAvailable),
    grokLoggedIn: Boolean(input.grokLoggedIn),
  };
}

export const DEFAULT_STUDIO_LIBRARY_FOLDER_NAME = 'Cozy Studio';
export const PORTABLE_STUDIO_LIBRARY_FOLDER_NAME = 'Cozy Studio Library';
/** Folder inside the user's Pictures folder that receives generated images by default. */
export const DEFAULT_STUDIO_IMAGES_FOLDER_NAME = 'Cozy Studio';

const CLOUD_SYNC_MARKERS: Array<{ needle: string; label: string }> = [
  { needle: '/onedrive', label: 'OneDrive' },
  { needle: '/dropbox', label: 'Dropbox' },
  { needle: '/google drive', label: 'Google Drive' },
  { needle: '/googledrive', label: 'Google Drive' },
  { needle: '/icloud drive', label: 'iCloud' },
  { needle: '/mobile documents/', label: 'iCloud' },
];

export function detectCloudSyncLibraryPath(libraryPath: string): string | null {
  const normalized = `/${libraryPath.trim().replace(/\\/g, '/').toLowerCase()}`;
  for (const marker of CLOUD_SYNC_MARKERS) {
    if (normalized.includes(marker.needle)) return marker.label;
  }
  return null;
}

export interface OnboardingSetupRequest {
  consent: boolean;
  libraryPath: string | null;
  confirmCloudSync: boolean;
  initLibrary: boolean;
  installDeps: boolean;
}

export interface OnboardingSetupErrorBody {
  error: string;
  code: 'consent_required' | 'cloud_sync_confirm_required' | 'invalid_library_path';
  cloudSyncProvider?: string;
  errorText?: ServerText;
}

export interface OnboardingSetupResult {
  ok: true;
  libraryPath: string;
  wroteEnv: boolean;
  initializedLibrary: boolean;
  installedDeps: boolean;
  skippedDepInstall: boolean;
  cloudSyncProvider: string | null;
}

export interface OnboardingSetupSuccessResponse extends OnboardingSetupResult {
  probe: OnboardingProbe;
}

export type OnboardingHostActionId =
  | 'codex_login'
  | 'ask_codex'
  | 'grok_login'
  | 'antigravity_login';

export interface OnboardingHostActionRequest {
  consent: boolean;
  action: OnboardingHostActionId | null;
  prompt: string | null;
}

export interface OnboardingHostActionResult {
  ok: boolean;
  action: OnboardingHostActionId;
  command: string;
  cwd: string;
  error: string | null;
  probe?: OnboardingProbe;
}

export interface OnboardingHostActionErrorBody {
  error: string;
  code: 'consent_required' | 'invalid_host_action' | 'missing_setup_prompt';
}

export function parseOnboardingHostActionRequest(value: unknown): OnboardingHostActionRequest {
  const input = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  const action =
    input.action === 'codex_login' ||
    input.action === 'ask_codex' ||
    input.action === 'grok_login' ||
    input.action === 'antigravity_login'
      ? input.action
      : null;
  const prompt =
    typeof input.prompt === 'string' && input.prompt.trim() ? input.prompt.trim() : null;
  return {
    consent: input.consent === true,
    action,
    prompt,
  };
}

export function isOnboardingHostActionId(value: unknown): value is OnboardingHostActionId {
  return (
    value === 'codex_login' ||
    value === 'ask_codex' ||
    value === 'grok_login' ||
    value === 'antigravity_login'
  );
}

export function looksLikeAbsoluteLibraryPath(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/') || trimmed.startsWith('\\\\')) return true;
  return /^[A-Za-z]:[\\/]/.test(trimmed);
}

export function parseOnboardingSetupRequest(value: unknown): OnboardingSetupRequest {
  const input = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  const libraryPath =
    typeof input.libraryPath === 'string' && input.libraryPath.trim()
      ? input.libraryPath.trim()
      : null;
  return {
    consent: input.consent === true,
    libraryPath,
    confirmCloudSync: input.confirmCloudSync === true,
    initLibrary: input.initLibrary !== false,
    installDeps: input.installDeps === true,
  };
}

/** The guided setup's screens, in order. Welcome and Done are not setup steps. */
export const ONBOARDING_STEP_IDS = [
  'welcome',
  'library',
  'providers',
  'styles',
  'workflows',
  'agents',
  'done',
] as const;

export type OnboardingStepId = (typeof ONBOARDING_STEP_IDS)[number];

export const ONBOARDING_SETUP_STEP_IDS = [
  'library',
  'providers',
  'styles',
  'workflows',
  'agents',
] as const;

export type OnboardingSetupStepId = (typeof ONBOARDING_SETUP_STEP_IDS)[number];

export type OnboardingStepState = 'done' | 'todo' | 'skipped' | 'attention' | 'running';

/**
 * What the guided setup remembers on the server. Whether a step is done comes from the live state;
 * only the user's own choices (skipped, visited, where they were) are stored.
 */
export interface OnboardingProgress {
  version: 2;
  startedAt: string | null;
  /** Set when the user leaves from the last screen. */
  finishedAt: string | null;
  lastStep: OnboardingStepId;
  skipped: OnboardingStepId[];
  /** Steps the user confirmed with Continue or Finish. */
  visited: OnboardingStepId[];
  reminderHidden: boolean;
}

export function createDefaultOnboardingProgress(): OnboardingProgress {
  return {
    version: 2,
    startedAt: null,
    finishedAt: null,
    lastStep: 'welcome',
    skipped: [],
    visited: [],
    reminderHidden: false,
  };
}

function isOnboardingStepId(value: unknown): value is OnboardingStepId {
  return (ONBOARDING_STEP_IDS as readonly unknown[]).includes(value);
}

/** Missing fields take their default. Returns null for a wrong shape or an unknown step id. */
export function parseOnboardingProgress(value: unknown): OnboardingProgress | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const input = value as Record<string, unknown>;
  const defaults = createDefaultOnboardingProgress();
  const steps = (list: unknown) => {
    if (list === undefined) return [];
    if (!Array.isArray(list) || !list.every(isOnboardingStepId)) return null;
    return ONBOARDING_STEP_IDS.filter((id) => list.includes(id));
  };
  const timestamp = (entry: unknown) => (typeof entry === 'string' && entry ? entry : null);
  const skipped = steps(input.skipped);
  const visited = steps(input.visited);
  const lastStep = input.lastStep === undefined ? defaults.lastStep : input.lastStep;
  if (!skipped || !visited || !isOnboardingStepId(lastStep)) return null;
  return {
    version: 2,
    startedAt: timestamp(input.startedAt),
    finishedAt: timestamp(input.finishedAt),
    lastStep,
    skipped,
    visited,
    reminderHidden: input.reminderHidden === true,
  };
}

/** The live state each step is judged on. */
export interface OnboardingStepFacts {
  libraryReady: boolean;
  libraryRunning?: boolean;
  libraryFailed?: boolean;
  /** At least one provider can run a job, or ComfyUI is connected. */
  providerReady: boolean;
  /** The ChatGPT sign-in stopped working. */
  providerExpired?: boolean;
  stylePacks: number;
  stylesInstalling?: boolean;
}

export function deriveOnboardingStepStates(
  facts: OnboardingStepFacts,
  progress: OnboardingProgress,
): Record<OnboardingSetupStepId, OnboardingStepState> {
  const rest = (id: OnboardingSetupStepId): OnboardingStepState =>
    progress.skipped.includes(id) ? 'skipped' : 'todo';
  const confirmed = (id: OnboardingSetupStepId): OnboardingStepState =>
    progress.visited.includes(id) ? 'done' : rest(id);
  return {
    library: facts.libraryReady
      ? 'done'
      : facts.libraryRunning
        ? 'running'
        : facts.libraryFailed
          ? 'attention'
          : 'todo',
    providers: facts.providerExpired
      ? 'attention'
      : facts.providerReady
        ? 'done'
        : rest('providers'),
    styles: facts.stylePacks > 0 ? 'done' : facts.stylesInstalling ? 'running' : rest('styles'),
    workflows: confirmed('workflows'),
    agents: confirmed('agents'),
  };
}

/**
 * Whether the user can make images with something. The diagnostic provider never counts, and
 * Codex counts only when the user chose it: the guided setup does not offer it.
 */
export function isOnboardingProviderReady({
  chatgptSignedIn,
  providers,
  comfyConnected,
}: {
  chatgptSignedIn: boolean;
  providers: ReadonlyArray<{
    providerId: string;
    canExecute: boolean;
    status?: string;
    isDefault?: boolean;
  }>;
  comfyConnected: boolean;
}) {
  if (chatgptSignedIn || comfyConnected) return true;
  return providers.some(
    (provider) =>
      // A ComfyUI provider whose server is off now is still set up.
      (provider.canExecute || provider.status === 'off') &&
      provider.providerId !== 'dry_run' &&
      provider.providerId !== 'chatgpt' &&
      (provider.providerId !== 'codex' || provider.isDefault === true),
  );
}

/** Connected means the user saved a ComfyUI folder or address, or imports from its output. */
export function isComfyConnected(
  sources:
    | {
        comfy?: { manual?: { folder?: string | null; serverUrl?: string | null } };
        registry?: { sources?: ReadonlyArray<{ providerId?: string | null }> };
      }
    | null
    | undefined,
) {
  return Boolean(
    sources?.comfy?.manual?.folder ||
    sources?.comfy?.manual?.serverUrl ||
    sources?.registry?.sources?.some((source) => source.providerId === 'comfy'),
  );
}
