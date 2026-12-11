// Adds the New view texts to Cozy's `t()` when the workflow loads, so they stay out of the first
// chunk and out of the shared dictionaries.
import { registerModuleMessages } from '../../../../lib/i18n';
import type { NewViewMessages } from './en';

declare module '../../../../lib/i18n' {
  // oxlint-disable-next-line typescript/no-empty-interface, typescript/no-empty-object-type
  interface ModuleMessages extends Record<keyof NewViewMessages, true> {}
}

export function registerNewViewMessages(): Promise<void> {
  return registerModuleMessages('new-view', (language) =>
    language === 'es'
      ? import('./es').then((loaded) => loaded.newViewEs)
      : import('./en').then((loaded) => loaded.newViewEn),
  );
}
