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
    styleTransfer: 'artist_descriptions',
    maxInputImages: 16,
    features: ['multi_reference', 'precise_edit'],
    maxOutputCount: 1,
    imageSizes: ['1K', '2K', '4K'],
    controls: ['ratio', 'size', 'outputFormat'],
  },
  readiness: {
    activeDetail: 'OpenAI Images API adapter is available.',
    plannedDetail: 'OpenAI Images API adapter is available once an OpenAI API key is saved or set.',
    missingDetail: 'Add an OpenAI API key in Studio Settings, or set OPENAI_API_KEY.',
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
