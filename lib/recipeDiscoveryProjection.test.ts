import { describe, expect, it } from 'vitest';
import type { CodeExtensionListWorkflow } from '../packages/shared/src/extensionApi/api';
import { setExtensionRecipes } from './recipeIds';

import {
  createRecipeDiscoveryProjection,
  createRecipesGridProjection,
  searchRecipeDiscoveryProjection,
  groupRecipeDiscoveryEntries,
} from './recipeDiscoveryProjection';
import { RECIPE_DISCOVERY_CATALOG } from './recipeCatalog';
import { registerDisabledWorkflowModules } from './workflowModuleState';

describe('recipeDiscoveryProjection', () => {
  it('keeps aliases as discovery entries without creating recipe modules', () => {
    const projection = createRecipeDiscoveryProjection(RECIPE_DISCOVERY_CATALOG);

    expect(projection.entries.find((entry) => entry.id === 'character-sprites')).toMatchObject({
      isAlias: true,
      routeAliasId: 'character-sprites',
    });
  });

  it('searches modules and aliases through one discovery contract', () => {
    expect(searchRecipeDiscoveryProjection({ query: 'sprites' }).map((entry) => entry.id)).toEqual(
    );
    expect(
      searchRecipeDiscoveryProjection({ task: 'sprite_sheet' }).map((entry) => entry.id),
  });

  it('groups all Character workflows identically in the Recipes grid and picker', () => {
    const projection = createRecipesGridProjection(RECIPE_DISCOVERY_CATALOG);

    const groups = groupRecipeDiscoveryEntries(projection.entries);
    expect(groups).toEqual(groupRecipeDiscoveryEntries(createRecipeDiscoveryProjection().entries));
    expect(
    ).toEqual([
      'character-poses',
      'character-sprites',
      'character-scenes',
      'character-variants',
      'character-transforms',
    ]);
    expect(groups.flatMap((group) => group.entries)).toHaveLength(
      RECIPE_DISCOVERY_CATALOG.length - 1,
    );
    expect(createRecipeDiscoveryProjection().entries.some((entry) => entry.id === 'styles')).toBe(
      false,
    );
    expect(groups.map((group) => group.label)).toEqual([
      'Create & Edit',
      'Character',
      'Camera & Story',
      'Animation',
      'Game Assets',
    ]);
    expect(
      searchRecipeDiscoveryProjection({ query: 'Camera & Story' }).map((entry) => entry.id),
  });

  it('hides disabled modules and aliases unless an enabled extension owns the workflow', () => {
    const workflows = [
    ] as CodeExtensionListWorkflow[];
    try {
      const ids = createRecipesGridProjection().entries.map((entry) => entry.id);
      expect(ids).not.toContain('styles');

      setExtensionRecipes([{ state: 'enabled', workflows }]);
      const active = createRecipesGridProjection().entries.map((entry) => entry.id);
      expect(active).not.toContain('character-sprites');
      setExtensionRecipes([{ state: 'disabled', workflows }]);
      expect(
      ).toBe(false);
    } finally {
      setExtensionRecipes([]);
      registerDisabledWorkflowModules([]);
    }
  });
});
