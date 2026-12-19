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

/** `studio-http`: Studio runs the call with its own sign-in (ChatGPT); the caller holds no credential. */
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

/** Claude Code `--model` aliases the client accepts. No value means the account default. */
export const CLAUDE_CODE_MODELS = ['sonnet', 'opus', 'fable', 'haiku'] as const;
export type ClaudeCodeModel = (typeof CLAUDE_CODE_MODELS)[number];
/** Claude Code `--effort` levels, as `claude --help` lists them. No value means the account default. */
export const CLAUDE_CODE_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const;
export type ClaudeCodeEffort = (typeof CLAUDE_CODE_EFFORTS)[number];
export const isClaudeCodeModel = (value: unknown): value is ClaudeCodeModel =>
  (CLAUDE_CODE_MODELS as readonly unknown[]).includes(value);
export const isClaudeCodeEffort = (value: unknown): value is ClaudeCodeEffort =>
  (CLAUDE_CODE_EFFORTS as readonly unknown[]).includes(value);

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

export const isCustomAcpId = (value: unknown): value is `acp:${string}` =>
  typeof value === 'string' && ACP_PROVIDER_ID.test(value);
export type AnalysisImageMimeType = 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif';

/** Portable JSON Schema; contains no SDK objects or filesystem references. */
export interface AnalysisJsonSchema {
  type: 'object' | 'array' | 'string' | 'number' | 'integer' | 'boolean';
  description?: string;
  properties?: Record<string, AnalysisJsonSchema>;
  required?: string[];
  additionalProperties?: boolean;
  items?: AnalysisJsonSchema;
  minItems?: number;
  maxItems?: number;
  minLength?: number;
  maxLength?: number;
  minimum?: number;
  maximum?: number;
  pattern?: string;
  enum?: (string | number | boolean)[];
}

export type AnalysisPhase = 'starting' | 'thinking' | 'writing';

/**
 * Phase notice from an agent adapter. `model` is the model the agent reports it runs (Claude Code
 * sends it in `init`), so the log names it when the request left the model to the account.
 */
export type AnalysisPhaseListener = (
  phase: AnalysisPhase,
  detail?: {
    model?: string;
    /** Local model, during `starting`: waiting for the GPU or loading the model. */
    engine?: 'waiting_gpu' | 'waiting_comfy' | 'loading';
  },
) => void;

/** Provider input only. The caller owns its task schema and validates the returned object. */
export interface VisualAnalysisRequest {
  providerId: AnalysisProviderId;
  image?: { mimeType: AnalysisImageMimeType; base64: string };
  referenceImage?: { mimeType: AnalysisImageMimeType; base64: string };
  systemInstruction: string;
  outputSchema: AnalysisJsonSchema;
  model?: string;
  effort?: ClaudeCodeEffort;
  timeoutMs?: number;
  confirmCredits?: true;
}
export const HOST_CLIENTS: readonly AnalysisProviderDefinition[] = [
  {
    id: 'claude-code',
    label: 'Claude Code',
    transport: 'local-cli',
    automaticAnalysis: true,
    manualTransfer: true,
    detail:
      'Sends the image to Anthropic through the session of your Claude Code installation. Studio checks the session before it analyzes.',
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
      'Uses a vision model installed on this computer. Studio blocks remote models and never pulls a model.',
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
