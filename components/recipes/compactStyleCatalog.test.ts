import { describe, expect, it } from 'vitest';

import {
  compactStyleMenuTitle,
  compactStyleParentRoute,
  filterCompactStyleCatalog,
  formatCompactStyleStrength,
  groupCompactStylePresetsByCategory,
  listCompactStylePacks,
  mergeCompactStyleSearchIndexes,
  planCompactStyleCatalogPackIds,
  type CompactStyleRoute,
} from './compactStyleCatalog';
import type { StylePresetCatalogSearchIndex } from './stylePresetManifests';

const index: StylePresetCatalogSearchIndex = {
  packs: [
    { id: 'fixture_pack', name: 'Photography', presetCount: 2 },
    { id: 'fixture_pack', name: 'Art', presetCount: 1 },
  ],
  totalPresetCount: 3,
  presets: [
    {
      id: 'SPXA-001',
      name: 'Silver Grain',
      ref: 'fixture_pack/SPXA-001.yaml',
      packId: 'fixture_pack',
      packName: 'Photography',
      categoryId: 'film',
      categoryName: 'Film Stocks',
      tags: [],
      supportedTasks: ['image_generate'],
      searchableText: 'spxa-001 silver grain photography film stocks',
    },
    {
      id: 'SPXA-002',
      name: 'Noir Lighting',
      ref: 'fixture_pack/SPXA-002.yaml',
      packId: 'fixture_pack',
      packName: 'Photography',
      categoryId: 'light',
      categoryName: 'Lighting',
      tags: [],
      supportedTasks: ['image_generate'],
      searchableText: 'spxa-002 noir lighting photography lighting',
    },
    {
      id: 'SPXF-001',
      name: 'Linocut',
      ref: 'fixture_pack/SPXF-001.yaml',
      packId: 'fixture_pack',
      packName: 'Art',
      categoryId: 'print',
      categoryName: 'Print',
      tags: [],
      supportedTasks: ['image_generate'],
      searchableText: 'spxf-001 linocut art print',
    },
  ],
};

describe('compactStyleCatalog', () => {
  it('formats intensity as a percent and keeps pack/category navigation bounded', () => {
    expect(formatCompactStyleStrength(0.75)).toBe('75%');
    expect(
      planCompactStyleCatalogPackIds({
        route: { view: 'packs' },
        query: '',
        packSummaries: index.packs,
      }),
    ).toEqual([]);
    expect(
      planCompactStyleCatalogPackIds({
        route: { view: 'styles', packId: 'fixture_pack', categoryId: 'film' },
        query: '',
        packSummaries: index.packs,
      }),
    ).toEqual(['fixture_pack']);
    expect(
      planCompactStyleCatalogPackIds({
        route: { view: 'all' },
        query: 'grain',
        packSummaries: index.packs,
      }),
    ).toEqual(['fixture_pack', 'fixture_pack']);
    expect(
      compactStyleParentRoute({ view: 'styles', packId: 'fixture_pack', categoryId: 'film' }),
    ).toEqual({
      view: 'categories',
      packId: 'fixture_pack',
    });
  });

  it('filters search, favorites, and category lists from the loaded index', () => {
    const packsRoute: CompactStyleRoute = { view: 'packs' };
    expect(
      filterCompactStyleCatalog({
        index,
        route: packsRoute,
        query: '',
        favorites: ['SPXF-001'],
      }),
    ).toEqual([]);
    expect(
      filterCompactStyleCatalog({
        index,
        route: { view: 'all' },
        query: 'silver',
        favorites: [],
      }).map((item) => item.id),
    ).toEqual(['SPXA-001']);
    expect(
      filterCompactStyleCatalog({
        index,
        route: { view: 'favorites' },
        query: '',
        favorites: ['SPXF-001'],
      }).map((item) => item.id),
    ).toEqual(['SPXF-001']);
    expect(
      filterCompactStyleCatalog({
        index,
        route: { view: 'categories', packId: 'fixture_pack' },
        query: '',
        favorites: [],
      }).map((item) => item.id),
    ).toEqual(['SPXA-001', 'SPXA-002']);
    expect(
      groupCompactStylePresetsByCategory(
        filterCompactStyleCatalog({
          index,
          route: { view: 'categories', packId: 'fixture_pack' },
          query: '',
          favorites: [],
        }),
      ).map((group) => ({ id: group.id, names: group.presets.map((preset) => preset.name) })),
    ).toEqual([
      { id: 'film', names: ['Silver Grain'] },
      { id: 'light', names: ['Noir Lighting'] },
    ]);
    expect(
      compactStyleMenuTitle({
        route: { view: 'categories', packId: 'fixture_pack' },
        query: '',
        resultCount: 0,
        packs: index.packs,
      }),
    ).toBe('Photography');
  });

  it('lists only the workspace project styles on the project route', () => {
    const projectScope = [
      { packId: 'fixture_pack', category: 'Lighting' },
      { packId: 'fixture_pack', presetId: 'SPXF-001' },
      { packId: 'fixture_pack' },
    ];
    expect(
      planCompactStyleCatalogPackIds({
        route: { view: 'project' },
        query: '',
        packSummaries: index.packs,
        projectScope,
      }),
    ).toEqual(['fixture_pack', 'fixture_pack']);
    expect(
      filterCompactStyleCatalog({
        index,
        route: { view: 'project' },
        query: '',
        favorites: [],
        projectScope,
      }).map((item) => item.id),
    ).toEqual(['SPXA-002', 'SPXF-001']);
    expect(compactStyleParentRoute({ view: 'project' })).toEqual({ view: 'packs' });
  });

  it('merges extra user styles without duplicating runtime presets', () => {
    const extra: StylePresetCatalogSearchIndex = {
      packs: [{ id: 'user_styles', name: 'My Styles', presetCount: 1 }],
      totalPresetCount: 2,
      presets: [
        index.presets[0],
        {
          id: 'user-1',
          name: 'Custom Blend',
          ref: 'user_styles/user-1.yaml',
          packId: 'user_styles',
          packName: 'My Styles',
          categoryId: 'custom',
          categoryName: 'Custom',
          tags: [],
          supportedTasks: ['image_generate'],
          searchableText: 'user-1 custom blend',
        },
      ],
    };
    const merged = mergeCompactStyleSearchIndexes(index, extra);
    expect(merged.presets.map((preset) => preset.id)).toEqual([
      'SPXA-001',
      'SPXA-002',
      'SPXF-001',
      'user-1',
    ]);
    expect(listCompactStylePacks(index.packs, extra).map((pack) => pack.id)).toEqual([
      'fixture_pack',
      'fixture_pack',
      'user_styles',
    ]);
  });
});
