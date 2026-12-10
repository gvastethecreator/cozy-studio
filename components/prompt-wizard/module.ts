// The one UI door between Cozy and Prompt Wizard. Cozy's shell, Settings and entry points
// ask this file whether the module is on and load the Wizard's code through it, so a turned-off
// module loads none of its code, texts or styles.
import { isWorkflowModuleEnabled } from '../../lib/workflowModuleState';
import { registerPromptWizardMessages } from '../../packages/prompt-wizard/i18n/register';

export const PROMPT_WIZARD_MODULE_ID = 'prompt-wizard';

/** Whether the module is on (Settings > Extensions > Workflow modules). A change applies after a reload. */
export function enabled() {
  return isWorkflowModuleEnabled(PROMPT_WIZARD_MODULE_ID);
}

/** The Wizard page, for React.lazy. It renders once its texts and styles are in. */
export async function loadPage() {
  const [page] = await Promise.all([import('./PromptWizardPage'), loadMessages(), loadStyles()]);
  return page;
}

/** The Prompt Wizard section of Cozy Settings, for React.lazy. */
export async function loadSettingsPanel() {
  const [loaded] = await Promise.all([
    import('../settings/SettingsPromptWizardPanel'),
    loadMessages(),
    loadStyles(),
  ]);
  return { default: loaded.SettingsPromptWizardPanel };
}

/**
 * Adds the Wizard's dictionary to Cozy's `t()`: the active language now, and any language the
 * person switches to later. Each language is its own chunk.
 */
export function loadMessages(): Promise<void> {
  return registerPromptWizardMessages(PROMPT_WIZARD_MODULE_ID);
}

function loadStyles() {
  return import('../../packages/prompt-wizard/styles.css');
}
