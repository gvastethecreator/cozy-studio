import { describe, expect, it } from 'vitest';

import {
  RECIPE_CATALOG,
  RECIPE_DISCOVERY_CATALOG,
  searchRecipeCatalog,
  validateRecipeCatalog,
} from './recipeCatalog';

describe('recipeCatalog', () => {
  it('materializes UI catalog entries from Recipe Modules without duplicating module descriptions', () => {
    expect(validateRecipeCatalog().errors).toEqual([]);
    expect(RECIPE_CATALOG.find((recipe) => recipe.id === 'styles')).toMatchObject({
      title: 'STYLES',
      description: 'Browse and apply styles, or generate style-card assets.',
      defaultTask: 'image_generate',
      supportedTasks: ['image_generate', 'image_edit', 'style_preset_card'],
      supportedProviders: ['codex', 'chatgpt', 'grok', 'google', 'antigravity', 'dry_run'],
      parameterGroups: ['identity', 'application', 'visual-dna'],
      requiredParameterIds: ['presetId', 'presetName'],
    });
  });

  it('searches recipes by task, provider, text, and parameter', () => {
    expect(searchRecipeCatalog({ providerId: 'dry_run' })).toHaveLength(RECIPE_CATALOG.length);
    expect(searchRecipeCatalog({ providerId: 'grok' }).map((recipe) => recipe.id)).toEqual([
      'styles',
    ]);
    expect(searchRecipeCatalog({ query: 'storyboard' }).map((recipe) => recipe.id)).toEqual([
    ]);
    expect(searchRecipeCatalog({ parameterId: 'presetId' }).map((recipe) => recipe.id)).toEqual([
      'styles',
    ]);
  });

  it('adds Character Lab aliases only to the discovery catalog', () => {
    expect(RECIPE_CATALOG.map((recipe) => recipe.id)).not.toContain('character-sprites');
    expect(
        (recipe) => recipe.id,
      ),
    ).toEqual([
      'character-poses',
      'character-sprites',
      'character-scenes',
      'character-variants',
      'character-transforms',
    ]);
    expect(
      RECIPE_DISCOVERY_CATALOG.find((recipe) => recipe.id === 'character-sprites'),
    ).toMatchObject({
      routeAliasId: 'character-sprites',
      cardImageKey: 'character-sprites',
      defaultTask: 'sprite_sheet',
      defaultParams: expect.objectContaining({ mode: 'spritesheets' }),
    });
  });
});
