import {
  PromptFormat,
  PromptStyle,
  PromptDetailLevel,
  MediaType,
  AnalysisPreset,
} from '../../types';

export enum Intent {
  // Core Intents
  T2I = 'T2I',
  I2I = 'I2I',
  EDIT_IMAGE = 'EDIT_IMAGE',
  T2V = 'T2V',
  I2V = 'I2V',
  UI2CODE = 'UI2CODE',
  CODE_GEN = 'CODE_GEN',
  CODE_REPAIR = 'CODE_REPAIR',
  AUDIO_MUSIC = 'AUDIO_MUSIC',
  T2S = 'T2S',
  AGENT_PROMPT = 'AGENT_PROMPT',

  // Legacy mappings (to be migrated)
  GENERAL = 'GENERAL',
  IMAGE_ANALYSIS = 'IMAGE_ANALYSIS',
  VIDEO_ANALYSIS = 'VIDEO_ANALYSIS',
}

export enum TargetFamily {
  IMAGE_CLOSED = 'image_closed', // MJ, DALL-E 3
  IMAGE_OPEN = 'image_open', // SDXL, Flux
  // Video families. Generators per family: `domain/video/generators.ts`.
  VIDEO_PROSE = 'video_prose', // cinematic prose
  VIDEO_SHOTLIST = 'video_shotlist', // ordered shots, no seconds
  VIDEO_MOTION_LINE = 'video_motion_line', // one motion sentence
  CODE_LLM = 'code_llm',
  AUDIO_MUSIC = 'audio_music',
  TTS = 'tts',
}

export enum OutputType {
  PROMPT_TEXT = 'PROMPT_TEXT',
  PROMPT_STRUCTURED = 'PROMPT_STRUCTURED',
  CODE_IMPLEMENTATION = 'CODE_IMPLEMENTATION',
  STORYBOARD = 'STORYBOARD',
  AUDIO_PROMPT = 'AUDIO_PROMPT',
  AGENT_SYSTEM_PROMPT = 'AGENT_SYSTEM_PROMPT',
  EDIT_INSTRUCTIONS = 'EDIT_INSTRUCTIONS',
}

export interface TargetConfig {
  provider: string; // 'midjourney', 'local', or another explicit prompt target
  family: TargetFamily;
  model: string; // 'dalle-3', 'flux-pro', etc.
  outputFormat: OutputType;
  capabilities?: {
    supportsNegativePrompt?: boolean;
    supportsParams?: boolean;
    supportsReferenceImages?: boolean;
    supportsExactTextRendering?: 'none' | 'partial' | 'strong';
  };
}

export interface PromptContext {
  text: string;
  media?: {
    data?: string;
    mimeType: string;
    type: MediaType;
    ref?: string; // asset:// reference
    role?: 'reference' | 'constraints' | 'style';
  }[];
  docs?: {
    ref: string;
    role: string;
  }[];
  constraints?: {
    language?: string;
    aspectRatio?: string;
    noText?: boolean;
    preserveIdentity?: boolean;
    safetyProfile?: 'strict' | 'standard' | 'permutation';
    qualityProfile?: 'draft' | 'high' | 'ultra';
    styleProfile?: string; // ID of the style profile

    // UI Specific
    framework?: string;
    styling?: string;

    // Audio Specific
    bpm?: number;
    durationSeconds?: number;
  };
  preset?: AnalysisPreset;
}

export interface PromptingStrategy {
  templateId: string;
  methodologyStack: string[]; // 'constraint-first', 'anti-bloat', etc.
  slots: Record<string, any>;
  variants?: {
    count: number;
    diversify: string[]; // ['lighting', 'composition']
  };
}

export interface ExpectedOutput {
  type: OutputType;
  schemaId?: string; // 'out_prompt_text_v1', 'out_storyboard_v1'
}

export interface Telemetry {
  workspaceId?: string;
  sessionId?: string;
  tags?: string[];
  createdAt: number;
}

// THE CORE CONTRACT
export interface PromptSpec {
  version: string;
  id: string;
  intent: Intent;
  targets?: TargetConfig[];
  context: PromptContext;

  // Constraints lifted to root level to match usage in services
  constraints: {
    formats?: PromptFormat[];
    styles?: PromptStyle[];
    detailLevel?: PromptDetailLevel;
    enableHighFidelity?: boolean;
    quantity?: number;
    motionIntensity?: any;
    [key: string]: any;
  };

  // Prompting strategy components at root level
  slots?: Record<string, any>;
  methodologyStack?: string[];

  prompting?: PromptingStrategy;
  expectedOutput?: ExpectedOutput;
  telemetry?: Telemetry;
}

export interface OutputTrace {
  templateId: string;
  appliedMethods: string[];
  slotsFilled: string[];
  conflictsResolved: Array<{ field: string; winner: string; loser: string }>;
  tokenEstimate: number;
  sourceMap?: Record<string, string>; // slot -> source (context/preset)
}
