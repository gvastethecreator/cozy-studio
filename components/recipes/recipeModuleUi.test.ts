import { describe, expect, it } from 'vitest';

import {
  createRecipeDefaultParams,
  getRecipeParameterOptions,
  type RecipeModule,
} from '../../lib/recipeModules';
import {
  getRecipeModuleUiModel,
  getRecipeNumberDefault,
  getRecipeNumberOptions,
  getRecipeRange,
  getRecipeStringDefault,
} from './recipeModuleUi';

describe('recipeModuleUi', () => {
  it('projects defaults, options and ranges from module parameters', () => {
    const styles = getRecipeModuleUiModel('styles');
    expect(getRecipeParameterOptions(styles.module, 'mode')).toContain('PRESERVE_REFERENCE');
    const module: RecipeModule = {
      ...styles.module,
      parameters: [
        { id: 'count', label: 'Count', kind: 'number', defaultValue: 3, options: ['1', '2', '3'] },
        { id: 'tone', label: 'Tone', kind: 'string', defaultValue: 'Neutral' },
        { id: 'amount', label: 'Amount', kind: 'number', min: 0, max: 100, step: 5 },
      ],
    };
    const defaults = createRecipeDefaultParams(module);
    expect(getRecipeNumberDefault(defaults, 'count', 1)).toBe(3);
    expect(getRecipeStringDefault(defaults, 'tone', '')).toBe('Neutral');
    expect(getRecipeNumberOptions(module, 'count')).toEqual([1, 2, 3]);
    expect(getRecipeRange(module, 'amount', { min: 0, max: 0 })).toEqual({
      min: 0,
      max: 100,
      step: 5,
    });
  });
});
