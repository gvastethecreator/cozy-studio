import {
  customProviderHost,
  customProviderManifest,
  type CustomProviderRecord,
} from '../../../../../packages/shared/src/customProviders';
import type { ProviderAdapter } from '../adapter';
import { compileCustomOpenaiImagesInput } from '../externalProviderInputs';
import { createCustomOpenaiImagesExecutor } from './customOpenaiImagesExecutor';
import { getCustomProviderRecord, markCustomProviderSucceeded } from './customProviderStore';

/** The adapter of one custom provider, built from its saved descriptor (ADR 0017, level 2). */
export function createCustomProviderAdapter(record: CustomProviderRecord): ProviderAdapter {
  const { descriptor } = record;
  const needsKey = descriptor.auth.type !== 'none';
  return {
    manifest: customProviderManifest(record),
    workerTarget: 'external',
    compile: compileCustomOpenaiImagesInput,
    defaults: () => ({ model: descriptor.model, reasoningEffort: 'minimal', serviceTier: null }),
    createExecutor: () => createCustomOpenaiImagesExecutor(),
    envRuntime: {
      secretEnvNames: [],
      localRuntimeEnvNames: [],
      secretRequired: needsKey,
      defaultModel: () => descriptor.model,
      availableModels: descriptor.models,
    },
    ...(needsKey ? { apiKey: { label: `${descriptor.label} API key`, envNames: [] } } : {}),
    intake: {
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
      resolveProviderOptions() {
        const current = getCustomProviderRecord(descriptor.id)?.descriptor ?? descriptor;
        return { ok: true, providerOptions: { custom: current } };
      },
    },
    catalogMetadata: (job) => {
      const snapshot = job.execution?.providerOptions?.custom;
      return snapshot
        ? {
            customProvider: {
              id: snapshot.id,
              kind: snapshot.kind,
              label: snapshot.label,
              host: customProviderHost(snapshot),
            },
          }
        : {};
    },
    stopClosesSubmission: true,
    maxConcurrentJobs: descriptor.limits.concurrency,
    onJobSucceeded: () => markCustomProviderSucceeded(descriptor.id),
  };
}
