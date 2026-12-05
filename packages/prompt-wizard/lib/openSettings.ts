import { openStudioSettings } from '../../../lib/studioSettingsDomains';

/**
 * Opens Prompt Wizard's settings inside Cozy's Settings. Today it opens
 * Cozy's Settings on their default section. A `prompt-wizard` settings domain
 * changes this to `openStudioSettings('prompt-wizard')`; callers do not change.
 */
export function openPromptWizardSettings(): void {
  openStudioSettings();
}
