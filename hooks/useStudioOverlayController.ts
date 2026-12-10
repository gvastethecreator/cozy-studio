import type {
  StudioConfirmationOverlayProps,
  StudioImageOverlaysProps,
  StudioOverlayController,
  StudioSystemOverlayFlags,
  StudioSystemOverlaysProps,
  StudioWorkspaceOverlaysProps,
} from '../components/overlays/types';

interface StudioOverlayImageContext {
  modalImage: StudioImageOverlaysProps['modalImage'];
  imagesWithConfig: StudioImageOverlaysProps['imagesWithConfig'];
  activeGenerationConfig: StudioImageOverlaysProps['activeGenerationConfig'];
  closeModal: StudioImageOverlaysProps['closeModal'];
  handleDelete: StudioImageOverlaysProps['handleDelete'];
  handleGenerate: StudioImageOverlaysProps['handleGenerate'];
  handleAddToContext: StudioImageOverlaysProps['handleAddToContext'];
  handleEditImage?: StudioImageOverlaysProps['handleEditImage'];
  handleContinueGoogleInteraction?: StudioImageOverlaysProps['handleContinueGoogleInteraction'];
  handleUpscaleWithGoogle?: StudioImageOverlaysProps['handleUpscaleWithGoogle'];
  handleLoadRecipe: StudioImageOverlaysProps['handleLoadRecipe'];
  handleLoadRecipeFromImage?: StudioImageOverlaysProps['handleLoadRecipeFromImage'];
  handleToggleFavorite: StudioImageOverlaysProps['handleToggleFavorite'];
  setActiveCarouselId: StudioImageOverlaysProps['setActiveCarouselId'];
}

interface StudioOverlayEditorContext {
  isEditorOpen: StudioImageOverlaysProps['isEditorOpen'];
  closeEditor: StudioImageOverlaysProps['closeEditor'];
  imageToEdit: StudioImageOverlaysProps['imageToEdit'];
  editorDrafts: StudioImageOverlaysProps['editorDrafts'];
  handleExecuteEdit: StudioImageOverlaysProps['handleExecuteEdit'];
  isEditingImage: StudioImageOverlaysProps['isEditingImage'];
  imageEditNotice?: StudioImageOverlaysProps['imageEditNotice'];
  requireMask?: StudioImageOverlaysProps['requireMask'];
  defaultGoogleImageModel?: StudioImageOverlaysProps['defaultGoogleImageModel'];
}

interface StudioOverlayActivityContext {
  selectedJobDetail: StudioSystemOverlaysProps['selectedJobDetail'];
  isLoadingSelectedJob: StudioSystemOverlayFlags['isLoadingSelectedJob'];
  onInspectJob: StudioSystemOverlaysProps['onInspectJob'];
  onClearSelectedJob: StudioSystemOverlaysProps['onClearSelectedJob'];
  onRetryJob?: StudioSystemOverlaysProps['onRetryJob'];
}

interface StudioOverlayVaultContext {
  handleExportLegacyWorkspaceSnapshot: StudioSystemOverlaysProps['handleExportLegacyWorkspaceSnapshot'];
}

interface StudioOverlayOnboardingContext {
  controller: StudioSystemOverlaysProps['onboarding'];
  openStudioView: StudioSystemOverlaysProps['openStudioView'];
  chatgptUsage: StudioSystemOverlaysProps['chatgptUsage'];
}

type StudioOverlaySettingsContext = StudioSystemOverlaysProps['settingsModule'];

interface StudioOverlayWorkspaceContext {
  catalogVisualGroupCount: number;
  workspaces: StudioSystemOverlaysProps['workspaces'];
  trash: StudioWorkspaceOverlaysProps['trash'];
  restoreFromTrash: StudioWorkspaceOverlaysProps['restoreFromTrash'];
  isTrashModalOpen: StudioWorkspaceOverlaysProps['isTrashModalOpen'];
  closeTrash: StudioWorkspaceOverlaysProps['closeTrash'];
}

interface StudioOverlayWorkspaceActions {
  requestRestoreAllTrash: (groupCount: number) => void;
  requestEmptyTrash: (
    groupCount: number,
    workspace?: { id: string; name?: string | null } | null,
  ) => void;
}

interface StudioShellOverlayRuntimeContext {
  onboarding: StudioOverlayOnboardingContext;
}

interface StudioShellOverlayActivityContext {
  selectedJobDetail: StudioSystemOverlaysProps['selectedJobDetail'];
  isLoadingSelectedJob: StudioSystemOverlayFlags['isLoadingSelectedJob'];
  onInspectJob: StudioSystemOverlaysProps['onInspectJob'];
  onClearSelectedJob: StudioSystemOverlaysProps['onClearSelectedJob'];
  onRetryJob?: StudioSystemOverlaysProps['onRetryJob'];
}

type StartTransition = (callback: () => void) => void;

export interface BuildStudioOverlayControllerArgs {
  image: StudioOverlayImageContext;
  editor: StudioOverlayEditorContext;
  activity: StudioOverlayActivityContext;
  vault: StudioOverlayVaultContext;
  onboarding: StudioOverlayOnboardingContext;
  isSettingsModalOpen: boolean;
  settingsModule: StudioOverlaySettingsContext;
  workspace: StudioOverlayWorkspaceContext;
  workspaceActions: StudioOverlayWorkspaceActions;
  confirmation: StudioConfirmationOverlayProps;
  startTransition?: StartTransition;
}

export interface BuildStudioShellOverlayControllerArgs {
  image: StudioOverlayImageContext;
  editor: StudioOverlayEditorContext;
  runtime: StudioShellOverlayRuntimeContext;
  activity: StudioShellOverlayActivityContext;
  vault: StudioOverlayVaultContext;
  isSettingsModalOpen: boolean;
  settingsModule: StudioOverlaySettingsContext;
  workspace: StudioOverlayWorkspaceContext;
  workspaceActions: StudioOverlayWorkspaceActions;
  confirmation: StudioConfirmationOverlayProps;
  startTransition?: StartTransition;
}

/**
 * Consolidate the shell's overlay choreography so AppContent only wires one
 * controller into AppOverlays instead of rebuilding four prop objects inline.
 */
export function buildStudioOverlayController({
  image,
  editor,
  activity,
  vault,
  onboarding,
  isSettingsModalOpen,
  settingsModule,
  workspace,
  workspaceActions,
  confirmation,
  startTransition = (callback) => callback(),
}: BuildStudioOverlayControllerArgs): StudioOverlayController {
  return {
    imageOverlays: {
      modalImage: image.modalImage,
      imagesWithConfig: image.imagesWithConfig,
      activeGenerationConfig: image.activeGenerationConfig,
      closeModal: image.closeModal,
      handleDelete: image.handleDelete,
      handleGenerate: image.handleGenerate,
      handleAddToContext: image.handleAddToContext,
      handleEditImage: image.handleEditImage,
      handleContinueGoogleInteraction: image.handleContinueGoogleInteraction,
      handleUpscaleWithGoogle: image.handleUpscaleWithGoogle,
      handleLoadRecipe: image.handleLoadRecipe,
      handleLoadRecipeFromImage: image.handleLoadRecipeFromImage,
      handleToggleFavorite: image.handleToggleFavorite,
      setActiveCarouselId: image.setActiveCarouselId,
      isEditorOpen: editor.isEditorOpen,
      closeEditor: editor.closeEditor,
      imageToEdit: editor.imageToEdit,
      editorDrafts: editor.editorDrafts,
      handleExecuteEdit: editor.handleExecuteEdit,
      isEditingImage: editor.isEditingImage,
      imageEditNotice: editor.imageEditNotice,
      requireMask: editor.requireMask,
      defaultGoogleImageModel: editor.defaultGoogleImageModel,
    },
    systemOverlays: {
      flags: {
        isLoadingSelectedJob: activity.isLoadingSelectedJob,
        isOnboardingOpen: onboarding.controller.isOpen,
        isSettingsModalOpen,
        isLoadingSettings: settingsModule.settingsDomain.isLoading,
        isSavingSettings: settingsModule.settingsDomain.isSaving,
        isLoadingOutputSources: settingsModule.outputSourcesDomain.isLoadingOutputSources,
        isRegisteringOutputSource: settingsModule.outputSourcesDomain.isRegisteringOutputSource,
        isResettingStudio: settingsModule.isResettingStudio,
      },
      visualGroupsCount: workspace.catalogVisualGroupCount,
      workspaces: workspace.workspaces,
      imagesCount: image.imagesWithConfig.length,
      selectedJobDetail: activity.selectedJobDetail,
      onInspectJob: activity.onInspectJob,
      onClearSelectedJob: activity.onClearSelectedJob,
      onRetryJob: activity.onRetryJob,
      activeProviderId: settingsModule.settingsDomain.settings?.defaultProviderId ?? 'chatgpt',
      handleExportLegacyWorkspaceSnapshot: vault.handleExportLegacyWorkspaceSnapshot,
      onboarding: onboarding.controller,
      chatgptUsage: onboarding.chatgptUsage,
      openStudioView: (view) => startTransition(() => onboarding.openStudioView(view)),
      settingsModule,
    },
    workspaceOverlays: {
      isTrashModalOpen: workspace.isTrashModalOpen,
      closeTrash: workspace.closeTrash,
      trash: workspace.trash,
      restoreFromTrash: workspace.restoreFromTrash,
      restoreAllFromTrash: () => workspaceActions.requestRestoreAllTrash(workspace.trash.length),
      emptyTrash: () => workspaceActions.requestEmptyTrash(workspace.trash.length),
    },
    confirmationOverlay: confirmation,
  };
}

export function buildStudioShellOverlayController({
  image,
  editor,
  runtime,
  activity,
  vault,
  isSettingsModalOpen,
  settingsModule,
  workspace,
  workspaceActions,
  confirmation,
  startTransition,
}: BuildStudioShellOverlayControllerArgs): StudioOverlayController {
  return buildStudioOverlayController({
    image,
    editor,
    activity: {
      selectedJobDetail: activity.selectedJobDetail,
      isLoadingSelectedJob: activity.isLoadingSelectedJob,
      onInspectJob: activity.onInspectJob,
      onClearSelectedJob: activity.onClearSelectedJob,
      onRetryJob: activity.onRetryJob,
    },
    vault,
    onboarding: runtime.onboarding,
    isSettingsModalOpen,
    settingsModule,
    workspace,
    workspaceActions,
    confirmation,
    startTransition,
  });
}

function useStudioOverlayController(
  args: BuildStudioOverlayControllerArgs,
): StudioOverlayController {
  return buildStudioOverlayController(args);
}
