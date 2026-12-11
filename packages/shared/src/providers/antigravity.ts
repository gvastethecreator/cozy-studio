import { ANTIGRAVITY_REASONING_EFFORTS } from '../antigravityUsage';
import { defineProviderManifest } from './manifest';

export const antigravityProviderManifest = defineProviderManifest({
  id: 'antigravity',
  label: 'Antigravity',
  shortLabel: 'Antigravity',
  runtimeKind: 'agent_cli',
  auth: { cliLogin: true },
  requiresLocalRuntime: true,
  facts: {
    maxOutputCount: 1,
    controls: ['ratio', 'model', 'negative', 'reasoning'],
    features: ['multi_reference', 'perception_maps'],
  },
  readiness: {
    activeDetail: 'Antigravity image generation is ready through the authenticated local CLI.',
    plannedDetail: 'Antigravity adapter is available.',
    missingDetail: 'Install Antigravity CLI and complete its local login.',
  },
  order: 3,
  reportsUsage: true,
  ui: {
    settings: {
      kind: 'fields',
      fields: {
        model: { source: 'runtime', defaultFrom: 'cli', titleCaseIds: true },
        reasoning: ANTIGRAVITY_REASONING_EFFORTS.map((effort) => ({
          value: effort,
          label: effort === 'xhigh' ? 'XHigh' : effort.charAt(0).toUpperCase() + effort.slice(1),
        })),
        serviceTier: null,
      },
    },
    composer: 'antigravity',
  },
});
