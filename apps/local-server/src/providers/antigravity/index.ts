import {
  ANTIGRAVITY_REASONING_EFFORTS,
  isAntigravityReasoningEffort,
} from '../../../../../packages/shared/src/antigravityUsage';
import { getBuiltInProviderManifest } from '../../../../../packages/shared/src/providers/registry';
import { readAntigravityRuntimeDoctor } from './antigravityRuntimeDoctor';
import type { ProviderAdapter } from '../adapter';
import { compileAntigravityImageInput } from './antigravityImageInput';
import { createAntigravityImageExecutor } from './antigravityImageExecutor';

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
  intake: {
    checkPreparedExecution({ execution, services }) {
      const availableModels =
        services.readLiveModels?.('antigravity') ?? readAntigravityRuntimeDoctor().availableModels;
      if (
        execution.model &&
        availableModels.length > 0 &&
        !availableModels.includes(execution.model)
      )
        return {
          status: 400,
          body: {
            error: `Antigravity model "${execution.model}" is unavailable. Available models: ${availableModels.join(', ')}.`,
            code: 'antigravity_execution_unsupported',
          },
        };
      if (execution.reasoningEffort && !isAntigravityReasoningEffort(execution.reasoningEffort))
        return {
          status: 400,
          body: {
            error: `Antigravity reasoning effort must be one of: ${ANTIGRAVITY_REASONING_EFFORTS.join(', ')}.`,
            code: 'antigravity_execution_unsupported',
          },
        };
      return null;
    },
  },
  catalogMetadata: (job) => ({
    antigravityModel: job.execution?.model,
    antigravityReasoningEffort: job.execution?.reasoningEffort,
  }),
};
