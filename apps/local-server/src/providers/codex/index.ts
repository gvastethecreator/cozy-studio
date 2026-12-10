import { getBuiltInProviderManifest } from '../../../../../packages/shared/src/providers/registry';
import { getSettings } from '../../config';
import type { ProviderAdapter } from '../adapter';
import { compileCodexImagegenInput } from '../openaiImageInput';

/** Codex app-server jobs run on the Codex worker runtime, not the external executor. */
export const codexProviderAdapter: ProviderAdapter = {
  manifest: getBuiltInProviderManifest('codex'),
  workerTarget: 'codex',
  compile: compileCodexImagegenInput,
  defaults: () => {
    const settings = getSettings();
    return {
      model: settings.codexImagegenModel,
      reasoningEffort: settings.codexImagegenReasoningEffort,
      serviceTier: settings.codexImagegenServiceTier,
    };
  },
};
