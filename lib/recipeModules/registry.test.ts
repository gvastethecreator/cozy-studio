import { describe, expect, it } from 'vitest';

import { getRecipePolicy, RECIPE_POLICIES } from '../../packages/shared/src/recipePolicies';
import { REGISTERED_RECIPE_IDS } from '../recipeIds';
import { getWorkflowView } from '../recipeRouteModules';
import { getRecipeBackground, getRecipeReferenceRules } from './composerRules';
import { getRecipeBehavior, getRecipeModule, listRecipeModules } from './registry';
import { replaceWorkflowDefinition } from './workflowReplacements';

describe('recipe registry', () => {
  it('has one module for every registered recipe id and no orphan policy', () => {
    for (const recipeId of REGISTERED_RECIPE_IDS) {
      const recipe = getRecipeBehavior(recipeId);
      expect(recipe?.module.id).toBe(recipeId);
      expect(getRecipeModule(recipeId)).toBe(recipe?.module);
    }
    expect(Object.keys(RECIPE_POLICIES).every((id) => getRecipeBehavior(id))).toBe(true);
    expect(
      listRecipeModules()
        .map((module) => module.id)
        .sort(),
    ).toEqual([...REGISTERED_RECIPE_IDS].sort());
    expect(getRecipeBehavior('toString')).toBeNull();
  });

  it('lets a replacement own a module workflow until it is restored', () => {
    const builtIn = getRecipeBehavior('spritesheet')!;
    const replacement = {
      ...builtIn,
      module: { ...builtIn.module, title: 'Replacement' },
      maxReferences: 1,
      background: undefined,
      view: () => null,
    };
    const builtInView = getWorkflowView('spritesheet');
    const restore = replaceWorkflowDefinition(replacement);
    try {
      expect(getRecipeModule('spritesheet')?.title).toBe('Replacement');
      expect(listRecipeModules().find((module) => module.id === 'spritesheet')?.title).toBe(
        'Replacement',
      );
      expect(getRecipeReferenceRules('spritesheet')?.maxReferences).toBe(1);
      expect(getRecipeBackground('spritesheet')).toBeUndefined();
      expect(getRecipePolicy('spritesheet')).toEqual({});
      expect(getWorkflowView('spritesheet')).toBe(replacement.view);
      expect(() => replaceWorkflowDefinition(replacement)).toThrow(/already replaced/);
    } finally {
      restore();
    }
    expect(getRecipeBehavior('spritesheet')).toBe(builtIn);
    expect(getWorkflowView('spritesheet')).toBe(builtInView);
    expect(getRecipeBackground('spritesheet')).toBeDefined();
    expect(getRecipePolicy('spritesheet')).toBe(RECIPE_POLICIES.spritesheet);
    const styles = getRecipeBehavior('styles')!;
    expect(() => replaceWorkflowDefinition(styles)).toThrow(/not a replaceable/);
  });
});
