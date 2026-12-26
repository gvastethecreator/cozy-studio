import {
  checkComfyControlValues,
  customProviderHost,
  customProviderManifest,
  type CustomProviderRecord,
} from '../../../../../packages/shared/src/customProviders';
import type { ProviderAdapter } from '../adapter';
import {
  compileCustomComfyWorkflowInput,
  compileCustomOpenaiImagesInput,
} from '../externalProviderInputs';
import { createCustomComfyWorkflowExecutor } from './customComfyWorkflowExecutor';
import { createCustomOpenaiImagesExecutor } from './customOpenaiImagesExecutor';
import { getCustomProviderRecord, markCustomProviderSucceeded } from './customProviderStore';

/** The adapter of one custom provider, built from its saved descriptor (ADR 0017, level 2). */
export function createCustomProviderAdapter(record: CustomProviderRecord): ProviderAdapter {
  const { descriptor } = record;
  const needsKey = descriptor.auth.type !== 'none';
  const comfy = descriptor.kind === 'comfy-workflow';
  return {
    manifest: customProviderManifest(record),
    workerTarget: 'external',
    compile: comfy ? compileCustomComfyWorkflowInput : compileCustomOpenaiImagesInput,
    defaults: () => ({ model: descriptor.model, reasoningEffort: 'minimal', serviceTier: null }),
    createExecutor: () =>
      comfy ? createCustomComfyWorkflowExecutor() : createCustomOpenaiImagesExecutor(),
    envRuntime: {
      secretEnvNames: [],
      localRuntimeEnvNames: [],
      secretRequired: needsKey,
      defaultModel: () => descriptor.model,
      availableModels: descriptor.models,
    },
    ...(needsKey ? { apiKey: { label: `${descriptor.label} API key`, envNames: [] } } : {}),
    intake: {
      supportsTransparentOutput: () => descriptor.capabilities.transparentBackground,
      checkExecution({ execution }) {
        if (descriptor.models.includes(execution.model)) return null;
        return {
          status: 400,
          body: {
            error: `${descriptor.label} offers ${descriptor.models.join(', ')}. Choose one of these models.`,
            code: 'custom_provider_model_not_listed',
          },
        };
      },
      // The snapshot always comes from the saved descriptor, never from the request.
      // The values come from the request; the merged execution keeps no custom options.
      resolveProviderOptions({ request }) {
        const current = getCustomProviderRecord(descriptor.id)?.descriptor ?? descriptor;
        const requested = request.execution?.providerOptions?.workflowControls;
        if (current.kind !== 'comfy-workflow') {
          if (requested === undefined) return { ok: true, providerOptions: { custom: current } };
          return {
            ok: false,
            error: {
              status: 400,
              body: {
                error: `${current.label} has no workflow inputs.`,
                code: 'custom_provider_controls_invalid',
              },
            },
          };
        }
        const values = checkComfyControlValues(current.controls, requested);
        if (!values.ok)
          return {
            ok: false,
            error: {
              status: 400,
              body: { error: values.message, code: 'custom_provider_controls_invalid' },
            },
          };
        return {
          ok: true,
          providerOptions: {
            custom: current,
            ...(Object.keys(values.values).length ? { workflowControls: values.values } : {}),
          },
        };
      },
    },
    catalogMetadata: (job) => {
      const snapshot = job.execution?.providerOptions?.custom;
      return snapshot
        ? {
            ...(job.execution?.providerOptions?.workflowControls
              ? { workflowControls: job.execution.providerOptions.workflowControls }
              : {}),
            customProvider: {
              id: snapshot.id,
              kind: snapshot.kind,
              label: snapshot.label,
              host: customProviderHost(snapshot),
            },
          }
        : {};
    },
    // ComfyUI can cancel and read back a submitted job; a plain HTTP request cannot.
    stopClosesSubmission: !comfy,
    maxConcurrentJobs: descriptor.limits.concurrency,
    onJobSucceeded: () => markCustomProviderSucceeded(descriptor.id),
  };
}
