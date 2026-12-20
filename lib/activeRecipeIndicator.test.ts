import { describe, expect, it } from 'vitest';

import type { CodeExtensionListWorkflow } from '../packages/shared/src/extensionApi/api';
import fixture from '../apps/local-server/test-fixtures/extensions/example.fixture-workflow/extension.json';
import { REGISTERED_RECIPE_IDS, setExtensionRecipes } from './recipeIds';
import { getActiveRecipeIndicator } from './activeRecipeIndicator';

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

  it('keeps the extension indicator visually distinct from Styles', ({ onTestFinished }) => {
    const poster = {
      ...fixture.code.contributes.workflows[0],
      schema: null,
    } as CodeExtensionListWorkflow;
    setExtensionRecipes([{ state: 'enabled', workflows: [poster] }]);
    onTestFinished(() => setExtensionRecipes([]));
    const indicators = [...REGISTERED_RECIPE_IDS, poster.recipeId].map((id) =>
      getActiveRecipeIndicator(id)!,
    );
    expect(indicators).toHaveLength(2);
    expect(new Set(indicators.map((item) => item.toneClassName)).size).toBe(indicators.length);
    expect(new Set(indicators.map((item) => item.dotClassName)).size).toBe(indicators.length);
  });

  it('stays hidden without active recipe', () => {
    expect(getActiveRecipeIndicator('example.fixture-workflow/sketch')).toBeNull();
    expect(getActiveRecipeIndicator(null)).toBeNull();
    expect(getActiveRecipeIndicator(undefined)).toBeNull();
  });
});
