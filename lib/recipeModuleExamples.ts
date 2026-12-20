import { DEFAULT_GENERATION_CONFIG } from '../constants';
import type { AspectRatio, ImageSize } from '../types';
import {
  validateGenerationTaskSpec,
  type GenerationProviderId,
  type GenerationTaskKind,
} from '../packages/shared/src/generationContracts';
import {
  buildGenerationTaskSpecFromRecipe,
  getRecipeModule,
  type RecipeParameterDescriptor,
} from './recipeModules';

export type RecipeModuleExampleId = 'styles-study-v1';

export interface RecipeModuleExample {
  id: RecipeModuleExampleId;
  moduleId: string;
  title: string;
  task: GenerationTaskKind;
  prompt: string;
  negativePrompt: string | null;
  supportedProviders: GenerationProviderId[];
  parameters: RecipeParameterDescriptor[];
  recipeParams: Record<string, unknown>;
  output: {
    count: number;
    aspectRatio: AspectRatio;
    imageSize: ImageSize;
  };
  activation: 'example_only';
  providerBoundary: 'provider_independent';
}

export interface RecipeModuleExampleValidation {
  valid: boolean;
  errors: string[];
}

const EXAMPLE_PROVIDERS: GenerationProviderId[] = ['codex', 'dry_run'];
// Styles is the only recipe available without installing an extension.
const styles = getRecipeModule('styles')!;

export const STYLES_EXAMPLE: RecipeModuleExample = {
  id: 'styles-study-v1',
  moduleId: styles.id,
  title: styles.title,
  task: styles.defaultTask,
  prompt: 'A square study of basalt floor tiles with fine grain and irregular edges.',
  negativePrompt: 'labels, watermark, text',
  supportedProviders: [...EXAMPLE_PROVIDERS],
  parameters: styles.parameters,
  recipeParams: {
    presetId: 'fixture-style',
    presetName: 'Ink study',
    mode: 'DIRECT_STYLE_SYNTHESIS',
    aesthetic: 'Dry brush and stippled ink on textured paper',
    colorTone: 'Charcoal and warm gray',
  },
  output: { count: 1, aspectRatio: '1:1', imageSize: '1K' },
  activation: 'example_only',
  providerBoundary: 'provider_independent',
};

export const RECIPE_MODULE_EXAMPLES = [STYLES_EXAMPLE];

export function buildRecipeModuleExampleSpec(example: RecipeModuleExample) {
  const spec = buildGenerationTaskSpecFromRecipe({
    id: example.id,
    task: example.task,
    config: {
      ...DEFAULT_GENERATION_CONFIG,
      prompt: example.prompt,
      negativePrompt: example.negativePrompt ?? '',
      recipeId: example.moduleId,
      recipeParams: example.recipeParams,
      batchCount: example.output.count,
      aspectRatio: example.output.aspectRatio,
      imageSize: example.output.imageSize,
    },
  });
  spec.metadata.recipeModuleExample = {
    id: example.id,
    title: example.title,
    activation: example.activation,
    providerBoundary: example.providerBoundary,
    supportedProviders: example.supportedProviders,
  };
  return spec;
}

export function validateRecipeModuleExamples(
  examples: RecipeModuleExample[] = RECIPE_MODULE_EXAMPLES,
): RecipeModuleExampleValidation {
  const errors: string[] = [];
  const seenIds = new Set<string>();
  if (!examples.length) errors.push('Missing Styles example.');
  const exampleProvidersSet = new Set(EXAMPLE_PROVIDERS);

  for (const example of examples) {
    if (seenIds.has(example.id)) errors.push(`Duplicate Recipe Module example id: ${example.id}`);
    seenIds.add(example.id);

    if (example.moduleId !== styles.id)
      errors.push(`Recipe Module example ${example.id} must use Styles.`);
    if (!example.prompt.trim()) errors.push(`Recipe Module example ${example.id} has no prompt.`);
    if (!styles.supportedTasks.includes(example.task))
      errors.push(`Recipe Module example ${example.id} has unsupported task: ${example.task}`);
    if (example.activation !== 'example_only') {
      errors.push(`Recipe Module example ${example.id} must stay example_only.`);
    }
    if (example.providerBoundary !== 'provider_independent') {
      errors.push(`Recipe Module example ${example.id} must stay provider_independent.`);
    }
    if (example.supportedProviders.length === 0) {
      errors.push(`Recipe Module example ${example.id} has no supported providers.`);
    }
    for (const providerId of example.supportedProviders) {
      if (!exampleProvidersSet.has(providerId)) {
        errors.push(
          `Recipe Module example ${example.id} uses non Codex-first provider: ${providerId}.`,
        );
      }
    }

    const parameterIds = new Set<string>();
    for (const parameter of example.parameters) {
      if (parameterIds.has(parameter.id)) {
        errors.push(`Recipe Module example ${example.id} has duplicate parameter: ${parameter.id}`);
      }
      parameterIds.add(parameter.id);
      if (parameter.kind === 'enum' && (!parameter.options || parameter.options.length === 0)) {
        errors.push(`Recipe Module example ${example.id} enum has no options: ${parameter.id}`);
      }
    }

    try {
      const spec = buildRecipeModuleExampleSpec(example);
      for (const issue of validateGenerationTaskSpec(spec)) {
        errors.push(`Recipe Module example ${example.id}: ${issue.message}`);
      }
    } catch (error) {
      errors.push(
        `Recipe Module example ${example.id} cannot build spec: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  return { valid: errors.length === 0, errors };
}
