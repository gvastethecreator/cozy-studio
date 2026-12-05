import type { AnalysisProviderId } from '../domain/analysis/contracts';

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
  analysisProviderId?: AnalysisProviderId;
  /** Installed Ollama vision model for local analysis. */
  ollamaModel?: string;
  visualBaseUrl?: string;
  /** Image provider chosen for new Cozy requests. */
  cozyProviderId?: string;
  enableHighFidelity: boolean;
  reduceMotion: boolean;
  enableAntiSlop: boolean;
}
