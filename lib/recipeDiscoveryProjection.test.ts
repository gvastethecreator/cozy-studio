import { describe, expect, it } from 'vitest';
import type { CodeExtensionListItem } from '../packages/shared/src/extensionApi/api';
import { setExtensionRecipes } from './recipeIds';
import { resolveRecipeAliasHashSegment, resolveRecipeRouteHashSegment } from './recipeAliases';
import { getRecipeShellTitle } from './recipeShellMetadata';
import { getActiveRecipeIndicator } from './activeRecipeIndicator';

import {
  createRecipeDiscoveryProjection,
  createRecipesGridProjection,
  searchRecipeDiscoveryProjection,
  groupRecipeDiscoveryEntries,
  workflowDiscoveryEntries,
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
    const labels = {
      en: { title: 'Studio', description: 'Build a scene' },
      es: { title: 'Taller', description: 'Crea una escena' },
    };
    const owner = {
      id: 'example.workshop',
      state: 'enabled',
      workflows: [
        {
          category: 'character',
          labels,
          aliases: ['character-poses'],
          views: [{ alias: 'character-poses', mode: 'poses', labels, card: 'assets/pose.webp' }],
        },
      ],
    } as CodeExtensionListItem;
    const cards = () => workflowDiscoveryEntries([owner], 'es', (id, path) => id + '/' + path);
    try {
      const ids = createRecipesGridProjection().entries.map((entry) => entry.id);
      expect(ids).not.toContain('styles');

      setExtensionRecipes([owner]);
      const active = cards();
      expect(active.find((card) => card.id === 'character-poses')).toMatchObject({
        routeAliasId: 'character-poses',
        title: 'Taller',
        description: 'Crea una escena',
        cardUrl: 'example.workshop/assets/pose.webp',
      });
      expect(resolveRecipeAliasHashSegment('character-lab/poses')).toMatchObject({
        id: 'character-poses',
      });
      expect(resolveRecipeAliasHashSegment('character-sprites')).toBeNull();
      owner.state = 'disabled';
      setExtensionRecipes([owner]);
      expect(cards().map((card) => card.id)).toEqual(ids);
    } finally {
      setExtensionRecipes([]);
      registerDisabledWorkflowModules([]);
    }
  });
});
