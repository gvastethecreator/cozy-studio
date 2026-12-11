import type { PreferredWorkflow } from '../packages/shared/src/workflowCatalog';

export const WORKFLOW_CARD_DESCRIPTIONS: Record<PreferredWorkflow, string> = {
  default: 'Turn a prompt and references into an image.',
  remaster: 'Restore detail and refine an existing image.',
  relight: 'Place one key light and relight an image, with a live local preview.',
  layers: 'Split an image into a clean background and whole element layers.',
  'character-poses': 'Explore poses and expressions with the same identity.',
  'character-sprites': 'Build a sprite action with a chosen frame count.',
  'character-scenes': 'Place your character in a new environment.',
  'character-variants': 'Try new outfits, equipment and character variants.',
  'character-transforms': 'Change framing, lighting and the canvas.',
  character: 'Create a consistent character reference sheet.',
  camera: 'Reframe a scene with camera and perspective controls.',
  cinematic: 'Compose a story as a series of cinematic shots.',
  timeline: 'Arrange shots and shape their timing on a timeline.',
  spritesheet: 'Create a clean grid of consistent sprite frames.',
};

export function workflowCardDescription(id: PreferredWorkflow): string {
  return WORKFLOW_CARD_DESCRIPTIONS[id];
}
