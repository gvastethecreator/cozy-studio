import {
  NEW_VIEW_AZIMUTH_RANGE,
  NEW_VIEW_ELEVATION_RANGE,
  NEW_VIEW_FRAMING,
  NEW_VIEW_PRESET_IDS,
  buildNewViewPrompt,
  describeCameraMove,
  normalizeNewViewParams,
} from '../../packages/shared/src/newView';
import { createModuleDirectives, directive } from './directiveHelpers';
import { createRecipeModule } from './params';
import type { RecipeDefinition, RecipeParams } from './types';

const module = createRecipeModule({
  id: 'new-view',
  title: 'New view',
  description: 'See the same image from another camera angle: orbit, tilt and framing.',
  defaultTask: 'image_edit',
  variation: 'none',
  composer: { ownsGenerate: true },
  // Every run sends the source as its input image; without one a request is a generation.
  supportedTasks: ['image_edit', 'image_generate'],
  supportedProviders: ['google', 'chatgpt', 'dry_run'],
  parameters: [
    {
      id: 'preset',
      label: 'Camera preset',
      kind: 'enum',
      control: 'select',
      defaultValue: 'right',
      options: [...NEW_VIEW_PRESET_IDS, 'custom'],
    },
    {
      id: 'azimuth',
      label: 'Orbit (degrees, + to the right)',
      kind: 'number',
      control: 'slider',
      min: -NEW_VIEW_AZIMUTH_RANGE,
      max: NEW_VIEW_AZIMUTH_RANGE,
      step: 1,
      defaultValue: 40,
    },
    {
      id: 'elevation',
      label: 'Tilt (degrees, + looks down)',
      kind: 'number',
      control: 'slider',
      min: -NEW_VIEW_ELEVATION_RANGE,
      max: NEW_VIEW_ELEVATION_RANGE,
      step: 1,
      defaultValue: 0,
    },
    {
      id: 'framing',
      label: 'Framing',
      kind: 'enum',
      control: 'select',
      defaultValue: 'same',
      options: [...NEW_VIEW_FRAMING],
    },
    { id: 'guide', label: 'Camera guide', kind: 'boolean', control: 'toggle', defaultValue: false },
  ],
});

function buildDirectives(params: RecipeParams) {
  const view = normalizeNewViewParams(params);
  return createModuleDirectives(module, [
    {
      title: 'New View Contract',
      directives: [
        directive('Task', buildNewViewPrompt(view)),
        directive('Camera move', describeCameraMove(view)),
        directive('Continuity', 'Same scene, subject, lighting and style; only the camera moves.'),
      ],
    },
  ]);
}

export const newViewRecipe: RecipeDefinition = {
  module,
  maxReferences: 2,
  referencePromptFallback: buildNewViewPrompt({}),
  attachmentRole: (_params, index) => (index === 0 ? 'input' : 'reference'),
  directives: (params) => buildDirectives(params),
  plan: ({ params }) => ({
    directives: buildDirectives(params),
    quality: {
      constraints: [
        'Only the viewpoint changes; identity, materials, lighting and every object stay the same.',
        'Perspective, horizon and shadows agree with one new camera.',
      ],
    },
  }),
  referenceInstruction: (_params, _attachment, index) =>
    index === 0
      ? 'The scene to show from the new camera. Keep everything in it; move only the camera.'
      : 'Camera guide only: follow its angle, perspective and framing. Take nothing else from it.',
};
