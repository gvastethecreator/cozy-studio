import { defineProviderManifest } from './manifest';

export const chatgptProviderManifest = defineProviderManifest({
  id: 'chatgpt',
  label: 'ChatGPT',
  shortLabel: 'ChatGPT',
  runtimeKind: 'subscription_http',
  auth: { signIn: 'codex' },
  requiresSecret: true,
  facts: {
    supportsTransparentBackground: true,
    imageSizes: ['512px', '1K', '2K', '4K'],
    controls: ['ratio', 'count', 'model', 'background', 'negative'],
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
