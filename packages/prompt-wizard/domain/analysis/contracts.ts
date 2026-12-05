import type {
  AnalysisPreset,
  MotionIntensity,
  PromptDetailLevel,
  PromptFormat,
  PromptStyle,
  VideoTargetSettings,
} from '../../types/ai';
import type {
  ElementKind,
  EnvironmentExtractionJSON,
  PromptElement,
  PromptResult,
  SceneComposition,
  SceneGraph,
  StyleExtractionJSON,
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

/** Version 2: `content_video` has three takes, plus `elements`, `transferableStyle` and the sheet fields. */
export const VISUAL_ANALYSIS_SCHEMA_VERSION = 2 as const;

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
 * What one analysis covers. One bounded-analysis mechanism serves an added piece's prompt
 * (`element`), "ask only for that part" of a style (`transferable_style`) and comparing a result
 * (`comparison`). Until they are implemented, the route accepts only `full`.
 */
export const ANALYSIS_SCOPES = ['full', 'element', 'transferable_style', 'comparison'] as const;
export type AnalysisScope = (typeof ANALYSIS_SCOPES)[number];
export const SUPPORTED_ANALYSIS_SCOPES: readonly AnalysisScope[] = ['full'];

/** The report options the schema was built from. The route rebuilds the schema from them. */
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
  image: {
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
  execute?: (request: VisualAnalysisRequest, signal?: AbortSignal) => Promise<unknown>;
}

/** Phases of a running analysis, as `prompt_wizard.analysis_progress` reports them. */
export type AnalysisPhase = 'starting' | 'thinking' | 'writing';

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
  'image_too_large',
  'invalid_request',
  'scope_unsupported',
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
  'report_invalid',
  'analysis_failed',
] as const;
export type AnalysisRouteErrorCode = (typeof ANALYSIS_ROUTE_ERROR_CODES)[number];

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
    schemaVersion: typeof VISUAL_ANALYSIS_SCHEMA_VERSION;
    providerId: AnalysisProviderId;
    model?: string;
    analyzedAt: number;
  };
}

export interface AnalysisNormalizationOptions {
  providerId?: AnalysisProviderId;
  model?: string;
  preset?: AnalysisPreset;
  formats?: PromptFormat[];
  styles?: PromptStyle[];
  detailLevel?: PromptDetailLevel;
  intent?: string;
  generateTechnicalReport?: boolean;
  generateGeneralPrompts?: boolean;
  expectedPromptCount?: number;
  /** Video target the request was built with. Absent means the default generator. */
  video?: Partial<VideoTargetSettings>;
  now?: number;
}
