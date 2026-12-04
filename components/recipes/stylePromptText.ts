import type { StyleRuntimePreset } from './styles/runtimeTypes';
import { createSelectedStyleLayer } from './styleLayerComposer';
import {
  buildLegacyStylePrompt,
  serializeLegacyStyleLayers,
} from '../../packages/shared/src/styles/legacyStylePrompt';

/** Copy/use-as-prompt follows the same metadata boundary as generation. */
export function buildStylePromptText(preset: StyleRuntimePreset): string {
  const layer = createSelectedStyleLayer({ preset, packId: '', packName: '', strength: 1 }, 0);
  return buildLegacyStylePrompt({ selectedStyles: [layer] });
}

export function serializeWorkflowStyle(preset: StyleRuntimePreset): string {
  const layer = createSelectedStyleLayer({ preset, packId: '', packName: '', strength: 1 }, 0);
  return serializeLegacyStyleLayers([layer], { preserveReference: true });
}

export function appendWorkflowStyleToPrompt(prompt: string, visualFields: string): string {
  if (!visualFields || prompt.includes(visualFields)) return prompt;
  const instruction =
    'Visual style for the current workflow. Preserve the requested subject, reference identity and workflow output requirements.';
  return [prompt.trimEnd(), `${instruction}\n${visualFields}`].filter(Boolean).join('\n\n');
}
