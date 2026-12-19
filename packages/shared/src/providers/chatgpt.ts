import { defineProviderManifest } from './manifest';

export const chatgptProviderManifest = defineProviderManifest({
  id: 'chatgpt',
  label: 'ChatGPT',
  shortLabel: 'ChatGPT',
  runtimeKind: 'subscription_http',
  auth: { signIn: 'codex' },
  requiresSecret: true,
  facts: {
    maxInputImages: 16,
    supportsTransparentBackground: true,
    imageSizes: ['512px', '1K', '2K', '4K'],
    controls: ['ratio', 'count', 'model', 'background', 'negative'],
    features: ['multi_reference', 'precise_edit', 'exact_layout'],
  },
  readiness: {
    activeDetail: 'ChatGPT session connected. Availability is checked when generating.',
    plannedDetail: 'ChatGPT direct HTTP adapter is available.',
    missingDetail: 'Sign in with ChatGPT in Studio Settings.',
  },
  order: 0,
  reportsUsage: true,
  ui: { settings: { kind: 'chatgpt_http' }, composer: 'chatgpt' },
});
