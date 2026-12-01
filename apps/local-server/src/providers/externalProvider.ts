import { Effect } from 'effect';
import { providerOperation, type ProviderEffect } from './providerEffect';
import type { CompiledProviderInput, GenerationProviderId } from '../../../../packages/shared/src';
import type { TurnResult } from '../codex/turn';
import { createChatgptResponsesImageExecutor } from './chatgptResponsesImageExecutor';
import { createComfyWorkflowExecutor } from './comfyExecutor';
import { createAntigravityImageExecutor } from './antigravityImageExecutor';
import { createFalImageExecutor } from './falExecutor';
import { createGoogleImageExecutor } from './googleExecutor';
import { createGrokRuntimeExecutor } from './grokRuntimeExecutor';
import { createOpenaiImagesExecutor } from './openaiImagesExecutor';
import { createReplicateImageExecutor } from './replicateExecutor';
import {
  getExternalProviderRuntimePreflight,
  isExternalExecutableProviderId,
  type ExternalExecutableProviderId,
  type ProviderRuntimePreflight,
} from './runtimeConfig';
import { compileProviderInputForJob } from './providerInputCompiler';
import type { GenerationProvider, GenerationProviderJob } from './types';
import { readFreshChatgptUsageStatus, readStudioChatgptSession } from '../codex/chatgptAccountHttp';
import { createChatgptCreditMeter } from '../chatgptCreditMeter';
import { recordChatgptCreditCharge, updateChatgptCreditCharge } from '../db/chatgptCredits';
import { SubscriptionHttpError } from './subscriptionHttpError';

export interface ExternalProviderExecutionContext {
  providerId: ExternalExecutableProviderId;
  job: GenerationProviderJob;
  compiledInput: CompiledProviderInput;
  preflight: ProviderRuntimePreflight;
}

export type ExternalProviderExecutor = (
  context: ExternalProviderExecutionContext,
) => ProviderEffect<TurnResult>;

export interface CreateExternalGenerationProviderDependencies {
  readPreflight?: (providerId: GenerationProviderId) => ProviderRuntimePreflight | null;
  execute?: ExternalProviderExecutor;
  createExecutor?: (providerId: ExternalExecutableProviderId) => ExternalProviderExecutor | null;
}

/** One meter for the process: it splits balance drops across every ChatGPT job that runs. */
const chatgptCreditMeter = createChatgptCreditMeter({
  readUsage: async () => (await readStudioChatgptSession())?.usageStatus ?? null,
  record: (charge) => recordChatgptCreditCharge(charge),
  update: (id, credits, attribution) => updateChatgptCreditCharge(id, credits, attribution),
});

function createDefaultExecutor(providerId: ExternalExecutableProviderId) {
  switch (providerId) {
    case 'chatgpt': {
      const execute = createChatgptResponsesImageExecutor({
        readUsageStatus: readFreshChatgptUsageStatus,
        creditMeter: chatgptCreditMeter,
      });
      return ({ job }: ExternalProviderExecutionContext) => execute(job);
    }
    case 'google':
      return createGoogleImageExecutor();
    case 'antigravity':
      return createAntigravityImageExecutor();
    case 'grok':
      return createGrokRuntimeExecutor();
    case 'fal':
      return createFalImageExecutor();
    case 'openai':
      return createOpenaiImagesExecutor();
    case 'replicate':
      return createReplicateImageExecutor();
    case 'comfy':
      return createComfyWorkflowExecutor();
  }
}

function formatPreflightDiagnostics(preflight: ProviderRuntimePreflight) {
  return preflight.diagnostics.length > 0
    ? preflight.diagnostics.join(' ')
    : 'Provider runtime is not ready.';
}

export function createExternalGenerationProvider({
  readPreflight = getExternalProviderRuntimePreflight,
  execute,
  createExecutor = createDefaultExecutor,
}: CreateExternalGenerationProviderDependencies = {}): GenerationProvider {
  return {
    id: 'external',
    run(job) {
      return providerOperation(
        Effect.gen(function* () {
          const providerId = job.providerId ?? job.sourceSpec?.providerId;

          if (!isExternalExecutableProviderId(providerId)) {
            throw new Error(`Unsupported external provider: ${providerId ?? 'null'}.`);
          }

          const compiledInput = compileProviderInputForJob(providerId, job);
          const preflight = readPreflight(providerId);

          if (!preflight) {
            throw new Error(`Provider runtime preflight is not registered for ${providerId}.`);
          }

          if (!preflight.canAttemptExecution && !job.remoteExecution) {
            const message = `Provider runtime preflight failed for ${providerId}: ${formatPreflightDiagnostics(preflight)}`;
            // A missing sign-in is a session error, so the worker pauses the queue instead of failing it.
            if (
              (preflight.runtimeKind === 'subscription_http' && !preflight.subscriptionAuthReady) ||
              (providerId === 'google' &&
                !preflight.subscriptionAuthReady &&
                preflight.diagnostics.some((line) => /refresh failed/i.test(line)))
            )
              throw new SubscriptionHttpError(message, {
                code: 'not_signed_in',
                fallbackAllowed: false,
              });
            throw new Error(message);
          }

          const executor = execute ?? createExecutor(providerId);

          if (!executor) {
            throw new Error(
              `External provider adapter "${providerId}" has no execution executor wired yet. Compiled Provider Input is ready for payload "${compiledInput.payloadKind}".`,
            );
          }

          return yield* executor({
            providerId,
            job,
            compiledInput,
            preflight,
          });
        }),
      );
    },
  };
}
