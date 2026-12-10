import { defineProviderManifest } from './manifest';

/** Diagnostic local provider. It stays out of the visible provider order. */
export const dryRunProviderManifest = defineProviderManifest({
  id: 'dry_run',
  label: 'Dry run',
  shortLabel: 'Dry run',
  runtimeKind: 'dry_run',
  readiness: {
    activeDetail: 'Diagnostic local adapter is available.',
    plannedDetail: 'Diagnostic local adapter is available.',
    missingDetail: 'Diagnostic local adapter is available.',
  },
  order: null,
});
