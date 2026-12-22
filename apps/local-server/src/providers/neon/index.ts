import { createProviderSessionContract } from '../../../../../packages/shared/src/generationContracts';
import {
  neonModels,
  neonProviderManifest,
} from '../../../../../packages/shared/src/providers/neon';
import { serverText } from '../../../../../packages/shared/src/serverMessages';
import type { ProviderAdapter } from '../adapter';
import { compileHostedImageApiInput } from '../externalProviderInputs';
import {
  addressNames,
  issues,
  neonAddress,
  neonOrigin,
  tokenNames,
  checkNeonConnection,
} from './connection';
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
    compileHostedImageApiInput({ job, contract, providerId: 'neon', apiFamily: 'neon_image' }),
  defaults: () => ({ model: neonModels[0].id, reasoningEffort: 'minimal', serviceTier: null }),
  createExecutor: createNeonExecutor,
  apiKey: {
    label: 'Neon token',
    envNames: tokenNames,
    address: { envNames: addressNames, normalize: neonOrigin },
    test: async (env, store) => {
      const result = await checkNeonConnection(env, store);
      return { ok: result === 'ok', message: serverText(`neon.${result}`) };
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
      if (!validNeonOptions(execution.model, sourceSpec?.output, sourceSpec?.assets))
        return {
          status: 400,
          body: { error: issues.options, errorText: serverText('neon.options') },
        };
      return null;
    },
  },
};
