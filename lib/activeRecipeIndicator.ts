import type { RecipeId } from '../types';

type RegisteredRecipeId = Exclude<RecipeId, null>;

export interface ActiveRecipeIndicator {
  id: RegisteredRecipeId;
  title: string;
  summary: string;
  toneClassName: string;
  dotClassName: string;
}

const ACTIVE_RECIPE_INDICATORS: Record<RegisteredRecipeId, ActiveRecipeIndicator> = {
  styles: {
    id: 'styles',
    title: 'Styles',
    summary: 'Style locked',
    toneClassName: 'border-fuchsia-400/25 bg-fuchsia-500/10 text-fuchsia-100',
    dotClassName: 'bg-fuchsia-300',
  },
    title: 'Sprite Sheet',
    summary: 'Sprite grid',
    toneClassName: 'border-emerald-400/25 bg-emerald-500/10 text-emerald-100',
    dotClassName: 'bg-emerald-300',
    summary: 'Sheet spec',
    toneClassName: 'border-violet-400/25 bg-violet-500/10 text-violet-100',
    dotClassName: 'bg-violet-300',
  },
  camera: {
    id: 'camera',
    title: 'Camera',
    summary: 'View orbit',
    toneClassName: 'border-sky-400/25 bg-sky-500/10 text-sky-100',
    dotClassName: 'bg-sky-300',
  },
};

export function getActiveRecipeIndicator(
  recipeId: RecipeId | null | undefined,
): ActiveRecipeIndicator | null {
  if (!recipeId) return null;
  return ACTIVE_RECIPE_INDICATORS[recipeId] ?? null;
}

export function listActiveRecipeIndicators() {
  return Object.values(ACTIVE_RECIPE_INDICATORS);
}
