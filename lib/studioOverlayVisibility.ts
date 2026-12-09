import type { StudioOverlayController } from '../components/overlays/types';

export function hasMountedStudioOverlay(controller: StudioOverlayController) {
  const { imageOverlays, systemOverlays, workspaceOverlays, confirmationOverlay } = controller;
  const flags = systemOverlays.flags;

  return Boolean(
    imageOverlays.modalImage ||
    imageOverlays.isEditorOpen ||
    flags.isChatPanelOpen ||
    flags.isOnboardingOpen ||
    flags.isSettingsModalOpen ||
    workspaceOverlays.isTrashModalOpen ||
    confirmationOverlay.pendingConfirmation,
  );
}
