import {
  VISUAL_PERCEPTION_DEFAULTS,
  VISUAL_PERCEPTION_DEPTH_RANGES,
  VISUAL_PERCEPTION_DEPICTED_RULES,
  VISUAL_PERCEPTION_MEDIUM_RULES,
  VISUAL_PERCEPTION_MIRROR_RULES,
  VISUAL_PERCEPTION_MODES,
  VISUAL_PERCEPTION_OCCLUSION_RULES,
  VISUAL_PERCEPTION_SEGMENTATION_VARIANTS,
  VISUAL_PERCEPTION_SHADER_PRESETS,
  VISUAL_PERCEPTION_TRANSPARENT_RULES,
  buildVisualPerceptionPrompt,
  normalizeVisualPerceptionParams,
  serializeGeometricAnnotationsJson,
} from '../../packages/shared/src/visualPerceptionContract';
import { createModuleDirectives, directive } from './directiveHelpers';
import { createRecipeModule, options, VISUAL_PERCEPTION_PROVIDERS } from './params';
import type { RecipeDefinition, RecipeParams } from './types';

const module = createRecipeModule({
  id: 'visual-perception',
  title: 'Visual Perception',
  description:
    'Promptable 2D segmentation, monocular metric depth, camera-space 3D surface normals, and G-buffer shader sheets.',
  defaultTask: 'image_edit',
  variation: 'none',
  outputFidelity: 'registered',
  supportedTasks: ['image_edit', 'image_generate'],
  supportedProviders: VISUAL_PERCEPTION_PROVIDERS,
  parameters: [
    {
      id: 'mode',
      label: 'Perception Mode',
      kind: 'enum',
      control: 'select',
      group: 'perception',
      defaultValue: VISUAL_PERCEPTION_DEFAULTS.mode,
      options: options(VISUAL_PERCEPTION_MODES),
    },
    {
      id: 'segmentationVariant',
      label: 'Segmentation Variant',
      kind: 'enum',
      control: 'select',
      group: 'segmentation',
      defaultValue: VISUAL_PERCEPTION_DEFAULTS.segmentationVariant,
      options: options(VISUAL_PERCEPTION_SEGMENTATION_VARIANTS),
    },
    {
      id: 'depthRange',
      label: 'Metric Depth Scale',
      kind: 'enum',
      control: 'select',
      group: 'depth',
      defaultValue: VISUAL_PERCEPTION_DEFAULTS.depthRange,
      options: options(VISUAL_PERCEPTION_DEPTH_RANGES),
    },
    {
      id: 'transparentRule',
      label: 'Transparent Surfaces',
      kind: 'enum',
      control: 'select',
      group: 'depth',
      defaultValue: VISUAL_PERCEPTION_DEFAULTS.transparentRule,
      options: options(VISUAL_PERCEPTION_TRANSPARENT_RULES),
    },
    {
      id: 'depictedRule',
      label: 'Depicted Artwork Depth',
      kind: 'enum',
      control: 'select',
      group: 'depth',
      defaultValue: VISUAL_PERCEPTION_DEFAULTS.depictedRule,
      options: options(VISUAL_PERCEPTION_DEPICTED_RULES),
    },
    {
      id: 'occlusionRule',
      label: 'Occlusion Handling',
      kind: 'enum',
      control: 'select',
      group: 'normals',
      defaultValue: VISUAL_PERCEPTION_DEFAULTS.occlusionRule,
      options: options(VISUAL_PERCEPTION_OCCLUSION_RULES),
    },
    {
      id: 'mirrorRule',
      label: 'Mirror / Reflection Rule',
      kind: 'enum',
      control: 'select',
      group: 'normals',
      defaultValue: VISUAL_PERCEPTION_DEFAULTS.mirrorRule,
      options: options(VISUAL_PERCEPTION_MIRROR_RULES),
    },
    {
      id: 'mediumRule',
      label: 'Depicted Scene vs Medium',
      kind: 'enum',
      control: 'select',
      group: 'normals',
      defaultValue: VISUAL_PERCEPTION_DEFAULTS.mediumRule,
      options: options(VISUAL_PERCEPTION_MEDIUM_RULES),
    },
    {
      id: 'shaderPreset',
      label: 'Shader / Asset Sheet',
      kind: 'enum',
      control: 'select',
      group: 'shader_sheet',
      defaultValue: VISUAL_PERCEPTION_DEFAULTS.shaderPreset,
      options: options(VISUAL_PERCEPTION_SHADER_PRESETS),
    },
    {
      id: 'targetFocus',
      label: 'Target Focus',
      kind: 'string',
      control: 'text',
      group: 'perception',
      defaultValue: '',
    },
    {
      id: 'annotationsJson',
      label: 'Geometric Annotations [0-1000]',
      kind: 'string',
      control: 'text',
      group: 'segmentation',
      defaultValue: '',
    },
  ],
});

function resolvePerceptionParams(params: RecipeParams) {
  const annotationsSource =
    params.annotations !== undefined ? params.annotations : params.annotationsJson;
  return normalizeVisualPerceptionParams({
    ...params,
    annotations: annotationsSource,
  });
}

function buildVisualPerceptionDirectives(params: RecipeParams) {
  const normalized = resolvePerceptionParams(params);
  const contractText = buildVisualPerceptionPrompt(normalized);
  const annotations = normalized.annotations ?? [];

  return createModuleDirectives(module, [
    {
      title: 'Visual Perception RGB Contract',
      directives: [
        directive('Mode', normalized.mode),
        directive('Specification', contractText),
        ...(annotations.length > 0
          ? [
              directive(
                'Geometric Prompts [0, 1000]',
                serializeGeometricAnnotationsJson(annotations),
              ),
            ]
          : []),
      ],
    },
    {
      title: 'Lossless Pixel Registration',
      directives: [
        directive(
          'Format',
          'Output lossless PNG with exact 1:1 pixel alignment to the primary source image.',
        ),
        directive(
          'Fidelity',
          'Do not crop, zoom, pan, reframe, add borders, watermarks, legends, or stylistic texture.',
        ),
      ],
    },
  ]);
}

export const visualPerceptionRecipe: RecipeDefinition = {
  module,
  maxReferences: 4,
  referencePromptFallback:
    'Generate the pixel-aligned visual perception map following the RGB encoding contract.',
  attachmentRole: (_params, index) => (index === 0 ? 'input' : 'reference'),
  resolveTask: (_defaultTask, referenceCount) =>
    referenceCount > 0 ? 'image_edit' : 'image_generate',
  directives: (params) => buildVisualPerceptionDirectives(params),
  plan: ({ params }) => {
    const normalized = resolvePerceptionParams(params);
    return {
      directives: buildVisualPerceptionDirectives(params),
      quality: {
        constraints: [
          'Output strictly in lossless PNG format (image/png) with exact 1:1 pixel alignment to the input image.',
          normalized.mode === 'segmentation' ||
          (normalized.mode === 'shader_sheet' && normalized.shaderPreset === 'character_parts')
            ? 'Use flat solid unshaded RGB colors on pure #000000 black background with crisp boundaries and zero gradients.'
            : 'Encode pure geometric/metric perception RGB values without scene albedo, shadows, or artistic stylization.',
        ],
      },
    };
  },
  referenceInstruction: (_params, _attachment, index) =>
    index === 0
      ? 'Primary source image to analyze with exact 1:1 pixel-aligned RGB visual perception output.'
      : 'Additional multi-view reference image for cross-view consistent part IDs or geometry.',
};
