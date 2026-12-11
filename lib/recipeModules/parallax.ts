import {
  PARALLAX_MAX_LAYERS,
  PARALLAX_MIN_LAYERS,
  buildParallaxDepthPrompt,
  buildParallaxFillPrompt,
} from '../../packages/shared/src/parallax';
import { createModuleDirectives, directive, getNumber, getString } from './directiveHelpers';
import { createRecipeModule } from './params';
import type { RecipeDefinition, RecipeParams } from './types';

const module = createRecipeModule({
  id: 'parallax',
  title: 'Parallax 2.5D',
  description:
    'Depth layers cut from the source pixels. The image model only fills the background each layer hides.',
  defaultTask: 'image_edit',
  variation: 'none',
  composer: { ownsGenerate: true },
  // Its runs coordinate many frames or local layers in the Studio UI.
  mcp: 'ui-only',
  // Every run sends the source as its input image; without one a request is a generation.
  supportedTasks: ['image_edit', 'image_generate'],
  supportedProviders: ['google', 'chatgpt', 'dry_run'],
  parameters: [
    {
      id: 'step',
      label: 'Step',
      kind: 'enum',
      control: 'select',
      defaultValue: 'fill',
      options: ['fill', 'depth'],
    },
    {
      id: 'plate',
      label: 'Background plate',
      kind: 'number',
      min: 1,
      max: PARALLAX_MAX_LAYERS - 1,
      step: 1,
      defaultValue: 1,
    },
    {
      id: 'plates',
      label: 'Background plates',
      kind: 'number',
      min: PARALLAX_MIN_LAYERS - 1,
      max: PARALLAX_MAX_LAYERS - 1,
      step: 1,
      defaultValue: 1,
    },
  ],
});

function isDepthStep(params: RecipeParams) {
  return getString(params, 'step') === 'depth';
}

function buildDirectives(params: RecipeParams) {
  if (isDepthStep(params)) {
    return createModuleDirectives(module, [
      {
        title: 'Depth Map Contract',
        directives: [
          directive('Output', buildParallaxDepthPrompt()),
          directive('Registration', 'Exact 1:1 pixel alignment with the input image.'),
        ],
      },
    ]);
  }
  const plate = Math.max(1, Math.round(getNumber(params, 'plate', 1)));
  const plates = Math.max(plate, Math.round(getNumber(params, 'plates', plate)));
  return createModuleDirectives(module, [
    {
      title: 'Hidden Background Fill',
      directives: [
        directive('Plate', `${plate} of ${plates}`),
        directive('Task', buildParallaxFillPrompt()),
        directive('Registration', 'Keep the canvas size, framing and every unmasked pixel.'),
      ],
    },
  ]);
}

export const parallaxRecipe: RecipeDefinition = {
  module,
  maxReferences: 1,
  referencePromptFallback: buildParallaxFillPrompt(),
  attachmentRole: () => 'input',
  directives: (params) => buildDirectives(params),
  plan: ({ params }) => ({
    directives: buildDirectives(params),
    quality: {
      constraints: [
        'Output lossless PNG with exact 1:1 pixel alignment to the input image.',
        isDepthStep(params)
          ? 'Encode depth only: no albedo, texture, shadows or labels.'
          : 'Match the surrounding grain, light and perspective so the filled area is seamless.',
      ],
    },
  }),
  referenceInstruction: () =>
    'Source image. Keep every pixel outside the mask; change only the masked area.',
};
