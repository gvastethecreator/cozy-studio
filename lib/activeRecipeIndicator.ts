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
    summary: 'Style blend',
    toneClassName: 'border-fuchsia-400/2 bg-fuchsia-500/10 text-fuchsia-100',
    dotClassName: 'bg-fuchsia-300',
  },
    summary: 'Key light',
    toneClassName: 'border-amber-400/2 bg-amber-500/10 text-amber-100',
    dotClassName: 'bg-amber-300',
  },
    summary: 'Sheet spec',
    toneClassName: 'border-violet-400/2 bg-violet-500/10 text-violet-100',
    dotClassName: 'bg-violet-300',
  },
  camera: {
    id: 'camera',
    title: 'Camera',
    summary: 'View orbit',
    toneClassName: 'border-sky-400/2 bg-sky-500/10 text-sky-100',
    dotClassName: 'bg-sky-300',
  },
};

export function getActiveRecipeIndicator(
  recipeId: RecipeId | null | undefined,
): ActiveRecipeIndicator | null {
  if (!recipeId) return null;
  return ACTIVE_RECIPE_INDICATORS[recipeId] ?? null;
}
