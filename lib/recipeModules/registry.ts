import type { RegisteredRecipeId } from '../recipeIds';
import { stylesRecipe } from './styles';
import type { RecipeDefinition, RecipeModule } from './types';

const RECIPE_DEFINITIONS: Record<RegisteredRecipeId, RecipeDefinition> = {
  styles: stylesRecipe,
};


export const RECIPE_MODULES = Object.fromEntries(
  Object.entries(RECIPE_DEFINITIONS).map(([recipeId, definition]) => [recipeId, definition.module]),
) as Record<RegisteredRecipeId, RecipeModule>;

export function getRecipeBehavior(recipeId: string | null | undefined): RecipeDefinition | null {
  return recipeId && Object.hasOwn(RECIPE_DEFINITIONS, recipeId)
    ? RECIPE_DEFINITIONS[recipeId as RegisteredRecipeId]
    : null;
}

export function getRecipeModule(recipeId: RegisteredRecipeId | null | undefined) {
  return recipeId ? RECIPE_MODULES[recipeId] : null;
}

export function listRecipeModules() {
  return RECIPE_LIST_ORDER.map((recipeId) => RECIPE_MODULES[recipeId]);
}
