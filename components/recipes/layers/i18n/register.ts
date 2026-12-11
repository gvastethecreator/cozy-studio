// Adds the Layers texts to Cozy's `t()` when the workflow loads, so they stay out of the first
// chunk and out of the shared dictionaries.
import { registerModuleMessages } from '../../../../lib/i18n';
import type { LayersMessages } from './en';

declare module '../../../../lib/i18n' {
  // oxlint-disable-next-line typescript/no-empty-interface, typescript/no-empty-object-type
  interface ModuleMessages extends Record<keyof LayersMessages, true> {}
}

export function registerLayersMessages(): Promise<void> {
  return registerModuleMessages('layers', (language) =>
    language === 'es'
      ? import('./es').then((loaded) => loaded.layersEs)
      : import('./en').then((loaded) => loaded.layersEn),
  );
}
