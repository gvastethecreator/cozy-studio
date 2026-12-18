import { GOOGLE_MAX_REFERENCE_IMAGES, GOOGLE_NANO_BANANA_3_MODEL } from '../googleImageContract';
import { defineProviderManifest } from './manifest';

export const googleProviderManifest = defineProviderManifest({
  id: 'google',
  label: 'Nano Banana',
  shortLabel: 'Google',
  runtimeKind: 'hosted_api',
  auth: { apiKey: true, signIn: 'google' },
  requiresSecret: true,
  facts: {
    maxInputImages: GOOGLE_MAX_REFERENCE_IMAGES,
    maxOutputCount: 1,
    imageSizes: ['512px', '1K', '2K', '4K', '8K'],
    controls: [
      'ratio',
      'model',
      'negative',
      'background',
      'size',
      'operation',
      'thinking',
      'outputFormat',
      'interaction',
    ],
    features: ['multi_reference', 'precise_edit', 'exact_layout', 'perception_maps'],
  },
  readiness: {
    activeDetail: 'Nano Banana is ready through the Gemini API.',
    subscriptionReadyDetail: 'Google OAuth is connected for direct Nano Banana requests.',
    plannedDetail: 'Google Nano Banana adapter is available.',
    missingDetail: 'Add a Gemini API key or connect Google Cloud OAuth in Studio Settings.',
  },
  order: 4,
  ui: {
    settings: { kind: 'google_image' },
    composer: 'google',
    controlRules: {
      size: { needsSizeChoice: true },
      background: { models: [GOOGLE_NANO_BANANA_3_MODEL], hiddenForOperations: ['upscale'] },
      operation: { models: [GOOGLE_NANO_BANANA_3_MODEL] },
      thinking: { models: [GOOGLE_NANO_BANANA_3_MODEL], hiddenForOperations: ['upscale'] },
      outputFormat: { models: [GOOGLE_NANO_BANANA_3_MODEL], hiddenForOperations: ['svg_layering'] },
      interaction: { models: [GOOGLE_NANO_BANANA_3_MODEL], hiddenForOperations: ['svg_layering'] },
    },
  },
});
