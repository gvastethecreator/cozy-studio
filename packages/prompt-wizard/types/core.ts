import type { AnalysisProviderId } from '../domain/analysis/contracts';
import type { ClaudeCodeEffort, ClaudeCodeModel } from '../domain/analysis/providers';

export enum MediaType {
  IMAGE = 'IMAGE',
}

export type AspectRatio =
  | '1:1'
  | '4:3'
  | '3:4'
  | '16:9'
  | '9:16'
  | '21:9'
  | '3:2'
  | '2:3'
  | '5:4'
  | '4:5';
export type ImageSize = '1K' | '2K' | '4K';

export interface UploadedMedia {
  name: string;
  data: string; // Base64
  mimeType: string;
  type: MediaType;
  previewUrl: string;
  aspectRatio?: AspectRatio;
  thumbnail?: string;
  storageUrl?: string;
  /** The Cozy catalog image this reference came from (Library menu or drop). A link, not a copy. */
  catalogImageId?: string;
}

export enum SessionMode {
  SESSIONS = 'SESSIONS',
  ANALYZER = 'ANALYZER',
  /** Every prompt of the project. Needs a project, not a session. */
  PROMPTS = 'PROMPTS',
  TRASH = 'TRASH',
}

export interface GlobalSettings {
  /** The default agent. A session can pick another one without changing this. */
  analysisProviderId?: AnalysisProviderId;
  /** Installed Ollama vision model for local analysis. */
  ollamaModel?: string;
  /** Claude Code `--model`. Absent or `null` (a patch can clear it): the account default. */
  claudeModel?: ClaudeCodeModel | null;
  /** Claude Code `--effort`. Absent or `null`: the account default. */
  claudeEffort?: ClaudeCodeEffort | null;
  /** Image provider chosen for new Cozy requests. */
  cozyProviderId?: string;
  /** The anti-slop switch: filters filler tokens and asks for physical description. */
  enableHighFidelity: boolean;
}
