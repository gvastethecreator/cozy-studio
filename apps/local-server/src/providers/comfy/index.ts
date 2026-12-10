import { getBuiltInProviderManifest } from '../../../../../packages/shared/src/providers/registry';
import type { ProviderAdapter } from '../adapter';
import { compileComfyWorkflowInput } from '../externalProviderInputs';
import { createComfyWorkflowExecutor, DEFAULT_COMFY_MODEL } from './comfyExecutor';
import { readSavedComfyServerUrl } from './comfyConnection';

/**
 * ComfyUI stays in Studio core (ADR 0017). This folder also owns install detection, the
 * connection settings and the PNG metadata reader that External Output Sources use.
 */
export const comfyProviderAdapter: ProviderAdapter = {
  manifest: getBuiltInProviderManifest('comfy'),
  workerTarget: 'external',
  compile: compileComfyWorkflowInput,
  defaults: () => ({ model: DEFAULT_COMFY_MODEL, reasoningEffort: 'minimal', serviceTier: null }),
  createExecutor: () => createComfyWorkflowExecutor(),
  envRuntime: {
    secretEnvNames: [],
    localRuntimeEnvNames: ['COMFY_API_URL', 'COMFYUI_API_URL'],
    savedLocalRuntimeUrl: readSavedComfyServerUrl,
    requiredConfigEnvNames: ['COMFY_WORKFLOW_TEMPLATE_PATH'],
  },
};
