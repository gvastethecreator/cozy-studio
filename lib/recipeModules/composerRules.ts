// Recipe rules the composer needs on startup: output background and reference limits. This file
// stays light, so it must not import recipe modules, their catalogs, or their prompt builders.
import type { RegisteredRecipeId } from '../recipeIds';
import type { RecipeBackgroundBehavior, RecipeBehavior } from './types';

type RecipeReferenceRules = Pick<RecipeBehavior, 'maxReferences' | 'referenceStrength'>;

/** Sequence and identity workflows send at most four images. */
export const sequenceReferenceRules: RecipeReferenceRules = { maxReferences: 4 };

export const stylesReferenceRules: RecipeReferenceRules = {
  referenceStrength(params) {
    const styleMode = params.styleReferenceMode ?? params.intentionalMode;
    return styleMode === 'preserve' ? 0.85 : styleMode === 'reinterpret' ? 0.35 : 0.15;
  },
};

