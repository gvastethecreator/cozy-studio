import { defineProviderManifest } from './manifest';

export const replicateProviderManifest = defineProviderManifest({
  id: 'replicate',
  label: 'Replicate',
  shortLabel: 'Replicate',
  runtimeKind: 'hosted_api',
  auth: { apiKey: true },
  requiresSecret: true,
  facts: {
    maxOutputCount: 1,
    controls: ['ratio'],
  },
  readiness: {
    activeDetail: 'Replicate adapter is available.',
    plannedDetail: 'Replicate adapter is available once REPLICATE_API_TOKEN is configured.',
    missingDetail: 'Add a backend REPLICATE_API_TOKEN before enabling this adapter.',
  },
  tested: false,
  order: 7,
});
