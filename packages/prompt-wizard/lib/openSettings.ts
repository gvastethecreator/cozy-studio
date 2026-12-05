import { openStudioSettings } from '../../../lib/studioSettingsDomains';

/** Opens Prompt Wizard's section in Cozy's Settings. Called from the shell sub-bar. */
export function openPromptWizardSettings(): void {
  openStudioSettings('prompt-wizard');
}
