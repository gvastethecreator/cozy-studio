// The one UI door between Cozy and Prompt Wizard. Cozy's shell, Settings and entry points
// ask this file whether the module is on and load the Wizard's code through it, so a turned-off
// module loads none of its code, texts or styles.
import { isWorkflowModuleEnabled } from '../../lib/workflowModuleState';
import { registerPromptWizardMessages } from '../../packages/prompt-wizard/i18n/register';
import type { WizardChatOpenRequest } from '../../packages/prompt-wizard/types/chat';
import { openWizardChatPanel } from './chatPanelState';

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

/** The Wizard chat panel, for React.lazy. Same texts and styles as the page. */
export async function loadChatPanel() {
  const [loaded] = await Promise.all([
    import('../../packages/prompt-wizard/components/chat/WizardChatPanel'),
    loadMessages(),
    loadStyles(),
  ]);
  return { default: loaded.WizardChatPanel };
}

/**
 * Opens the chat panel with what is on screen (each item becomes a removable chip) and, from an
 * entry point, the quick chip to start with. Does nothing while the module is off.
 */
export function openChat(request?: WizardChatOpenRequest) {
  if (enabled()) openWizardChatPanel(request);
}

/** The folded-tip hat; a plain SVG, so showing it loads no Wizard code. */
export { WizardHatIcon } from '../../packages/prompt-wizard/components/WizardHatIcon';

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
