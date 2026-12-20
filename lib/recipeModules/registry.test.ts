import { describe, expect, it } from 'vitest';

import { getRecipePolicy, RECIPE_POLICIES } from '../../packages/shared/src/recipePolicies';
import { REGISTERED_RECIPE_IDS, isStoredRecipeId, setExtensionRecipes } from '../recipeIds';
import { getRecipeBackground, getRecipeReferenceRules } from './composerRules';
import {
  getRecipeBehavior,
  getRecipeModule,
  getRecipeComposerLayout,
  listRecipeModules,
  getRecipeOutputFidelity,
  isRecipeUiOnly,
} from './registry';
import type { CodeExtensionListWorkflow } from '../../packages/shared/src/extensionApi/api';
import { composerRequirement } from '../composerOptionLabels';
import { isRecipeEnabled } from '../workflowModuleState';
import { DEFAULT_GENERATION_CONFIG } from '../../constants';
import { buildGenerationTaskSpecFromRecipe, resolveRecipeVariationScope } from './taskSpec';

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
    expect(REGISTERED_RECIPE_IDS).toEqual(['styles']);
    expect(getRecipeBehavior(null)).toBeNull();
    expect(resolveRecipeVariationScope({ recipeId: null })).toBe('open');
    expect(
      resolveRecipeVariationScope({
        recipeId: 'styles',
        recipeParams: { styleReferenceMode: 'preserve' },
      }),
    ).toBe('details');
  });

  it('uses the enabled manifest for a stored id without registering a core module', () => {
    const recipeId = 'example.fixture-workflow/board';
    const en = { title: 'Board', single: 'Draw scene', many: 'Draw scenes', edit: 'Edit' };
    const trackedAction = { en, es: { ...en, many: 'Dibujar escenas' } };
    const workflow: CodeExtensionListWorkflow = {
      recipeId,
      labels: { en: { title: 'Board', description: 'Draw a board' } },
      paramsVersion: 1,
      parameters: 'board.json',
      schema: { type: 'object' },
      tasks: { default: 'image_generate', supported: ['image_generate'] },
      references: { max: 2 },
      variation: 'none',
      mcp: 'ui-only',
      composer: { dock: 'studio', trackedAction, sourceRequired: { en: 'Choose a source' } },
      output: { fidelity: 'source', sheetFill: true },
    };
    try {
      setExtensionRecipes([{ state: 'enabled', workflows: [workflow] }]);
      expect(getRecipeModule(recipeId)).toBeNull();
      expect(getRecipePolicy(recipeId)).toEqual({});
      expect(getRecipeComposerLayout(recipeId).trackedAction).toEqual(trackedAction);
      expect(getRecipeReferenceRules(recipeId)?.maxReferences).toBe(2);
      expect(getRecipeBackground(recipeId)?.usesSheetFill?.({})).toBe(true);
      expect(getRecipeOutputFidelity(recipeId)).toBe('source');
      expect(resolveRecipeVariationScope({ recipeId })).toBe('none');
      expect(composerRequirement({ recipeId, referenceCount: 0 })).toMatchObject({
        field: 'source',
        message: 'Choose a source',
      });
      expect(composerRequirement({ recipeId, referenceCount: 1, prompt: 'a courier' })).toBeNull();
      expect(isRecipeUiOnly(recipeId)).toBe(true);
      setExtensionRecipes([
        {
          state: 'enabled',
          workflows: [
            {
              ...workflow,
              schema: {
                type: 'object',
                additionalProperties: false,
                properties: { role: { type: 'string' } },
              },
              output: {
                backgroundRules: [
                  { when: { role: 'element' }, background: 'transparent', ifUnset: true },
                ],
              },
            },
          ],
        },
      ]);
      for (const role of ['element', 'background']) {
        const spec = buildGenerationTaskSpecFromRecipe({
          id: 'fixture',
          providerId: 'google',
          config: { ...DEFAULT_GENERATION_CONFIG, recipeId, recipeParams: { role } },
        });
        expect(spec.output.background).toBe(role === 'element' ? 'transparent' : 'auto');
      }
      setExtensionRecipes([
        { state: 'enabled', workflows: [{ ...workflow, composer: { dock: 'workflow' } }] },
      ]);
      expect(getRecipeComposerLayout(recipeId).trackedAction).toBeUndefined();
      setExtensionRecipes([{ state: 'disabled', workflows: [workflow] }]);
      expect(isRecipeEnabled(recipeId)).toBe(false);
      expect(getRecipeReferenceRules(recipeId)).toBeUndefined();
      expect(getRecipeBackground(recipeId)).toBeUndefined();
      expect(getRecipeOutputFidelity(recipeId)).toBe('standard');
      expect(resolveRecipeVariationScope({ recipeId })).toBe('open');
      expect(composerRequirement({ recipeId, referenceCount: 0 })?.field).toBe('prompt');
    } finally {
      setExtensionRecipes([]);
    }
    expect(isStoredRecipeId(recipeId)).toBe(true);
    expect(getRecipeBehavior(recipeId)).toBeNull();
    expect(getRecipeComposerLayout(recipeId).trackedAction).toBeUndefined();
  });
});
