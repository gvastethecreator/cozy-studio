import { defineProviderManifest } from './manifest';

export const openaiProviderManifest = defineProviderManifest({
  id: 'openai',
  label: 'OpenAI Images API',
  shortLabel: 'OpenAI',
  runtimeKind: 'hosted_api',
  auth: { apiKey: true },
  requiresSecret: true,
  facts: {
    maxOutputCount: 1,
    controls: ['ratio', 'outputFormat'],
  },
  readiness: {
    activeDetail: 'OpenAI Images API adapter is available.',
    plannedDetail: 'OpenAI Images API adapter is available once OPENAI_API_KEY is configured.',
    missingDetail: 'Add a backend OPENAI_API_KEY before enabling this adapter.',
  },
  tested: false,
  order: 6,
});
