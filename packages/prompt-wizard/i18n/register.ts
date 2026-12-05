// Adds the Wizard's dictionary to Cozy's `t()`. Browser only: server code imports `./index` for
// the key types and never this file, which pulls in Cozy's DOM-bound i18n.
import { registerModuleMessages } from '../../../lib/i18n';
import type { PromptWizardMessages } from './index';

declare module '../../../lib/i18n' {
  // oxlint-disable-next-line typescript/no-empty-interface, typescript/no-empty-object-type
  interface ModuleMessages extends Record<keyof PromptWizardMessages, true> {}
}

/**
 * Loads the active language now and any language the person switches to later. Each language is
 * its own chunk. Resolves when the texts are in.
 */
export function registerPromptWizardMessages(moduleId: string): Promise<void> {
  return registerModuleMessages(moduleId, (language) =>
    language === 'es'
      ? import('./es').then((loaded) => loaded.promptWizardEs)
      : import('./en').then((loaded) => loaded.promptWizardEn),
  );
}
