import type { WizardMessageKey as MessageKey } from '../../i18n';

export const ANALYSIS_PROVIDER_IDS = [
  'claude-code',
  'codex',
  'opencode',
  'ollama',
  'local-model',
  'manual',
  'chatgpt',
] as const;

export const DEFAULT_ANALYSIS_PROVIDER_ID: BuiltinAnalysisProviderId = 'claude-code';

export type BuiltinAnalysisProviderId = (typeof ANALYSIS_PROVIDER_IDS)[number];

/** Custom ACP clients use `acp:<slug>`. Built-in ids stay unchanged. */
export type AnalysisProviderId = BuiltinAnalysisProviderId | `acp:${string}`;

const ACP_PROVIDER_ID = /^acp:[a-z](?:[a-z0-9-]{0,39}[a-z0-9])?$/;

/** `studio-http`: Studio runs the call with its own sign-in (ChatGPT); the Wizard holds no credential. */
export type ProviderTransport = 'local-cli' | 'local-http' | 'acp' | 'manual' | 'studio-http';
export type ProviderAvailability =
  | 'not-checked'
  | 'detected'
  | 'not-detected'
  | 'unsupported-client';
export type ProviderAuthentication = 'not-checked' | 'succeeded' | 'required';
export type ProviderSupport = 'supported' | 'unsupported' | 'not-checked';
export type ProviderProtocol = 'not-checked' | 'v1' | 'unsupported' | 'error';
/**
 * What the model manager says about the `local-model` provider: nothing installed, this computer
 * cannot run it, installed and idle, loading (or waiting for the GPU), using the GPU, or failed.
 */
export type LocalModelState = 'missing' | 'unsupported' | 'ready' | 'loading' | 'in-use' | 'failed';

export interface AnalysisProviderDefinition {
  id: BuiltinAnalysisProviderId;
  label: string;
  transport: ProviderTransport;
  /** An implemented transport. This is not a claim that the installed client is ready. */
  automaticAnalysis: boolean;
  manualTransfer: boolean;
  /** Runs chat turns only; never offered as the analysis agent. */
  chatOnly?: true;
  detail: string;
}

export const ANALYSIS_PROVIDER_REGISTRY: readonly AnalysisProviderDefinition[] = [
  {
    id: 'claude-code',
    label: 'Claude Code',
    transport: 'local-cli',
    automaticAnalysis: true,
    manualTransfer: true,
    detail:
      'Sends the image to Anthropic through the session of your Claude Code installation. Wizard checks the session before it analyzes.',
  },
  {
    id: 'codex',
    label: 'Codex',
    transport: 'manual',
    automaticAnalysis: false,
    manualTransfer: true,
    detail:
      'Uses the Codex that Cozy installs, read-only and without tools. If Cozy does not provide it, export the package and import the report by hand.',
  },
  {
    id: 'opencode',
    label: 'OpenCode',
    transport: 'acp',
    automaticAnalysis: false,
    manualTransfer: true,
    detail:
      'ACP transport with opencode acp --pure. Tools are denied in that process configuration. Image support is confirmed with initialize, without inference; until then it is not ready.',
  },
  {
    id: 'ollama',
    label: 'Ollama (local)',
    transport: 'local-http',
    automaticAnalysis: true,
    manualTransfer: false,
    detail:
      'Uses a vision model installed on this computer. Wizard blocks remote models and never pulls a model.',
  },
  {
    // The model manager's own engine (llama.cpp), started on demand on loopback.
    id: 'local-model',
    label: 'Local model (llama.cpp)',
    transport: 'local-http',
    automaticAnalysis: true,
    manualTransfer: false,
    detail:
      'Runs the model you downloaded in the local model manager, on this computer, through llama.cpp. It starts on the first analysis and never sends the image off this machine.',
  },
  {
    // Its own option: any agent, through an exported package and an imported JSON report.
    id: 'manual',
    label: 'Manual exchange',
    transport: 'manual',
    automaticAnalysis: false,
    manualTransfer: true,
    detail:
      'Export a package with the image and the instructions, analyze it in any agent you like and import its JSON report. Wizard runs no client.',
  },
  {
    // Chat turns through Studio's ChatGPT sign-in, with a usage check before each turn.
    id: 'chatgpt',
    label: 'ChatGPT',
    transport: 'studio-http',
    automaticAnalysis: true,
    manualTransfer: false,
    chatOnly: true,
    detail:
      'Chat only. Uses the ChatGPT sign-in from Studio Settings. Each turn checks the usage window first; when the window is used up it follows your credits setting and never spends credits without asking.',
  },
];

export const isChatOnlyProvider = (id: unknown): boolean =>
  ANALYSIS_PROVIDER_REGISTRY.some((item) => item.id === id && item.chatOnly);

/**
 * Ollama library tags with vision support, the suggested base first (Qwen3.8-27B fits a 24 GB
 * GPU whole). Suggested only; never pulled automatically. Qwen3.8 stays the suggested local
 * model; Qwen4 becomes the suggestion once its `local-model` client passes the 6F test.
 */
export const OLLAMA_SUGGESTED_VISION_MODELS = [
  'qwen3.8:27b',
  'qwen4:35b-a3b',
  'gemma4:12b',
] as const;
/** Claude Code `--model` aliases the Wizard offers. No value means the account default. */
export const CLAUDE_CODE_MODELS = ['sonnet', 'opus', 'fable', 'haiku'] as const;
export type ClaudeCodeModel = (typeof CLAUDE_CODE_MODELS)[number];
/** Claude Code `--effort` levels, as `claude --help` lists them. No value means the account default. */
export const CLAUDE_CODE_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const;
export type ClaudeCodeEffort = (typeof CLAUDE_CODE_EFFORTS)[number];
export const isClaudeCodeModel = (value: unknown): value is ClaudeCodeModel =>
  (CLAUDE_CODE_MODELS as readonly unknown[]).includes(value);
export const isClaudeCodeEffort = (value: unknown): value is ClaudeCodeEffort =>
  (CLAUDE_CODE_EFFORTS as readonly unknown[]).includes(value);

/**
 * The chat's text model on Claude Code: Sonnet at the account's effort, which wrote the best prompts
 * in the blind eval. Haiku is the faster option. A saved `null` means the account default.
 */
export const CLAUDE_CHAT_DEFAULT_MODEL: ClaudeCodeModel = 'sonnet';
export const CLAUDE_CHAT_DEFAULT_EFFORT: ClaudeCodeEffort | null = null;
/** The model the chat settings offer as the faster choice. */
export const CLAUDE_CHAT_FAST_MODEL: ClaudeCodeModel = 'haiku';

/**
 * The image analysis model on Claude Code: Sonnet, the most faithful in the blind eval. It runs
 * at the account's effort. A saved `null` means the account default.
 */
export const CLAUDE_ANALYSIS_DEFAULT_MODEL: ClaudeCodeModel = 'sonnet';

export interface ClaudeTurnSettings {
  claudeModel?: ClaudeCodeModel | null;
  claudeEffort?: ClaudeCodeEffort | null;
  claudeChatModel?: ClaudeCodeModel | null;
  claudeChatEffort?: ClaudeCodeEffort | null;
}

/** The model of every Claude Code turn with an image: reports, bounded analyses and chat. */
export const claudeAnalysisModel = (
  settings: Pick<ClaudeTurnSettings, 'claudeModel'>,
): ClaudeCodeModel | undefined =>
  settings.claudeModel === undefined
    ? CLAUDE_ANALYSIS_DEFAULT_MODEL
    : (settings.claudeModel ?? undefined);

/**
 * The chat model rule: a turn with an image uses the analysis model and effort; a turn
 * without one uses the chat model and effort. Both are Sonnet at the account's effort until the
 * user picks others.
 */
export const claudeTurnOptions = (
  settings: ClaudeTurnSettings,
  hasImage: boolean,
): { model?: ClaudeCodeModel; effort?: ClaudeCodeEffort } => {
  const model = hasImage
    ? claudeAnalysisModel(settings)
    : settings.claudeChatModel === undefined
      ? CLAUDE_CHAT_DEFAULT_MODEL
      : settings.claudeChatModel;
  const effort = hasImage
    ? settings.claudeEffort
    : settings.claudeChatEffort === undefined
      ? CLAUDE_CHAT_DEFAULT_EFFORT
      : settings.claudeChatEffort;
  return { ...(model ? { model } : {}), ...(effort ? { effort } : {}) };
};

export const OLLAMA_MINIMUM_PRIVATE_VERSION = '0.40.19';
export const OLLAMA_MODEL_NAME = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$/;

export interface VisualProviderCapability {
  id: AnalysisProviderId;
  label: string;
  transport: ProviderTransport;
  automaticAnalysis: boolean;
  manualTransfer: boolean;
  availability: ProviderAvailability;
  authentication: ProviderAuthentication;
  image: ProviderSupport;
  text: ProviderSupport;
  structuredReport: ProviderSupport;
  protocol: ProviderProtocol;
  version?: string;
  /** Installed local vision models (Ollama only). */
  models?: string[];
  /** The model manager's engine state (`local-model` only). */
  localState?: LocalModelState;
}

export interface VisualProviderDescriptor extends VisualProviderCapability {
  runtimeVerification: 'not-run';
  structuredOutput: 'native-schema' | 'manual-import';
  detail: string;
  doctor?: {
    versionCommand: 'passed' | 'failed' | 'not-run';
    helpCommand: 'passed' | 'failed' | 'not-run';
    advertisedFlags: string[];
    errorCode?: string;
  };
}

const TRANSPORTS = new Set<ProviderTransport>([
  'local-cli',
  'local-http',
  'acp',
  'manual',
  'studio-http',
]);
const AVAILABILITY = new Set<ProviderAvailability>([
  'not-checked',
  'detected',
  'not-detected',
  'unsupported-client',
]);
const AUTHENTICATION = new Set<ProviderAuthentication>(['not-checked', 'succeeded', 'required']);
const SUPPORT = new Set<ProviderSupport>(['supported', 'unsupported', 'not-checked']);
const PROTOCOLS = new Set<ProviderProtocol>(['not-checked', 'v1', 'unsupported', 'error']);
const LOCAL_STATES = new Set<LocalModelState>([
  'missing',
  'unsupported',
  'ready',
  'loading',
  'in-use',
  'failed',
]);
const VERSION = /^\d{1,4}\.\d{1,4}\.\d{1,6}(?:-[A-Za-z0-9.-]{1,40})?$/;

export const parseAnalysisProviderId = (value: unknown): AnalysisProviderId | undefined => {
  if (typeof value !== 'string' || value.length > 48) return undefined;
  if ((ANALYSIS_PROVIDER_IDS as readonly string[]).includes(value))
    return value as BuiltinAnalysisProviderId;
  if (ACP_PROVIDER_ID.test(value)) return value as `acp:${string}`;
  return undefined;
};

export const isAnalysisProviderId = (value: unknown): value is AnalysisProviderId =>
  parseAnalysisProviderId(value) !== undefined;

export const isCustomAcpId = (value: unknown): value is `acp:${string}` =>
  typeof value === 'string' && ACP_PROVIDER_ID.test(value);

/** Clients Wizard no longer analyses with. A stored id from this list reads as the default. */
export const RETIRED_ANALYSIS_PROVIDER_IDS: readonly string[] = ['gemini', 'grok', 'antigravity'];

export const isRetiredAnalysisProviderId = (value: unknown): boolean =>
  typeof value === 'string' && RETIRED_ANALYSIS_PROVIDER_IDS.includes(value);

/**
 * The selection shown in the UI. A stored retired id, or no selection, uses Claude Code.
 * A failed client does not call this to switch providers.
 */
export const selectedAnalysisProviderId = (value: unknown): AnalysisProviderId => {
  if (isRetiredAnalysisProviderId(value) || value === undefined || value === null || value === '')
    return DEFAULT_ANALYSIS_PROVIDER_ID;
  return parseAnalysisProviderId(value) ?? DEFAULT_ANALYSIS_PROVIDER_ID;
};

/** Claude Code, Cozy's Codex, OpenCode, Ollama, the local model and a valid custom ACP id have a transport. */
export const visualTransportIsAutomatic = (id: AnalysisProviderId): boolean =>
  id === 'claude-code' ||
  id === 'codex' ||
  id === 'opencode' ||
  id === 'ollama' ||
  id === 'local-model' ||
  id === 'chatgpt' ||
  isCustomAcpId(id);

const choice = <T extends string>(value: unknown, allowed: Set<T>, fallback: T): T =>
  typeof value === 'string' && allowed.has(value as T) ? (value as T) : fallback;

const labelFor = (id: AnalysisProviderId, value: unknown): string => {
  if (typeof value === 'string' && value.trim() && value.length <= 80 && !/\p{Cc}/u.test(value))
    return value.trim();
  return ANALYSIS_PROVIDER_REGISTRY.find((item) => item.id === id)?.label ?? id;
};

export const readProviderCapability = (value: unknown): VisualProviderCapability | undefined => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  const id = parseAnalysisProviderId(record.id);
  if (!id) return undefined;
  const version =
    typeof record.version === 'string' && VERSION.test(record.version) ? record.version : undefined;
  const models = Array.isArray(record.models)
    ? record.models
        .filter((name): name is string => typeof name === 'string' && OLLAMA_MODEL_NAME.test(name))
        .slice(0, 20)
    : undefined;
  const localState =
    id === 'local-model' && typeof record.localState === 'string'
      ? choice<LocalModelState>(record.localState, LOCAL_STATES, 'missing')
      : undefined;
  return {
    id,
    label: labelFor(id, record.label),
    transport: choice(record.transport, TRANSPORTS, 'manual'),
    automaticAnalysis: record.automaticAnalysis === true,
    manualTransfer: record.manualTransfer !== false,
    availability: choice(record.availability, AVAILABILITY, 'not-checked'),
    authentication: choice(record.authentication, AUTHENTICATION, 'not-checked'),
    image: choice(record.image, SUPPORT, 'not-checked'),
    text: choice(record.text, SUPPORT, 'not-checked'),
    structuredReport: choice(record.structuredReport, SUPPORT, 'not-checked'),
    protocol: choice(record.protocol, PROTOCOLS, 'not-checked'),
    ...(version ? { version } : {}),
    ...(models ? { models } : {}),
    ...(localState ? { localState } : {}),
  };
};

let capabilities: readonly VisualProviderCapability[] = [];
const listeners = new Set<() => void>();

const emit = () => {
  for (const listener of listeners) listener();
};

export const getProviderCapabilities = (): readonly VisualProviderCapability[] => capabilities;

export const subscribeProviderCapabilities = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const replaceProviderCapabilities = (records: readonly unknown[]): void => {
  const next: VisualProviderCapability[] = [];
  for (const record of records) {
    const capability = readProviderCapability(record);
    if (capability && !next.some((item) => item.id === capability.id)) next.push(capability);
    if (next.length >= 20) break;
  }
  capabilities = next;
  emit();
};

let pendingLoad: Promise<void> | undefined;

export const loadProviderCapabilities = (
  load: () => Promise<readonly unknown[]>,
): Promise<void> => {
  pendingLoad ??= load()
    .then((records) => replaceProviderCapabilities(records))
    .catch(() => undefined)
    .finally(() => {
      pendingLoad = undefined;
    });
  return pendingLoad;
};

export const noteProviderAuthentication = (
  id: AnalysisProviderId,
  authentication: ProviderAuthentication,
): void => {
  const index = capabilities.findIndex((item) => item.id === id);
  if (index < 0) return;
  const next = capabilities.slice();
  next[index] = { ...next[index], authentication };
  capabilities = next;
  emit();
};

/**
 * Inspected transport readiness. Claude also requires a verified native session.
 */
export const providerReadyForAnalysis = (
  id: string,
  items: readonly VisualProviderCapability[] = capabilities,
): boolean => {
  const capability = items.find((item) => item.id === id);
  if (!capability || capability.availability !== 'detected') return false;
  if (id === 'ollama') {
    return (
      capability.automaticAnalysis &&
      capability.protocol === 'v1' &&
      capability.image === 'supported' &&
      Boolean(capability.models?.length)
    );
  }
  if (id === 'local-model') {
    // A stopped or failed engine still starts on demand; only a missing model or an unsupported
    // computer blocks the analysis.
    return (
      capability.automaticAnalysis &&
      capability.protocol === 'v1' &&
      capability.image === 'supported' &&
      capability.localState !== undefined &&
      capability.localState !== 'missing' &&
      capability.localState !== 'unsupported'
    );
  }
  if (capability.transport === 'acp' || isCustomAcpId(id) || id === 'opencode') {
    return (
      capability.automaticAnalysis &&
      capability.protocol === 'v1' &&
      capability.image === 'supported'
    );
  }
  if (id === 'chatgpt')
    return (
      capability.automaticAnalysis &&
      capability.transport === 'studio-http' &&
      capability.authentication === 'succeeded'
    );
  if (id === 'claude-code' && capability.authentication !== 'succeeded') return false;
  return capability.automaticAnalysis && capability.transport === 'local-cli';
};

/** Cozy's `t`. Status lines go through it so they follow Cozy's language. */
export type StatusTranslate = (key: MessageKey, params?: Record<string, string | number>) => string;

const authLabel = (authentication: ProviderAuthentication, t: StatusTranslate): string =>
  t(
    authentication === 'required'
      ? 'promptWizard.settings.status.auth.required'
      : authentication === 'succeeded'
        ? 'promptWizard.settings.status.auth.succeeded'
        : 'promptWizard.settings.status.auth.unverified',
  );

/** Keep the user's explicit choice when it still identifies an available local vision model. */
export const ollamaModelFor = (
  saved: unknown,
  capability: VisualProviderCapability | undefined,
): string | undefined =>
  typeof saved === 'string' && capability?.models?.includes(saved) ? saved : undefined;

/** Not installed, not running, no vision model, ready. */
const ollamaStatusLabel = (capability: VisualProviderCapability, t: StatusTranslate): string => {
  if (providerReadyForAnalysis('ollama', [capability])) {
    return t('promptWizard.settings.status.ollamaModels', {
      count: capability.models?.length ?? 0,
      version: capability.version ? ` · Ollama ${capability.version}` : '',
    });
  }
  if (capability.availability === 'not-detected')
    return t('promptWizard.settings.status.ollamaMissing');
  if (capability.protocol === 'error') return t('promptWizard.settings.status.ollamaStopped');
  if (capability.protocol === 'unsupported')
    return t('promptWizard.settings.status.ollamaUpdate', {
      version: OLLAMA_MINIMUM_PRIVATE_VERSION,
    });
  if (capability.protocol === 'v1') return t('promptWizard.settings.status.ollamaNoModel');
  return t('promptWizard.settings.status.unchecked');
};

/** No model, unsupported computer, ready, loading, using the GPU, failed. */
const localModelStatusLabel = (
  capability: VisualProviderCapability,
  t: StatusTranslate,
): string => {
  switch (capability.localState) {
    case 'ready':
      return t('promptWizard.settings.status.localReady');
    case 'loading':
      return t('promptWizard.settings.status.localLoading');
    case 'in-use':
      return t('promptWizard.settings.status.localInUse');
    case 'failed':
      return t('promptWizard.settings.status.localFailed');
    case 'unsupported':
      return t('promptWizard.settings.status.localUnsupported');
    case 'missing':
      return t('promptWizard.settings.status.localMissing');
    default:
      return t('promptWizard.settings.status.unchecked');
  }
};

/** The agent's state in one line, in Cozy's language: pass Cozy's `t`. */
export const providerStatusLabel = (
  capability: VisualProviderCapability,
  t: StatusTranslate,
): string => {
  if (capability.id === 'ollama') return ollamaStatusLabel(capability, t);
  if (capability.id === 'local-model') return localModelStatusLabel(capability, t);
  if (capability.id === 'chatgpt')
    return t(
      providerReadyForAnalysis('chatgpt', [capability])
        ? 'promptWizard.settings.status.chatgptReady'
        : 'promptWizard.settings.status.chatgptSignIn',
    );
  const version = capability.version ? ` · ${capability.version}` : '';
  const auth = authLabel(capability.authentication, t);
  // Detected only when the agent is there: an agent that is not found has nothing to sign in to.
  if (
    capability.id === 'claude-code' &&
    capability.automaticAnalysis &&
    capability.availability === 'detected'
  )
    return t('promptWizard.settings.status.detectedAuth', { version, auth });
  if (providerReadyForAnalysis(capability.id, [capability]))
    return t('promptWizard.settings.status.detectedAutomatic', { version, auth });
  if (capability.availability === 'detected' && capability.image === 'unsupported')
    return t('promptWizard.settings.status.detectedNoImage', { version });
  if (capability.availability === 'detected')
    return t('promptWizard.settings.status.detectedManual', { version });
  if (capability.availability === 'not-detected')
    return t('promptWizard.settings.status.notDetected');
  if (capability.transport === 'acp' && capability.protocol === 'error')
    return t('promptWizard.settings.status.acpError');
  if (capability.availability === 'unsupported-client')
    return t('promptWizard.settings.status.unsupportedClient');
  return t('promptWizard.settings.status.unchecked');
};

export interface AnalysisClientChoice {
  id: AnalysisProviderId;
  label: string;
}

export const analysisClientChoices = (
  current: unknown,
  items: readonly VisualProviderCapability[] = capabilities,
): AnalysisClientChoice[] => {
  const byId = new Map(items.map((item) => [item.id, item]));
  // The name only: the selector shows the state on its own line, through `providerStatusLabel`.
  const choices: AnalysisClientChoice[] = ANALYSIS_PROVIDER_REGISTRY.filter(
    (definition) => !definition.chatOnly,
  ).map((definition) => ({
    id: definition.id,
    label: byId.get(definition.id)?.label ?? definition.label,
  }));
  for (const capability of items) {
    if (!isCustomAcpId(capability.id) || choices.some((choice) => choice.id === capability.id))
      continue;
    choices.push({ id: capability.id, label: capability.label });
  }
  const parsed = parseAnalysisProviderId(current);
  if (parsed && !isChatOnlyProvider(parsed) && !choices.some((choice) => choice.id === parsed)) {
    choices.push({ id: parsed, label: byId.get(parsed)?.label ?? parsed });
  }
  return choices;
};

/** The chat's agent picker: the analysis agents without the manual exchange, plus ChatGPT. */
export const chatAgentChoices = (
  current: unknown,
  items: readonly VisualProviderCapability[] = capabilities,
): AnalysisClientChoice[] => [
  ...analysisClientChoices(current, items).filter((choice) => choice.id !== 'manual'),
  ...ANALYSIS_PROVIDER_REGISTRY.filter((definition) => definition.chatOnly).map((definition) => ({
    id: definition.id,
    label: items.find((item) => item.id === definition.id)?.label ?? definition.label,
  })),
];
