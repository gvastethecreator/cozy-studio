import { defineProviderManifest } from './manifest';

export const falProviderManifest = defineProviderManifest({
  id: 'fal',
  label: 'fal.ai',
  shortLabel: 'fal.ai',
  runtimeKind: 'hosted_api',
  auth: { apiKey: true },
  requiresSecret: true,
  facts: {
    maxOutputCount: 4,
    controls: ['ratio', 'count', 'negative'],
  },
  readiness: {
    activeDetail: 'fal.ai adapter is available.',
    plannedDetail: 'fal.ai adapter is available once a fal API key is saved or set.',
    missingDetail: 'Add a fal API key in Studio Settings, or set FAL_KEY or FAL_API_KEY.',
  },
  tested: false,
  order: 5,
});
