import { DEFAULT_GOOGLE_IMAGE_MODEL } from '../../../../../packages/shared/src/googleImageContract';
import { getBuiltInProviderManifest } from '../../../../../packages/shared/src/providers/registry';
import type { ProviderAdapter } from '../adapter';
import { compileGoogleImageApiInput } from '../externalProviderInputs';
import { createGoogleImageExecutor } from '../googleExecutor';

export const googleProviderAdapter: ProviderAdapter = {
  manifest: getBuiltInProviderManifest('google'),
  workerTarget: 'external',
  compile: compileGoogleImageApiInput,
  defaults: ({ env }) => ({
    model: env.GOOGLE_IMAGE_MODEL?.trim() || DEFAULT_GOOGLE_IMAGE_MODEL,
    reasoningEffort: 'minimal',
    serviceTier: null,
  }),
  createExecutor: () => createGoogleImageExecutor(),
};
