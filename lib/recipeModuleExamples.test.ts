import { describe, expect, it } from 'vitest';

import {
  RECIPE_MODULE_EXAMPLES,
  buildRecipeModuleExampleSpec,
  validateRecipeModuleExamples,
} from './recipeModuleExamples';

describe('recipeModuleExamples', () => {
  it('checks a Styles example without an installed extension or provider', () => {
    expect(validateRecipeModuleExamples().errors).toEqual([]);
    expect(RECIPE_MODULE_EXAMPLES).toMatchObject([
      { moduleId: 'styles', task: 'image_generate', activation: 'example_only' },
    ]);
    expect(
      RECIPE_MODULE_EXAMPLES.flatMap((example) => example.supportedProviders).every((providerId) =>
        ['codex', 'dry_run'].includes(providerId),
      ),
    ).toBe(true);
  });

  it('builds provider-independent Generation Task Specs from examples', () => {
    const spec = buildRecipeModuleExampleSpec(RECIPE_MODULE_EXAMPLES[0]);
    expect(spec).toMatchObject({
      id: 'styles-study-v1',
      task: 'image_generate',
      providerId: null,
      recipeId: 'styles',
      stylePresetId: 'fixture-style',
      output: {
        aspectRatio: '1:1',
        imageSize: '1024x1024',
        requiresCatalogEntry: true,
      },
      metadata: {
        recipeProviderDirectives: { recipeId: 'styles' },
        recipeModuleExample: {
          activation: 'example_only',
          providerBoundary: 'provider_independent',
          supportedProviders: ['codex', 'dry_run'],
        },
      },
    });
  });

  it('rejects non Codex-first provider examples', () => {
    const invalid = {
      ...RECIPE_MODULE_EXAMPLES[0],
      supportedProviders: ['fal' as const],
    };

    expect(validateRecipeModuleExamples([invalid]).errors).toContain(
      'Recipe Module example styles-study-v1 uses non Codex-first provider: fal.',
    );
  });
});
