import {
  RELIGHT_INTENSITY,
  RELIGHT_PRESET_IDS,
  RELIGHT_RELIEF,
  RELIGHT_SOFTNESS,
  buildRelightPrompt,
  describeLightColor,
  describeLightDirection,
  normalizeRelightParams,
} from '../../packages/shared/src/relight';
import { createModuleDirectives, directive } from './directiveHelpers';
import { createRecipeModule } from './params';
import type { RecipeDefinition, RecipeParams } from './types';

const module = createRecipeModule({
  id: 'relight',
  title: 'Relight',
  description: 'Place one key light and relight an image without changing its subject or framing.',
  defaultTask: 'image_edit',
  variation: 'none',
  composer: { ownsGenerate: true, dock: true },
  // Every run sends the source as its input image; without one a request is a generation.
  supportedTasks: ['image_edit', 'image_generate'],
  requires: { features: ['precise_edit'] },
  parameters: [
    {
      id: 'preset',
      label: 'Light preset',
      kind: 'enum',
      control: 'select',
      defaultValue: 'golden-hour',
      options: [...RELIGHT_PRESET_IDS, 'custom'],
    },
    {
      id: 'lightX',
      label: 'Light left to right',
      kind: 'number',
      control: 'slider',
      min: -1,
      max: 1,
      step: 0.05,
      defaultValue: -0.8,
    },
    {
      id: 'lightY',
      label: 'Light below to above',
      kind: 'number',
      control: 'slider',
      min: -1,
      max: 1,
      step: 0.05,
      defaultValue: 0.15,
    },
    { id: 'behind', label: 'Backlight', kind: 'boolean', control: 'toggle', defaultValue: false },
    { id: 'color', label: 'Light color', kind: 'color', control: 'color', defaultValue: '#ffb15c' },
    {
      id: 'softness',
      label: 'Softness',
      kind: 'enum',
      control: 'select',
      defaultValue: 'soft',
      options: [...RELIGHT_SOFTNESS],
    },
    {
      id: 'intensity',
      label: 'Strength',
      kind: 'enum',
      control: 'select',
      defaultValue: 'medium',
      options: [...RELIGHT_INTENSITY],
    },
    { id: 'guide', label: 'Light guide', kind: 'boolean', control: 'toggle', defaultValue: false },
    // No default: a job without them has no mood of its own and automatic relief.
    {
      id: 'mood',
      label: 'Mood of a custom light',
      kind: 'enum',
      control: 'select',
      options: [...RELIGHT_PRESET_IDS],
    },
    {
      id: 'relief',
      label: 'Relief of the light guide',
      kind: 'number',
      control: 'slider',
      min: RELIGHT_RELIEF[0],
      max: RELIGHT_RELIEF[RELIGHT_RELIEF.length - 1],
      step: 1,
    },
  ],
});

function buildDirectives(params: RecipeParams) {
  const light = normalizeRelightParams(params);
  return createModuleDirectives(module, [
    {
      title: 'Relight Contract',
      directives: [
        directive('Task', buildRelightPrompt(light)),
        directive('Key light', describeLightDirection(light)),
        directive('Color', `${describeLightColor(light.color)} (${light.color})`),
        directive('Registration', 'Keep the canvas size, framing and every object in place.'),
      ],
    },
  ]);
}

export const relightRecipe: RecipeDefinition = {
  module,
  maxReferences: 2,
  referencePromptFallback: buildRelightPrompt({}),
  attachmentRole: (_params, index) => (index === 0 ? 'input' : 'reference'),
  directives: (params) => buildDirectives(params),
  plan: ({ params }) => ({
    directives: buildDirectives(params),
    quality: {
      constraints: [
        'Change only light, shadows, highlights and color cast; identity and composition stay identical.',
        'Shadows and highlights agree with one key light direction across the whole image.',
      ],
    },
  }),
  referenceInstruction: (_params, _attachment, index) =>
    index === 0
      ? 'The image to relight. Output this same picture with only the lighting changed.'
      : 'Light guide only: follow its light direction, falloff and color. Take nothing else from it.',
};
