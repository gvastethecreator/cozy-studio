import { describe, expect, it } from 'vitest';

import type { StylePackManifest } from './styles/manifestTypes';
import type { StyleRuntimePack } from './styles/runtimeTypes';
import {
  composeStyleRuntimePacksFromManifests,
  createStylePresetCatalogSearchIndexFromRuntimePacks,
  createStylePresetCatalog,
  createStylePresetCatalogCoverage,
  createStylePackManifests,
  createStylePresetManifests,
  resolveStylePresetCatalogSearchPackIds,
  searchStylePresetCatalogIndex,
  searchStylePresetCatalog,
  toStylePresetManifestRef,
  validateStyleManifestGraph,
} from './stylePresetManifests';
import { loadStylePresetCatalog } from './stylePresetCatalogData';
import {
  GENERATED_STYLE_RUNTIME_PACK_SUMMARIES,
  loadGeneratedStyleRuntimePack,
} from './styleRuntimeData.generated';
import { loadArchivedStylePresetsByIds } from './archivedStylePresets';

describe('stylePresetManifests', () => {
  it('normalizes legacy style packs into granular preset manifests and lightweight pack manifests', () => {
    const packs: StyleRuntimePack[] = [
      {
        id: 'pack-a',
        name: 'Pack A',
        description: 'First pack',
        presets: [
          {
            id: 'preset-a',
            name: 'Preset A',
            category: 'Cinematic',
            negativePrompt: 'text',
            style: {
              aesthetic: 'noir',
              subject_treatment: 'sculptural',
              color_and_tone: 'cool',
              lighting_and_shadow: 'hard',
              texture_and_material: 'glass',
              camera_and_composition: 'centered',
              atmosphere_and_mood: 'quiet',
              rendering_and_quality: 'high',
            },
          },
        ],
      },
    ];

    const packManifests = createStylePackManifests(packs);
    const presetManifests = createStylePresetManifests(packs);

    expect(packManifests).toEqual([
      {
        schemaVersion: 1,
        id: 'pack-a',
        name: 'Pack A',
        description: 'First pack',
        categories: [
          {
            id: 'cinematic',
            name: 'Cinematic',
            presetRefs: ['pack-a/preset-a.yaml'],
          },
        ],
        presetRefs: ['pack-a/preset-a.yaml'],
      },
    ]);
    expect(presetManifests).toEqual([
      expect.objectContaining({
        schemaVersion: 1,
        id: 'preset-a',
        packId: 'pack-a',
        category: 'Cinematic',
        supportedTasks: ['image_generate', 'image_edit', 'style_preset_card'],
        visualDna: packs[0].presets[0].style,
        avoidRules: ['text'],
      }),
    ]);
  });

  it('composes runtime packs from granular manifests', () => {
    const runtimePacks: StyleRuntimePack[] = [
      {
        id: 'pack-a',
        name: 'Pack A',
        description: 'First pack',
        presets: [
          {
            id: 'preset-a',
            name: 'Preset A',
            category: 'Cinematic',
            negativePrompt: 'text, watermark',
            style: {
              aesthetic: 'noir',
              subject_treatment: 'sculptural',
              color_and_tone: 'cool',
              lighting_and_shadow: 'hard',
              texture_and_material: 'glass',
              camera_and_composition: 'centered',
              atmosphere_and_mood: 'quiet',
              rendering_and_quality: 'high',
            },
          },
        ],
      },
    ];

    const packManifests = createStylePackManifests(runtimePacks);
    const presetManifests = createStylePresetManifests(runtimePacks);

    expect(composeStyleRuntimePacksFromManifests(packManifests, presetManifests)).toEqual(
      runtimePacks,
    );
  });

  it('composes runtime category names from pack subcategories instead of stale preset fields', () => {
    const packManifests: StylePackManifest[] = [
      {
        schemaVersion: 1,
        id: 'pack-a',
        name: 'Pack A',
        description: 'First pack',
        categories: [
          {
            id: 'manifest-category',
            name: 'Manifest Category',
            presetRefs: ['pack-a/preset-a.yaml'],
          },
        ],
        presetRefs: ['pack-a/preset-a.yaml'],
      },
    ];
    const presetManifests = createStylePresetManifests([
      {
        id: 'pack-a',
        name: 'Pack A',
        description: 'First pack',
        presets: [
          {
            id: 'preset-a',
            name: 'Preset A',
            category: 'Stale Preset Category',
            style: {
              aesthetic: 'noir',
              subject_treatment: 'sculptural',
              color_and_tone: 'cool',
              lighting_and_shadow: 'hard',
              texture_and_material: 'glass',
              camera_and_composition: 'centered',
              atmosphere_and_mood: 'quiet',
              rendering_and_quality: 'high',
            },
          },
        ],
      },
    ]);

    expect(
      composeStyleRuntimePacksFromManifests(packManifests, presetManifests)[0].presets[0],
    ).toMatchObject({
      id: 'preset-a',
      category: 'Manifest Category',
    });
  });

  it('keeps canonical preset names while exposing display names and style anchors', () => {
    const runtimePacks: StyleRuntimePack[] = [
      {
        id: 'pack-a',
        name: 'Pack A',
        description: 'First pack',
        presets: [
          {
            id: 'preset-a',
            name: 'Scene Locked Title',
            category: 'Cinematic',
            style: {
              aesthetic: 'noir anchor language',
              subject_treatment: 'sculptural',
              color_and_tone: 'cool',
              lighting_and_shadow: 'hard',
              texture_and_material: 'glass',
              camera_and_composition: 'centered',
              atmosphere_and_mood: 'quiet',
              rendering_and_quality: 'high',
            },
          },
        ],
      },
    ];
    const packManifests = createStylePackManifests(runtimePacks);
    const presetManifests = createStylePresetManifests(runtimePacks).map((preset) => ({
      ...preset,
      displayName: 'Reusable Noir System',
      styleAnchors: ['Scene Locked Title', 'source lineage cue'],
    }));
    const composedPacks = composeStyleRuntimePacksFromManifests(packManifests, presetManifests);
    const catalog = createStylePresetCatalog(packManifests, presetManifests);
    const runtimeIndex = createStylePresetCatalogSearchIndexFromRuntimePacks(composedPacks);

    expect(composedPacks[0].presets[0]).toMatchObject({
      name: 'Scene Locked Title',
      displayName: 'Reusable Noir System',
      styleAnchors: ['Scene Locked Title', 'source lineage cue'],
    });
    expect(searchStylePresetCatalog(catalog, { query: 'reusable noir' })[0]).toMatchObject({
      id: 'preset-a',
      name: 'Reusable Noir System',
      sourceName: 'Scene Locked Title',
    });
    expect(searchStylePresetCatalog(catalog, { query: 'source lineage cue' })[0]?.id).toBe(
      'preset-a',
    );
    expect(searchStylePresetCatalogIndex(runtimeIndex, { query: 'scene locked' })[0]).toMatchObject(
      {
        id: 'preset-a',
        name: 'Reusable Noir System',
        sourceName: 'Scene Locked Title',
      },
    );
  });

  it('creates a granular catalog with direct preset and pack lookups', () => {
    const runtimePacks: StyleRuntimePack[] = [
      {
        id: 'pack-a',
        name: 'Pack A',
        description: 'First pack',
        presets: [
          {
            id: 'preset-a',
            name: 'Preset A',
            category: 'Cinematic',
            style: {
              aesthetic: 'noir',
              subject_treatment: 'sculptural',
              color_and_tone: 'cool',
              lighting_and_shadow: 'hard',
              texture_and_material: 'glass',
              camera_and_composition: 'centered',
              atmosphere_and_mood: 'quiet',
              rendering_and_quality: 'high',
            },
          },
        ],
      },
    ];

    const packManifests = createStylePackManifests(runtimePacks);
    const presetManifests = createStylePresetManifests(runtimePacks);
    const catalog = createStylePresetCatalog(packManifests, presetManifests);

    expect(toStylePresetManifestRef('pack-a', 'preset-a')).toBe('pack-a/preset-a.yaml');
    expect(catalog.graph.errors).toEqual([]);
    expect(catalog.presetById.get('preset-a')?.manifest.name).toBe('Preset A');
    expect(catalog.presetById.get('preset-a')?.taxonomy).toEqual(
      expect.objectContaining({
        packId: 'pack-a',
        packName: 'Pack A',
        categoryId: 'cinematic',
        categoryName: 'Cinematic',
        tags: ['pack-a', 'cinematic'],
        hasDefaultImage: true,
      }),
    );
    expect(catalog.packIdByPresetId.get('preset-a')).toBe('pack-a');
    expect(catalog.packById.get('pack-a')?.categories[0]).toEqual(
      expect.objectContaining({
        id: 'cinematic',
        name: 'Cinematic',
        presets: [expect.objectContaining({ id: 'preset-a' })],
      }),
    );
    expect(createStylePresetCatalogCoverage(catalog)).toEqual([
      {
        packId: 'pack-a',
        packName: 'Pack A',
        totalPresets: 1,
        persistedTaxonomy: 1,
        missingTaxonomy: 0,
        withDefaultImage: 1,
        missingDefaultImage: 0,
        categories: 1,
      },
    ]);
  });

  it('searches the granular catalog with compact agent-friendly filters', () => {
    const runtimePacks: StyleRuntimePack[] = [
      {
        id: 'pack-a',
        name: 'Pack A',
        description: 'First pack',
        presets: [
          {
            id: 'preset-a',
            name: 'Preset A',
            category: 'Cinematic',
            domain: 'film',
            style: {
              aesthetic: 'noir pixel grain',
              subject_treatment: 'sculptural',
              color_and_tone: 'cool',
              lighting_and_shadow: 'hard',
              texture_and_material: 'glass',
              camera_and_composition: 'centered',
              atmosphere_and_mood: 'quiet',
              rendering_and_quality: 'high',
            },
          },
          {
            id: 'preset-b',
            name: 'Preset B',
            category: 'Illustration',
            style: {
              aesthetic: 'watercolor',
              subject_treatment: 'soft',
              color_and_tone: 'warm',
              lighting_and_shadow: 'diffuse',
              texture_and_material: 'paper',
              camera_and_composition: 'wide',
              atmosphere_and_mood: 'bright',
              rendering_and_quality: 'high',
            },
          },
        ],
      },
    ];

    const catalog = createStylePresetCatalog(
      createStylePackManifests(runtimePacks),
      createStylePresetManifests(runtimePacks),
    );

    expect(
      searchStylePresetCatalog(catalog, { query: 'pixel' }).map((result) => result.id),
    ).toEqual(['preset-a']);
    expect(
      searchStylePresetCatalog(catalog, {
        packId: 'pack-a',
        tag: 'CINEMATIC',
        task: 'STYLE_PRESET_CARD',
        limit: 1,
      }),
    ).toEqual([
      expect.objectContaining({
        id: 'preset-a',
        ref: 'pack-a/preset-a.yaml',
        categoryId: 'cinematic',
        domain: 'film',
      }),
    ]);
  });

  it('searches runtime-backed catalog index without full manifest data', () => {
    const runtimePacks: StyleRuntimePack[] = [
      {
        id: 'pack-a',
        name: 'Pack A',
        description: 'First pack',
        presets: [
          {
            id: 'preset-a',
            name: 'Preset A',
            category: 'Cinematic',
            domain: 'film',
            negativePrompt: 'watermark, text',
            style: {
              aesthetic: 'noir pixel grain',
              subject_treatment: 'sculptural',
              color_and_tone: 'cool',
              lighting_and_shadow: 'hard',
              texture_and_material: 'glass',
              camera_and_composition: 'centered',
              atmosphere_and_mood: 'quiet',
              rendering_and_quality: 'high',
            },
          },
          {
            id: 'preset-b',
            name: 'Preset B',
            category: 'Illustration',
            style: {
              aesthetic: 'watercolor',
              subject_treatment: 'soft',
              color_and_tone: 'warm',
              lighting_and_shadow: 'diffuse',
              texture_and_material: 'paper',
              camera_and_composition: 'wide',
              atmosphere_and_mood: 'bright',
              rendering_and_quality: 'high',
            },
          },
        ],
      },
    ];

    const index = createStylePresetCatalogSearchIndexFromRuntimePacks(runtimePacks, {
      resolveDefaultImage: (presetId) =>
        presetId === 'preset-a' ? '/assets/preset-a.webp' : undefined,
    });

    expect(
      searchStylePresetCatalogIndex(index, { query: 'pixel' }).map((result) => result.id),
    ).toEqual(['preset-a']);
    expect(
      searchStylePresetCatalogIndex(index, { query: 'watermark' }).map((result) => result.id),
    ).toEqual(['preset-a']);
    expect(
      searchStylePresetCatalogIndex(index, {
        packId: 'pack-a',
        tag: 'cinematic',
        task: 'style_preset_card',
        limit: 1,
      }),
    ).toEqual([
      expect.objectContaining({
        id: 'preset-a',
        ref: 'pack-a/preset-a.yaml',
        categoryId: 'cinematic',
        domain: 'film',
        defaultImage: '/assets/preset-a.webp',
      }),
    ]);
  });

  it('plans catalog search pack loads from visible filter scope', () => {
    const packSummaries = [
      { id: 'pack-a', name: 'Pack A', presetCount: 30 },
      { id: 'pack-b', name: 'Pack B', presetCount: 60 },
      { id: 'pack-c', name: 'Pack C', presetCount: 90 },
    ];

    expect(
      resolveStylePresetCatalogSearchPackIds({ packSummaries, filters: { limit: 80 } }),
    ).toEqual(['pack-a', 'pack-b']);
    expect(
      resolveStylePresetCatalogSearchPackIds({
        packSummaries,
        filters: { packId: 'pack-c', query: 'noir', limit: 80 },
      }),
    ).toEqual(['pack-c']);
    expect(
      resolveStylePresetCatalogSearchPackIds({
        packSummaries,
        filters: { query: 'noir', limit: 80 },
      }),
    ).toEqual(['pack-a', 'pack-b', 'pack-c']);
  });

  it('reports missing preset refs and orphan manifests', () => {
    const validation = validateStyleManifestGraph(
      [
        {
          schemaVersion: 1,
          id: 'pack-a',
          name: 'Pack A',
          description: 'First pack',
          categories: [],
          presetRefs: ['pack-a/missing.yaml'],
        },
      ],
      [
        {
          schemaVersion: 1,
          id: 'orphan',
          packId: 'pack-a',
          name: 'Orphan',
          category: 'General',
          version: 1,
          supportedTasks: ['image_generate'],
          tags: ['pack-a', 'general'],
          visualDna: {
            aesthetic: 'x',
            subject_treatment: 'x',
            color_and_tone: 'x',
            lighting_and_shadow: 'x',
            texture_and_material: 'x',
            camera_and_composition: 'x',
            atmosphere_and_mood: 'x',
            rendering_and_quality: 'x',
          },
          avoidRules: ['watermark'],
          assets: { defaultImage: '/assets/orphan.webp' },
          attributes: { negativePrompt: 'watermark' },
          taxonomy: {
            packId: 'pack-a',
            packName: 'Pack A',
            categoryId: 'general',
            categoryName: 'General',
            tags: ['pack-a', 'general'],
            supportedTasks: ['image_generate'],
            hasDefaultImage: true,
          },
        },
      ],
    );

    expect(validation.valid).toBe(false);
    expect(validation.errors).toEqual([
      'Missing style preset manifest for pack-a: pack-a/missing.yaml',
      'Pack pack-a preset ref is missing from categories: pack-a/missing.yaml',
      'Orphan style preset manifest: pack-a/orphan.yaml',
    ]);
  });

  it('reports pack/category reference drift in lightweight pack manifests', () => {
    const validation = validateStyleManifestGraph(
      [
        {
          schemaVersion: 1,
          id: 'pack-a',
          name: 'Pack A',
          description: 'First pack',
          categories: [
            {
              id: 'cinematic',
              name: 'Cinematic',
              presetRefs: ['pack-a/preset-a.yaml', 'pack-b/preset-b.yaml'],
            },
          ],
          presetRefs: ['pack-a/preset-a.yaml', 'pack-a/preset-a.yaml'],
        },
      ],
      [
        {
          schemaVersion: 1,
          id: 'preset-a',
          packId: 'pack-a',
          name: 'Preset A',
          category: 'Cinematic',
          version: 1,
          supportedTasks: ['image_generate'],
          tags: ['pack-a', 'cinematic'],
          visualDna: {
            aesthetic: 'x',
            subject_treatment: 'x',
            color_and_tone: 'x',
            lighting_and_shadow: 'x',
            texture_and_material: 'x',
            camera_and_composition: 'x',
            atmosphere_and_mood: 'x',
            rendering_and_quality: 'x',
          },
          avoidRules: ['watermark'],
          assets: { defaultImage: '/assets/preset-a.webp' },
          attributes: { negativePrompt: 'watermark' },
          taxonomy: {
            packId: 'pack-a',
            packName: 'Pack A',
            categoryId: 'cinematic',
            categoryName: 'Cinematic',
            tags: ['pack-a', 'cinematic'],
            supportedTasks: ['image_generate'],
            hasDefaultImage: true,
          },
        },
      ],
    );

    expect(validation.valid).toBe(false);
    expect(validation.errors).toEqual([
      'Pack pack-a references preset more than once: pack-a/preset-a.yaml',
      'Pack pack-a category cinematic references preset absent from pack presetRefs: pack-b/preset-b.yaml',
      'Pack pack-a category cinematic references preset outside pack namespace: pack-b/preset-b.yaml',
    ]);
  });

  it('reports manifest contract drift beyond graph references', () => {
    const validation = validateStyleManifestGraph(
      [
        {
          schemaVersion: 1,
          id: 'pack-a',
          name: 'Pack A',
          description: 'First pack',
          categories: [
            {
              id: 'cinematic',
              name: 'Cinematic',
              presetRefs: ['pack-a/preset-a.yaml'],
            },
          ],
          presetRefs: ['pack-a/preset-a.yaml'],
        },
      ],
      [
        {
          schemaVersion: 1,
          id: 'preset-a',
          packId: 'pack-a',
          name: 'Preset A',
          category: 'Cinematic',
          version: 1,
          supportedTasks: ['image_generate'],
          tags: ['pack-a', 'cinematic'],
          visualDna: {} as never,
          avoidRules: [],
          assets: {},
          taxonomy: {
            packId: 'pack-b',
            packName: 'Pack B',
            categoryId: 'illustration',
            categoryName: 'Illustration',
            tags: ['pack-a'],
            supportedTasks: ['image_generate', 'image_edit'],
            hasDefaultImage: false,
          },
        },
      ],
    );

    expect(validation.valid).toBe(false);
    expect(validation.errors).toEqual([
      'Style preset preset-a visualDna.aesthetic is missing or placeholder',
      'Style preset preset-a visualDna.subject_treatment is missing or placeholder',
      'Style preset preset-a visualDna.color_and_tone is missing or placeholder',
      'Style preset preset-a visualDna.lighting_and_shadow is missing or placeholder',
      'Style preset preset-a visualDna.texture_and_material is missing or placeholder',
      'Style preset preset-a visualDna.camera_and_composition is missing or placeholder',
      'Style preset preset-a visualDna.atmosphere_and_mood is missing or placeholder',
      'Style preset preset-a visualDna.rendering_and_quality is missing or placeholder',
      'Style preset preset-a has no avoidRules',
      'Style preset preset-a has empty assets.defaultImage',
      'Style preset preset-a has empty attributes.negativePrompt',
      'Preset preset-a taxonomy packId pack-b does not match pack-a',
      'Preset preset-a taxonomy packName Pack B does not match Pack A',
      'Preset preset-a taxonomy categoryId illustration does not match cinematic',
      'Preset preset-a taxonomy categoryName Illustration does not match Cinematic',
      'Preset preset-a taxonomy supportedTasks drift from manifest',
      'Preset preset-a taxonomy tags drift from manifest',
    ]);
  });

  it('loads current repo from granular manifests without legacy runtime data', async () => {
    const catalog = await loadStylePresetCatalog();
    const recomposedPacks = composeStyleRuntimePacksFromManifests(
      catalog.packManifests,
      catalog.presetManifests,
    );
    // The generated runtime still feeds the card generator and extension builds (ADR 0011).
    const generatedPacks = (
      await Promise.all(
        GENERATED_STYLE_RUNTIME_PACK_SUMMARIES.map((pack) =>
          loadGeneratedStyleRuntimePack(pack.id),
        ),
      )
    ).filter((pack): pack is StyleRuntimePack => pack !== null);
    const runtimeIndex = {
      packs: generatedPacks,
      presetById: new Map(
        generatedPacks.flatMap((pack) =>
          pack.presets.map((preset) => [preset.id, preset] as const),
        ),
      ),
      presetPackIdById: new Map(
        generatedPacks.flatMap((pack) =>
          pack.presets.map((preset) => [preset.id, pack.id] as const),
        ),
      ),
    };
    const composedPresetCount = runtimeIndex.packs.reduce(
      (total, pack) => total + pack.presets.length,
      0,
    );

    expect(catalog.graph.errors).toEqual([]);
    expect(catalog.packManifests).toHaveLength(27);
    expect(catalog.presetManifests).toHaveLength(4258);
    expect(composedPresetCount).toBe(catalog.presetManifests.length);
    expect(
      runtimeIndex.packs.map((pack) => ({
        id: pack.id,
        name: pack.name,
        description: pack.description,
        presetIds: pack.presets.map((preset) => preset.id).sort(),
      })),
    ).toEqual(
      recomposedPacks.map((pack) => ({
        id: pack.id,
        name: pack.name,
        description: pack.description,
        presetIds: pack.presets.map((preset) => preset.id).sort(),
      })),
    );
    expect(runtimeIndex.presetById.get('SPXA-001')?.name).toBeTruthy();
    expect(runtimeIndex.presetPackIdById.get('SPXA-001')).toBe('fixture_pack');
    expect(runtimeIndex.packs.find((pack) => pack.id === 'fixture_pack')?.name).toBe(
      'Medieval Visual Atlas',
    );
    expect(runtimeIndex.presetPackIdById.get('SPXV-001')).toBe('fixture_pack');
    expect(runtimeIndex.presetPackIdById.get('SPXW-001')).toBe('fixture_pack');
    expect(runtimeIndex.presetPackIdById.get('SPXX-001')).toBe('fixture_pack');
    expect(runtimeIndex.presetPackIdById.get('SPXY-001')).toBe('fixture_pack');
    expect(runtimeIndex.presetPackIdById.get('SPXZ-001')).toBe('fixture_pack');
    expect(runtimeIndex.presetPackIdById.get('SPXQ-125')).toBe('fixture_pack');
    expect(runtimeIndex.presetPackIdById.get('SPXL-098')).toBe('fixture_pack');

    const archivedFavorites = await loadArchivedStylePresetsByIds([
      'SPXN-001',
      'SPXO-001',
      'SPXN-124',
      'SPXO-086',
      'SPXN-142',
      'SPXO-081',
    ]);
    const archivedById = new Map(archivedFavorites.map((entry) => [entry.preset.id, entry]));
    expect(archivedFavorites.map((entry) => entry.preset.id)).toEqual([
      'SPXN-001',
      'SPXO-001',
      'SPXN-124',
      'SPXO-086',
    ]);
    expect(archivedById.get('SPXN-124')?.preset.name).toBe('Broken Symmetry');
    expect(archivedById.get('SPXO-086')?.preset.name).toBe('Signalpunk');
    expect(catalog.presetManifests.some((preset) => archivedById.has(preset.id))).toBe(false);
    expect(archivedById.get('SPXN-001')).toMatchObject({
      packId: 'fixture_pack',
      preset: {
        name: 'Fern Quiver',
        style: {
          aesthetic: expect.stringContaining(
            'Fern Quiver acts as a transferable mythic-noir router',
          ),
          subject_treatment: expect.stringContaining(
            "Keep the user's prompt subject, action, and context intact",
          ),
        },
      },
    });
    expect(archivedById.get('SPXO-001')).toMatchObject({
      packId: 'fixture_pack',
      preset: {
        name: 'Garnet Ripple',
        style: {
          aesthetic: expect.stringContaining(
            'Garnet Ripple operates as a portable punk-spectrum router',
          ),
          camera_and_composition: expect.stringContaining('large readable machinery rhythm'),
        },
      },
    });
  }, 120_000);
});
