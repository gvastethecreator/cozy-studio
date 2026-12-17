// Adds the Relight texts to Cozy's `t()` when the workflow loads, so they stay out of the first
// chunk and out of the shared dictionaries.
import { registerModuleMessages } from '../../../../lib/i18n';
import { registerDockMessages } from '../../dock/i18n/register';
import type { RelightMessages } from './en';

declare module '../../../../lib/i18n' {
  // oxlint-disable-next-line typescript/no-empty-interface, typescript/no-empty-object-type
  interface ModuleMessages extends Record<keyof RelightMessages, true> {}
}

/** The workflow also needs the texts of its dock, so one preload brings both. */
export async function registerRelightMessages(): Promise<void> {
  await Promise.all([
    registerDockMessages(),
    registerModuleMessages('relight', (language) =>
      language === 'es'
        ? import('./es').then((loaded) => loaded.relightEs)
        : import('./en').then((loaded) => loaded.relightEn),
    ),
  ]);
}
