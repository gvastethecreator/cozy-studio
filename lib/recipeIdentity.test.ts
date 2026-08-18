import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vite-plus/test';
import type { ImageGenerationConfig } from '../types';
import {
  getRecipeNumberParam,
  hasRecipeIdentity,
  hasStylePresetIdentity,
  resolveRecipeIdentity,
} from './recipeIdentity';

const baseConfig: ImageGenerationConfig = {
  attachments: [],
  aspectRatio: '2:3',
  imageSize: '1K',
  model: 'codex-imagegen',
  executionModel: 'gpt-5.4-mini',
  executionReasoningEffort: 'low',
  executionSpeed: 'standard',
  batchCount: 1,
};

describe('recipeIdentity', () => {
  it('prefers structured recipe id and params over prompt text', () => {
    const config: ImageGenerationConfig = {
      ...baseConfig,
      recipeId: 'styles',
      recipeParams: { presetId: 'SPZB-001' },
      recipeContext: 'TARGET STYLE: SOMETHING ELSE',
    };

    expect(resolveRecipeIdentity(config)).toMatchObject({ recipeId: 'styles' });
    expect(hasStylePresetIdentity(config, 'SPZB-001')).toBe(true);
  });

  it('matches style identity from multi-style selected slots', () => {
    const config: ImageGenerationConfig = {
      ...baseConfig,
      recipeId: 'styles',
      recipeParams: {
        presetId: 'SPXA-001',
        selectedStyles: [
          { presetId: 'SPXA-001', presetName: 'Studio Headshot' },
          { presetId: 'SPXB-010', presetName: 'Film Noir' },
        ],
      },
    };

    expect(hasStylePresetIdentity(config, 'SPXA-001')).toBe(true);
    expect(hasStylePresetIdentity(config, 'SPXB-010')).toBe(true);
    expect(hasStylePresetIdentity(config, 'SPXC-001')).toBe(false);
  });

  it('can read the recipe id from the structured context envelope', () => {
    expect(
      hasRecipeIdentity(
        {
          ...baseConfig,
          recipeContext: ['--- CODEX RECIPE CONTEXT ---', 'recipe: timeline'].join('\n'),
        },
        'timeline',
      ),
    ).toBe(true);
  });

  it('does not classify recipes from legacy title substrings alone', () => {
    expect(
      hasRecipeIdentity(
        {
          ...baseConfig,
          recipeContext: 'CAMERA VIEW PROMPT without a recipe envelope',
        },
        'camera',
      ),
    ).toBe(false);
  });

  it('reads numeric params without parsing recipe prose', () => {
    expect(
      getRecipeNumberParam(
        {
          ...baseConfig,
          recipeId: 'timeline',
          recipeParams: { nextIndex: 3 },
        },
        'nextIndex',
        0,
      ),
    ).toBe(3);
  });

  it('does not import the Recipe Module catalog', () => {
    const source = readFileSync(new URL('./recipeIdentity.ts', import.meta.url), 'utf8');
    expect(source.includes("from './recipeModules'")).toBe(false);
    expect(source.includes('RECIPE_MODULES')).toBe(false);
  });
});
