import { enabledExtensionWorkflow, type RegisteredRecipeId } from '../recipeIds';
import { animationSequenceRecipe } from './animationSequence';
import { cameraRecipe } from './camera';
import { characterRecipe } from './character';
import { characterLabRecipe } from './characterLab';
import { cinematicRecipe } from './cinematic';
import { parallaxRecipe } from './parallax';
import { relightRecipe } from './relight';
import { layersRecipe } from './layers';
import { newViewRecipe } from './newView';
import { remasterRecipe } from './remaster';
import { visualPerceptionRecipe } from './visualPerception';
import { spriteAtlasRecipe } from './spriteAtlas';
import { spritesheetRecipe } from './spritesheet';
import { stylesRecipe } from './styles';
import { timelineRecipe } from './timeline';
import type { RecipeComposerLayout, RecipeDefinition, RecipeModule } from './types';
import { getWorkflowReplacement } from './workflowReplacements';

const RECIPE_DEFINITIONS: Record<RegisteredRecipeId, RecipeDefinition> = {
  'animation-sequence': animationSequenceRecipe,
  remaster: remasterRecipe,
  'visual-perception': visualPerceptionRecipe,
  parallax: parallaxRecipe,
  relight: relightRecipe,
  layers: layersRecipe,
  'new-view': newViewRecipe,
  spritesheet: spritesheetRecipe,
  'sprite-atlas': spriteAtlasRecipe,
  cinematic: cinematicRecipe,
  'character-lab': characterLabRecipe,
  character: characterRecipe,
  styles: stylesRecipe,
  camera: cameraRecipe,
  timeline: timelineRecipe,
};

const RECIPE_LIST_ORDER: RegisteredRecipeId[] = [
  'animation-sequence',
  'styles',
  'remaster',
  'visual-perception',
  'parallax',
  'relight',
  'layers',
  'new-view',
  'spritesheet',
  'sprite-atlas',
  'cinematic',
  'character-lab',
  'character',
  'camera',
  'timeline',
];

/** The workflow definition for a recipe id: its replacement when one is registered, else the built-in. */
export function getRecipeBehavior(recipeId: string | null | undefined): RecipeDefinition | null {
  if (!recipeId) return null;
  return (
    getWorkflowReplacement(recipeId) ??
    (Object.hasOwn(RECIPE_DEFINITIONS, recipeId)
      ? RECIPE_DEFINITIONS[recipeId as RegisteredRecipeId]
      : null)
  );
}

export function getRecipeModule(recipeId: string | null | undefined): RecipeModule | null {
  return getRecipeBehavior(recipeId)?.module ?? null;
}

/** How closely a workflow's outputs keep the input's pixels; `standard` without a workflow. */
export function getRecipeOutputFidelity(recipeId: string | null | undefined) {
  const workflow = enabledExtensionWorkflow(recipeId);
  if (workflow) return workflow.output?.fidelity ?? 'standard';
  return getRecipeBehavior(recipeId)?.module.outputFidelity ?? 'standard';
}

/** True when the workflow runs only in the Studio UI, so studio_generate refuses it. */
export function isRecipeUiOnly(recipeId: string | null | undefined) {
  return getRecipeBehavior(recipeId)?.module.mcp === 'ui-only';
}

const NO_COMPOSER_LAYOUT: RecipeComposerLayout = Object.freeze({});

/** How the shared composer presents a workflow; every flag off without a workflow. */
export function getRecipeComposerLayout(recipeId: string | null | undefined): RecipeComposerLayout {
  const workflow = enabledExtensionWorkflow(recipeId);
  if (workflow) {
    const { sourceFirst, aspectFromSource } = workflow.composer ?? {};
    return {
      sourceFirst,
      aspectFromSource,
      ...((workflow.runs || workflow.aliases) && { ownsGenerate: true }),
    };
  }
  return getRecipeBehavior(recipeId)?.module.composer ?? NO_COMPOSER_LAYOUT;
}

export function listRecipeModules() {
  return RECIPE_LIST_ORDER.map((recipeId) => getRecipeModule(recipeId)!);
}
