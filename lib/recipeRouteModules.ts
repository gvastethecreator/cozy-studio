import React from 'react';
import type { RecipeId } from '../types';

function importStyles() {
  return import('../components/recipes/StylesRecipe').then(({ StylesRecipe }) => {
    stylesLoaded = true;
    return { default: StylesRecipe };
  });
}

let stylesLoaded = false;
let pending: ReturnType<typeof importStyles> | null = null;

function loadStyles() {
  pending ??= importStyles().catch((error) => {
    // A failed preload must not prevent the next attempt from fetching the view.
    pending = null;
    throw error;
  });
  return pending;
}

export const StylesRecipe = React.lazy(loadStyles);

export function isRecipeComponentLoaded(recipeId: RecipeId) {
  return recipeId !== 'styles' || stylesLoaded;
}

/** Only Styles has a core view. Hovering a workflow never loads its extension. */
export function preloadRecipeComponent(recipeId: RecipeId) {
  return recipeId === 'styles' ? loadStyles() : Promise.resolve();
}
