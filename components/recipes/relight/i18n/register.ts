// Adds the Relight texts to Cozy's `t()` when the workflow loads, so they stay out of the first
// chunk and out of the shared dictionaries.
import { registerModuleMessages } from '../../../../lib/i18n';
import type { RelightMessages } from './en';

declare module '../../../../lib/i18n' {
  // oxlint-disable-next-line typescript/no-empty-interface, typescript/no-empty-object-type
  interface ModuleMessages extends Record<keyof RelightMessages, true> {}
}

export function registerRelightMessages(): Promise<void> {
  return registerModuleMessages('relight', (language) =>
    language === 'es'
      ? import('./es').then((loaded) => loaded.relightEs)
      : import('./en').then((loaded) => loaded.relightEn),
  );
}
