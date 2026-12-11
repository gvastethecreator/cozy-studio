// Every analysis limit and deadline lives here: image bytes, request and report size, the
// Claude Code schema argument and one deadline per agent. The browser, the route, the process
// runner and Cozy's server entry all read this file.
//
// Kept free of runtime imports: Cozy's server entry reads the idle timeouts for every request, also
// when the Prompt Wizard module is off and none of its server code is loaded.

export const PROMPT_WIZARD_API_ROOT = '/api/prompt-wizard/v1';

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
/**
 * Body of `POST /visual/analyze`: the instruction, the schema and a margin. The image travels by
 * id; the route reads its bytes.
 */
export const MAX_ANALYSIS_REQUEST_BYTES = 4 * MAX_ANALYSIS_INSTRUCTION_CHARS + 256 * 1024;
/** JSON characters of a report an agent returns. */
export const MAX_ANALYSIS_REPORT_CHARS = 2 * 1024 * 1024;

/** Wizard Chat: what one turn may carry and answer. */
export const CHAT_MESSAGE_MAX_CHARS = 4_000;
/** Earlier turns sent with a request, newest last; older ones are dropped first. */
export const CHAT_HISTORY_MAX_TURNS = 8;
export const CHAT_HISTORY_MAX_CHARS = 6_000;
/** The prompt `variations` rewrites, and each style name `compose` may name. */
export const CHAT_SOURCE_PROMPT_MAX_CHARS = 8_000;
export const CHAT_STYLE_NAMES_MAX = 4;
/** Cards in one reply, and prompts one `compose` or `variations` turn may ask for. */
export const MAX_CHAT_CARDS = 8;
export const MAX_CHAT_CARD_CHARS = 8_000;
export const MAX_CHAT_SAY_CHARS = 1_200;
/** Library limits for chats and the saved prompts shelf. */
export const MAX_CHAT_TURNS_STORED = 400;
export const MAX_CHAT_TITLE_CHARS = 120;
export const MAX_SAVED_PROMPT_CHARS = 16_000;
export const MAX_SAVED_PROMPTS_PER_WRITE = 48;
export const MAX_PROMPT_TAGS = 16;
/** Variations read at most this many Library images at once. */
export const MAX_VARIATION_SOURCES = 8;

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
  | 'chatgpt'
  | 'acp';

/**
 * Output tokens the local engine may spend on one report. A full report takes 2 800 to 8 800
 * (6.3, measured); the cap leaves room for the longest one inside a 24 576 token slot.
 */
export const LOCAL_MODEL_MAX_OUTPUT_TOKENS = 12_000;

/** How long the agent itself may run. Claude Code with reasoning needs minutes for a full report. */
export const ANALYSIS_AGENT_TIMEOUT_MS: Readonly<Record<AnalysisDeadlineAgent, number>> = {
  'claude-code': 480_000,
  codex: 300_000,
  opencode: 300_000,
  ollama: 480_000,
  'local-model': 480_000,
  // One HTTP call per chat turn; no process to start.
  chatgpt: 180_000,
  acp: 300_000,
};

/** The route stops this long after the agent's deadline, so the agent's own timeout wins. */
const ROUTE_MARGIN_MS = 10_000;
/** The browser waits this long after the route, so it receives the route's error. */
const CLIENT_MARGIN_MS = 10_000;

export interface AnalysisDeadlines {
  /** The agent process or HTTP call. */
  agentMs: number;
  /** `POST /visual/analyze` gives up and answers `analysis_timeout`. */
  routeMs: number;
  /** The browser aborts its request. */
  clientMs: number;
}

const deadlineAgent = (providerId: string): AnalysisDeadlineAgent =>
  providerId === 'claude-code' ||
  providerId === 'codex' ||
  providerId === 'opencode' ||
  providerId === 'ollama' ||
  providerId === 'local-model' ||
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

/** `timeoutMs` is the request's "more time" override; an invalid one falls back to the default. */
export function analysisDeadlines(providerId: string, timeoutMs?: number): AnalysisDeadlines {
  const agentMs = isAnalysisTimeoutOverride(providerId, timeoutMs)
    ? (timeoutMs as number)
    : analysisAgentTimeoutMs(providerId);
  return {
    agentMs,
    routeMs: agentMs + ROUTE_MARGIN_MS,
    clientMs: agentMs + ROUTE_MARGIN_MS + CLIENT_MARGIN_MS,
  };
}

/** The longest browser deadline of any attempt, "more time" included. */
export const MAX_ANALYSIS_CLIENT_MS = MAX_AGENT_TIMEOUT_MS + ROUTE_MARGIN_MS + CLIENT_MARGIN_MS;

/** Library operations through `POST /library`. */
export const LIBRARY_REQUEST_MS = 60_000;

/** `GET /local-models/events` is a long-lived event stream; the manager sends a heartbeat. */
const LOCAL_MODELS_EVENTS_PATH = `${PROMPT_WIZARD_API_ROOT}/local-models/events`;

/**
 * Bun's per-request idle timeout in seconds for Cozy's server entry. Bun caps it at 255 s, below
 * the analysis deadline, so the analyze route turns it off (0) and relies on its own deadline.
 */
export function getPromptWizardRequestIdleTimeout(
  method: string,
  pathname: string,
): number | undefined {
  if (method === 'GET' && pathname === `${PROMPT_WIZARD_API_ROOT}/visual/providers`) {
    return PROVIDER_INSPECTION_MS / 1000 + 5;
  }
  if (method === 'POST' && pathname === `${PROMPT_WIZARD_API_ROOT}/visual/analyze`) return 0;
  if (method === 'GET' && pathname === LOCAL_MODELS_EVENTS_PATH) return 0;
  if (method === 'POST' && pathname === `${PROMPT_WIZARD_API_ROOT}/library`) {
    return LIBRARY_REQUEST_MS / 1000 + 5;
  }
  return undefined;
}
