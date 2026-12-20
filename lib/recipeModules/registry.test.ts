import { describe, expect, it } from 'vitest';

import { getRecipePolicy, RECIPE_POLICIES } from '../../packages/shared/src/recipePolicies';
import { REGISTERED_RECIPE_IDS, setExtensionRecipes } from '../recipeIds';
import { getWorkflowView } from '../recipeRouteModules';
import { getRecipeBackground, getRecipeReferenceRules } from './composerRules';
import {
  getRecipeBehavior,
  getRecipeModule,
  getRecipeComposerLayout,
  listRecipeModules,
} from './registry';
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
    const recipeId = 'example.fixture-workflow/board';
    const en = { title: 'Board', single: 'Draw scene', many: 'Draw scenes', edit: 'Edit' };
    const trackedAction = { en, es: { ...en, many: 'Dibujar escenas' } };
    const workflow = { recipeId, composer: { dock: 'studio', trackedAction } } as Parameters<
      typeof setExtensionRecipes
    >[0][number]['workflows'][number];
    try {
      setExtensionRecipes([{ state: 'enabled', workflows: [workflow] }]);
      expect(getRecipeModule(recipeId)).toBeNull();
      expect(getRecipeComposerLayout(recipeId).trackedAction).toEqual(trackedAction);
      setExtensionRecipes([
        { state: 'enabled', workflows: [{ ...workflow, composer: { dock: 'workflow' } }] },
      ]);
      expect(getRecipeComposerLayout(recipeId).trackedAction).toBeUndefined();
    } finally {
      setExtensionRecipes([]);
    }
  });

  it('lets a replacement own a module workflow until it is restored', () => {
    const replacement = {
      ...builtIn,
      module: { ...builtIn.module, title: 'Replacement' },
      maxReferences: 1,
      background: undefined,
      view: () => null,
    };
    const restore = replaceWorkflowDefinition(replacement);
    try {
      expect(() => replaceWorkflowDefinition(replacement)).toThrow(/already replaced/);
    } finally {
      restore();
    }
    const styles = getRecipeBehavior('styles')!;
    expect(() => replaceWorkflowDefinition(styles)).toThrow(/not a replaceable/);
  });
});
