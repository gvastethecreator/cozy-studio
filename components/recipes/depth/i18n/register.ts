// Adds the shared depth model texts to Cozy's `t()` when a depth workflow loads.
import { registerModuleMessages } from '../../../../lib/i18n';
import type { DepthMessages } from './en';

declare module '../../../../lib/i18n' {
  // oxlint-disable-next-line typescript/no-empty-interface, typescript/no-empty-object-type
  interface ModuleMessages extends Record<keyof DepthMessages, true> {}
}

export function registerDepthMessages(): Promise<void> {
  return registerModuleMessages('depth', (language) =>
    language === 'es'
      ? import('./es').then((loaded) => loaded.depthEs)
      : import('./en').then((loaded) => loaded.depthEn),
  );
}
