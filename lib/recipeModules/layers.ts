import {
  buildLayerBackgroundPrompt,
  buildLayerElementPrompt,
} from '../../packages/shared/src/layers';
import { createModuleDirectives, directive, getBoolean, getString } from './directiveHelpers';
import { createRecipeModule } from './params';
import type { RecipeDefinition, RecipeParams } from './types';

const module = createRecipeModule({
  id: 'layers',
  title: 'Layers',
  description:
    'Split an image into whole layers the model redraws: a clean background and each element complete on transparency.',
  defaultTask: 'image_edit',
  variation: 'none',
  composer: { ownsGenerate: true },
  // Every run sends the source as its input image; without one a request is a generation.
  supportedTasks: ['image_edit', 'image_generate'],
  supportedProviders: ['google', 'chatgpt', 'dry_run'],
  parameters: [
    {
      id: 'role',
      label: 'Layer',
      kind: 'enum',
      control: 'select',
      defaultValue: 'element',
      options: ['element', 'background'],
    },
    {
      id: 'element',
      label: 'Element to redraw',
      kind: 'string',
      control: 'text',
      defaultValue: '',
    },
    {
      id: 'remove',
      label: 'Elements to remove (comma separated)',
      kind: 'string',
      control: 'text',
      defaultValue: '',
    },
    {
      id: 'inFront',
      label: 'Elements in front (comma separated)',
      kind: 'string',
      control: 'text',
      defaultValue: '',
    },
    {
      id: 'hint',
      label: 'Highlight image',
      kind: 'boolean',
      control: 'toggle',
      defaultValue: false,
    },
    { id: 'masked', label: 'Mask', kind: 'boolean', control: 'toggle', defaultValue: false },
  ],
});

function splitNames(params: RecipeParams, key: string) {
  return getString(params, key)
    .split(',')
    .map((name) => name.trim())
    .filter(Boolean);
}

function isBackground(params: RecipeParams) {
  return getString(params, 'role') === 'background';
}

function layerPrompt(params: RecipeParams) {
  return isBackground(params)
    ? buildLayerBackgroundPrompt({
        remove: splitNames(params, 'remove'),
        masked: getBoolean(params, 'masked'),
      })
    : buildLayerElementPrompt({
        element: getString(params, 'element'),
        inFront: splitNames(params, 'inFront'),
        hint: getBoolean(params, 'hint'),
      });
}

function buildDirectives(params: RecipeParams) {
  return createModuleDirectives(module, [
    {
      title: isBackground(params) ? 'Background Layer' : 'Element Layer',
      directives: [
        directive('Task', layerPrompt(params)),
        directive('Registration', 'Exact 1:1 alignment with the input image and the same canvas.'),
      ],
    },
  ]);
}

export const layersRecipe: RecipeDefinition = {
  module,
  maxReferences: 2,
  referencePromptFallback: buildLayerElementPrompt({ element: 'the main subject' }),
  attachmentRole: (_params, index) => (index === 0 ? 'input' : 'reference'),
  directives: (params) => buildDirectives(params),
  plan: ({ params }) => ({
    directives: buildDirectives(params),
    quality: {
      constraints: [
        'Output PNG aligned 1:1 with the input image.',
        isBackground(params)
          ? 'The removed elements leave no trace: no outline, shadow, reflection or blur.'
          : 'Only the named element on full transparency, complete where it was hidden.',
      ],
    },
  }),
  referenceInstruction: (params, _attachment, index) =>
    index === 0
      ? isBackground(params)
        ? 'The image to clean. Keep everything except the removed elements.'
        : 'The image the element comes from. Keep its position and scale.'
      : 'Highlight only: the bright area marks which element is meant. Take nothing else from it.',
};
