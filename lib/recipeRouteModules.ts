import React from 'react';
import type { RecipeId } from '../types';
import { isRecipeEnabled } from './workflowModuleState';
import type { StylesRecipe as StylesRecipeComponent } from '../components/recipes/StylesRecipe';

function createPreloadableRecipe<TProps>(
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
  return { Component: React.lazy(load), load };
}

const modules = {
  styles: createPreloadableRecipe<React.ComponentProps<typeof StylesRecipeComponent>>(() =>
    import('../components/recipes/StylesRecipe').then((module) => ({
      default: module.StylesRecipe,
    })),
  ),
};

export const StylesRecipe = modules.styles.Component;

/** Loads a recipe's code ahead of time; a turned-off workflow module or unknown id loads nothing. */
export function preloadRecipeComponent(recipeId: RecipeId | null) {
  if (!recipeId || !isRecipeEnabled(recipeId)) return Promise.resolve();
  const loader = Object.prototype.hasOwnProperty.call(modules, recipeId)
    ? modules[recipeId]
    : undefined;
  return loader ? loader.load() : Promise.resolve();
}
