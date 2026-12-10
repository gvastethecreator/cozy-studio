// Adds the Parallax texts to Cozy's `t()` when the workflow loads, so they stay out of the
// first chunk and out of the shared dictionaries.
import { registerModuleMessages } from '../../../../lib/i18n';
import type { ParallaxMessages } from './en';

declare module '../../../../lib/i18n' {
  // oxlint-disable-next-line typescript/no-empty-interface, typescript/no-empty-object-type
  interface ModuleMessages extends Record<keyof ParallaxMessages, true> {}
}

export function registerParallaxMessages(): Promise<void> {
  return registerModuleMessages('parallax', (language) =>
    language === 'es'
      ? import('./es').then((loaded) => loaded.parallaxEs)
      : import('./en').then((loaded) => loaded.parallaxEn),
  );
}
