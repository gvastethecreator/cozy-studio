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
      { id: 'fixture_pack', name: 'Project Atlas', project: { name: 'Project Atlas' } },
      { id: 'fixture_pack', name: 'Project Beacon Jam', project: { name: 'Project Beacon' } },
      { id: 'fixture_pack', name: 'Photography' },
    ];
    expect(suggestWorkspaceProjectPacks('Project Atlas biomes', packs).map((p) => p.id)).toEqual([
      'fixture_pack',
    ]);
    expect(suggestWorkspaceProjectPacks('Project Beacon The Game', packs).map((p) => p.id)).toEqual([
      'fixture_pack',
    ]);
    expect(suggestWorkspaceProjectPacks('Flagstone', packs)).toEqual([]);

    const categories = ['1. Biomes', '2. Characters'];
    const single = { packId: 'fixture_pack', presetId: 'SPYG-009' };
    const whole = setStylePackLinked([single], 'fixture_pack', true);
    expect(whole).toEqual([single, { packId: 'fixture_pack' }]);
    const narrowed = setStyleCategoryLinked(whole, 'fixture_pack', categories, '1. Biomes', false);
    expect(narrowed).toEqual([single, { packId: 'fixture_pack', category: '2. Characters' }]);
    expect(setStyleCategoryLinked(narrowed, 'fixture_pack', categories, '1. Biomes', true)).toEqual(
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
