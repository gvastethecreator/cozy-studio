import type { AppPageView } from '../hooks/useHashRouter';
import type { RecipeId } from '../types';

export type RoutePreloadSurface = 'studio-page' | 'recipes-view' | 'recipe-page' | 'jobs-view';

export interface RoutePreloadPlan {
  delayMs: number;
  surfaces: RoutePreloadSurface[];
  recipeIds: Exclude<RecipeId, null>[];
}

export const ROUTE_PRELOAD_BUDGET = {
  studioIdleDelayMs: 3000,
  recipesIdleDelayMs: 1200,
  recipeIdleDelayMs: 800,
  recipeIntentDelayMs: 0,
} as const;

export function buildRoutePreloadPlan({
  routeView,
  activeRecipe,
}: {
  routeView: AppPageView;
  activeRecipe: RecipeId | null;
}): RoutePreloadPlan {
  if (routeView === 'recipe' && activeRecipe) {
    return {
      delayMs: ROUTE_PRELOAD_BUDGET.recipeIdleDelayMs,
      surfaces: [],
      recipeIds: [activeRecipe],
    };
  }

  if (routeView === 'recipes') {
    return {
      delayMs: ROUTE_PRELOAD_BUDGET.recipesIdleDelayMs,
      surfaces: ['studio-page', 'recipe-page'],
      recipeIds: [],
    };
  }

  if (routeView === 'styles') {
    return {
      delayMs: ROUTE_PRELOAD_BUDGET.recipesIdleDelayMs,
      surfaces: [],
      recipeIds: ['styles'],
    };
  }

  if (routeView === 'jobs') {
    return {
      delayMs: ROUTE_PRELOAD_BUDGET.recipesIdleDelayMs,
      surfaces: ['jobs-view'],
      recipeIds: [],
    };
  }

  return {
    delayMs: ROUTE_PRELOAD_BUDGET.studioIdleDelayMs,
    surfaces: ['recipe-page'],
    recipeIds: [],
  };
}

export function buildRecipeIntentPreloadPlan(recipeId: RecipeId | null): RoutePreloadPlan {
  return {
    delayMs: ROUTE_PRELOAD_BUDGET.recipeIntentDelayMs,
    surfaces: [],
    recipeIds: recipeId ? [recipeId] : [],
  };
}
