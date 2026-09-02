import type { RecipeId } from '../types';

type RegisteredRecipeId = Exclude<RecipeId, null>;

export interface ActiveRecipeIndicator {
  id: RegisteredRecipeId;
  title: string;
  summary: string;
  toneClassName: string;
  dotClassName: string;
}

export function getActiveRecipeIndicator(
  recipeId: RecipeId | null | undefined,
): ActiveRecipeIndicator | null {
  if (!recipeId) return null;
  return ACTIVE_RECIPE_INDICATORS[recipeId] ?? null;
}

export function listActiveRecipeIndicators() {
  return Object.values(ACTIVE_RECIPE_INDICATORS);
}
