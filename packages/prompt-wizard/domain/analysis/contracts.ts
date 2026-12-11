import type {
  AnalysisPreset,
  MotionIntensity,
  PromptDetailLevel,
  PromptFormat,
  PromptStyle,
  VideoTargetSettings,
} from '../../types/ai';
import type {
  AnalysisComparison,
  ElementKind,
  EnvironmentExtractionJSON,
  PromptElement,
  PromptResult,
  SceneComposition,
  SceneGraph,
  StyleExtractionJSON,
  TransferableStyle,
  VisualAnalysis,
} from '../../types/session';
import {
  ANALYSIS_PROVIDER_IDS,
  analysisClientChoices,
  isAnalysisProviderId,
  isCustomAcpId,
  parseAnalysisProviderId,
  visualTransportIsAutomatic,
  type AnalysisProviderId,
  type ClaudeCodeEffort,
} from './providers';

/**
 * Version 3: `transferableStyle` has eight fields and is required; `temporal`,
 * `harmony`, `actors`, `keywords` and `replication_guide` are gone; bounded scopes run.
 * Version 2 added three video takes, `elements`, `transferableStyle` and the sheet fields.
 * A v2 report still reads (see `normalizeVisualAnalysisOutput`).
 */
export const VISUAL_ANALYSIS_SCHEMA_VERSION = 3 as const;

export {
  ANALYSIS_PROVIDER_IDS,
  analysisClientChoices,
  isAnalysisProviderId,
  isCustomAcpId,
  parseAnalysisProviderId,
  visualTransportIsAutomatic,
  type AnalysisProviderId,
};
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

/**
 * What one analysis covers. One bounded-analysis mechanism, with the same agent, serves an added
 * piece's prompt (`element`), "ask only for that part" of a style (`transferable_style`) and
 * comparing a result with its reference (`comparison`). Each scope has its own instruction
 * (`buildAnalysisInstructions`) and schema (`createRequestOutputSchema`).
 */
export const ANALYSIS_SCOPES = [
  'full',
  'element',
  'transferable_style',
  'comparison',
  'question',
  'compose',
  'variations',
] as const;
export type AnalysisScope = (typeof ANALYSIS_SCOPES)[number];

/**
 * Wizard Chat scopes: one chat turn each, answered as a short reply and cards.
 * `question` asks about the attached image, `compose` writes prompts from the user's words (the
 * only scope that may run without an image), `variations` rewrites the attached image's prompt
 * along named axes.
 */
export const CHAT_SCOPES = ['question', 'compose', 'variations'] as const;
export type ChatScope = (typeof CHAT_SCOPES)[number];
export const isChatScope = (scope: unknown): scope is ChatScope =>
  (CHAT_SCOPES as readonly unknown[]).includes(scope);
/** Scopes that may run without an image. */
export const scopeNeedsImage = (scope: AnalysisScope): boolean => scope !== 'compose';

/** The prompt formats a chat card may carry. Video is one prose prompt in V1. */
export const CHAT_PROMPT_FORMATS = ['natural', 'midjourney', 'video'] as const;
export type ChatPromptFormat = (typeof CHAT_PROMPT_FORMATS)[number];

/** One card of a chat reply. A `prompt` card is English; an `answer` card follows Cozy's language. */
export interface ChatCard {
  kind: 'prompt' | 'answer';
  title: string;
  text: string;
  /** `prompt` cards: the format the text follows. */
  format?: ChatPromptFormat;
  /** `variations`: the axis this variant changes, in Cozy's language. */
  axis?: string;
}

/** A validated chat reply: one short line and at most `MAX_CHAT_CARDS` cards. */
export interface ChatReply {
  say: string;
  cards: ChatCard[];
}

/** Language of the report's human text. Prompts and style fields are always English. */
export type AnalysisReportLanguage = 'en' | 'es';

/**
 * The report options the schema was built from. The route rebuilds the schema from them and the
 * scope. A bounded scope sends both flags false and nothing else.
 */
export interface VisualAnalysisRequestOptions {
  generateTechnicalReport: boolean;
  generateGeneralPrompts: boolean;
  expectedPromptCount?: number;
  /** Video target of `content_video`. Absent means the default generator. */
  video?: Partial<VideoTargetSettings>;
}

export interface VisualAnalysisRequest {
  schemaVersion: typeof VISUAL_ANALYSIS_SCHEMA_VERSION;
  providerId: AnalysisProviderId;
  /** Wizard session the analysis belongs to; `prompt_wizard.analysis_progress` events carry it. */
  sessionId?: string;
  scope: AnalysisScope;
  options: VisualAnalysisRequestOptions;
  /** Absent only for scope `compose`, a text-only chat turn. */
  image?: {
    mimeType: AnalysisImageMimeType;
    base64: string;
  };
  /**
   * Scope `comparison` only: the reference. `image` is then the generated result, and an
   * agent gets the result first and the reference second.
   */
  referenceImage?: {
    mimeType: AnalysisImageMimeType;
    base64: string;
  };
  systemInstruction: string;
  outputSchema: AnalysisJsonSchema;
  /**
   * `ollama`: the installed model, required. `claude-code`: optional `--model`, one of
   * `CLAUDE_CODE_MODELS`; absent means the account default. Rejected for other clients.
   */
  model?: string;
  /** `claude-code` only: `--effort`. Absent means the account default. */
  effort?: ClaudeCodeEffort;
  /**
   * "More time" for this attempt: the agent's deadline in ms, above its default and at most
   * `MAX_AGENT_TIMEOUT_MS` (`isAnalysisTimeoutOverride`). Absent means the agent's default.
   */
  timeoutMs?: number;
  /**
   * `local-model` only: "Analyze without waiting". The engine runs with experts on the CPU
   * instead of waiting for the GPU. Rejected for other clients.
   */
  withoutWaiting?: true;
  /**
   * `chatgpt` only: the user confirmed that this one turn may spend ChatGPT credits (the usage
   * window is used up, or Studio cannot read it). Rejected for other clients.
   */
  confirmCredits?: true;
}

export interface AnalysisExecutionOptions {
  providerId: AnalysisProviderId;
  /** Model name, sent with the request and kept in provenance. */
  model?: string;
  /** Claude Code effort for this attempt. */
  effort?: ClaudeCodeEffort;
  /** "More time" for this attempt; see `VisualAnalysisRequest.timeoutMs`. */
  timeoutMs?: number;
  /** Wizard session id, for progress events. */
  sessionId?: string;
  /** "Analyze without waiting"; see `VisualAnalysisRequest.withoutWaiting`. */
  withoutWaiting?: true;
  /** ChatGPT credit confirmation for this turn; see `VisualAnalysisRequest.confirmCredits`. */
  confirmCredits?: true;
  execute?: (request: VisualAnalysisCall, signal?: AbortSignal) => Promise<unknown>;
}

/**
 * The image an analysis call names. A Cozy catalog id, or the SHA-256 id of the bytes a v3
 * session kept. The route reads the bytes and makes the agent's copy.
 */
export type AnalysisImageRef = { catalogImageId: string } | { imageId: string };

/** What the browser sends to `POST /visual/analyze`: the request with its image named by id. */
export type VisualAnalysisCall = Omit<VisualAnalysisRequest, 'image' | 'referenceImage'> & {
  /** Absent only for scope `compose`. */
  image?: AnalysisImageRef;
  /** Scope `comparison`: the reference, by id like `image`. */
  referenceImage?: AnalysisImageRef;
};

/** Phases of a running analysis, as `prompt_wizard.analysis_progress` reports them. */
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

/**
 * Error codes of the Prompt Wizard routes. Bodies are
 * `{ schemaVersion: 1, code, error, retryable, timeoutMs? }`: `error` is an English fallback for
 * logs; the UI translates `code`.
 */
export const ANALYSIS_ROUTE_ERROR_CODES = [
  // Any route
  'forbidden',
  'shutting_down',
  // POST /library and GET /library/revision
  'invalid_json',
  'library_request_malformed',
  'library_request_too_large',
  'library_unavailable',
  'library_invalid',
  'library_conflict',
  'library_not_found',
  'library_too_large',
  'library_read_only',
  'library_cancelled',
  'library_failed',
  // GET /visual/providers
  'provider_inspection_timeout',
  'provider_inspection_failed',
  // POST /visual/analyze: request
  'analysis_busy',
  'image_missing',
  'image_too_large',
  'invalid_request',
  'manual_transport',
  // POST /visual/analyze: the run
  'analysis_timeout',
  'analysis_cancelled',
  'executable_not_found',
  'executable_unsupported',
  'process_start_failed',
  'process_failed',
  'process_termination_unconfirmed',
  'output_too_large',
  'output_rejected',
  'client_auth_required',
  'client_auth_unverified',
  'client_rate_limited',
  'client_image_rejected',
  'client_tool_activity',
  'client_protocol_invalid',
  'client_report_missing',
  'client_analysis_failed',
  'acp_protocol_unsupported',
  'acp_image_unsupported',
  'codex_not_provided',
  'local_service_unavailable',
  'local_model_missing',
  // The local model manager's engine (llama-server)
  'local_engine_failed',
  'local_engine_no_memory',
  // ChatGPT chat turns: the usage gate before the call, Studio's own job codes
  'chatgpt_usage_exhausted',
  'chatgpt_credits_stopped',
  'chatgpt_credits_confirmation_required',
  'report_invalid',
  'analysis_failed',
] as const;
export type AnalysisRouteErrorCode = (typeof ANALYSIS_ROUTE_ERROR_CODES)[number];

/**
 * Errors of the analysis contract in the browser: building a request, the manual exchange and
 * reading a report. The UI translates `code` (`analysisContractErrorText`); `message` is English,
 * for logs and the MCP tools.
 */
export const ANALYSIS_CONTRACT_ERROR_CODES = [
  'no_transport',
  'invalid_provider',
  'invalid_session',
  'invalid_scope_input',
  'invalid_variants',
  'invalid_count',
  'invalid_aspect_ratio',
  'invalid_format',
  'instruction_too_long',
  'unsupported_media',
  'invalid_image',
  'image_too_large',
  'image_type_mismatch',
  'image_changed',
  'already_imported',
  'outdated_package',
  'scope_mismatch',
  'report_too_large',
  'not_json',
  'not_object',
  'request_mismatch',
  'package_too_large',
  'invalid_file_name',
  'report_invalid',
] as const;
export type AnalysisContractErrorCode = (typeof ANALYSIS_CONTRACT_ERROR_CODES)[number];

export class AnalysisContractError extends Error {
  constructor(
    readonly code: AnalysisContractErrorCode,
    /** English detail without content, such as the report path that failed. */
    readonly detail?: string,
  ) {
    super(`Analysis contract: ${code}${detail ? ` (${detail})` : ''}.`);
    this.name = 'AnalysisContractError';
  }
}

export interface AnalysisRouteErrorBody {
  schemaVersion: 1;
  code: AnalysisRouteErrorCode;
  /** English fallback; never shown in place of a translated text. */
  error: string;
  /** Repeating the same request can succeed (a deadline, a rate limit, a busy slot). */
  retryable: boolean;
  /** For `analysis_timeout`: the agent's deadline that was reached. */
  timeoutMs?: number;
}

export interface AnalysisProviderVideoTake {
  intensity: MotionIntensity;
  text: string;
  anchor: string;
  shots: { action: string; camera: string; energy: number }[];
}

export interface AnalysisProviderPrompt {
  title: string;
  content_t2i: string;
  content_i2i: string;
  /** Exactly three takes, one per intensity. A list keeps the schema small for argv transports. */
  content_video: AnalysisProviderVideoTake[];
  tags: string[];
}

export interface AnalysisProviderElement {
  kind: ElementKind;
  label: string;
  prompt: string;
  box_2d?: [number, number, number, number];
  confidence?: number;
}

export interface AnalysisVisualOutput extends Partial<VisualAnalysis> {
  palette: VisualAnalysis['palette'];
  lighting: VisualAnalysis['lighting'];
  camera: VisualAnalysis['camera'];
  extractedStyle: StyleExtractionJSON;
  extractedEnvironment: EnvironmentExtractionJSON;
  sceneGraph: SceneGraph;
}

/** A provider response is untrusted until runtime validation succeeds. */
export interface AnalysisProviderOutput {
  sessionTitle: string;
  technicalAnalysis?: string;
  visualAnalysis: AnalysisVisualOutput;
  prompts?: AnalysisProviderPrompt[];
  detectedTags: string[];
  elements?: AnalysisProviderElement[];
  sceneComposition?: SceneComposition;
}

export interface AnalysisResult {
  sessionTitle: string;
  technicalAnalysis?: string;
  visualAnalysis: VisualAnalysis;
  results: PromptResult[];
  detectedTags: string[];
  /** Proposed pieces, with local ids, selected, no generations yet. */
  elements: PromptElement[];
  sceneComposition?: SceneComposition;
  provenance: {
    /** Report contract that produced it. Stored sessions keep older numbers. */
    schemaVersion: number;
    providerId: AnalysisProviderId;
    model?: string;
    analyzedAt: number;
  };
}

/** Answers of the bounded scopes, validated. Nothing here is stored by the domain. */
export type ScopedAnalysisResult =
  | {
      scope: 'element';
      /** The piece's standalone prompt, with its box when the piece is visible. */
      element: Pick<PromptElement, 'prompt' | 'box_2d' | 'confidence'>;
    }
  | {
      scope: 'transferable_style';
      /** All eight fields; the UI fills only the ones the session lacks. */
      transferableStyle: Required<Omit<TransferableStyle, 'name' | 'tags'>> &
        Pick<TransferableStyle, 'name' | 'tags'>;
    }
  | {
      scope: 'comparison';
      comparison: Pick<
        AnalysisComparison,
        'palette_diff' | 'light_diff' | 'composition_diff' | 'corrected_prompt'
      >;
    }
  | { scope: ChatScope; reply: ChatReply };

export interface AnalysisNormalizationOptions {
  providerId?: AnalysisProviderId;
  model?: string;
  preset?: AnalysisPreset;
  formats?: PromptFormat[];
  styles?: PromptStyle[];
  detailLevel?: PromptDetailLevel;
  /** Variants the request asked for, after the general prompts: they mark their results. */
  selectedVariants?: string[];
  generateTechnicalReport?: boolean;
  generateGeneralPrompts?: boolean;
  expectedPromptCount?: number;
  /** Video target the request was built with. Absent means the default generator. */
  video?: Partial<VideoTargetSettings>;
  now?: number;
}
