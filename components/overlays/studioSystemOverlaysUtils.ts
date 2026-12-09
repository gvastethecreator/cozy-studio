export type SystemSurfaceKey = 'onboarding' | 'settings' | 'chat';

export function getMountedSystemSurfaceKeys(flags: {
  isOnboardingOpen: boolean;
  isSettingsModalOpen: boolean;
  isChatPanelOpen: boolean;
}): SystemSurfaceKey[] {
  const keys: SystemSurfaceKey[] = [];
  if (flags.isOnboardingOpen) keys.push('onboarding');
  if (flags.isSettingsModalOpen) keys.push('settings');
  if (flags.isChatPanelOpen) keys.push('chat');
  return keys;
}
