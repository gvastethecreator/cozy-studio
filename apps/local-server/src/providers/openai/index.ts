import { DEFAULT_OPENAI_IMAGE_MODEL } from '../../../../../packages/shared/src/openaiImageContract';
import { getBuiltInProviderManifest } from '../../../../../packages/shared/src/providers/registry';
import type { ProviderAdapter } from '../adapter';
import { compileOpenaiImageApiInput } from '../externalProviderInputs';
import { createOpenaiImagesExecutor, OPENAI_KEY_ENV_NAMES } from './openaiImagesExecutor';

const openaiImageModel = (env: Record<string, string | undefined>) =>
  env.OPENAI_IMAGE_MODEL?.trim() || DEFAULT_OPENAI_IMAGE_MODEL;

export const openaiProviderAdapter: ProviderAdapter = {
  manifest: getBuiltInProviderManifest('openai'),
  workerTarget: 'external',
  compile: compileOpenaiImageApiInput,
  defaults: ({ env }) => ({
    model: openaiImageModel(env),
    reasoningEffort: 'minimal',
    serviceTier: null,
  }),
  createExecutor: () => createOpenaiImagesExecutor(),
  envRuntime: {
    secretEnvNames: OPENAI_KEY_ENV_NAMES,
    localRuntimeEnvNames: [],
    defaultModel: openaiImageModel,
  },
  apiKey: { label: 'OpenAI API key', envNames: OPENAI_KEY_ENV_NAMES },
};
