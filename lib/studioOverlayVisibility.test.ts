import { describe, expect, it } from 'vitest';

import type { StudioOverlayController } from '../components/overlays/types';
import { hasMountedStudioOverlay } from './studioOverlayVisibility';

function createController(): StudioOverlayController {
  return {
    imageOverlays: {
      modalImage: null,
      imagesWithConfig: [],
      activeGenerationConfig: null,
      closeModal: () => {},
      handleDelete: () => {},
      handleGenerate: () => {},
      handleAddToContext: () => {},
      handleLoadRecipe: async () => true,
      handleToggleFavorite: () => {},
      setActiveCarouselId: () => {},
      isEditorOpen: false,
      closeEditor: () => {},
      imageToEdit: null,
      editorDrafts: new Map(),
      handleExecuteEdit: async () => {},
      isEditingImage: false,
    },
    systemOverlays: {
      flags: {
        isChatPanelOpen: false,
        isLoadingSelectedJob: false,
        isOnboardingOpen: false,
        isSettingsModalOpen: false,
        isLoadingSettings: false,
        isSavingSettings: false,
        isLoadingOutputSources: false,
        isRegisteringOutputSource: false,
        isResettingStudio: false,
      },
      closeChatPanel: () => {},
      mergedLogs: [],
      visualGroupsCount: 0,
      workspaces: [],
      studioJobs: [],
      imagesCount: 0,
      selectedJobDetail: null,
      onInspectJob: () => {},
      onClearSelectedJob: () => {},
      handleGenerate: () => {},
      isGenerating: false,
      activeProviderId: 'codex',
      handleExportLegacyWorkspaceSnapshot: () => {},
      onboarding: null as never,
      openStudioView: () => {},
      chatgptUsage: null,
      settingsModule: null as never,
    },
    workspaceOverlays: {
      isTrashModalOpen: false,
      closeTrash: () => {},
      trash: [],
      restoreFromTrash: () => {},
      restoreAllFromTrash: () => {},
      emptyTrash: () => {},
    },
    confirmationOverlay: {
      pendingConfirmation: null,
      closeConfirmation: () => {},
      confirmPendingAction: () => {},
    },
  };
}

describe('hasMountedStudioOverlay', () => {
  it('keeps the overlay chunk unmounted while every surface is closed', () => {
    expect(hasMountedStudioOverlay(createController())).toBe(false);
  });

  it.each(['isChatPanelOpen', 'isOnboardingOpen', 'isSettingsModalOpen'] as const)(
    'mounts the overlay chunk for %s',
    (flag) => {
      const controller = createController();
      controller.systemOverlays.flags[flag] = true;

      expect(hasMountedStudioOverlay(controller)).toBe(true);
    },
  );

  it('mounts for image, editor, trash, and confirmation surfaces', () => {
    const imageController = createController();
    imageController.imageOverlays.modalImage = {} as never;
    expect(hasMountedStudioOverlay(imageController)).toBe(true);

    const editorController = createController();
    editorController.imageOverlays.isEditorOpen = true;
    expect(hasMountedStudioOverlay(editorController)).toBe(true);

    const trashController = createController();
    trashController.workspaceOverlays.isTrashModalOpen = true;
    expect(hasMountedStudioOverlay(trashController)).toBe(true);

    const confirmationController = createController();
    confirmationController.confirmationOverlay.pendingConfirmation = {} as never;
    expect(hasMountedStudioOverlay(confirmationController)).toBe(true);
  });
});
