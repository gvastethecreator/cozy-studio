import { getBuiltInProviderManifest } from '../../../../../packages/shared/src/providers/registry';
import { readGrokRuntimeDoctor } from '../../grokRuntimeDoctor';
import type { ProviderAdapter } from '../adapter';
import { compileGrokImagineInput } from '../grokImagineInput';
import { createGrokRuntimeExecutor } from '../grokRuntimeExecutor';

export const grokProviderAdapter: ProviderAdapter = {
  manifest: getBuiltInProviderManifest('grok'),
  workerTarget: 'external',
  compile: compileGrokImagineInput,
  defaults: ({ env, grokRuntime }) => {
    const override = env.GROK_IMAGE_MODEL?.trim() || null;
    const runtime = grokRuntime ?? readGrokRuntimeDoctor();
    return {
      model: override || runtime.defaultModel || '',
      reasoningEffort: 'low',
      serviceTier: null,
    };
  },
  createExecutor: () => createGrokRuntimeExecutor(),
};
