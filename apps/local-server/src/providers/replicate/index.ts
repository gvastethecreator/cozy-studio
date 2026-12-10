import { getBuiltInProviderManifest } from '../../../../../packages/shared/src/providers/registry';
import type { ProviderAdapter } from '../adapter';
import { compileReplicateImageApiInput } from '../externalProviderInputs';
import { createReplicateImageExecutor, DEFAULT_REPLICATE_IMAGE_MODEL } from './replicateExecutor';

export const replicateProviderAdapter: ProviderAdapter = {
  manifest: getBuiltInProviderManifest('replicate'),
  workerTarget: 'external',
  compile: compileReplicateImageApiInput,
  defaults: ({ env }) => ({
    model: env.REPLICATE_MODEL?.trim() || DEFAULT_REPLICATE_IMAGE_MODEL,
    reasoningEffort: 'minimal',
    serviceTier: null,
  }),
  createExecutor: () => createReplicateImageExecutor(),
  envRuntime: { secretEnvNames: ['REPLICATE_API_TOKEN'], localRuntimeEnvNames: [] },
};
