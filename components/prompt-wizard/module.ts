// The one UI door between Cozy and Prompt Wizard. Cozy's shell, Settings and entry points
// ask this file whether the module is on and load the Wizard's code through it, so a turned-off
// module loads none of its code, texts or styles.
import type { StudioLanguage } from '../../packages/shared/src/studioSettings';
import { isWorkflowModuleEnabled } from '../../lib/workflowModuleState';

export const PROMPT_WIZARD_MODULE_ID = 'prompt-wizard';

/** Whether the module is on (Settings → Styles & workflows). A change applies after a reload. */
export function enabled() {
  return isWorkflowModuleEnabled(PROMPT_WIZARD_MODULE_ID);
}

/** The Wizard page, for React.lazy. */
export function loadPage() {
  return import('./PromptWizardPage');
}

/** The Prompt Wizard section of Cozy Settings, for React.lazy. */
export function loadSettingsPanel() {
  return import('../settings/SettingsPromptWizardPanel').then((loaded) => ({
    default: loaded.SettingsPromptWizardPanel,
  }));
}

/** The Wizard's own dictionary for a language. Wave 3.5C moves the texts here; empty until then. */
export async function loadMessages(_language: StudioLanguage): Promise<Record<string, string>> {
  return {};
}
