import { DEFAULT_GOOGLE_IMAGE_MODEL } from '../../../../../packages/shared/src/googleImageContract';
import { getBuiltInProviderManifest } from '../../../../../packages/shared/src/providers/registry';
import type { ProviderAdapter } from '../adapter';
import { compileGoogleImageApiInput } from '../externalProviderInputs';
import { createGoogleImageExecutor } from './googleExecutor';
import { googleIntakeHooks } from './intake';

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
  intake: googleIntakeHooks,
  catalogMetadata: (job) => {
    const remote = job.remoteExecution;
    const googleInteractionId =
      remote?.providerId === 'google' &&
      remote.phase === 'completed' &&
      typeof remote.interactionId === 'string' &&
      remote.interactionId.trim()
        ? remote.interactionId.trim()
        : undefined;
    return {
      googleImageModel: job.execution?.model,
      googleImageOptions: job.execution?.providerOptions?.google,
      ...(googleInteractionId ? { googleInteractionId } : {}),
    };
  },
  completedEventFields: (result) =>
    result.googleInteractionId ? { googleInteractionId: result.googleInteractionId } : {},
};
