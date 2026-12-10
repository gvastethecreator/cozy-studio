import {
  resolveChatgptExecutionPolicy,
  resolveCodexExecutionPolicy,
} from '../../../../../packages/shared/src/codexExecutionContract';
import type { ProviderIntakeHooks, ProviderIntakeInput } from '../adapter';

type CodexFamilyProviderId = 'codex' | 'chatgpt';

/**
 * Codex app-server and ChatGPT Sign in share one transport check and one execution policy step.
 * The policy result becomes the job's stored provider options.
 */
export function resolveCodexFamilyProviderOptions(
  providerId: CodexFamilyProviderId,
  { request, execution, sourceSpec, services }: ProviderIntakeInput,
): ReturnType<NonNullable<ProviderIntakeHooks['resolveProviderOptions']>> {
  const transport = providerId === 'chatgpt' ? 'subscription_http' : 'codex_app_server';
  if (
    providerId === 'codex' &&
    request.execution?.providerOptions?.codex?.transport === 'subscription_http'
  ) {
    return {
      ok: false,
      error: {
        status: 400,
        body: {
          error: 'Select the ChatGPT provider for direct HTTP generation.',
          code: 'codex_transport_unavailable',
        },
      },
    };
  }
  const availability = services.readCodexTransportAvailability?.();
  if (availability && availability[transport] !== true) {
    return {
      ok: false,
      error: {
        status: 400,
        body: {
          error: `${providerId === 'chatgpt' ? 'ChatGPT Sign in' : 'Codex app-server'} is not ready. Open Studio Settings and complete its setup before generating.`,
          code: `${providerId}_transport_unavailable`,
          transport,
        },
      },
    };
  }
  try {
    return {
      ok: true,
      providerOptions:
        providerId === 'chatgpt'
          ? { chatgpt: resolveChatgptExecutionPolicy(execution, sourceSpec) }
          : { codex: resolveCodexExecutionPolicy(execution, sourceSpec, 'codex_app_server') },
    };
  } catch (error) {
    return {
      ok: false,
      error: {
        status: 400,
        body: {
          error: error instanceof Error ? error.message : 'Invalid execution options.',
          code: `${providerId}_execution_unsupported`,
        },
      },
    };
  }
}
