import { stylesPolicy } from './styles';
import type { RecipePolicy } from './types';

export type { RecipePolicy, RecipePolicyParams } from './types';

export const RECIPE_POLICIES = { styles: stylesPolicy };
const NO_POLICY: RecipePolicy = {};

export function getRecipePolicy(recipeId: string | null | undefined): RecipePolicy {
  return recipeId === 'styles' ? RECIPE_POLICIES.styles : NO_POLICY;
}
