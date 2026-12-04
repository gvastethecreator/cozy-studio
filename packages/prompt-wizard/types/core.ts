import type { AnalysisProviderId } from '../domain/analysis/contracts';

export enum MediaType {
  IMAGE = 'IMAGE',
  VIDEO = 'VIDEO',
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
}

export enum SessionMode {
  SESSIONS = 'SESSIONS',
  ANALYZER = 'ANALYZER',
  VIDEO_ANALYZER = 'VIDEO_ANALYSIS',
  EXTRACTOR = 'EXTRACTOR',
  LABORATORY = 'LABORATORY',
  GALLERY = 'GALLERY',
  TRASH = 'TRASH',
}

export interface CloudConfig {
  isEnabled: boolean;
  apiBaseUrl: string;
  apiKey: string;
  autoSync: boolean;
  syncInterval: number;
}

export interface GlobalSettings {
  analysisProviderId?: AnalysisProviderId;
  /** Installed Ollama vision model for local analysis. */
  ollamaModel?: string;
  visualBaseUrl?: string;
  /** Normalized loopback origin of the last successful Cozy connection. */
  cozyBaseUrl?: string;
  /** Image provider chosen for new Cozy requests. */
  cozyProviderId?: string;
  defaultThemeIndex: number;
  enableHighFidelity: boolean;
  reduceMotion: boolean;
  credits: number;
  cloudConfig: CloudConfig;
  enableAntiSlop: boolean;
}
