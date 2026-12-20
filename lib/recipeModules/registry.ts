import { enabledExtensionWorkflow, isRegisteredRecipeId } from '../recipeIds';
import { workflowDraft } from '../workflowDraft';
import { stylesRecipe } from './styles';
import type { RecipeComposerLayout, RecipeDefinition, RecipeModule } from './types';

/** Core definitions only. A workflow extension supplies its own behavior through the host. */
export function getRecipeBehavior(recipeId: string | null | undefined): RecipeDefinition | null {
  return isRegisteredRecipeId(recipeId) ? stylesRecipe : null;
}

export function getRecipeDraft(recipeId: string | null | undefined) {
  const workflow = enabledExtensionWorkflow(recipeId);
  return workflow?.views ? workflowDraft(workflow) : undefined;
}

export function getRecipeModule(recipeId: string | null | undefined): RecipeModule | null {
  return getRecipeBehavior(recipeId)?.module ?? null;
}

/** How closely a workflow's outputs keep the input's pixels; `standard` without a workflow. */
export function getRecipeOutputFidelity(recipeId: string | null | undefined) {
  const workflow = enabledExtensionWorkflow(recipeId);
  return workflow?.output?.fidelity ?? 'standard';
}

/** True when the workflow runs only in the Studio UI, so studio_generate refuses it. */
export function isRecipeUiOnly(recipeId: string | null | undefined) {
  return enabledExtensionWorkflow(recipeId)?.mcp === 'ui-only';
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
  return NO_COMPOSER_LAYOUT;
}

export function listRecipeModules() {
  return [stylesRecipe.module];
}
