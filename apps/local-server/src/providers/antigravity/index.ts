import { getBuiltInProviderManifest } from '../../../../../packages/shared/src/providers/registry';
import { readAntigravityRuntimeDoctor } from '../../antigravityRuntimeDoctor';
import type { ProviderAdapter } from '../adapter';
import { compileAntigravityImageInput } from '../antigravityImageInput';
import { createAntigravityImageExecutor } from '../antigravityImageExecutor';

export const antigravityProviderAdapter: ProviderAdapter = {
  manifest: getBuiltInProviderManifest('antigravity'),
  workerTarget: 'external',
  compile: compileAntigravityImageInput,
  defaults: ({ env, antigravityRuntime }) => {
    const override = env.ANTIGRAVITY_IMAGE_MODEL?.trim() || null;
    const runtime = antigravityRuntime ?? readAntigravityRuntimeDoctor();
    return {
      model: override || runtime.defaultModel || '',
      reasoningEffort: 'low',
      serviceTier: null,
    };
  },
  createExecutor: () => createAntigravityImageExecutor(),
};
