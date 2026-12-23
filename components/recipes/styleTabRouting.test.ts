import { describe, expect, it } from 'vitest';

import {
  getStyleCollectionIdFromTabId,
  getStyleCollectionTabId,
  getStyleTabHash,
  normalizeStyleTabId,
  readStyleTabIdFromHash,
  ALL_STYLE_CARDS_TAB_ID,
  STYLE_RECIPE_HASH_PREFIX,
  type StyleTabRouteOptions,
} from './styleTabRouting';

const routeOptions = {
  favoritesPackId: 'favorites',
  runtimePackIds: ['fixture_a', 'fixture_d'],
  specialTabIds: ['all_categories', 'all_cards'],
  familyIds: ['worlds'],
  userStylePackId: 'user_styles',
} satisfies StyleTabRouteOptions;

describe('styleTabRouting', () => {
  it('opens empty, old and unknown routes on every style', () => {
    for (const tab of [null, '', 'landing', 'packs', 'missing_pack', 'family/removed'])
      expect(normalizeStyleTabId(tab, routeOptions)).toBe(ALL_STYLE_CARDS_TAB_ID);
    expect(normalizeStyleTabId('family/worlds', routeOptions)).toBe('family/worlds');
  });

  it('preserves source pack, personal, and favorites route ids', () => {
    expect(normalizeStyleTabId('fixture_d', routeOptions)).toBe('fixture_d');
    expect(normalizeStyleTabId('user_styles', routeOptions)).toBe('user_styles');
    expect(normalizeStyleTabId('favorites', routeOptions)).toBe('favorites');
  });

  it('preserves special style browser route ids', () => {
    expect(normalizeStyleTabId('all_categories', routeOptions)).toBe('all_categories');
    expect(normalizeStyleTabId('all_cards', routeOptions)).toBe('all_cards');
    expect(getStyleTabHash('all_cards', routeOptions)).toBe('recipes/all_cards');
  });

  it('preserves collection route ids without requiring source pack membership', () => {
    expect(getStyleCollectionTabId('analog_film_process')).toBe('collection/analog_film_process');
    expect(getStyleCollectionIdFromTabId('collection/analog_film_process')).toBe(
      'analog_film_process',
    );
    expect(normalizeStyleTabId('collection/analog_film_process', routeOptions)).toBe(
      'collection/analog_film_process',
    );
  });

  it('reads style route hashes and strips trailing slash/query fragments', () => {
    expect(readStyleTabIdFromHash('#recipes', routeOptions)).toBeNull();
    expect(readStyleTabIdFromHash('#recipes/', routeOptions)).toBeNull();
    expect(readStyleTabIdFromHash('#recipes/fixture_d?x=1', routeOptions)).toBe('fixture_d');
    expect(readStyleTabIdFromHash('#recipes/collection/analog_film_process/', routeOptions)).toBe(
      'collection/analog_film_process',
    );
    expect(readStyleTabIdFromHash('#other/fixture_d', routeOptions)).toBeNull();
  });

  it('writes normalized route hashes', () => {
    expect(getStyleTabHash('fixture_d', routeOptions)).toBe('recipes/fixture_d');
    expect(getStyleTabHash('collection/analog_film_process', routeOptions)).toBe(
      'recipes/collection/analog_film_process',
    );
    expect(getStyleTabHash('unknown', routeOptions)).toBe(
      `${STYLE_RECIPE_HASH_PREFIX}/${ALL_STYLE_CARDS_TAB_ID}`,
    );
  });
});
