import React from 'react';
import type { RecipeId } from '../types';
import type { StylesRecipe as StylesRecipeComponent } from '../components/recipes/StylesRecipe';

function settleWithin<T>(promise: Promise<T>, ms: number): Promise<T | undefined> {
  return Promise.race([
    promise.catch(() => undefined),
    new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), ms)),
  ]);
}


function createPreloadableRecipe<TProps>(
  loader: () => Promise<{ default: React.FunctionComponent<TProps> }>,
) {
  let loadedComponent: React.FunctionComponent<TProps> | null = null;
  let loadingPromise: Promise<{ default: React.FunctionComponent<TProps> }> | null = null;
  let view: React.FunctionComponent<TProps> | null = null;
  const load = () => {
    if (loadedComponent) return Promise.resolve({ default: loadedComponent });
    loadingPromise ??= loader().then(
      (module) => {
        loadedComponent = module.default;
        return module;
      },
      (error) => {
        // A failed first load (offline, a deploy mid-refresh) must not poison every retry: the
        // next attempt loads again, with a fresh lazy boundary answer.
        loadingPromise = null;
        view = null;
        throw error;
      },
    );
    return loadingPromise;
  };
  return {
    load,
    isLoaded: () => loadedComponent !== null,
    /**
     * Code that is already here renders at once, without a loading frame. The first answer stays:
     * another component type would mount the open workflow again.
     */
    get Component(): React.FunctionComponent<TProps> {
      view ??= loadedComponent ?? React.lazy(load);
      return view;
    },
  };
}

const modules = {
  styles: createPreloadableRecipe<React.ComponentProps<typeof StylesRecipeComponent>>(() =>
    import('../components/recipes/StylesRecipe').then((module) => ({
      default: module.StylesRecipe,
    })),
  ),
};

export const StylesRecipe = modules.styles.Component;

const { styles: _styles, ...builtInWorkflowViews } = modules;
const WORKFLOW_VIEWS: Record<string, { Component: React.ComponentType<WorkflowViewProps> }> =
  builtInWorkflowViews;

/** The Create view of a workflow: its replacement's view when one is registered, else the built-in. */
export function getWorkflowView(
  recipeId: RecipeId | null,
): React.ComponentType<WorkflowViewProps> | null {
  if (!recipeId) return null;
  const replacement = getWorkflowReplacement(recipeId);
  if (replacement) return replacement.view ?? null;
  return Object.hasOwn(WORKFLOW_VIEWS, recipeId) ? WORKFLOW_VIEWS[recipeId].Component : null;
}

/** False only while a built-in workflow still has to load its code. */
export function isRecipeComponentLoaded(recipeId: RecipeId | null) {
  if (!recipeId || !isRecipeEnabled(recipeId) || getWorkflowReplacement(recipeId)) return true;
  return Object.hasOwn(modules, recipeId)
    ? modules[recipeId as keyof typeof modules].isLoaded()
    : true;
}

/** Loads a recipe's code ahead of time; a turned-off, replaced or unknown workflow loads nothing. */
export function preloadRecipeComponent(recipeId: RecipeId | null) {
  if (!recipeId || !isRecipeEnabled(recipeId) || getWorkflowReplacement(recipeId)) {
    return Promise.resolve();
  }
  const loader = Object.hasOwn(modules, recipeId)
    ? modules[recipeId as keyof typeof modules]
    : undefined;
  return loader ? loader.load() : Promise.resolve();
}
