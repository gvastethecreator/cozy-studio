import React from 'react';
import { StudioConfirmationOverlay } from './overlays/StudioConfirmationOverlay';
import { StudioImageOverlays } from './overlays/StudioImageOverlays';
import { StudioSystemOverlays } from './overlays/StudioSystemOverlays';
import type {
  StudioConfirmationOverlayProps,
  StudioImageOverlaysProps,
  StudioOverlayController,
  StudioSystemOverlaysProps,
} from './overlays/types';

export interface AppOverlaysProps {
  controller: StudioOverlayController;
}

export type {
  StudioConfirmationOverlayProps,
  StudioImageOverlaysProps,
  StudioOverlayController,
  StudioSystemOverlaysProps,
} from './overlays/types';

export const AppOverlays: React.FC<AppOverlaysProps> = ({ controller }) => {
  const { imageOverlays, systemOverlays, confirmationOverlay } = controller;

  return (
    <>
      <StudioImageOverlays
        {...imageOverlays}
        providerId={systemOverlays.activeProviderId}
        chatgptUsage={systemOverlays.chatgptUsage}
        providerDomain={systemOverlays.settingsModule.providerDomain}
        onOpenSettings={systemOverlays.settingsModule.open}
      />
      <StudioSystemOverlays
        {...systemOverlays}
        updateGuideBlocked={Boolean(
          imageOverlays.modalImage ||
          imageOverlays.isEditorOpen ||
          confirmationOverlay.pendingConfirmation,
        )}
      />
      <StudioConfirmationOverlay {...confirmationOverlay} />
    </>
  );
};
