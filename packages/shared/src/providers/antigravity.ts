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
  },
  readiness: {
    activeDetail: 'Antigravity image generation is ready through the authenticated local CLI.',
    plannedDetail: 'Antigravity adapter is available.',
    missingDetail: 'Install Antigravity CLI and complete its local login.',
  },
  order: 3,
  reportsUsage: true,
});
