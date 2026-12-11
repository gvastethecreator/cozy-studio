import { describe, expect, it } from 'vitest';

import type { RecipeId, BuiltInRecipeId } from '../types';
import { getActiveRecipeIndicator } from './activeRecipeIndicator';

const REGISTERED_RECIPE_IDS: BuiltInRecipeId[] = [
  'animation-sequence',
  'styles',
  'remaster',
  'spritesheet',
  'sprite-atlas',
  'cinematic',
  'character-lab',
  'character',
  'camera',
  'timeline',
];

describe('activeRecipeIndicator', () => {
  it('covers every registered recipe with compact display copy', () => {
    for (const recipeId of REGISTERED_RECIPE_IDS) {
      const indicator = getActiveRecipeIndicator(recipeId);

      expect(indicator?.id).toBe(recipeId);
      expect(indicator?.title.trim()).not.toBe('');
      expect(indicator?.summary.trim()).not.toBe('');
      expect(indicator?.summary.length).toBeLessThanOrEqual(16);
    }
  });

  it('keeps each recipe visually distinct', () => {
    const indicators = REGISTERED_RECIPE_IDS.map((recipeId) => getActiveRecipeIndicator(recipeId)!);
    const toneClasses = new Set(indicators.map((indicator) => indicator.toneClassName));
    const dotClasses = new Set(indicators.map((indicator) => indicator.dotClassName));

    expect(indicators).toHaveLength(REGISTERED_RECIPE_IDS.length);
    expect(toneClasses.size).toBe(indicators.length);
    expect(dotClasses.size).toBe(indicators.length);
  });

  it('stays hidden without active recipe', () => {
    expect(getActiveRecipeIndicator(null)).toBeNull();
    expect(getActiveRecipeIndicator(undefined)).toBeNull();
  });
});
