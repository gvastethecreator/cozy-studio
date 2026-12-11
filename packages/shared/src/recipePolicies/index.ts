import { animationSequencePolicy } from './animationSequence';
import { cameraPolicy } from './camera';
import { characterPolicy } from './character';
import { characterLabPolicy } from './characterLab';
import { cinematicPolicy } from './cinematic';
import { remasterPolicy } from './remaster';
import { spritesheetPolicy } from './spritesheet';
import { stylesPolicy } from './styles';
import { timelinePolicy } from './timeline';
import type { RecipePolicy } from './types';

export type { RecipePolicy, RecipePolicyParams } from './types';

/** Built-in recipes without requirement or summary rules have no entry. */
export const RECIPE_POLICIES: Readonly<Record<string, RecipePolicy>> = {
  remaster: remasterPolicy,
  spritesheet: spritesheetPolicy,
  styles: stylesPolicy,
  timeline: timelinePolicy,
  'character-lab': characterLabPolicy,
  'animation-sequence': animationSequencePolicy,
  cinematic: cinematicPolicy,
  character: characterPolicy,
  camera: cameraPolicy,
};

const NO_POLICY: RecipePolicy = {};

/** Policies of replaced workflows; null means the replacement has no rules. */
const replacedPolicies = new Map<string, RecipePolicy | null>();

export function getRecipePolicy(recipeId: string | null | undefined): RecipePolicy {
  if (!recipeId) return NO_POLICY;
  if (replacedPolicies.has(recipeId)) return replacedPolicies.get(recipeId) ?? NO_POLICY;
  return Object.hasOwn(RECIPE_POLICIES, recipeId) ? RECIPE_POLICIES[recipeId]! : NO_POLICY;
}

/**
 * Sets the policy of a replaced workflow (see `replaceWorkflowDefinition`). Returns the restore,
 * which brings the built-in policy back.
 */
export function replaceRecipePolicy(recipeId: string, policy: RecipePolicy | null): () => void {
  replacedPolicies.set(recipeId, policy);
  return () => {
    replacedPolicies.delete(recipeId);
  };
}
