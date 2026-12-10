import { getBuiltInProviderManifest } from '../../../../../packages/shared/src/providers/registry';
import type { ProviderAdapter } from '../adapter';
import { compileDryRunInput } from './dryRunProvider';

export const DRY_RUN_EXECUTION_DEFAULTS = {
  model: 'dry-run',
  reasoningEffort: 'minimal',
  serviceTier: null,
} as const;

export const dryRunProviderAdapter: ProviderAdapter = {
  manifest: getBuiltInProviderManifest('dry_run'),
  workerTarget: 'dry_run',
  compile: compileDryRunInput,
  defaults: () => ({ ...DRY_RUN_EXECUTION_DEFAULTS }),
};
