// Adds the dock texts to Cozy's `t()` when a workflow with a dock loads.
import { registerModuleMessages } from '../../../../lib/i18n';
import type { DockMessages } from './en';

declare module '../../../../lib/i18n' {
  // oxlint-disable-next-line typescript/no-empty-interface, typescript/no-empty-object-type
  interface ModuleMessages extends Record<keyof DockMessages, true> {}
}

export function registerDockMessages(): Promise<void> {
  return registerModuleMessages('workflow-dock', (language) =>
    language === 'es'
      ? import('./es').then((loaded) => loaded.dockEs)
      : import('./en').then((loaded) => loaded.dockEn),
  );
}
