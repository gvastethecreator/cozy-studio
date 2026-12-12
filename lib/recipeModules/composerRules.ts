// Recipe rules the composer needs on startup: output background and reference limits. This file
// stays light, so it must not import recipe modules, their catalogs, or their prompt builders.
import { createSpriteAtlasContract } from '../../packages/shared/src/spriteAtlasContracts';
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

const RECIPE_REFERENCE_RULES: Partial<Record<RegisteredRecipeId, RecipeReferenceRules>> = {
  'animation-sequence': sequenceReferenceRules,
  'character-lab': sequenceReferenceRules,
  'visual-perception': sequenceReferenceRules,
  // Composes from the prompt only; New view re-angles an existing image.
  camera: { maxReferences: 0 },
  parallax: { maxReferences: 1 },
  // The source plus the optional local light guide.
  relight: { maxReferences: 2 },
  // The source plus an element highlight.
  layers: { maxReferences: 2 },
  'new-view': { maxReferences: 2 },
  timeline: sequenceReferenceRules,
  styles: stylesReferenceRules,
};

export const animationSequenceBackground: RecipeBackgroundBehavior = {
  native(config) {
    const params = config.recipeParams ?? {};
    if (params.background === 'solid') return 'opaque';
    if (!config.outputBackground && params.background === 'transparent') return 'transparent';
    return undefined;
  },
  project: (_config, params) => ({
    background: params.background === 'solid' ? 'solid' : 'preserve',
  }),
};

export const characterLabBackground: RecipeBackgroundBehavior = {
  /** A Lab sprite sheet keeps its chosen fill. A reference sets identity, not the backdrop. */
  usesSheetFill: (params) =>
    params.mode === 'spritesheets' &&
    typeof params.backgroundColor === 'string' &&
    params.backgroundColor.trim() !== '',
};

export const spriteAtlasBackground: RecipeBackgroundBehavior = {
  native(config) {
    if (config.outputBackground) return undefined;
    const params = config.recipeParams ?? {};
    if (!createSpriteAtlasContract(params).transparent) return 'auto';
    return params.backgroundRemoval === 'chroma' ? 'opaque' : 'transparent';
  },
  project: (config) =>
    config.outputBackground === 'workflow'
      ? { transparent: false, backgroundRemoval: 'alpha' }
      : {},
};

export const spritesheetBackground: RecipeBackgroundBehavior = { usesSheetFill: () => true };

const RECIPE_BACKGROUNDS: Partial<Record<RegisteredRecipeId, RecipeBackgroundBehavior>> = {
  'animation-sequence': animationSequenceBackground,
  'character-lab': characterLabBackground,
  'sprite-atlas': spriteAtlasBackground,
  spritesheet: spritesheetBackground,
};

/** Reference limit and strength of a workflow; a replaced workflow uses its replacement's. */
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
  if (workflow && !workflow.aliases)
    return workflow.output?.sheetFill ? spritesheetBackground : undefined;
  const replacement = getWorkflowReplacement(recipeId);
  if (replacement) return replacement.background;
  return Object.hasOwn(RECIPE_BACKGROUNDS, recipeId)
    ? RECIPE_BACKGROUNDS[recipeId as RegisteredRecipeId]
    : undefined;
}
