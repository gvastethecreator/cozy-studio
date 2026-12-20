import { describe, expect, it } from 'vitest';
import type { CodeExtensionListItem } from '../packages/shared/src/extensionApi/api';
import { setExtensionRecipes } from './recipeIds';
import { resolveRecipeAliasHashSegment, resolveRecipeRouteHashSegment } from './recipeAliases';
import { getRecipeShellTitle } from './recipeShellMetadata';
import { getActiveRecipeIndicator } from './activeRecipeIndicator';

import {
  createRecipeDiscoveryProjection,
  searchRecipeDiscoveryProjection,
  groupRecipeDiscoveryEntries,
  workflowDiscoveryEntries,
} from './recipeDiscoveryProjection';
import { RECIPE_DISCOVERY_CATALOG } from './recipeCatalog';

describe('recipeDiscoveryProjection', () => {
  it('keeps Styles outside workflow discovery and search', () => {
    expect(createRecipeDiscoveryProjection().entries).toEqual([]);
    expect(searchRecipeDiscoveryProjection({ query: 'styles' })).toEqual([]);
    const catalog = createRecipeDiscoveryProjection(RECIPE_DISCOVERY_CATALOG);
    expect(
      searchRecipeDiscoveryProjection({ query: 'styles', task: 'image_generate' }, catalog),
    ).toEqual(RECIPE_DISCOVERY_CATALOG);
    expect(searchRecipeDiscoveryProjection({ task: 'sprite_sheet' }, catalog)).toEqual([]);
  });

  it('lists and groups only the workflows and aliases declared by an enabled owner', () => {
    const labels = {
      en: { title: 'Studio', description: 'Build a scene' },
      es: { title: 'Taller', description: 'Crea una escena' },
    };
    const views = ['pose', 'walk', 'scene', 'outfit', 'effect'].map((mode) => ({
      alias: 'fixture-' + mode,
      mode,
      labels,
      card: 'assets/' + mode + '.webp',
    }));
    const owner = {
      id: 'example.workshop',
      state: 'enabled',
      workflows: [
        { recipeId: 'fixture-game', labels, category: 'game-assets' },
        { recipeId: 'fixture-story', labels, category: 'story', icon: 'clock' },
        { recipeId: 'fixture-create', labels, category: 'create' },
        { recipeId: 'fixture-animation', labels, category: 'animation' },
        {
          recipeId: 'fixture-studio',
          category: 'character',
          labels,
          aliases: views.map((view) => view.alias),
          views,
        },
      ],
    } as CodeExtensionListItem;
    const cards = () => workflowDiscoveryEntries([owner], 'es', (id, path) => id + '/' + path);
    try {
      expect(workflowDiscoveryEntries([], 'en', () => '')).toEqual([]);
      setExtensionRecipes([owner]);
      const active = cards();
      const groups = groupRecipeDiscoveryEntries(active);
      expect(groups.map((group) => group.label)).toEqual([
        'Create & Edit',
        'Character',
        'Camera & Story',
        'Animation',
        'Game Assets',
      ]);
      const studio = [
        'fixture-studio',
        'fixture-pose',
        'fixture-walk',
        'fixture-scene',
        'fixture-outfit',
        'fixture-effect',
      ];
      expect(groups.map((group) => group.entries.map((entry) => entry.id))).toEqual([
        ['fixture-create'],
        studio,
        ['fixture-story'],
        ['fixture-animation'],
        ['fixture-game'],
      ]);
      expect(
        active.filter((card) => card.targetRecipeId === 'fixture-studio').map((card) => card.id),
      ).toEqual(studio);
      expect(active.find((card) => card.id === 'fixture-studio')).toMatchObject({
        routeAliasId: null,
      });
      expect(createRecipeDiscoveryProjection().entries).toEqual([]);
      expect(active.find((card) => card.id === 'fixture-pose')).toMatchObject({
        routeAliasId: 'fixture-pose',
        title: 'Taller',
        description: 'Crea una escena',
        cardUrl: 'example.workshop/assets/pose.webp',
      });
      expect(active.filter((card) => card.id === 'fixture-story')).toEqual([
        expect.objectContaining({ kind: 'extension', icon: 'clock', title: 'Taller' }),
      ]);
      expect(getRecipeShellTitle('fixture-story')).toBe('Studio');
      expect(getActiveRecipeIndicator('fixture-story')).toMatchObject({
        title: 'Studio',
        summary: 'Build a scene',
      });
      expect(resolveRecipeRouteHashSegment('fixture-studio', 'fixture-pose')).toBe('fixture-pose');
      expect(resolveRecipeAliasHashSegment('fixture-studio/pose')).toMatchObject({
        id: 'fixture-pose',
      });
      expect(resolveRecipeAliasHashSegment('fixture-undeclared')).toBeNull();
      owner.state = 'disabled';
      setExtensionRecipes([owner]);
      expect(cards()).toEqual([]);
      expect(resolveRecipeAliasHashSegment('fixture-pose')).toBeNull();
    } finally {
      setExtensionRecipes([]);
    }
  });
});
