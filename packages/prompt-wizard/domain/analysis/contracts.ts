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

export interface VisualAnalysisRequest {
  schemaVersion: typeof VISUAL_ANALYSIS_SCHEMA_VERSION;
  providerId: AnalysisProviderId;
  image: {
    mimeType: AnalysisImageMimeType;
    base64: string;
  };
  systemInstruction: string;
  outputSchema: AnalysisJsonSchema;
  /** Installed Ollama model. Required for `ollama`, rejected for other clients. */
  model?: string;
}

export interface AnalysisExecutionOptions {
  providerId: AnalysisProviderId;
  /** Local model name, sent with the request and kept in provenance. */
  model?: string;
  execute?: (request: VisualAnalysisRequest, signal?: AbortSignal) => Promise<unknown>;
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
