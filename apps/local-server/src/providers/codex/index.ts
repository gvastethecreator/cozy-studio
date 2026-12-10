import { getBuiltInProviderManifest } from '../../../../../packages/shared/src/providers/registry';
import { getSettings } from '../../config';
import type { ProviderAdapter } from '../adapter';
import { compileCodexImagegenInput } from '../openaiImageInput';
import { resolveCodexFamilyProviderOptions } from './transportIntake';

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
  intake: {
    resolveProviderOptions: (input) => resolveCodexFamilyProviderOptions('codex', input),
  },
  retry: {
    requiresStoredProviderOptions: true,
    /** Older Codex jobs that stored the HTTP transport run through ChatGPT Sign in. */
    gateProviderId: (job) =>
      job.execution?.providerOptions?.codex?.transport === 'subscription_http'
        ? 'chatgpt'
        : 'codex',
  },
  stopClosesSubmission: true,
};
