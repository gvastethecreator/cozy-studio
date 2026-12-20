// Recipe rules the composer needs on startup: output background and reference limits. This file
// stays light, so it must not import recipe modules, their catalogs, or their prompt builders.
import { workflowOutputBackground } from '../../packages/shared/src/extensionApi/workflows';
import { checkedWorkflowControls } from '../workflowExtensions';
import { enabledExtensionWorkflow, type RegisteredRecipeId } from '../recipeIds';
import type { RecipeBackgroundBehavior, RecipeBehavior } from './types';
import { getWorkflowReplacement } from './workflowReplacements';

type RecipeReferenceRules = Pick<RecipeBehavior, 'maxReferences' | 'referenceStrength'>;

/** Sequence and identity workflows send at most four images. */
export const sequenceReferenceRules: RecipeReferenceRules = { maxReferences: 4 };

export const stylesReferenceRules: RecipeReferenceRules = {
  referenceStrength(params) {
    const styleMode = params.styleReferenceMode ?? params.intentionalMode;
    return styleMode === 'preserve' ? 0.85 : styleMode === 'reinterpret' ? 0.35 : 0.15;
  },
};

export function getRecipeReferenceRules(
  recipeId: string | null | undefined,
): RecipeReferenceRules | undefined {
  if (!recipeId) return undefined;
  const workflow = enabledExtensionWorkflow(recipeId);
  if (workflow) return { maxReferences: workflow.references?.max ?? 0 };
  const replacement = getWorkflowReplacement(recipeId);
  if (replacement) return replacement;
  return Object.hasOwn(RECIPE_REFERENCE_RULES, recipeId)
    ? RECIPE_REFERENCE_RULES[recipeId as RegisteredRecipeId]
    : undefined;
}

/** Output background rules of a workflow; a replaced workflow uses its replacement's. */
export function getRecipeBackground(
  recipeId: string | null | undefined,
): RecipeBackgroundBehavior | undefined {
  if (!recipeId) return undefined;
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
  if (workflow?.views)
    return {
      usesSheetFill: (params) => workflowOutputBackground(workflow, 'auto', params) === 'opaque',
    };
  if (workflow && !workflow.aliases)
    return workflow.output?.sheetFill ? spritesheetBackground : undefined;
  const replacement = getWorkflowReplacement(recipeId);
  if (replacement) return replacement.background;
  return Object.hasOwn(RECIPE_BACKGROUNDS, recipeId)
    ? RECIPE_BACKGROUNDS[recipeId as RegisteredRecipeId]
    : undefined;
}
