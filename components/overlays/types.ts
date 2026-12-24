import type {
  EditableStudioSettings,
  EditableStudioSettingsPatch,
  ExternalOutputSourcesResponse,
  GenerationProviderCapabilitiesResponse,
  GenerationProviderRuntimePreflightResponse,
  JobDetailResponse,
  RegisteredExternalOutputSource,
  RegisterExternalOutputSourceInput,
  StorageMaintenanceAuditReport,
  StorageMaintenanceCompactResult,
  StorageMaintenanceThumbnailBackfillResult,
} from '../../packages/shared/src';
import type { OutputSourceListing } from '../../lib/importOperation';
import type { StudioOnboardingController } from '../../hooks/useStudioOnboarding';
import type { ChatgptUsageCopy } from '../../packages/shared/src/chatgptUsage';
import type {
  Attachment,
  GeneratedImageWithConfig,
  ImageGenerationConfig,
  Workspace,
} from '../../types';
import type {
  ConfirmationRequest,
  StudioResetFacts,
} from '../../hooks/useStudioActionConfirmations';
import type { ViewerImageList } from '../ImageCarousel';
import type { ImageEditorDraft } from '../ImageEditorModal';

export interface StudioImageOverlaysProps {
  modalImage: GeneratedImageWithConfig | null;
  imagesWithConfig: GeneratedImageWithConfig[];
  /** The list behind `imagesWithConfig`: its full length, and how to load the rest of it. */
  imageList?: ViewerImageList;
  /** Changes with every opening of the viewer. */
  viewerKey?: number;
  activeGenerationConfig: ImageGenerationConfig | null;
  closeModal: (viewer?: number) => void;
  handleDelete: (imageId: string) => void;
  handleRestore?: (imageId: string) => Promise<number | null>;
  handlePurge?: (imageId: string) => Promise<boolean>;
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
    options?: { restoreOriginalReferences?: boolean; quiet?: boolean },
  ) => Promise<boolean>;
  handleLoadRecipeFromImage?: (imageId: string) => Promise<boolean>;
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
  providerDefaultImageModel?: string | null;
  defaultGoogleImageModel?: string | null;
}

export interface StudioSystemOverlayFlags {
  isLoadingSelectedJob: boolean;
  isOnboardingOpen: boolean;
  isSettingsModalOpen: boolean;
  isLoadingSettings: boolean;
  isSavingSettings: boolean;
  isLoadingOutputSources: boolean;
  isRegisteringOutputSource: boolean;
  isResettingStudio: boolean;
}

export interface StudioSystemOverlaysProps {
  flags: StudioSystemOverlayFlags;
  visualGroupsCount: number;
  workspaces: Workspace[];
  imagesCount: number;
  selectedJobDetail: JobDetailResponse | null;
  onInspectJob: (jobId: string) => void;
  onClearSelectedJob: () => void;
  onRetryJob?: (jobId: string) => void;
  activeProviderId: string;
  handleExportLegacyWorkspaceSnapshot: () => void;
  onboarding: StudioOnboardingController;
  chatgptUsage: ChatgptUsageCopy | null;
  openStudioView: (view: 'recipes' | 'studio') => void;
  settingsModule: {
    close: () => void;
    open: () => void;
    settingsDomain: {
      settings: EditableStudioSettings | null;
      error: string | null;
      /** Repeats what failed; null when the fix is somewhere else, such as Save. */
      retryError?: (() => void | Promise<void>) | null;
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
      outputSourceFiles: Record<string, OutputSourceListing>;
      isLoadingOutputSources: boolean;
      loadingOutputSourceFiles: Record<string, boolean>;
      isRegisteringOutputSource: boolean;
      importingOutputSources: Record<string, boolean>;
      registerOutputSource: (input: RegisterExternalOutputSourceInput) => void | Promise<void>;
      removeOutputSource: (source: RegisteredExternalOutputSource) => void | Promise<void>;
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
      thumbnailBackfillResult: StorageMaintenanceThumbnailBackfillResult | null;
      isLoadingAudit: boolean;
      runningAction: 'compact' | 'thumbnails' | 'tooling-logs' | null;
      refreshAudit: () => void | Promise<void>;
      compactStorage: (input?: {
        write?: boolean;
        vacuum?: boolean;
        confirm?: string | null;
      }) => Promise<StorageMaintenanceCompactResult | null>;
      backfillThumbnails: (input?: {
        write?: boolean;
        confirm?: string | null;
        limit?: number;
      }) => Promise<StorageMaintenanceThumbnailBackfillResult | null>;
      pruneToolingLogs: (input?: { retainPerTask?: number }) => void | Promise<void>;
    };
    libraryDir: string | null;
    onRequestDeleteWorkspace: (workspace: Workspace & { imageCount: number }) => void;
    onRequestEmptyTrash: (count: number, onEmptied: () => void) => void;
    onResetStudio: (facts: StudioResetFacts) => void;
    isResettingStudio: boolean;
  };
}

export interface StudioConfirmationOverlayProps {
  pendingConfirmation: ConfirmationRequest | null;
  closeConfirmation: () => void;
  confirmPendingAction: () => void | Promise<void>;
}

export interface StudioOverlayController {
  imageOverlays: StudioImageOverlaysProps;
  systemOverlays: StudioSystemOverlaysProps;
  confirmationOverlay: StudioConfirmationOverlayProps;
}
