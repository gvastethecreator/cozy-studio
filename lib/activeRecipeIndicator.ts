import type { RecipeId, BuiltInRecipeId } from '../types';
import { t, type TranslationKey } from './i18n';

type RegisteredRecipeId = BuiltInRecipeId;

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
  if (!Object.hasOwn(ACTIVE_RECIPE_INDICATORS, recipeId ?? '')) return null;
  const indicator = ACTIVE_RECIPE_INDICATORS[recipeId as RegisteredRecipeId];
  return { ...indicator, title: t(indicator.title), summary: t(indicator.summary) };
}
