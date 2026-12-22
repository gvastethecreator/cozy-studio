/** Image bytes an analysis accepts, in the browser, the route, the library and the MCP tools. */
export const MAX_ANALYSIS_IMAGE_BYTES = 8 * 1024 * 1024;
/** The longest edge of the copy an agent receives. The stored image keeps its own size. */
export const ANALYSIS_IMAGE_MAX_EDGE = 1568;
/** Characters of the system instruction. */
export const MAX_ANALYSIS_INSTRUCTION_CHARS = 64_000;
/**
 * Bytes of the output schema as JSON. Claude Code receives it on argv; 20 KiB was checked through a
 * Windows argument echo. The process runner keeps a 24 KiB budget for all arguments together.
 */
export const MAX_ANALYSIS_SCHEMA_BYTES = 20 * 1024;
/** JSON characters of a report an agent returns. */
export const MAX_ANALYSIS_REPORT_CHARS = 2 * 1024 * 1024;

/** `GET /visual/providers`: every read-only probe together. */
export const PROVIDER_INSPECTION_MS = 25_000;
/** The process runner refuses longer deadlines. */
export const MAX_AGENT_TIMEOUT_MS = 600_000;

export type AnalysisDeadlineAgent =
  | 'claude-code'
  | 'codex'
  | 'opencode'
  | 'ollama'
  | 'local-model'
  | 'neon'
  | 'chatgpt'
  | 'acp';

/** How long the agent itself may run. Claude Code with reasoning needs minutes for a full report. */
export const ANALYSIS_AGENT_TIMEOUT_MS: Readonly<Record<AnalysisDeadlineAgent, number>> = {
  'claude-code': 480_000,
  codex: 300_000,
  opencode: 300_000,
  ollama: 480_000,
  'local-model': 480_000,
  // One HTTP call per chat turn; no process to start.
  neon: 180_000,
  chatgpt: 180_000,
  acp: 300_000,
};

const deadlineAgent = (providerId: string): AnalysisDeadlineAgent =>
  providerId === 'claude-code' ||
  providerId === 'codex' ||
  providerId === 'opencode' ||
  providerId === 'ollama' ||
  providerId === 'local-model' ||
  providerId === 'neon' ||
  providerId === 'chatgpt'
    ? providerId
    : 'acp';

/** Default agent deadline for a provider. */
export const analysisAgentTimeoutMs = (providerId: string): number =>
  ANALYSIS_AGENT_TIMEOUT_MS[deadlineAgent(providerId)];

/**
 * True when `timeoutMs` is a valid "more time" request for one attempt: a whole number of
 * milliseconds above the agent's default and at most `MAX_AGENT_TIMEOUT_MS`.
 */
export const isAnalysisTimeoutOverride = (providerId: string, timeoutMs: unknown): boolean =>
  typeof timeoutMs === 'number' &&
  Number.isSafeInteger(timeoutMs) &&
  timeoutMs > analysisAgentTimeoutMs(providerId) &&
  timeoutMs <= MAX_AGENT_TIMEOUT_MS;
