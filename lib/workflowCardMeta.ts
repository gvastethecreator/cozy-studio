import type { PreferredWorkflow } from '../packages/shared/src/workflowCatalog';

export const WORKFLOW_CARD_DESCRIPTIONS: Record<PreferredWorkflow, string> = {
  default: 'Turn a prompt and references into an image.',
  remaster: 'Restore detail and refine an existing image.',
  'visual-perception': 'Extract pixel-aligned 3D normals, metric depth, masks, and G-buffer maps.',
  parallax: 'Split an image into depth layers and preview the 2.5D motion.',
  relight: 'Place one key light and relight an image, with a live local preview.',
  layers: 'Split an image into a clean background and whole element layers.',
  'new-view': 'See the same image from another camera angle, with a live local preview.',
  'character-poses': 'Explore poses and expressions with the same identity.',
  'character-sprites': 'Build a sprite action with a chosen frame count.',
  'character-scenes': 'Place your character in a new environment.',
  'character-variants': 'Try new outfits, equipment and character variants.',
  'character-transforms': 'Change framing, lighting and the canvas.',
  character: 'Create a consistent character reference sheet.',
  'character-lab': 'All character tools in one creative workspace.',
  camera: 'Reframe a scene with camera and perspective controls.',
  cinematic: 'Compose a story as a series of cinematic shots.',
  timeline: 'Arrange shots and shape their timing on a timeline.',
  'animation-sequence': 'Generate connected frames and preview the motion.',
  spritesheet: 'Create a clean grid of consistent sprite frames.',
  'sprite-atlas': 'Organize sprite actions into a structured atlas.',
};

export function workflowCardDescription(id: PreferredWorkflow): string {
  return WORKFLOW_CARD_DESCRIPTIONS[id];
}
