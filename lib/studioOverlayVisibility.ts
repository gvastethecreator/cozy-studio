import type { StudioOverlayController } from '../components/overlays/types';

export function hasMountedStudioOverlay(controller: StudioOverlayController) {
  const { imageOverlays, systemOverlays, confirmationOverlay } = controller;
  const flags = systemOverlays.flags;

  return Boolean(
    imageOverlays.modalImage ||
    imageOverlays.isEditorOpen ||
    flags.isOnboardingOpen ||
    flags.isSettingsModalOpen ||
    confirmationOverlay.pendingConfirmation,
  );
}
