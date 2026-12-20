import { enabledExtensionWorkflow, type RegisteredRecipeId } from '../recipeIds';
import { workflowDraft } from '../workflowDraft';
import { stylesRecipe } from './styles';
import type { RecipeComposerLayout, RecipeDefinition, RecipeModule } from './types';
import { getWorkflowReplacement } from './workflowReplacements';

const RECIPE_DEFINITIONS: Record<RegisteredRecipeId, RecipeDefinition> = {
  styles: stylesRecipe,
};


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

export function getRecipeDraft(recipeId: string | null | undefined) {
  const workflow = enabledExtensionWorkflow(recipeId);
  if (workflow?.views) return workflowDraft(workflow);
  return getRecipeBehavior(recipeId)?.draft;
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
    const { sourceFirst, aspectFromSource, dock } = workflow.composer ?? {};
    const ownsGenerate = Boolean(
      workflow.runs || workflow.aliases || workflow.views || dock === 'workflow',
    );
    const trackedAction = !ownsGenerate && workflow.composer?.trackedAction;
    return {
      sourceFirst,
      aspectFromSource,
      ...(dock && { dock: true }),
      ...(dock === 'workflow' && { ownsRail: true }),
      ...(ownsGenerate && { ownsGenerate: true }),
      ...(workflow.runs?.queue && { ownsBatchStatus: true }),
      ...(sourceFirst && (workflow.aliases || workflow.views) && { ownsReferences: true }),
      ...(trackedAction && { trackedAction }),
    };
  }
  return getRecipeBehavior(recipeId)?.module.composer ?? NO_COMPOSER_LAYOUT;
}

export function listRecipeModules() {
  return RECIPE_LIST_ORDER.map((recipeId) => getRecipeModule(recipeId)!);
}
