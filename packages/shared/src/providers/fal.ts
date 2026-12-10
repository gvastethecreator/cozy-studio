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
    plannedDetail: 'fal.ai adapter is available once the backend Provider Secret is configured.',
    missingDetail: 'Add a backend FAL_KEY or FAL_API_KEY before enabling this adapter.',
  },
  tested: false,
  order: 5,
});
