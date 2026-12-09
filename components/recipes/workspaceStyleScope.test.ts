import { describe, expect, it } from 'vitest';

import {
  createWorkspaceStyleCollection,
  setStyleCategoryLinked,
  setStylePackLinked,
  suggestWorkspaceProjectPacks,
} from './workspaceStyleScope';

describe('workspaceStyleScope', () => {
  it('suggests project packs by name and edits pack and category links', () => {
    const packs = [
      { id: 'fixture_ac', name: 'Project Atlas', project: { name: 'Project Atlas' } },
      { id: 'fixture_ad', name: 'Project Beacon Jam', project: { name: 'Project Beacon' } },
      { id: 'fixture_a', name: 'Photography' },
    ];
    expect(suggestWorkspaceProjectPacks('Project Atlas biomes', packs).map((p) => p.id)).toEqual([
      'fixture_ac',
    ]);
    expect(suggestWorkspaceProjectPacks('Project Beacon The Game', packs).map((p) => p.id)).toEqual(
      ['fixture_ad'],
    );
    expect(suggestWorkspaceProjectPacks('Flagstone', packs)).toEqual([]);

    const categories = ['1. Biomes', '2. Characters'];
    const single = { packId: 'fixture_ac', presetId: 'SPYG-009' };
    const whole = setStylePackLinked([single], 'fixture_ac', true);
    expect(whole).toEqual([single, { packId: 'fixture_ac' }]);
    const narrowed = setStyleCategoryLinked(whole, 'fixture_ac', categories, '1. Biomes', false);
    expect(narrowed).toEqual([single, { packId: 'fixture_ac', category: '2. Characters' }]);
    expect(setStyleCategoryLinked(narrowed, 'fixture_ac', categories, '1. Biomes', true)).toEqual(
      whole,
    );

    expect(createWorkspaceStyleCollection([], { title: 'T', description: 'D' })).toBeNull();
    expect(
      createWorkspaceStyleCollection(narrowed, { title: 'T', description: 'D' })?.entries.map(
        (entry) => [entry.kind, entry.categoryName ?? entry.presetId],
      ),
    ).toEqual([
      ['preset', 'SPYG-009'],
      ['category', '2. Characters'],
    ]);
  });
});
