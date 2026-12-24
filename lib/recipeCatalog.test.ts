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
    expect(RECIPE_CATALOG.map((recipe) => recipe.id)).toEqual(['styles']);
    expect(RECIPE_DISCOVERY_CATALOG).toEqual(RECIPE_CATALOG);
    expect(RECIPE_CATALOG.find((recipe) => recipe.id === 'styles')).toMatchObject({
      title: 'STYLES',
      description: 'Browse and apply styles, or generate style-card assets.',
      defaultTask: 'image_generate',
      supportedTasks: ['image_generate', 'image_edit', 'style_preset_card'],
      supportedProviders: [
        'codex',
        'chatgpt',
        'grok',
        'google',
        'antigravity',
        'neon',
        'openai',
        'dry_run',
      ],
      parameterGroups: ['identity', 'application', 'visual-dna'],
      requiredParameterIds: ['presetId', 'presetName'],
    });
  });

  it('searches recipes by task, provider, text, and parameter', () => {
    expect(searchRecipeCatalog({ task: 'sprite_sheet' })).toEqual([]);
    expect(searchRecipeCatalog({ task: 'style_preset_card' })).toEqual(RECIPE_CATALOG);
    expect(searchRecipeCatalog({ providerId: 'dry_run' })).toHaveLength(RECIPE_CATALOG.length);
    expect(searchRecipeCatalog({ providerId: 'grok' }).map((recipe) => recipe.id)).toEqual([
      'styles',
    ]);
    expect(searchRecipeCatalog({ query: 'Transfer' })).toEqual(RECIPE_CATALOG);
    expect(searchRecipeCatalog({ parameterId: 'presetId' })).toEqual(RECIPE_CATALOG);
    expect(searchRecipeCatalog({ parameterId: 'missing' })).toEqual([]);
  });
});
