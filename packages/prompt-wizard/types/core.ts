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
  | '4:5'
  | import('../../shared/src/googleImageContract').GoogleExtendedImageRatio;
export type ImageSize = '512px' | '1K' | '2K' | '4K' | '8K';

export interface UploadedMedia {
  name: string;
  /** Only sessions migrated from v3 without a catalog id: the bytes they kept, read by this id. */
  imageId?: string;
  /** Base64, only in memory before the image enters Cozy's catalog. The library never keeps it. */
  data?: string;
  mimeType: string;
  type: MediaType;
  /** Derived when the session loads (the image route by id), or a data URL before storing. */
  previewUrl: string;
  width?: number;
  height?: number;
  aspectRatio?: AspectRatio;
  thumbnail?: string;
  storageUrl?: string;
  /** The session image, a Cozy catalog id. The Wizard reads its bytes by this id; no copy. */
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
  /** The chat's agent. Absent: the default agent above. May be `chatgpt`, never `manual`. */
  chatProviderId?: AnalysisProviderId;
  /** Installed Ollama vision model for local analysis. */
  ollamaModel?: string;
  /** Claude Code `--model` for every turn with an image. Absent: Sonnet; `null`: the account default. */
  claudeModel?: ClaudeCodeModel | null;
  /** Claude Code `--effort`. Absent or `null`: the account default. */
  claudeEffort?: ClaudeCodeEffort | null;
  /** Claude Code model for chat turns without an image. Absent: Sonnet; `null`: the account default. */
  claudeChatModel?: ClaudeCodeModel | null;
  /** Claude Code effort for chat turns without an image. Absent or `null`: the account default. */
  claudeChatEffort?: ClaudeCodeEffort | null;
  /** Image provider chosen for new Cozy requests. */
  cozyProviderId?: string;
  /** The anti-slop switch: filters filler tokens and asks for physical description. */
  enableHighFidelity: boolean;
}
