import { MAX_GROK_IMAGINE_SOURCE_IMAGES } from '../grokImagineContract';
import { defineProviderManifest } from './manifest';

export const grokProviderManifest = defineProviderManifest({
  id: 'grok',
  label: 'Grok Imagine',
  shortLabel: 'Grok',
  runtimeKind: 'agent_cli',
  auth: { signIn: 'xai', apiKey: true, cliLogin: true },
  requiresLocalRuntime: true,
  facts: {
    maxInputImages: MAX_GROK_IMAGINE_SOURCE_IMAGES,
    maxOutputCount: 1,
    controls: ['ratio'],
  },
  readiness: {
    activeDetail: 'Grok Imagine is available through the authenticated local Grok Build CLI.',
    subscriptionReadyDetail: 'xAI HTTP credentials are ready. Grok Build CLI stays as fallback.',
    plannedDetail: 'Grok Imagine adapter is available.',
    missingDetail: 'Sign in with xAI in Studio Settings, set XAI_API_KEY, or install Grok Build.',
  },
  order: 2,
  ui: {
    settings: {
      kind: 'fields',
      fields: {
        model: { source: 'runtime', defaultFrom: 'cli' },
        reasoning: [
          { value: 'low', label: 'Low' },
          { value: 'medium', label: 'Medium' },
          { value: 'high', label: 'High' },
        ],
        serviceTier: null,
      },
    },
    composer: 'grok',
  },
});
