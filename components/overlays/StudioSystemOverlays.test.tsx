import { describe, expect, it } from 'vitest';

import { getMountedSystemSurfaceKeys } from './studioSystemOverlaysUtils';

describe('StudioSystemOverlays', () => {
  it('mounts only the Demand-Mounted Surfaces that are open', () => {
    expect(
      getMountedSystemSurfaceKeys({
        isOnboardingOpen: false,
        isSettingsModalOpen: false,
        isChatPanelOpen: false,
      }),
    ).toEqual([]);

    expect(
      getMountedSystemSurfaceKeys({
        isOnboardingOpen: true,
        isSettingsModalOpen: false,
        isChatPanelOpen: true,
      }),
    ).toEqual(['onboarding', 'chat']);
  });
});
