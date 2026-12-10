import { DIRECT_GIF_IMAGE_MODELS } from '../openaiImageContract';
import { defineProviderManifest, GENERIC_DEFAULTS_FIELDS } from './manifest';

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
  ui: {
    settings: {
      kind: 'fields',
      fields: {
        ...GENERIC_DEFAULTS_FIELDS,
        model: { source: 'text', defaultFrom: 'provider', suggestions: DIRECT_GIF_IMAGE_MODELS },
      },
    },
    composer: 'other',
    outputFormats: [
      { value: 'image/png', label: 'Static image' },
      { value: 'image/gif', label: 'Animated GIF' },
    ],
    controlRules: { outputFormat: { needsGif: true } },
  },
});
