import React from 'react';
import type { RecipeId } from '../types';
import { isRecipeEnabled } from './workflowModuleState';
import type { WorkflowViewProps } from './recipeModules/types';
import { getWorkflowReplacement } from './recipeModules/workflowReplacements';
import type { CameraAnglesRecipe as CameraAnglesRecipeComponent } from '../components/recipes/CameraAnglesRecipe';
import type { CharacterLabRecipe as CharacterLabRecipeComponent } from '../components/recipes/CharacterLabRecipe';
import type { CharacterSheetRecipe as CharacterSheetRecipeComponent } from '../components/recipes/CharacterSheetRecipe';
import type { CinematicRecipe as CinematicRecipeComponent } from '../components/recipes/CinematicRecipe';
import type { AnimationSequenceRecipe as AnimationSequenceRecipeComponent } from '../components/recipes/AnimationSequenceRecipe';
import type { RemasterRecipe as RemasterRecipeComponent } from '../components/recipes/RemasterRecipe';
import type { VisualPerceptionRecipe as VisualPerceptionRecipeComponent } from '../components/recipes/VisualPerceptionRecipe';
import type { ParallaxRecipe as ParallaxRecipeComponent } from '../components/recipes/ParallaxRecipe';
import type { RelightRecipe as RelightRecipeComponent } from '../components/recipes/RelightRecipe';
import type { LayersRecipe as LayersRecipeComponent } from '../components/recipes/LayersRecipe';
import type { NewViewRecipe as NewViewRecipeComponent } from '../components/recipes/NewViewRecipe';
import type { SpriteAtlasRecipe as SpriteAtlasRecipeComponent } from '../components/recipes/SpriteAtlasRecipe';
import type { SpritesheetRecipe as SpritesheetRecipeComponent } from '../components/recipes/SpritesheetRecipe';
import type { StylesRecipe as StylesRecipeComponent } from '../components/recipes/StylesRecipe';
import type { TimelineRecipe as TimelineRecipeComponent } from '../components/recipes/TimelineRecipe';
import { registerDepthMessages } from '../components/recipes/depth/i18n/register';
import { registerDockMessages } from '../components/recipes/dock/i18n/register';
import { registerLayersMessages } from '../components/recipes/layers/i18n/register';
import { registerNewViewMessages } from '../components/recipes/newView/i18n/register';
import { registerParallaxMessages } from '../components/recipes/parallax/i18n/register';
import { registerRelightMessages } from '../components/recipes/relight/i18n/register';
import { preloadDepthModelStatus } from '../services/studio-api/depthModel';

function settleWithin<T>(promise: Promise<T>, ms: number): Promise<T | undefined> {
  return Promise.race([
    promise.catch(() => undefined),
    new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), ms)),
  ]);
}

function preloadDepthWorkflowAssets(registerWorkflowMessages: () => Promise<unknown>) {
  return Promise.all([
    registerWorkflowMessages(),
    registerDepthMessages(),
    settleWithin(preloadDepthModelStatus(), 2_000),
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
  remaster: createPreloadableRecipe<React.ComponentProps<typeof RemasterRecipeComponent>>(() =>
    Promise.all([import('../components/recipes/RemasterRecipe'), registerDockMessages()]).then(
      ([module]) => ({
        default: module.RemasterRecipe,
      }),
    ),
  ),
  'visual-perception': createPreloadableRecipe<
    React.ComponentProps<typeof VisualPerceptionRecipeComponent>
  >(() =>
    Promise.all([
      import('../components/recipes/VisualPerceptionRecipe'),
      registerDockMessages(),
    ]).then(([module]) => ({ default: module.VisualPerceptionRecipe })),
  ),
  parallax: createPreloadableRecipe<React.ComponentProps<typeof ParallaxRecipeComponent>>(() =>
    Promise.all([
      import('../components/recipes/ParallaxRecipe'),
      preloadDepthWorkflowAssets(registerParallaxMessages),
    ]).then(([module]) => ({
      default: module.ParallaxRecipe,
    })),
  ),
  relight: createPreloadableRecipe<React.ComponentProps<typeof RelightRecipeComponent>>(() =>
    Promise.all([
      import('../components/recipes/RelightRecipe'),
      preloadDepthWorkflowAssets(registerRelightMessages),
    ]).then(([module]) => ({
      default: module.RelightRecipe,
    })),
  ),
  layers: createPreloadableRecipe<React.ComponentProps<typeof LayersRecipeComponent>>(() =>
    Promise.all([
      import('../components/recipes/LayersRecipe'),
      preloadDepthWorkflowAssets(registerLayersMessages),
    ]).then(([module]) => ({
      default: module.LayersRecipe,
    })),
  ),
  'new-view': createPreloadableRecipe<React.ComponentProps<typeof NewViewRecipeComponent>>(() =>
    Promise.all([
      import('../components/recipes/NewViewRecipe'),
      preloadDepthWorkflowAssets(registerNewViewMessages),
    ]).then(([module]) => ({
      default: module.NewViewRecipe,
    })),
  ),
  spritesheet: createPreloadableRecipe<React.ComponentProps<typeof SpritesheetRecipeComponent>>(
    () =>
      Promise.all([import('../components/recipes/SpritesheetRecipe'), registerDockMessages()]).then(
        ([module]) => ({ default: module.SpritesheetRecipe }),
      ),
  ),
  'sprite-atlas': createPreloadableRecipe<React.ComponentProps<typeof SpriteAtlasRecipeComponent>>(
    () =>
      import('../components/recipes/SpriteAtlasRecipe').then((module) => ({
        default: module.SpriteAtlasRecipe,
      })),
  ),
  cinematic: createPreloadableRecipe<React.ComponentProps<typeof CinematicRecipeComponent>>(() =>
    import('../components/recipes/CinematicRecipe').then((module) => ({
      default: module.CinematicRecipe,
    })),
  ),
  character: createPreloadableRecipe<React.ComponentProps<typeof CharacterSheetRecipeComponent>>(
    () =>
      Promise.all([
        import('../components/recipes/CharacterSheetRecipe'),
        registerDockMessages(),
      ]).then(([module]) => ({ default: module.CharacterSheetRecipe })),
  ),
  'character-lab': createPreloadableRecipe<
    React.ComponentProps<typeof CharacterLabRecipeComponent>
  >(() =>
    import('../components/recipes/CharacterLabRecipe').then((module) => ({
      default: module.CharacterLabRecipe,
    })),
  ),
  styles: createPreloadableRecipe<React.ComponentProps<typeof StylesRecipeComponent>>(() =>
    import('../components/recipes/StylesRecipe').then((module) => ({
      default: module.StylesRecipe,
    })),
  ),
  camera: createPreloadableRecipe<React.ComponentProps<typeof CameraAnglesRecipeComponent>>(() =>
    Promise.all([import('../components/recipes/CameraAnglesRecipe'), registerDockMessages()]).then(
      ([module]) => ({ default: module.CameraAnglesRecipe }),
    ),
  ),
  timeline: createPreloadableRecipe<React.ComponentProps<typeof TimelineRecipeComponent>>(() =>
    Promise.all([import('../components/recipes/TimelineRecipe'), registerDockMessages()]).then(
      ([module]) => ({ default: module.TimelineRecipe }),
    ),
  ),
  'animation-sequence': createPreloadableRecipe<
    React.ComponentProps<typeof AnimationSequenceRecipeComponent>
  >(() =>
    import('../components/recipes/AnimationSequenceRecipe').then((module) => ({
      default: module.AnimationSequenceRecipe,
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
