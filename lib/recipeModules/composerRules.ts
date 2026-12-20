// Recipe rules the composer needs on startup: output background and reference limits. This file
// stays light, so it must not import recipe modules, their catalogs, or their prompt builders.
import { workflowOutputBackground } from '../../packages/shared/src/extensionApi/workflows';
import { checkedWorkflowControls } from '../workflowControls';
import { enabledExtensionWorkflow } from '../recipeIds';
import type { RecipeBackgroundBehavior, RecipeBehavior } from './types';

type RecipeReferenceRules = Pick<RecipeBehavior, 'maxReferences' | 'referenceStrength'>;

/** Sequence and identity workflows send at most four images. */
export const sequenceReferenceRules: RecipeReferenceRules = { maxReferences: 4 };

export const stylesReferenceRules: RecipeReferenceRules = {
  referenceStrength(params) {
    const styleMode = params.styleReferenceMode ?? params.intentionalMode;
    return styleMode === 'preserve' ? 0.85 : styleMode === 'reinterpret' ? 0.35 : 0.15;
  },
export function getRecipeReferenceRules(
  recipeId: string | null | undefined,
): RecipeReferenceRules | undefined {
  if (recipeId === 'styles') return stylesReferenceRules;
  const workflow = enabledExtensionWorkflow(recipeId);
  return workflow ? { maxReferences: workflow.references?.max ?? 0 } : undefined;
}

export function getRecipeBackground(
  recipeId: string | null | undefined,
): RecipeBackgroundBehavior | undefined {
  const workflow = enabledExtensionWorkflow(recipeId);
  if (workflow?.output?.backgroundRules) {
    const checked = (params: unknown) => checkedWorkflowControls(workflow, params ?? {}) ?? {};
    return {
      native: (config) =>
        workflowOutputBackground(
          workflow,
          'auto',
          checked(config.recipeParams),
          config.outputBackground,
        ),
      usesSheetFill: (params) =>
        workflowOutputBackground(workflow, 'auto', checked(params)) === 'opaque',
    };
  }
  if (workflow?.views || workflow?.output?.sheetFill)
    return {
      usesSheetFill: (params) => workflowOutputBackground(workflow, 'auto', params) === 'opaque',
    };
  return undefined;
}
