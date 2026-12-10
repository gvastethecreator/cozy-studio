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
    plannedDetail: 'Replicate adapter is available once a Replicate API token is saved or set.',
    missingDetail: 'Add a Replicate API token in Studio Settings, or set REPLICATE_API_TOKEN.',
  },
  tested: false,
  order: 7,
});
