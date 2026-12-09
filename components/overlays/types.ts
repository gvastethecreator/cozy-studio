import type {
  ChatgptUsageCopy,
  HealthResponse,
  EditableStudioSettings,
  EditableStudioSettingsPatch,
  ExternalOutputSourcesResponse,
  ExternalOutputSourceFile,
  GenerationProviderCapabilitiesResponse,
  GenerationProviderRuntimePreflightResponse,
  JobDetailResponse,
  LocalCodexSessionResponse,
  OnboardingProbe,
  RegisterExternalOutputSourceInput,
  StudioReadinessSnapshot,
  StorageMaintenanceAuditReport,
  StorageMaintenanceCompactResult,
  StorageMaintenanceThumbnailBackfillResult,
  ToolingLogsPruneResult,
} from '../../packages/shared/src';
import type {
  Attachment,
  GeneratedImageWithConfig,
  ImageGenerationConfig,
  LogEntry,
  Workspace,
} from '../../types';
import type { ConfirmationRequest } from '../../hooks/useStudioActionConfirmations';
import type { ArchivedImageGroup } from '../../lib/studioCatalogTrashView';
import type { ShellActivityJob as StudioJob } from '../../lib/shellActivityJob';
import type { ImageEditorDraft } from '../ImageEditorModal';

export interface StudioImageOverlaysProps {
  modalImage: GeneratedImageWithConfig | null;
  imagesWithConfig: GeneratedImageWithConfig[];
  activeGenerationConfig: ImageGenerationConfig | null;
  closeModal: () => void;
  handleDelete: (imageId: string) => void;
  handleGenerate: (
    promptOverride?: string,
    configOverrides?: Partial<ImageGenerationConfig>,
    options?: { preventModal?: boolean; useCurrentAttachments?: boolean },
  ) => void;
  handleAddToContext: (image: GeneratedImageWithConfig) => void;
  handleEditImage?: (image: GeneratedImageWithConfig) => void;
  handleContinueGoogleInteraction?: (image: GeneratedImageWithConfig) => void;
  handleUpscaleWithGoogle?: (image: GeneratedImageWithConfig) => void;
  handleLoadRecipe: (
    config: ImageGenerationConfig,
    options?: { restoreOriginalReferences?: boolean },
  ) => Promise<boolean>;
  handleToggleFavorite: (imageId: string) => void;
  setActiveCarouselId: (imageId: string) => void;
  isEditorOpen: boolean;
  closeEditor: () => void;
  imageToEdit: Attachment | null;
  editorDrafts: Map<string, ImageEditorDraft>;
  handleExecuteEdit: (original: Attachment, mask: string, prompt: string) => Promise<unknown>;
  isEditingImage: boolean;
  imageEditNotice?: string | null;
  requireMask?: boolean;
  defaultGoogleImageModel?: string | null;
}

export interface StudioSystemOverlayFlags {
  isDebugPanelOpen: boolean;
  isDashboardModalOpen: boolean;
  isChatPanelOpen: boolean;
  isLoadingSelectedJob: boolean;
  isCheckingOnboarding: boolean;
  isDesktopRuntime: boolean;
  isOnboardingOpen: boolean;
  isOnboardingReady: boolean;
  isStartingAppServer: boolean;
  isSettingsModalOpen: boolean;
  isLoadingSettings: boolean;
  isSavingSettings: boolean;
  isLoadingOutputSources: boolean;
  isRegisteringOutputSource: boolean;
  isResettingStudio: boolean;
}

export interface StudioSystemOverlaysProps {
  flags: StudioSystemOverlayFlags;
  closeDebugPanel: () => void;
  closeChatPanel: () => void;
  mergedLogs: LogEntry[];
  closeDashboard: () => void;
  visualGroupsCount: number;
  workspaces: Workspace[];
  studioJobs: StudioJob[];
  imagesCount: number;
  selectedJobDetail: JobDetailResponse | null;
  onInspectJob: (jobId: string) => void;
  onClearSelectedJob: () => void;
  onRetryJob?: (jobId: string) => void;
  handleGenerate: (
    promptOverride?: string,
    configOverrides?: Partial<ImageGenerationConfig>,
    options?: { preventModal?: boolean; useCurrentAttachments?: boolean },
  ) => void;
  isGenerating: boolean;
  activeProviderId: string;
  handleExportLegacyWorkspaceSnapshot: () => void;
  apiBase: string;
  onboardingError: string | null;
  onboardingHealth: HealthResponse | null;
  onboardingProbe: OnboardingProbe | null;
  localCodexSession: LocalCodexSessionResponse | null;
  chatgptUsage: ChatgptUsageCopy | null;
  readiness: StudioReadinessSnapshot;
  closeOnboarding: () => void;
  completeOnboarding: () => void;
  refreshOnboardingHealth: () => void;
  ensureAppServer: () => void;
  settingsModule: {
    close: () => void;
    open: () => void;
    settingsDomain: {
      settings: EditableStudioSettings | null;
      error: string | null;
      isLoading: boolean;
      isSaving: boolean;
      refresh: () => void | Promise<void>;
      update: (patch: EditableStudioSettingsPatch) => void | Promise<void | boolean>;
    };
    providerDomain: {
      capabilities: GenerationProviderCapabilitiesResponse | null;
      runtimePreflight: GenerationProviderRuntimePreflightResponse | null;
    };
    outputSourcesDomain: {
      outputSources: ExternalOutputSourcesResponse | null;
      outputSourceFiles: Record<string, ExternalOutputSourceFile[]>;
      isLoadingOutputSources: boolean;
      loadingOutputSourceFiles: Record<string, boolean>;
      isRegisteringOutputSource: boolean;
      importingOutputSources: Record<string, boolean>;
      registerOutputSource: (input: RegisterExternalOutputSourceInput) => void | Promise<void>;
      refreshOutputSources?: (options?: { probe?: boolean }) => void | Promise<void>;
      loadOutputSourceFiles: (sourceId: string) => void | Promise<void>;
      importOutputSourceFiles: (
        sourceId: string,
        files: string[],
        workspaceId?: string | null,
      ) => void | Promise<void>;
      importAllNewOutputSourceFiles?: (
        sourceId: string,
        workspaceId?: string | null,
      ) => void | Promise<void>;
    };
    maintenanceDomain: {
      audit: StorageMaintenanceAuditReport | null;
      compactResult: StorageMaintenanceCompactResult | null;
      thumbnailBackfillResult: StorageMaintenanceThumbnailBackfillResult | null;
      toolingLogsPruneResult: ToolingLogsPruneResult | null;
      isLoadingAudit: boolean;
      runningAction: 'compact' | 'thumbnails' | 'tooling-logs' | null;
      refreshAudit: () => void | Promise<void>;
      compactStorage: (input?: {
        write?: boolean;
        vacuum?: boolean;
        confirm?: string | null;
      }) => void | Promise<void>;
      backfillThumbnails: (input?: {
        write?: boolean;
        confirm?: string | null;
        limit?: number;
      }) => void | Promise<void>;
      pruneToolingLogs: (input?: { retainPerTask?: number }) => void | Promise<void>;
    };
    libraryDir: string | null;
    onResetStudio: () => void | Promise<void>;
    isResettingStudio: boolean;
  };
}

export interface StudioWorkspaceOverlaysProps {
  isTrashModalOpen: boolean;
  closeTrash: () => void;
  trash: ArchivedImageGroup[];
  restoreFromTrash: (batchId: string) => void;
  restoreAllFromTrash: () => void;
  emptyTrash: () => void;
}

export interface StudioConfirmationOverlayProps {
  pendingConfirmation: ConfirmationRequest | null;
  closeConfirmation: () => void;
  confirmPendingAction: () => void | Promise<void>;
}

export interface StudioOverlayController {
  imageOverlays: StudioImageOverlaysProps;
  systemOverlays: StudioSystemOverlaysProps;
  workspaceOverlays: StudioWorkspaceOverlaysProps;
  confirmationOverlay: StudioConfirmationOverlayProps;
}
