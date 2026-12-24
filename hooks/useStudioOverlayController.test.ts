import { describe, expect, it } from 'vitest';

import { DEFAULT_GENERATION_CONFIG } from '../constants';
import {
  buildStudioOverlayController,
  buildStudioShellOverlayController,
} from './useStudioOverlayController';
import type { StudioOnboardingController } from './useStudioOnboarding';

describe('buildStudioOverlayController', () => {
  it('centralizes overlay counts and transition wrappers', () => {
    const calls: string[] = [];

    const controller = buildStudioOverlayController({
      image: {
        modalImage: null,
        imagesWithConfig: [
          {
            id: 'img-1',
            src: 'file://image-1.png',
            batchId: 'batch-1',
            createdAt: 1,
            config: {
              ...DEFAULT_GENERATION_CONFIG,
              prompt: 'city skyline',
            },
          },
          {
            id: 'img-2',
            src: 'file://image-2.png',
            batchId: 'batch-2',
            createdAt: 2,
            config: {
              ...DEFAULT_GENERATION_CONFIG,
              prompt: 'forest trail',
              aspectRatio: '3:2',
            },
          },
        ],
        activeGenerationConfig: null,
        closeModal: () => calls.push('closeModal'),
        handleDelete: (imageId) => calls.push(`delete:${imageId}`),
        handleGenerate: () => calls.push('generate'),
        handleAddToContext: (image) => calls.push(`context:${image.id}`),
        handleLoadRecipe: async (config) => {
          calls.push(`recipe:${config.prompt}`);
          return true;
        },
        handleToggleFavorite: (imageId) => calls.push(`favorite:${imageId}`),
        setActiveCarouselId: (imageId) => calls.push(`carousel:${imageId}`),
      },
      editor: {
        activeProviderId: 'chatgpt',
        editorDrafts: new Map(),
        isEditorOpen: true,
        closeEditor: () => calls.push('closeEditor'),
        imageToEdit: {
          id: 'attachment-1',
          name: 'edit.png',
          dataUrl: 'data:image/png;base64,abc123',
          strength: 1,
        },
        handleExecuteEdit: async () => {
          calls.push('executeEdit');
        },
        isEditingImage: true,
      },
      activity: {
        selectedJobDetail: null,
        isLoadingSelectedJob: false,
        onInspectJob: (jobId) => calls.push(`inspect:${jobId}`),
        onClearSelectedJob: () => calls.push('clearSelectedJob'),
      },
      vault: {
        handleExportLegacyWorkspaceSnapshot: () => {
          calls.push('exportLegacyWorkspaceSnapshot');
        },
      },
      onboarding: {
        controller: { isOpen: true } as StudioOnboardingController,
        openStudioView: (view) => calls.push(`openView:${view}`),
        chatgptUsage: null,
      },
      isSettingsModalOpen: false,
      settingsModule: {
        close: () => calls.push('closeSettings'),
        open: () => calls.push('openSettings'),
        settingsDomain: {
          settings: null,
          error: null,
          isLoading: false,
          isSaving: false,
          refresh: () => {
            calls.push('refreshSettings');
          },
          update: () => {
            calls.push('updateSettings');
          },
        },
        providerDomain: {
          capabilities: null,
          runtimePreflight: null,
        },
        outputSourcesDomain: {
          outputSources: null,
          outputSourceFiles: {},
          isLoadingOutputSources: false,
          loadingOutputSourceFiles: {},
          isRegisteringOutputSource: false,
          importingOutputSources: {},
          registerOutputSource: () => {
            calls.push('registerOutputSource');
          },
          removeOutputSource: () => {
            calls.push('removeOutputSource');
          },
          loadOutputSourceFiles: () => {
            calls.push('loadOutputSourceFiles');
          },
          importOutputSourceFiles: () => {
            calls.push('importOutputSourceFiles');
          },
        },
        maintenanceDomain: {
          audit: null,
          thumbnailBackfillResult: null,
          isLoadingAudit: false,
          runningAction: null,
          refreshAudit: () => {
            calls.push('refreshMaintenanceAudit');
          },
          compactStorage: () => {
            calls.push('compactStorage');
            return Promise.resolve(null);
          },
          backfillThumbnails: () => {
            calls.push('backfillThumbnails');
            return Promise.resolve(null);
          },
          pruneToolingLogs: () => {
            calls.push('pruneToolingLogs');
          },
        },
        libraryDir: 'D:/AI-Studio-Library',
        onRequestDeleteWorkspace: () => undefined,
        onRequestEmptyTrash: () => undefined,
        onResetStudio: () => {
          calls.push('resetStudio');
        },
        isResettingStudio: false,
      },
      workspace: {
        catalogVisualGroupCount: 3,
        workspaces: [{ id: 'default', name: 'Default', createdAt: 1 }],
      },
      confirmation: {
        pendingConfirmation: {
          title: 'Confirm reset',
          description: 'Danger zone.',
          confirmLabel: 'Do it',
        },
        closeConfirmation: () => calls.push('closeConfirmation'),
        confirmPendingAction: () => {
          calls.push('confirmPendingAction');
        },
      },
      startTransition: (callback) => {
        calls.push('transition');
        callback();
      },
    });

    expect(controller.systemOverlays.imagesCount).toBe(2);
    expect(controller.systemOverlays.visualGroupsCount).toBe(3);

    controller.systemOverlays.openStudioView('recipes');
    controller.systemOverlays.settingsModule.close();
    controller.systemOverlays.handleExportLegacyWorkspaceSnapshot();
    void controller.systemOverlays.settingsModule.settingsDomain.refresh();

    expect(calls).toEqual([
      'transition',
      'openView:recipes',
      'closeSettings',
      'exportLegacyWorkspaceSnapshot',
      'refreshSettings',
    ]);
    expect(controller.confirmationOverlay.pendingConfirmation?.title).toBe('Confirm reset');
    expect(controller.imageOverlays.isEditorOpen).toBe(true);
  });

  it('derives shell overlay settings details from runtime and settings modules', () => {
    const calls: string[] = [];

    const controller = buildStudioShellOverlayController({
      image: {
        modalImage: null,
        imagesWithConfig: [],
        activeGenerationConfig: null,
        closeModal: () => {
          calls.push('closeModal');
        },
        handleDelete: () => {
          calls.push('delete');
        },
        handleGenerate: () => {
          calls.push('generate');
        },
        handleAddToContext: () => {
          calls.push('context');
        },
        handleLoadRecipe: async () => {
          calls.push('recipe');
          return true;
        },
        handleToggleFavorite: () => {
          calls.push('favorite');
        },
        setActiveCarouselId: () => {
          calls.push('carousel');
        },
      },
      editor: {
        activeProviderId: 'chatgpt',
        editorDrafts: new Map(),
        isEditorOpen: false,
        closeEditor: () => {
          calls.push('closeEditor');
        },
        imageToEdit: null,
        handleExecuteEdit: async () => null,
        isEditingImage: false,
      },
      runtime: {
        onboarding: {
          controller: { isOpen: false } as StudioOnboardingController,
          openStudioView: () => {},
          chatgptUsage: null,
        },
      },
      activity: {
        selectedJobDetail: null,
        isLoadingSelectedJob: false,
        onInspectJob: () => {
          calls.push('inspectJob');
        },
        onClearSelectedJob: () => {
          calls.push('clearSelectedJob');
        },
      },
      vault: {
        handleExportLegacyWorkspaceSnapshot: () => {
          calls.push('exportLegacyWorkspaceSnapshot');
        },
      },
      isSettingsModalOpen: true,
      settingsModule: {
        close: () => {
          calls.push('closeSettings');
        },
        open: () => {
          calls.push('openSettings');
        },
        settingsDomain: {
          settings: null,
          error: null,
          isLoading: false,
          isSaving: false,
          refresh: () => {
            calls.push('refreshSettings');
          },
          update: () => {
            calls.push('updateSettings');
          },
        },
        providerDomain: {
          capabilities: null,
          runtimePreflight: null,
        },
        outputSourcesDomain: {
          outputSources: null,
          outputSourceFiles: {},
          isLoadingOutputSources: false,
          loadingOutputSourceFiles: {},
          isRegisteringOutputSource: false,
          importingOutputSources: {},
          registerOutputSource: () => {
            calls.push('registerOutputSource');
          },
          removeOutputSource: () => {
            calls.push('removeOutputSource');
          },
          loadOutputSourceFiles: () => {
            calls.push('loadOutputSourceFiles');
          },
          importOutputSourceFiles: () => {
            calls.push('importOutputSourceFiles');
          },
        },
        maintenanceDomain: {
          audit: null,
          thumbnailBackfillResult: null,
          isLoadingAudit: false,
          runningAction: null,
          refreshAudit: () => {
            calls.push('refreshMaintenanceAudit');
          },
          compactStorage: () => {
            calls.push('compactStorage');
            return Promise.resolve(null);
          },
          backfillThumbnails: () => {
            calls.push('backfillThumbnails');
            return Promise.resolve(null);
          },
          pruneToolingLogs: () => {
            calls.push('pruneToolingLogs');
          },
        },
        libraryDir: 'D:/from-settings-surface',
        onRequestDeleteWorkspace: () => undefined,
        onRequestEmptyTrash: () => undefined,
        onResetStudio: () => {
          calls.push('resetStudio');
        },
        isResettingStudio: false,
      },
      workspace: {
        catalogVisualGroupCount: 0,
        workspaces: [],
      },
      confirmation: {
        pendingConfirmation: null,
        closeConfirmation: () => {
          calls.push('closeConfirmation');
        },
        confirmPendingAction: () => {
          calls.push('confirmPendingAction');
        },
      },
    });

    expect(controller.systemOverlays.settingsModule.libraryDir).toBe('D:/from-settings-surface');
  });
});
