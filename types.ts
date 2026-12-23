import React from 'react';
import type {
  CatalogImage,
  CatalogImageModel,
  CatalogImportSource,
  CatalogOrigin,
  CodexHttpImageModel,
  CodexReasoningEffort,
  CodexServiceTier,
  StudioImageSize,
  WorkspaceAccent,
  WorkspaceStyleRef,
} from './packages/shared/src';
import { MODELS } from './constants';

export interface Attachment {
  id: string;
  /** Original catalog entry. Drop this identity when replacing the image bytes. */
  catalogImageId?: string;
  name: string;
  dataUrl: string; // Inline data URL or browser-renderable reference URL.
  localPath?: string;
  sourceUrl?: string;
  isProcessing?: boolean;
  strength: number; // Value from 0 to 1
  width?: number;
  height?: number;
}

export type GenerationModel = (typeof MODELS)[keyof typeof MODELS];

export type AspectRatio =
  | '21:9'
  | '16:9'
  | '4:3'
  | '3:2'
  | '5:4'
  | '1:1'
  | '4:5'
  | '2:3'
  | '3:4'
  | '9:16'
  | import('./packages/shared/src').GoogleExtendedImageRatio;

export type ImageSize = StudioImageSize;

/** Only Styles has a core definition. Default has no recipe id. */
export type BuiltInRecipeId = 'styles';

/**
 * A stored workflow id: a built-in id, or one a workflow extension declares (ADR 0019), such as
 * `example.poster/poster`. Null is Default.
 */
export type RecipeId = string | null;

/** Frozen local storage shape consumed by the per-view draft migration. */
type LegacyDraftMode =
  | 'poses'
  | 'spritesheets'
  | 'scenes'
  | 'special'
  | 'effects'
  | 'motion'
  | 'profile';

interface CharacterLabViewDraft {
  outputBackground?: 'workflow' | 'transparent';
  actionId: string;
  prompt: string;
  style: string;
  clothing: string;
  bodyType: string;
  expression: string;
  backgroundColor: string;
  labAspectRatio: string;
  batchCount: number;
}

interface CharacterLabDraft {
  subject: string;
  activeMode: LegacyDraftMode;
  views: Partial<Record<LegacyDraftMode, CharacterLabViewDraft>>;
}

export interface ImageGenerationConfig {
  /** Local to a saved Create draft. Absence follows the default in Settings. */
  draftProviderId?: import('./packages/shared/src/generationContracts').GenerationProviderId;
  outputMimeType?: 'image/png' | 'image/jpeg' | 'image/gif';
  outputBackground?: 'workflow' | 'transparent';
  characterLabDraft?: CharacterLabDraft;
  /** Local composer state. Only the current view's projection belongs in a request. */
  workflowViews?: Record<
    string,
    Pick<
      ImageGenerationConfig,
      'recipeParams' | 'prompt' | 'batchCount' | 'aspectRatio' | 'outputBackground'
    >
  >;
  prompt?: string;
  recipeId?: RecipeId;
  recipeParams?: Record<string, unknown> | null;
  attachments: Attachment[];
  aspectRatio: AspectRatio;
  imageSize?: ImageSize;
  negativePrompt?: string;
  temperature?: number;
  model: GenerationModel;
  executionModel: string;
  executionReasoningEffort: CodexReasoningEffort;
  executionSpeed: CodexServiceTier;
  codexImageModel?: CodexHttpImageModel;
  neonModel?: string;
  /** The model picked for a custom provider that offers several. */
  customModel?: string;
  googleImageModel?: import('./packages/shared/src').GoogleImageModel;
  googleImageOptions?: import('./packages/shared/src').GoogleImageExecutionOptions;
  /** Create values of each custom ComfyUI workflow provider, by provider id then control key. */
  workflowControlValues?: Record<string, Record<string, string | number | boolean>>;
  /** The active provider's values, set when a job request is built. */
  workflowControls?: Record<string, string | number | boolean>;
  antigravityModel?: string;
  antigravityReasoningEffort?: string;
  codexTransport?: import('./packages/shared/src').CodexExecutionTransport;
  batchCount: number;
  /** How wildcard tokens pick for this run; absent uses the Settings batch mode. */
  wildcardMode?: import('./packages/shared/src/wildcards/types').WildcardMode;
  useThinkingAndSearch?: boolean;
}

export interface GeneratedImage {
  imageOutputCost?: import('./packages/shared/src/types').ImageOutputCost;
  id: string;
  providerId?: string | null;
  providerModel?: string | null;
  providerLabel?: string;
  googleInteractionId?: string | null;
  mimeType?: string;
  src: string;
  thumbnail?: string;
  preview?: string;
  width?: number | null;
  height?: number | null;
  fileSizeBytes?: number | null;
  batchId: string;
  createdAt: number;
  isFavorite?: boolean; // Added for pinning
  tags?: string[];
  styleName?: string;
  /** The name a rename gave the image; the card shows it first. */
  title?: string;
  collectionNames?: string[];
  importedFrom?: CatalogImportSource;
  localPath?: string;
  sourceUrl?: string;
  sourceExists?: boolean;
  origin?: CatalogOrigin;
  workspaceId?: string;
  deletedAt?: string | null;
  deletedWorkspaceName?: string | null;
  /** A 3D model is kept with the image (ADR 0023). */
  hasModel?: true;
  /** The kept model's facts; only an entry read in detail carries them. */
  model?: CatalogImageModel;
}

export interface GeneratedImageWithConfig extends GeneratedImage {
  config: ImageGenerationConfig;
  detailLevel?: CatalogImage['detailLevel'];
}

export type GenerationExecutionOutcome =
  | { status: 'completed' | 'partial' }
  | { status: 'cancelled'; message?: string }
  | { status: 'needs_review' | 'disconnected'; message: string }
  | { status: 'failed'; message: string };

export interface Workspace {
  id: string;
  name?: string; // Optional custom name
  createdAt: number;
  updatedAt?: string;
  accent?: WorkspaceAccent | null;
  emoji?: string | null;
  lastImage?: string; // Cache for the thumbnail
  /** Styles linked to this workspace's project; see Workspace Style Scope in CONTEXT.md. */
  styleScope?: WorkspaceStyleRef[];
  /** The stored Workspace Folder name inside the Output Folder. */
  folderName?: string;
  /** New images with a collection save in its folder inside the Workspace Folder (ADR 0018). */
  collectionFolders?: boolean;
}

export interface LogEntry {
  id: string;
  timestamp: number;
  message: string;
}

export interface Toast {
  id: string;
  message: string;
  type: 'success' | 'error' | 'info';
}
