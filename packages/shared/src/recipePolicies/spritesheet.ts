import { hasRecipeSource, type RecipePolicy } from './types';

export const spritesheetPolicy: RecipePolicy = {
  requirement(input) {
    const params = input.recipeParams ?? {};
    if (
      !hasRecipeSource(input) &&
      ((params.view ?? 'Match Source') === 'Match Source' ||
        (params.style ?? 'Preserve Style') === 'Preserve Style')
    ) {
      return { field: 'source', message: 'Add a source image, or choose a view and a style.' };
    }
    return null;
  },
  outputKind: 'sheets',
};
