import React from 'react';

import type { AppPageView } from '../hooks/useHashRouter';
import type { RecipeId } from '../types';
import type { RecipePage as RecipePageComponent } from '../components/RecipePage';
import type { RecipesView as RecipesViewComponent } from '../components/RecipesView';
import type { StudioGridSurface as StudioGridSurfaceComponent } from '../components/studio/StudioGridSurface';
import type { JobsView as JobsViewComponent } from '../components/jobs/JobsView';
import { preloadRecipeComponent } from './recipeRouteModules';
import type { RoutePreloadSurface } from './routePreloadBudget';

function createPreloadableSurface<TProps>(
  loader: () => Promise<{ default: React.ComponentType<TProps> }>,
) {
  let loadedComponent: React.ComponentType<TProps> | null = null;
  let loadingPromise: Promise<{ default: React.ComponentType<TProps> }> | null = null;

  const load = () => {
    if (loadedComponent) return Promise.resolve({ default: loadedComponent });

    loadingPromise ??= loader().then((module) => {
      loadedComponent = module.default;
      return module;
    });

    return loadingPromise;
  };

  return {
    Component: React.lazy(load),
    load,
  };
}

export const recipePageSurface = createPreloadableSurface<
  React.ComponentProps<typeof RecipePageComponent>
>(() => import('../components/RecipePage').then((module) => ({ default: module.RecipePage })));

export const recipesViewSurface = createPreloadableSurface<
  React.ComponentProps<typeof RecipesViewComponent>
>(() => import('../components/RecipesView').then((module) => ({ default: module.RecipesView })));

export const studioPageSurface = createPreloadableSurface<
  React.ComponentProps<typeof StudioGridSurfaceComponent>
>(() =>
  import('../components/studio/StudioGridSurface').then((module) => ({
    default: module.StudioGridSurface,
  })),
);

export const jobsViewSurface = createPreloadableSurface<
  React.ComponentProps<typeof JobsViewComponent>
>(() => import('../components/jobs/JobsView').then((module) => ({ default: module.JobsView })));

export function preloadStudioViewportRoute(routeView: AppPageView, activeRecipe: RecipeId | null) {
  if (routeView === 'recipe' && activeRecipe) {
    return Promise.all([recipePageSurface.load(), preloadRecipeComponent(activeRecipe)]).then(
      () => {},
    );
  }

  if (routeView === 'studio') return studioPageSurface.load().then(() => {});
  if (routeView === 'jobs') return jobsViewSurface.load().then(() => {});
  return Promise.all([recipePageSurface.load(), preloadRecipeComponent('styles')]).then(() => {});
}

export function preloadStudioViewportSurface(surface: RoutePreloadSurface) {
  switch (surface) {
    case 'studio-page':
      return studioPageSurface.load();
    case 'recipes-view':
      return recipesViewSurface.load();
    case 'recipe-page':
      return recipePageSurface.load();
    case 'jobs-view':
      return jobsViewSurface.load();
  }
}
