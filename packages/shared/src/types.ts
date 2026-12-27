import type {
  GenerationProviderId,
  GenerationTaskKind,
  GenerationTaskSpec,
} from './generationContracts';
import type { StudioWorkspace } from './workspaceContracts';
import type { OnboardingProbe, OnboardingStagePayload } from './onboardingContracts';
import type { SubscriptionAuthUpdatedEventPayload } from './subscriptionAuth';
import type {
  ProviderCredentialsUpdatedEventPayload,
  ProviderPausedEventPayload,
  ProviderResumedEventPayload,
} from './workerContracts';

export type WorkspaceChangedEventPayload = { workspace: StudioWorkspace } | { deletedId: string };

/** A workspace's accent, icon and tag colors changed; open windows patch them without reloading. */
export interface WorkspaceAppearanceChangedEventPayload {
  workspaceId: string;
  accent: string | null;
  emoji: string | null;
  tagColors: { name: string; color: string | null }[];
}
import type { CodexExecutionPolicy } from './codexExecutionContract';
import type { ChatgptUsageStatus } from './chatgptUsage';
import type { CatalogOrigin } from './catalogOrigin';
import type { CatalogPaletteColor } from './catalogColors';
import type { ServerText } from './serverMessages';

export type JobStatus =
  | 'queued'
  | 'running'
  | 'needs_review'
  | 'completed'
  | 'failed'
  | 'cancelled';

export type JobKind = 'dry_run' | 'codex_imagegen' | GenerationTaskKind;

export type CodexReasoningEffort = string;
export type CodexServiceTier = 'standard' | 'fast' | 'flex';
export type CodexAuthMode = 'apikey' | 'chatgpt' | 'chatgptAuthTokens' | null;
export type AppServerEnsureReason = 'user' | 'rpc' | 'health' | 'session';
export type LocalCodexSessionState =
  | 'ready'
  | 'requires_chatgpt_login'
  | 'unsupported_auth'
  | 'unavailable';
export type LocalCodexSessionReason =
  | 'chatgpt_login_required'
  | 'api_key_not_supported'
  | 'external_tokens_not_supported'
  | 'app_server_unavailable'
  | 'protocol_incompatible'
  | 'unknown'
  | null;
export type StudioReadinessStage = 'checking' | 'ready' | 'action_required' | 'offline';
export type StudioReadinessAction =
  | 'retry'
  | 'install-codex'
  | 'start-app-server'
  | 'login-chatgpt'
  | 'fix-library'
  | null;
export type StudioReadinessCheckKey =
  | 'backend'
  | 'library'
  | 'codexCli'
  | 'appServer'
  | 'localCodexSession';
export type CodexRuntimeDoctorStatus = 'ready' | 'blocked';
export type CodexRuntimeDoctorIssueCode =
  | 'codex_cli_unavailable'
  | 'codex_cli_legacy'
  | 'codex_app_server_unsupported';

export interface GoogleImageExecutionOptions {
  thinkingLevel?: 'minimal' | 'medium' | 'high';
  operation?: 'upscale' | 'svg_layering';
  previousInteractionId?: string;
}

export interface JobExecutionOptions {
  model: string;
  reasoningEffort: CodexReasoningEffort;
  serviceTier?: Exclude<CodexServiceTier, 'standard'> | null;
  providerOptions?: {
    codex?: CodexExecutionPolicy;
    chatgpt?: Omit<CodexExecutionPolicy, 'transport'>;
    google?: GoogleImageExecutionOptions;
    /** Non-secret snapshot of a custom provider, captured at intake (ADR 0017). */
    custom?: import('./customProviders').CustomProviderDescriptor;
    /** Created at intake by Studio. A caller cannot nominate a different provider policy. */
    extension?: {
      approvalId: string;
      descriptor: import('./extensionApi/providers').ExtensionProviderDescriptor;
      inputHashes: (string | null)[];
    };
    /** Values for a `comfy-workflow` provider's Create inputs, checked at intake (ADR 0017). */
    workflowControls?: import('./customProviders').ComfyWorkflowControlValues;
  };
}

export interface JobLibraryContext {
  libraryId: string;
  rootPath: string;
  output?: { libraryId: string; rootPath: string };
  outputOrganization?: import('./studioSettings').StudioOutputOrganizationSettings;
  workspaceSlug?: string;
  /** The Folder Collection's folder, when the workspace turned on collection folders. */
  collectionFolder?: string;
  sourceRoots?: { rootPath: string; outputOnly: boolean }[];
}

export type JobFinalizationState =
  | 'moving_asset'
  | 'asset_moved'
  | 'asset_recorded'
  | 'catalog_recorded'
  | 'completed';

// Only numeric output measurements travel with the image. An empty record means unknown.
export interface ImageOutputCost {
  usd?: number;
  tokens?: number;
  usdPerToken?: number;
}
export function readImageOutputCost(config: unknown): ImageOutputCost | undefined {
  if (!isRecord(config) || !isRecord(config.imageOutputCost)) return;
  const { usd, tokens, usdPerToken } = config.imageOutputCost;
  if (typeof usd !== 'number' || !Number.isFinite(usd) || usd < 0) return {};
  return {
    usd,
    ...(typeof tokens === 'number' &&
    Number.isSafeInteger(tokens) &&
    tokens > 0 &&
    typeof usdPerToken === 'number' &&
    Number.isFinite(usdPerToken) &&
    usdPerToken >= 0
      ? { tokens, usdPerToken }
      : {}),
  };
}
interface JobFinalizationBase {
  imageOutputCost?: ImageOutputCost;
  sourcePath: string | null;
  /** Present only for provider results with more than one output, in provider order. */
  outputIndex?: number;
  pendingSourcePaths?: string[];
  /** The 3D models of a `model_generate` result, each with its preview's output index (ADR 0023). */
  models?: { previewIndex: number; sourcePath: string }[];
  /** The current output's model once it is in the Model Store. */
  modelSha256?: string;
}

export type JobFinalization =
  | (JobFinalizationBase & {
      state: 'moving_asset';
      filePath: string | null;
      assetId: string | null;
      catalogId: string | null;
    })
  | (JobFinalizationBase & {
      state: 'asset_moved';
      filePath: string;
      assetId: string | null;
      catalogId: string | null;
    })
  | (JobFinalizationBase & {
      state: 'asset_recorded';
      filePath: string;
      assetId: string;
      catalogId: string | null;
    })
  | (JobFinalizationBase & {
      state: 'catalog_recorded' | 'completed';
      filePath: string | null;
      assetId: string | null;
      catalogId: string;
    });

export interface CodexModelReasoningOption {
  reasoningEffort: CodexReasoningEffort;
  description: string | null;
}

export interface CodexModel {
  id: string;
  model: string;
  displayName: string;
  description: string | null;
  hidden: boolean;
  defaultReasoningEffort: CodexReasoningEffort | null;
  supportedReasoningEfforts: CodexModelReasoningOption[];
  additionalSpeedTiers: Exclude<CodexServiceTier, 'standard'>[];
  inputModalities: string[];
  supportsPersonality: boolean;
  isDefault: boolean;
}

export interface CodexModelCatalogResponse {
  models: CodexModel[];
  authMode: CodexAuthMode;
  planType: string | null;
  recommendedDefaultModel: string | null;
  /** `chatgpt-http` reads the Studio ChatGPT sign-in over HTTP, without codex app-server. */
  source: 'app-server' | 'chatgpt-http' | 'fallback';
  fetchedAt: string;
  error: string | null;
}

export interface CodexUsageLimitWindow {
  id: string;
  label: string;
  usedPercent: number;
  availablePercent: number;
  windowMinutes: number | null;
  resetsAt: number | null;
  path: string | null;
}

export interface CodexUsageCredits {
  hasCredits: boolean | null;
  unlimited: boolean;
  balance: number | null;
}

export interface CodexUsageSnapshot {
  available: number | string | null;
  unit: string | null;
  display: string | null;
  path: string | null;
  limitId?: string | null;
  limitName?: string | null;
  limits?: CodexUsageLimitWindow[];
  /** Kept next to the windows: credits pay for jobs once a window is used up. */
  credits?: CodexUsageCredits | null;
  raw: unknown;
}

export interface LocalCodexSessionResponse {
  authMode: CodexAuthMode;
  planType: string | null;
  usage: CodexUsageSnapshot | null;
  /** `chatgpt-http` reads the Studio ChatGPT sign-in over HTTP, without codex app-server. */
  source: 'app-server' | 'chatgpt-http' | 'fallback';
  fetchedAt: string;
  error: string | null;
  authLabel: string;
  state: LocalCodexSessionState;
  reason: LocalCodexSessionReason;
  isChatgptLogin: boolean;
  isSupportedAuthMode: boolean;
  canRunLocalJobs: boolean;
  /** Derived from `usage`, keeping credits when a usage window exists. */
  usageStatus: ChatgptUsageStatus;
}

export interface CodexRuntimeDoctorIssue {
  code: CodexRuntimeDoctorIssueCode;
  severity: 'error' | 'warning';
  message: string;
  messageText?: ServerText;
  action: string;
  actionText?: ServerText;
}

export interface CodexRuntimeDoctorCandidate {
  executable: string;
  source: string;
  exists: boolean;
  selected: boolean;
}

export interface CodexRuntimeDoctorReport {
  status: CodexRuntimeDoctorStatus;
  canRunJobs: boolean;
  checkedAt: string;
  selectedExecutable: string;
  selectedCommand: string;
  selectedVersion: string | null;
  selectedVersionNumber: string | null;
  appServerSupported: boolean;
  recommendedAction: string;
  recommendedActionText?: ServerText;
  issues: CodexRuntimeDoctorIssue[];
  candidates: CodexRuntimeDoctorCandidate[];
}

export interface StudioReadinessCheck {
  key: StudioReadinessCheckKey;
  label: string;
  ok: boolean;
  detail: string;
  blocking: boolean;
}

export interface StudioReadinessSnapshot {
  stage: StudioReadinessStage;
  isReady: boolean;
  nextAction: StudioReadinessAction;
  title: string;
  description: string;
  checks: StudioReadinessCheck[];
}

export interface StudioSettings {
  libraryDir: string;
  serverPort: number;
  codexWsPort: number;
  codexImagegenModel: string;
  codexImagegenReasoningEffort: CodexReasoningEffort;
  codexImagegenServiceTier: Exclude<CodexServiceTier, 'standard'> | null;
  workerLimits: import('./workerContracts').WorkerLimits;
}

export interface Job {
  waitingForSpace?: boolean;
  id: string;
  attempt?: number;
  attemptQueuedAt?: string;
  workspaceId: string;
  recipeId?: string | null;
  batchId?: string | null;
  aspectRatio?: string | null;
  kind: JobKind;
  providerId: GenerationProviderId | null;
  sourceSpec: GenerationTaskSpec | null;
  status: JobStatus;
  execution: JobExecutionOptions | null;
  libraryContext?: JobLibraryContext | null;
  finalization?: JobFinalization | null;
  remoteExecution?: JobRemoteExecution | null;
  originalPrompt: string;
  expandedPrompt: string | null;
  finalPromptUsed: string;
  errorText?: ServerText;
  error: string | null;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
}

/** Observation never loads the job prompt, assets, or provider transcript. */
export type JobStatusSnapshot = Pick<
  Job,
  'id' | 'waitingForSpace' | 'status' | 'error' | 'errorText' | 'updatedAt'
> & {
  /** Differences between the saved result and the request, such as size or transparency. */
  notices?: string[];
};

/** Non-secret identity persisted before sending any remote execution request. */
export interface ComfyRemoteExecution {
  /** The built-in ComfyUI provider, or a custom provider of kind `comfy-workflow`. */
  providerId: 'comfy' | `custom.${string}`;
  runtimeIdentity: string;
  promptId: string;
  phase: 'submitting' | 'accepted' | 'completed' | 'failed' | 'cancelled';
  startedAt: number;
}

/** A ChatGPT POST or Codex turn may have been accepted. Neither has a supported resume API. */
export interface SubscriptionHttpSubmission {
  providerId: 'codex' | 'chatgpt';
  phase: 'submitting' | 'completed' | 'failed';
  startedAt: number;
  /** Identifier explicitly returned by the server's image tool; not an inferred variant. */
  reportedImageModel?: string;
  reportedImageModelSource?: 'image_generation_call' | 'response.tools';
}
/** A paid Interactions POST must not be repeated after an uncertain acknowledgement. */
export interface GoogleInteractionSubmission {
  providerId: 'google';
  phase: 'submitting' | 'completed' | 'failed';
  startedAt: number;
  interactionId?: string;
}
export type JobRemoteExecution =
  | {
      /** Extension and custom HTTP submissions have no resumable remote id. */
      providerId: `${string}/${string}` | `custom.${string}`;
      phase: 'submitting' | 'completed' | 'failed';
      startedAt: number;
    }
  | ComfyRemoteExecution
  | SubscriptionHttpSubmission
  | GoogleInteractionSubmission
  | {
      providerId: 'fal';
      requestId: string;
      app: string;
      phase: 'accepted' | 'failed' | 'cancelled';
      startedAt: number;
    }
  | {
      providerId: 'replicate';
      predictionId: string;
      phase: 'accepted' | 'failed' | 'cancelled';
      startedAt: number;
    };

export interface JobSummary {
  waitingForSpace?: boolean;
  id: string;
  attempt?: number;
  attemptQueuedAt?: string;
  kind: JobKind;
  providerId: GenerationProviderId | null;
  workspaceId: string;
  recipeId: string | null;
  batchId?: string | null;
  aspectRatio: string | null;
  status: JobStatus;
  execution: JobExecutionOptions | null;
  remoteExecution?: JobRemoteExecution | null;
  finalization?: Pick<JobFinalization, 'outputIndex'> | null;
  errorText?: ServerText;
  error: string | null;
  promptPreview: string;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
}

export type TerminalJobStatus = Extract<JobStatus, 'completed' | 'failed' | 'cancelled'>;
/**
 * A terminal status filters the history page and keeps every open job. `active` or an open status
 * returns only those open jobs, with no history page.
 */
export const JOB_LIST_STATUS_FILTERS = [
  'active',
  'queued',
  'running',
  'needs_review',
  'completed',
  'failed',
  'cancelled',
] as const;
export type JobListStatusFilter = (typeof JOB_LIST_STATUS_FILTERS)[number];
export interface JobListQuery {
  workspaceId?: string;
  status?: JobListStatusFilter;
  cursor?: string;
  limit?: number;
}
/** One batch, or one job sent alone, in the jobs summary. */
interface JobsSummaryGroup {
  batchId: string | null;
  /** The group's newest job, for a `?job=` link. */
  jobId: string;
  workspaceId: string;
  workspaceName: string;
  providerId: GenerationProviderId | null;
  promptPreview: string;
  updatedAt: string;
}
/** A small read for status displays: counts and the groups that need a look, no job lists. */
export interface JobsSummary {
  waitingForSpace?: string[];
  counts: Record<'queued' | 'running' | 'needs_review', number>;
  /** Groups with queued or running jobs, newest first. counts covers every job in the group. */
  active: Array<JobsSummaryGroup & { counts: Record<JobStatus, number> }>;
  /** Groups with jobs that failed in the last 24 hours, newest first, with the newest error. */
  recentFailures: Array<JobsSummaryGroup & { failed: number; error: string | null }>;
  /** How many groups hold needs_review jobs. */
  reviewGroups: number;
  /** Running jobs with no update for 30 minutes, and the one quiet the longest. */
  longRunning: { count: number; jobId: string | null; since: string | null };
}
export type JobCounts = Record<JobStatus, number> & {
  open: number;
  history: number;
  total: number;
};
export interface JobListPage {
  open: JobSummary[];
  history: JobSummary[];
  counts: JobCounts;
  globalOpenCount: number;
  nextCursor: string | null;
  workspaces: Array<{ id: string; name: string }>;
}

/** Job event types that the job status route and studio_job report as notices. */
export const JOB_NOTICE_EVENT_TYPES: readonly string[] = [
  'asset.dimensions.info',
  'asset.transparency.warning',
  // The preview was kept but its 3D model was not (ADR 0023).
  'asset.model.rejected',
];

export interface JobEventRecord {
  id: number;
  jobId: string | null;
  type: string;
  message: string;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

export type CodexTurnStatus =
  | 'running'
  | 'completed'
  | 'needs_review'
  | 'failed'
  | 'cancelled'
  | 'interrupted';

export interface CodexTurnRecord {
  id: string;
  jobId: string;
  codexThreadId: string | null;
  codexTurnId: string | null;
  transcriptPath: string | null;
  status: CodexTurnStatus;
  createdAt: string;
  updatedAt: string;
}

export interface JobTranscriptEntry {
  id: string;
  kind: 'reasoning' | 'message' | 'tool' | 'event';
  label: string;
  text: string;
  source: string;
  timestamp: string | null;
  raw: Record<string, unknown> | null;
}

export interface JobTokenUsageSummary {
  inputTokens: number | null;
  outputTokens: number | null;
  totalTokens: number | null;
  source: string;
}

export interface JobTimingSegment {
  id: 'queued' | 'provider' | 'asset_import' | 'total';
  label: string;
  durationMs: number | null;
}

export interface JobMetricSummary {
  attempt?: number;
  executionId?: string | null;
  transport?: string | null;
  timings: JobTimingSegment[];
  tokenUsage: JobTokenUsageSummary | null;
  estimatedPromptTokens: number;
}

export interface JobTraceSummary {
  providerId: GenerationProviderId | null;
  model: string | null;
  task: string;
  status: JobStatus;
  durationMs: number | null;
  assetCount: number;
  tokenUsage: JobTokenUsageSummary | null;
  transcriptPath: string | null;
  completedAt: string | null;
}

export interface JobDetailResponse {
  job: Job;
  attempts?: import('./jobBatches').JobAttemptRecord[];
  events: JobEventRecord[];
  turn: CodexTurnRecord | null;
  transcriptEntries: JobTranscriptEntry[];
  catalogImages: CatalogImage[];
  /** Images of this job in Trash. Set only when none is left outside it. */
  trashedImageCount?: number;
  metrics: JobMetricSummary;
  traceSummary: JobTraceSummary;
}

export interface Asset {
  id: string;
  jobId: string;
  filePath: string;
  thumbnailPath: string | null;
  publicUrl: string;
  prompt: string;
  width: number | null;
  height: number | null;
  mimeType: string;
  createdAt: string;
  deletedAt: string | null;
}

export interface StudioLibrary {
  id: string;
  name: string;
  path: string;
  isDefault: boolean;
  createdAt: string;
}

export interface CatalogImportSource {
  sourceId: string;
  label: string;
  /** Path inside the source folder, with `/` separators. */
  file: string;
}

/** A GLB model kept with a Catalog Entry, in the Model Store of the Data Folder (ADR 0023). */
export interface CatalogImageModel {
  format: 'glb';
  sha256: string;
  sizeBytes: number;
  /** Where the model file is; export a copy with GET /api/catalog/:id/model?download=1. */
  filePath: string;
  stats: {
    meshes: number;
    triangles: number;
    materials: number;
    textures: number;
    bounds: { min: number[]; max: number[] } | null;
  };
  /** The Catalog Entry of the picture the model was made from, when Studio knows it. */
  sourceCatalogId: string | null;
  jobId: string | null;
  recipeId: string | null;
  createdAt: string;
}

// Summaries project just these fields. Details read the same values from generationConfig.
export const CATALOG_MODEL_FIELDS = [
  'executionModel',
  'codexImageModel',
  'reportedImageModel',
  'googleImageModel',
  'antigravityModel',
] as const;

export function readCatalogProviderModel(
  providerId: string | null | undefined,
  config: Record<string, unknown> | null,
) {
  const text = (key: (typeof CATALOG_MODEL_FIELDS)[number]) => {
    const value = config?.[key];
    return typeof value === 'string' ? value.trim() || undefined : undefined;
  };
  // The ChatGPT execution model is the host, not the model that drew the image.
  if (providerId === 'chatgpt') return text('codexImageModel') ?? text('reportedImageModel');
  if (providerId === 'google') return text('googleImageModel') ?? text('executionModel');
  if (providerId === 'antigravity') return text('antigravityModel') ?? text('executionModel');
  return text('executionModel');
}

export interface CatalogImage {
  id: string;
  /** Stored image model on a summary, without loading the generation config. */
  providerModel?: string;
  providerLabel?: string;
  providerId?: string | null;
  libraryId: string;
  filePath: string;
  thumbnailPath: string | null;
  publicUrl: string;
  thumbnailUrl: string | null;
  sourceExists?: boolean;
  thumbnailExists?: boolean;
  prompt: string | null;
  negativePrompt: string | null;
  aspectRatio: string | null;
  imageSize: string | null;
  width: number | null;
  height: number | null;
  mimeType: string;
  fileSizeBytes: number | null;
  jobId: string | null;
  workspaceId: string | null;
  batchId: string | null;
  recipeId: string | null;
  isFavorite: boolean;
  isDeleted: boolean;
  deletedAt: string | null;
  /** Relative path inside the library root recorded when archived, so restore puts it back. */
  deletedFromPath?: string | null;
  /** Last known workspace name when the item or its workspace was moved to trash. */
  deletedWorkspaceName?: string | null;
  tags: string[];
  /** Where the entry came from: a Studio job, a user's input image, or an import. */
  origin: CatalogOrigin;
  /** The style's display name from the generation config, when the image used one. */
  styleName?: string;
  /** The name a rename gave the image; absent until one does. */
  title?: string;
  /** Names of the manual collections that hold the image; absent when it is in none. */
  collectionNames?: string[];
  /** The External Output Source an imported image was copied from, and its file there. */
  importedFrom?: CatalogImportSource;
  /** Present when a 3D model is kept with the image (ADR 0023). */
  hasModel?: true;
  /** The kept 3D model; only the detail of one entry carries it. */
  model?: CatalogImageModel;
  generationConfig: Record<string, unknown> | null;
  createdAt: string;
  detailLevel?: 'summary' | 'detail';
  /** Main colors, largest share first; only on detail reads, once Studio has read them. */
  palette?: CatalogPaletteColor[];
}

export interface CatalogImageSummary extends Omit<CatalogImage, 'generationConfig'> {
  generationConfig: null;
}

export const CATALOG_SORT_OPTIONS = [
  'desc',
  'asc',
  'deleted_desc',
  'prompt',
  'prompt_desc',
  'ratio',
  'color',
  'id',
] as const;
export type CatalogSortOption = (typeof CATALOG_SORT_OPTIONS)[number];

export interface CatalogPage {
  images: CatalogImage[];
  total: number;
  hasMore: boolean;
  /** Keyset cursor for fetching the next page on `desc` or `asc` sorts. */
  nextCursor?: string | null;
  /** Set when the query uses color: images whose palette Studio is still reading. */
  colorPending?: number;
}

/** Most ids one select-all returns: the largest selection one organize call accepts. */
export const MAX_CATALOG_SELECT_IDS = 2000;

/** Ids of the entries a Library query matches, in its order, for select all. */
export interface CatalogIdsPage {
  ids: string[];
  total: number;
  /** True when more than MAX_CATALOG_SELECT_IDS entries match. */
  truncated: boolean;
}

/** Live images with no tag and no manual collection in one workspace. */
export interface CatalogUnorganizedCount {
  workspaceId: string;
  count: number;
}

export interface CatalogWorkspaceSummary {
  workspaceId: string;
  imageCount: number;
  totalFileSizeBytes: number;
  knownFileSizeCount: number;
  firstCreatedAt: string | null;
  latestCreatedAt: string | null;
  sampleFilePath: string | null;
  lastImage: CatalogImageSummary | null;
  /** At most three latest live entries for thumbnail-only workspace previews. */
  recentImages?: CatalogImageSummary[];
}

export interface CatalogCommandFilter {
  ids?: string[];
  workspaceId?: string | null;
  batchId?: string | null;
  isDeleted?: boolean;
}

/**
 * Where an import or restore found the same bytes (Content Identity, per workspace):
 * `workspace` a live entry of the workspace (the new copy is skipped and linked to it),
 * `trash` an archived entry of the workspace (restored instead), `other_workspace` a live entry
 * elsewhere (the new entry is filed anyway).
 */
export type ContentDuplicateKind = 'workspace' | 'trash' | 'other_workspace';

export interface ContentDuplicateNote {
  /** The Catalog Entry that already held these bytes. */
  duplicateOf?: string;
  duplicateIn?: ContentDuplicateKind;
  /** `other_workspace` only: the workspace of that entry. */
  duplicateWorkspaceId?: string;
}

/** The skip reason when the same bytes are already a live entry of the workspace. */
export const ALREADY_IN_LIBRARY = 'already_in_library';

// Body `confirm` tokens for the two destructive routes (D11).
export const CATALOG_PURGE_CONFIRMATION = 'purge-trash';
export const STUDIO_RESET_CONFIRMATION = 'reset-studio';

export interface CatalogBatchCommandResult {
  ok: true;
  action: 'archive' | 'restore' | 'purge';
  matchedCount: number;
  changedCount: number;
  failed: Array<{
    id: string;
    reason: 'not_found' | 'operation_failed';
    message?: string;
    messageText?: ServerText;
  }>;
  /** Restore by id: only the entries this request actually brought back. */
  restoredIds?: string[];
  /** Restore only: images whose workspace was deleted, filed in the default workspace instead. */
  rehomedCount?: number;
  /** Restore only: archived images whose bytes are already a live entry of the workspace; they stay in the Trash. */
  skipped?: Array<{ id: string; reason: typeof ALREADY_IN_LIBRARY; duplicateOf: string }>;
}

export interface CatalogProgress {
  action:
    | CatalogBatchCommandResult['action']
    | 'move'
    | 'undo'
    | 'rename'
    | 'scan'
    | 'import'
    | 'export'
    | 'hash'
    | 'thumbnail';
  done: number;
  total?: number;
}

export interface CatalogBatchChangedEventPayload {
  action:
    | CatalogBatchCommandResult['action']
    | 'ranked'
    | 'organize'
    | 'import'
    | 'move'
    | 'rename';
  changedCount: number;
  scope:
    | { kind: 'all' }
    | { kind: 'selection' }
    | { kind: 'workspace'; workspaceId: string }
    | { kind: 'batch'; batchId: string };
  /** All relocated ids, omitted when the change exceeds the select-all limit. */
  relocatedIds?: string[];
  /** Files that could not move to their collection folder after organizing (ADR 0018). */
  fileMoveFailures?: number;
}

export interface SystemLog {
  id: number;
  level: 'debug' | 'info' | 'warn' | 'error';
  scope: string;
  message: string;
  messageText?: ServerText;
  jobId: string | null;
  createdAt: string;
}

/** A backend-owned workflow run changed after one of its jobs settled. */
export interface WorkflowRunUpdatedEventPayload {
  recipeId: string;
  runId: string;
}

export type StudioEvent =
  | {
      type: 'server.connected';
      payload: { ok: true; revision?: number; reconciled?: boolean; bootId?: string };
      createdAt: string;
      revision?: number;
    }
  | {
      type:
        | 'job.created'
        | 'job.queued'
        | 'job.running'
        | 'job.progress'
        | 'job.completed'
        | 'job.failed'
        | 'job.cancelled';
      payload: Job | null;
      createdAt: string;
      revision?: number;
    }
  | {
      type: 'asset.created';
      payload: Asset;
      createdAt: string;
      revision?: number;
    }
  | {
      type: 'catalog.created' | 'catalog.updated';
      payload: CatalogImage;
      createdAt: string;
      revision?: number;
    }
  | {
      type: 'catalog.progress';
      payload: CatalogProgress | null;
      createdAt: string;
      revision?: number;
    }
  | {
      type: 'catalog.batch_changed';
      payload: CatalogBatchChangedEventPayload;
      createdAt: string;
      revision?: number;
    }
  | {
      type: 'log.created' | 'log.appended';
      payload: SystemLog;
      createdAt: string;
      revision?: number;
    }
  | {
      type: 'output-source.registered' | 'output-source.removed' | 'output-source.imported';
      payload: unknown;
      createdAt: string;
      revision?: number;
    }
  | {
      type: 'onboarding.stage';
      payload: OnboardingStagePayload;
      createdAt: string;
      revision?: number;
    }
  | {
      type: 'onboarding.probe';
      payload: OnboardingProbe;
      createdAt: string;
      revision?: number;
    }
  | {
      type: 'workspace.changed';
      payload: WorkspaceChangedEventPayload;
      createdAt: string;
      revision?: number;
    }
  | {
      type: 'workspace.appearance_changed';
      payload: WorkspaceAppearanceChangedEventPayload;
      createdAt: string;
      revision?: number;
    }
  | {
      type: 'auth.updated';
      payload: SubscriptionAuthUpdatedEventPayload;
      createdAt: string;
      revision?: number;
    }
  | {
      type: 'provider.credentials_updated';
      payload: ProviderCredentialsUpdatedEventPayload;
      createdAt: string;
      revision?: number;
    }
  | {
      type: 'worker.provider_paused';
      payload: ProviderPausedEventPayload;
      createdAt: string;
      revision?: number;
    }
  | {
      type: 'worker.provider_resumed';
      payload: ProviderResumedEventPayload;
      createdAt: string;
      revision?: number;
    }
  | {
      type: 'workflow-run.updated';
      payload: WorkflowRunUpdatedEventPayload;
      createdAt: string;
      revision?: number;
    };

export interface UnknownStudioEvent {
  type: string;
  payload: unknown;
  createdAt: string;
  revision?: number;
}

export interface HealthResponse {
  ok: boolean;
  checkedAt: string;
  libraryDir: string;
  runtime: {
    platform: string;
    arch: string;
    bunVersion: string | null;
    nodeVersion: string;
    cwd: string;
    portable: { folder: string; launcher: string } | null;
    envLocalPath: string;
    envLocalPresent: boolean;
  };
  config: {
    serverPort: number;
    codexWsPort: number;
  };
  library: {
    exists: boolean;
    writable: boolean;
    readmePresent: boolean;
    missingFolders: string[];
  };
  codexCli: {
    available: boolean;
    version: string | null;
    command: string;
  };
  codexRuntime: CodexRuntimeDoctorReport;
  appServer: {
    running: boolean;
    wsUrl: string;
    pid: number | null;
    lastExitCode: number | null;
    lastExitAt: string | null;
    lastInvocation: string | null;
    lastStartAt: string | null;
    lastStartError: string | null;
    lastEnsureAt: string | null;
    lastEnsureReason: AppServerEnsureReason | null;
  };
  checks: {
    libraryReady: boolean;
    codexReady: boolean;
    onboardingReady: boolean;
  };
  worker: import('./workerContracts').WorkerStatus;
  /** Null when Studio could not read the disk. */
  storage?: { libraryFreeBytes: number } | null;
}

export interface StudioResetResponse {
  ok: boolean;
  resetAt: string;
  libraryDir: string;
  defaultWorkspaceId: string;
}

export interface CreateJobRequest {
  /** Required for an extension provider. A stale selection cannot approve a different account. */
  expectedProviderApprovalId?: string;
  workspaceId?: string;
  kind: JobKind;
  providerId?: GenerationProviderId | null;
  sourceSpec?: GenerationTaskSpec | null;
  prompt: string;
  execution?: JobExecutionOptions | null;
  references?: {
    name: string;
    dataUrl: string;
    strength: number;
  }[];
  /** The user agreed that this ChatGPT job may spend credits (credits policy `ask`). */
  confirmCreditSpend?: boolean;
  /**
   * Wildcard seed and mode (ADR 0021). Without a seed, a batch derives one from its request id and
   * a single job takes a random one.
   */
  wildcards?: import('./wildcards/types').WildcardRequestOptions;
}

/** Browser-only reservation. A null list confirms that this revision is durable in IndexedDB. */
export interface DraftInputRegistration {
  profile: string;
  slot: string;
  revision: number;
  references: string[] | null;
}

export interface ReferenceHandoffRequest {
  references: {
    name: string;
    dataUrl: string;
    strength: number;
  }[];
  /** When set, each saved reference also becomes an Input Catalog Entry in this workspace. */
  workspaceId?: string;
}

export interface ReferenceHandoffResponse {
  handoffId: string;
  references: {
    name: string;
    localPath: string;
    publicUrl: string;
    strength: number;
    /** WebP for references; the Input Store keeps masks lossless (ADR 0022). */
    mimeType: 'image/webp' | 'image/png' | 'image/jpeg';
    fileSizeBytes: number;
    width: number | null;
    height: number | null;
    /**
     * The Input Catalog Entry, when the request named a workspace. With `duplicateOf`, the entry
     * that already held these bytes in the workspace (restored from the Trash when `duplicateIn`
     * is `trash`).
     */
    catalogImageId?: string;
    duplicateOf?: string;
    duplicateIn?: ContentDuplicateKind;
  }[];
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
