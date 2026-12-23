import { GENERIC_DEFAULTS_FIELDS, defineProviderManifest } from './manifest';

export const comfyProviderManifest = defineProviderManifest({
  id: 'comfy',
  label: 'ComfyUI local',
  shortLabel: 'ComfyUI',
  runtimeKind: 'local_workflow',
  requiresLocalRuntime: true,
  facts: {
    maxInputImages: 0,
    controls: ['count', 'negative'],
  },
  readiness: {
    activeDetail: 'ComfyUI adapter is available.',
    plannedDetail:
      'Local runtime endpoint detected. Configure the workflow template before enabling this adapter.',
    missingDetail:
      'Configure a backend ComfyUI endpoint and workflow template before enabling this adapter.',
  },
  tested: false,
  order: 8,
  // A ComfyUI workflow has no reasoning or service tier.
  ui: {
    settings: {
      kind: 'fields',
      fields: { ...GENERIC_DEFAULTS_FIELDS, reasoning: false, serviceTier: null },
    },
    composer: 'other',
  },
});
