import { getBuiltInProviderManifest } from '../../../../../packages/shared/src/providers/registry';
import type { ProviderAdapter } from '../adapter';
import { compileFalImageApiInput } from '../externalProviderInputs';
import { createFalImageExecutor, DEFAULT_FAL_IMAGE_MODEL, FAL_KEY_ENV_NAMES } from './falExecutor';

export const falProviderAdapter: ProviderAdapter = {
  manifest: getBuiltInProviderManifest('fal'),
  workerTarget: 'external',
  compile: compileFalImageApiInput,
  defaults: ({ env }) => ({
    model: env.FAL_MODEL?.trim() || DEFAULT_FAL_IMAGE_MODEL,
    reasoningEffort: 'minimal',
    serviceTier: null,
  }),
  createExecutor: () => createFalImageExecutor(),
  envRuntime: {
    defaultModel: (env) => env.FAL_MODEL?.trim() || DEFAULT_FAL_IMAGE_MODEL,
    secretEnvNames: FAL_KEY_ENV_NAMES,
    localRuntimeEnvNames: [],
  },
  apiKey: { label: 'fal API key', envNames: FAL_KEY_ENV_NAMES },
};
