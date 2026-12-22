import { withEditInput } from '../../../../../packages/shared/src/providerImageInputs';
import { createProviderSessionContract } from '../../../../../packages/shared/src/generationContracts';
import {
  neonOrigin,
  neonModels,
  neonProviderManifest,
} from '../../../../../packages/shared/src/providers/neon';
import { serverText } from '../../../../../packages/shared/src/serverMessages';
import type { ProviderAdapter } from '../adapter';
import { compileHostedImageApiInput } from '../externalProviderInputs';
import { addressNames, issues, neonAddress, tokenNames } from './connection';
import { readNeonCatalog } from './catalog';
import { createNeonExecutor, validNeonOptions } from './executor';

const contract = createProviderSessionContract({
  id: 'neon-image-api-v1',
  providerId: 'neon',
  stableInstructions: ['Run on the configured Neon branch. Keep credentials in the backend.'],
  outputRules: ['Return one final image.'],
});
export const neonProviderAdapter: ProviderAdapter = {
  manifest: neonProviderManifest,
  workerTarget: 'external',
  compile: (job) =>
    compileHostedImageApiInput({
      job: job.sourceSpec ? { ...job, sourceSpec: withEditInput(job.sourceSpec, true) } : job,
      contract,
      providerId: 'neon',
      apiFamily: 'neon_image',
    }),
  defaults: () => ({ model: neonModels[0].id, reasoningEffort: 'minimal', serviceTier: null }),
  createExecutor: createNeonExecutor,
  apiKey: {
    label: 'Neon token',
    envNames: tokenNames,
    address: { envNames: addressNames, normalize: neonOrigin },
    test: async (env, store) => {
      const { ok, message } = await readNeonCatalog(env, store, true);
      return { ok, message };
    },
  },
  envRuntime: {
    secretEnvNames: tokenNames,
    localRuntimeEnvNames: [],
    defaultModel: () => neonModels[0].id,
    availableModels: neonModels.map((m) => m.id),
    configurationIssue: (env) =>
      neonAddress(env) ? null : { message: issues.address, text: serverText('neon.address') },
  },
  intake: {
    checkExecution({ execution, sourceSpec }) {
      if (
        sourceSpec?.task === 'image_edit' &&
        (!neonModels.some((m) => m.id === execution.model && m.maxInputImages > 0) ||
          !sourceSpec.assets.some((a) => a.role === 'input' || a.role === 'external_output'))
      )
        return { status: 400, body: { error: issues.edit, errorText: serverText('neon.edit') } };
      if (!validNeonOptions(execution.model, sourceSpec?.output, sourceSpec?.assets))
        return {
          status: 400,
          body: { error: issues.options, errorText: serverText('neon.options') },
        };
      return null;
    },
  },
};
