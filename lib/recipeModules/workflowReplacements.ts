// A workflow definition that replaces the built-in one with the same recipe id, such as one a
// workflow extension contributes. The replacement owns everything the built-in owned: the module,
// the behavior, the reference rules, the background, the requirement policy and the view. Restoring brings
// the built-in back. This file stays light (the composer reads it on startup), so it must not
// import workflow modules, their catalogs or their prompt builders.
import { replaceRecipePolicy, type RecipePolicy } from '../../packages/shared/src/recipePolicies';
import { findWorkflowModuleForRecipe } from '../../packages/shared/src/workflowModules';
import type { ComponentType } from 'react';
import type { RecipeDefinition, WorkflowViewProps } from './types';

export interface WorkflowReplacement extends RecipeDefinition {
  /** Requirement and summary rules. Without one the workflow has none, even if the built-in had. */
  policy?: RecipePolicy;
  /** The Create view. Without one the page shows nothing for the workflow. */
  view?: ComponentType<WorkflowViewProps>;
}

const replacements = new Map<string, WorkflowReplacement>();

export function getWorkflowReplacement(recipeId: string | null | undefined) {
  return recipeId ? (replacements.get(recipeId) ?? null) : null;
}

/**
 * Replaces the built-in workflow whose recipe id the definition's module carries. Only module
 * workflows can be replaced; core Create (Default and Styles) cannot. Register before the shell
 * mounts or the server builds its routes, so every reader sees one definition. Returns the restore.
 */
export function replaceWorkflowDefinition(definition: WorkflowReplacement): () => void {
  const recipeId = definition.module.id;
  if (!findWorkflowModuleForRecipe(recipeId)) {
    throw new Error(`Workflow ${recipeId} is not a replaceable built-in workflow.`);
  }
  if (replacements.has(recipeId)) {
    throw new Error(`Workflow ${recipeId} is already replaced.`);
  }
  replacements.set(recipeId, definition);
  const restorePolicy = replaceRecipePolicy(recipeId, definition.policy ?? null);
  return () => {
    if (replacements.get(recipeId) !== definition) return;
    replacements.delete(recipeId);
    restorePolicy();
  };
}
