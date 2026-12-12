import type { PreferredWorkflow } from '../packages/shared/src/workflowCatalog';
import { t, type TranslationKey } from './i18n';
import { getRecipeShellTitle } from './recipeShellMetadata';
import {
  isExtensionDiscoveryEntry,
  type WorkflowDiscoveryEntry,
} from './recipeDiscoveryProjection';

const descriptions: Record<PreferredWorkflow, TranslationKey> = {
  default: 'create.workflow.desc.default',
  remaster: 'onboarding.workflows.desc.remaster',
  'visual-perception': 'create.workflow.desc.visual-perception',
  parallax: 'onboarding.workflows.desc.parallax',
  relight: 'create.workflow.desc.relight',
  layers: 'create.workflow.desc.layers',
  'new-view': 'create.workflow.desc.new-view',
  'character-poses': 'create.workflow.desc.character-poses',
  'character-sprites': 'create.workflow.desc.character-sprites',
  'character-scenes': 'create.workflow.desc.character-scenes',
  'character-variants': 'create.workflow.desc.character-variants',
  'character-transforms': 'create.workflow.desc.character-transforms',
  character: 'onboarding.workflows.desc.character-sheet',
  'character-lab': 'create.workflow.desc.character-lab',
  camera: 'onboarding.workflows.desc.camera',
  cinematic: 'onboarding.workflows.desc.cinematic',
  timeline: 'create.workflow.desc.timeline',
  'animation-sequence': 'onboarding.workflows.desc.animation-sequence',
  spritesheet: 'onboarding.workflows.desc.spritesheet',
  'sprite-atlas': 'onboarding.workflows.desc.sprite-atlas',
};
export function workflowCardDescription(id: PreferredWorkflow): string {
  return t(descriptions[id]);
}

export function workflowCardTitle(entry: WorkflowDiscoveryEntry) {
  return isExtensionDiscoveryEntry(entry)
    ? entry.title
    : getRecipeShellTitle(entry.targetRecipeId, entry.routeAliasId);
}
