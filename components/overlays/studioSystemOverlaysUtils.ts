export type SystemSurfaceKey = 'onboarding' | 'settings';

export function getMountedSystemSurfaceKeys(flags: {
  isOnboardingOpen: boolean;
  isSettingsModalOpen: boolean;
}): SystemSurfaceKey[] {
  const keys: SystemSurfaceKey[] = [];
  if (flags.isOnboardingOpen) keys.push('onboarding');
  if (flags.isSettingsModalOpen) keys.push('settings');
  return keys;
}
