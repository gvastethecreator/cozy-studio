import { describe, expect, it } from 'vitest';

import { buildStyleSearchFilters, STYLE_SEARCH_TASK_FILTERS } from './styleSearchProjection';
import {
  resolveStylePresetCatalogSearchPackIds,
  searchStylePresetCatalogIndex,
} from './stylePresetManifests';

describe('styleSearchProjection', () => {
  it('normalizes filters and plans pack loading from manifest summaries', () => {
    const filters = buildStyleSearchFilters({
      query: '  ink  ',
      packId: '',
      task: ' image_generate ',
      limit: 1,
    });

    expect(filters).toEqual({
      query: 'ink',
      packId: undefined,
      categoryId: undefined,
      categoryName: undefined,
      domain: undefined,
      tag: undefined,
      task: 'image_generate',
      limit: 1,
    });
    expect(
      resolveStylePresetCatalogSearchPackIds({
        packSummaries: [
          { id: 'fixture_pack', name: 'Pack 1', presetCount: 1 },
          { id: 'fixture_pack', name: 'Pack 2', presetCount: 10 },
        ],
        filters,
      }),
    ).toEqual(['fixture_pack', 'fixture_pack']);
    expect(STYLE_SEARCH_TASK_FILTERS.map((filter) => filter.id)).toContain('style_preset_card');
  });

  it('projects loaded search-index results through the same filter contract', () => {
    const results = searchStylePresetCatalogIndex(
      {
        packs: [{ id: 'fixture_pack', name: 'Pack 1', presetCount: 2 }],
        totalPresetCount: 2,
        presets: [
          {
            id: 'SPXA-001',
            name: 'Ink Study',
            ref: 'fixture_pack/SPXA-001.yaml',
            packId: 'fixture_pack',
            packName: 'Pack 1',
            categoryId: 'ink',
            categoryName: 'Ink',
            tags: ['ink'],
            supportedTasks: ['image_generate'],
            searchableText: 'spxa-001 ink study ink',
          },
          {
            id: 'SPXA-002',
            name: 'Oil Study',
            ref: 'fixture_pack/SPXA-002.yaml',
            packId: 'fixture_pack',
            packName: 'Pack 1',
            categoryId: 'paint',
            categoryName: 'Paint',
            tags: ['paint'],
            supportedTasks: ['image_edit'],
            searchableText: 'spxa-002 oil study paint',
          },
        ],
      },
      buildStyleSearchFilters({ query: 'ink', task: 'image_generate' }),
    );

    expect(results.map((result) => result.id)).toEqual(['SPXA-001']);
  });
});
