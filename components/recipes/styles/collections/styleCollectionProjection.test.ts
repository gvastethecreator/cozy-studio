import { afterEach, describe, expect, it } from 'vitest';

import { registerInstalledStylePacks } from '../../../../lib/installedStylePacks';
import type { ExtensionManifest } from '../../../../packages/shared/src/extensions';
import type { StyleRuntimePack, StyleRuntimePreset } from '../runtimeTypes';
import { STYLE_COLLECTION_FAMILIES, STYLE_COLLECTIONS } from './styleCollectionDefinitions';
import { resolveStyleFamilies } from './styleCollectionFamilies';
import {
  createStyleCollectionRuntimeSummaries,
  createStyleCollectionSourceIndex,
  resolveStyleCollection,
} from './styleCollectionProjection';
import { validateStyleCollections } from './styleCollectionValidation';
import type { StyleCollection } from './styleCollectionTypes';

function preset(id: string, category: string): StyleRuntimePreset {
  return {
    id,
    name: `Preset ${id}`,
    category,
    style: {
      aesthetic: '',
      subject_treatment: '',
      color_and_tone: '',
      lighting_and_shadow: '',
      texture_and_material: '',
      camera_and_composition: '',
      atmosphere_and_mood: '',
      rendering_and_quality: '',
    },
  };
}

function pack(id: string, presets: StyleRuntimePreset[]): StyleRuntimePack {
  return {
    id,
    name: id,
    description: `${id} description`,
    presets,
  };
}

afterEach(() => {
  registerInstalledStylePacks([]);
});

describe('style collection projection', () => {
  it('ships only the Personal family by default and merges declarative collections from installed packs', () => {
    registerInstalledStylePacks([]);
    expect(STYLE_COLLECTION_FAMILIES.map((family) => family.title)).toEqual(['Personal']);
    expect(STYLE_COLLECTIONS.map((collection) => collection.id)).toEqual([
      'my_styles',
      'favorites',
      'recent',
    ]);

    const extA: ExtensionManifest = {
      schemaVersion: 1,
      id: 'example.pack-a',
      kind: 'style-pack',
      version: '1.0.0',
      studio: '>=0.0.0',
      title: 'Pack A',
      files: {
        pack: 'pack.json',
        runtime: 'runtime.json',
        search: 'search.json',
        thumbnails: 'thumbnails.json',
      },
      stylePack: {
        id: 'fixture_pack_a',
        name: 'Pack A',
        description: '',
        presetCount: 1,
        collectionFamilies: [{ id: 'art', title: 'Art', description: '', order: 20 }],
        collections: [
          {
            id: 'shared_art',
            title: 'Shared Art',
            familyId: 'art',
            description: '',
            icon: 'palette',
            order: 10,
            sourcePackIds: ['fixture_pack_a'],
            entries: [{ id: 'entry-a', kind: 'pack', packId: 'fixture_pack_a' }],
          },
        ],
      },
      assets: [],
    };
    const extB: ExtensionManifest = {
      ...extA,
      id: 'example.pack-b',
      title: 'Pack B',
      stylePack: {
        ...extA.stylePack,
        id: 'fixture_pack_b',
        name: 'Pack B',
        collections: [
          {
            ...extA.stylePack.collections![0]!,
            sourcePackIds: ['fixture_pack_b'],
            entries: [{ id: 'entry-b', kind: 'pack', packId: 'fixture_pack_b' }],
          },
        ],
      },
    };
    registerInstalledStylePacks([extA, extB]);
    expect(STYLE_COLLECTION_FAMILIES.map((family) => family.title)).toEqual(['Personal', 'Art']);
    expect(STYLE_COLLECTIONS.find((item) => item.id === 'shared_art')).toMatchObject({
      sourcePackIds: ['fixture_pack_a', 'fixture_pack_b'],
    });
  });

  it('resolves pack, category, preset, query, dedupe, and exclude entries', () => {
    const packs = [
      pack('pack_a', [preset('a-1', 'A'), preset('a-2', 'B')]),
      pack('pack_b', [preset('b-1', 'B'), preset('b-2', 'C')]),
    ];
    const index = createStyleCollectionSourceIndex(packs);
    const collection: StyleCollection = {
      id: 'test_collection',
      title: 'Test Collection',
      familyId: 'test',
      description: 'Test collection',
      icon: 'test',
      order: 1,
      sourcePackIds: ['pack_a', 'pack_b'],
      facets: { workflow: ['image'] },
      entries: [
        { id: 'pack-a', kind: 'pack', packId: 'pack_a' },
        { id: 'pack-b-category', kind: 'category', packId: 'pack_b', categoryName: 'B' },
        { id: 'dedupe-a-1', kind: 'preset', packId: 'pack_a', presetId: 'a-1' },
        {
          id: 'query-c',
          kind: 'query',
          query: { packIds: ['pack_b'], categoryNames: ['C'] },
          displayCategory: 'Display C',
          facetOverrides: { medium: ['test-medium'], technique: ['test-technique'] },
          role: 'cross_link',
        },
        {
          id: 'exclude-a-2',
          kind: 'preset',
          packId: 'pack_a',
          presetId: 'a-2',
          includeMode: 'exclude',
        },
      ],
    };

    const resolved = resolveStyleCollection(collection, index);

    expect(resolved.presets.map((item) => item.presetId)).toEqual(['a-1', 'b-1', 'b-2']);
    expect(resolved.presets.map((item) => item.collectionEntryId)).toEqual([
      'pack-a',
      'pack-b-category',
      'query-c',
    ]);
    expect(resolved.presets[2]).toMatchObject({
      displayCategory: 'Display C',
      facetOverrides: { medium: ['test-medium'], technique: ['test-technique'] },
    });
    expect(resolved.summary).toMatchObject({
      id: 'test_collection',
      facets: { workflow: ['image'] },
      presetCount: 3,
      sourcePackIds: ['pack_a', 'pack_b'],
    });

    expect(createStyleCollectionRuntimeSummaries([collection], packs)).toMatchObject([
      {
        id: 'test_collection',
        presetCount: 3,
        sourcePackIds: ['pack_a', 'pack_b'],
      },
    ]);

    // A category chip counts a style of two collections once.
    const presets = packs.flatMap(({ id, name, presets: items }) =>
      items.map((item) => ({
        id: item.id,
        name: item.name,
        packId: id,
        packName: name,
        categoryName: item.category!,
      })),
    );
    const [family] = resolveStyleFamilies({
      families: [{ id: 'test', title: 'Test', description: '', order: 1 }],
      collections: [
        collection,
        { ...collection, id: 'pack_a_only', entries: [collection.entries[0]] },
        { ...collection, id: 'empty', entries: [{ id: 'none', kind: 'pack', packId: 'gone' }] },
      ],
      index: { packs: [], presets, totalPresetCount: 4 } as never,
      hasStyles: () => true,
    });
    expect([...family.presetIds!]).toEqual(['a-1', 'b-1', 'b-2', 'a-2']);
    expect(family.collections.map(({ id, count }) => [id, count])).toEqual([
      ['test_collection', 3],
      ['pack_a_only', 2],
    ]);
  });

  it('resolves copies as their source until the source pack is present', () => {
    const starter = pack('fixture_starter', [preset('c-1', 'Starter'), preset('c-2', 'Starter')]);
    const copiedFrom = {
      'c-1': { packId: 'pack_a', presetId: 'a-1', category: 'A' },
      'c-2': { packId: 'pack_b', presetId: 'b-1', category: 'B' },
    };
    const collection: StyleCollection = {
      id: 'copies',
      title: 'Copies',
      familyId: 'test',
      description: '',
      icon: 'test',
      order: 1,
      sourcePackIds: ['pack_a', 'pack_b'],
      entries: [
        { id: 'a-category', kind: 'category', packId: 'pack_a', categoryName: 'A' },
        { id: 'b-preset', kind: 'preset', packId: 'pack_b', presetId: 'b-1' },
      ],
    };

    const copiesOnly = resolveStyleCollection(
      collection,
      createStyleCollectionSourceIndex([starter], copiedFrom),
    );
    expect(copiesOnly.presets.map((item) => [item.presetId, item.sourceCategory])).toEqual([
      ['c-1', 'A'],
      ['c-2', 'B'],
    ]);

    const withSourcePack = resolveStyleCollection(
      collection,
      createStyleCollectionSourceIndex([pack('pack_a', [preset('a-1', 'A')]), starter], copiedFrom),
    );
    expect(withSourcePack.presets.map((item) => item.presetId)).toEqual(['a-1', 'c-2']);
  });

  it('rejects collection entries whose pack is absent from its load dependencies', () => {
    const sourceIndex = createStyleCollectionSourceIndex([pack('pack_a', []), pack('pack_b', [])]);
    const collection = {
      id: 'mixed',
      title: 'Mixed',
      familyId: 'family',
      description: '',
      icon: 'layers',
      order: 1,
      sourcePackIds: ['pack_a'],
      entries: [
        { id: 'a', kind: 'pack', packId: 'pack_a' },
        {
          id: 'b',
          kind: 'manual_group',
          entries: [{ id: 'nested', kind: 'pack', packId: 'pack_b' }],
        },
      ],
    } satisfies StyleCollection;

    expect(
      validateStyleCollections({
        families: [{ id: 'family', title: 'Family', description: '', order: 1 }],
        collections: [collection],
        sourceIndex,
      }).map((issue) => issue.code),
    ).toContain('collection_missing_source_pack');
  });
});
