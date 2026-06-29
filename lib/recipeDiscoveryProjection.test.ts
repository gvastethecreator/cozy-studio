import { describe, expect, it } from 'vite-plus/test';

import {
  createRecipeDiscoveryProjection,
  createRecipesGridProjection,
  searchRecipeDiscoveryProjection,
} from './recipeDiscoveryProjection';
import { RECIPE_DISCOVERY_CATALOG } from './recipeCatalog';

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

  it('keeps Character Lab alias cards out of the Recipes grid', () => {
    const projection = createRecipesGridProjection(RECIPE_DISCOVERY_CATALOG);

    expect(projection.entries.some((entry) => entry.id === 'character-variants')).toBe(false);
  });
});
