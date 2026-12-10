import type { GenerationProviderId, JobExecutionOptions } from '../../../../packages/shared/src';
import type { ProviderBootstrapContext } from './adapter';
import { dryRunProviderAdapter } from './dryRun';
import { getProviderAdapter } from './registry';

export type ResolveBootstrapProviderExecutionOptionsInput = Omit<ProviderBootstrapContext, 'env'>;

/** The selected provider's own defaults; an unknown id gets the dry run defaults. */
export function resolveBootstrapProviderExecutionOptions(
  providerId: GenerationProviderId,
  env: Record<string, string | undefined> = process.env,
  options: ResolveBootstrapProviderExecutionOptionsInput = {},
): JobExecutionOptions {
  const adapter = getProviderAdapter(providerId) ?? dryRunProviderAdapter;
  return adapter.defaults({ env, ...options });
}
