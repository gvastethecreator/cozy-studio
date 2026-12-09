import { createStyleBrowserProcessedData } from './styleBrowserRenderPlan';
import { afterEach, describe, expect, it } from 'vitest';
import { registerInstalledStylePacks } from '../../lib/installedStylePacks';
import type { ExtensionManifest } from '../../packages/shared/src/extensions';
import { buildRecipeProviderDirectives, getRecipeModule } from '../../lib/recipeModules';
import { buildStylePromptText } from './stylePromptText';
import {
  createDefaultStyleLayerFieldControls,
  createSelectedStylesGenerationPlan,
  type SelectedStyleSlot,
} from './styleLayerComposer';
import {
  composeStyleRuntimePacksFromManifests,
  validateStyleManifestGraph,
} from './stylePresetManifests';
import { getStyleCategoryDisplayName } from './styles/collections/categoryDisplayNames';

const slot: SelectedStyleSlot = {
  preset: {
    id: 'fixture',
    name: 'Forbidden motel scene',
    displayName: 'Forbidden shrine scene',
    styleAnchors: ['Forbidden character'],
    category: 'Forbidden city',
    style: {
      aesthetic: 'Broad ink masses',
      subject_treatment: 'Clear contours',
      color_and_tone: 'Two separated values',
      lighting_and_shadow: 'Compact shadow shapes',
      texture_and_material: 'Dry marks',
      camera_and_composition: 'Forbidden overhead camera',
      atmosphere_and_mood: 'Quiet rhythm',
      rendering_and_quality: 'Selective detail',
      creative_brief: 'Forbidden shrine with a knight',
    },
  },
  packId: 'fixture-pack',
  packName: 'Forbidden battlefield',
  strength: 0.75,
};

function providerDirectives(recipeParams: Record<string, unknown>) {
  return buildRecipeProviderDirectives(getRecipeModule('styles')!, recipeParams)!;
}

function providerText(recipeParams: Record<string, unknown>) {
  return JSON.stringify(providerDirectives(recipeParams));
}

function visualDna(value: SelectedStyleSlot) {
  const plan = createSelectedStylesGenerationPlan({ slots: [value], hasReferenceImages: false });
  if (!plan) throw new Error('Fixture should have active fields');
  return JSON.stringify(
    providerDirectives(plan.recipeParams).sections.find(
      (section) => section.title === 'Visual DNA',
    ),
  );
}

describe('curation end-to-end boundaries', () => {
  it('keeps provider Visual DNA invariant under renaming and catalogue relocation', () => {
    const renamed = {
      ...slot,
      packName: 'Other metadata',
      preset: {
        ...slot.preset,
        name: 'Other name',
        displayName: 'Other label',
        category: 'Other category',
        styleAnchors: ['Other alias'],
      },
    };
    expect(visualDna(slot)).toBe(visualDna(renamed));
    expect(visualDna(slot)).toContain('Forbidden overhead camera'); // Active DNA is not silently rewritten.
  });

  it('keeps camera in explicit reinterpretation, without mutating saved masks', () => {
    const source = { ...slot, fieldControls: createDefaultStyleLayerFieldControls() };
    const before = JSON.stringify(source);
    const preserved = createSelectedStylesGenerationPlan({
      slots: [source],
      hasReferenceImages: true,
    });
    const reinterpreted = createSelectedStylesGenerationPlan({
      slots: [source],
      hasReferenceImages: true,
      referenceMode: 'reinterpret',
    });
    expect(providerText(preserved!.recipeParams)).not.toContain('Forbidden overhead camera');
    expect(providerText(reinterpreted!.recipeParams)).toContain('Forbidden overhead camera');
    expect(JSON.stringify(source)).toBe(before);
  });

  it('does not dispatch empty layers or their negative rules', () => {
    const fieldControls = createDefaultStyleLayerFieldControls();
    Object.values(fieldControls).forEach((control) => {
      control.enabled = false;
    });
    expect(
      createSelectedStylesGenerationPlan({
        slots: [{ ...slot, fieldControls }],
        hasReferenceImages: false,
      }),
    ).toBeNull();
    const cameraOnly = { ...fieldControls, cameraComposition: { enabled: true, weight: 1 } };
    expect(
      createSelectedStylesGenerationPlan({
        slots: [{ ...slot, fieldControls: cameraOnly }],
        hasReferenceImages: true,
      }),
    ).toBeNull();
  });

  it('copy/use-as-prompt does not turn catalogue aliases into generation instructions', () => {
    const text = buildStylePromptText(slot.preset);
    expect(text).toContain('Broad ink masses');
    for (const value of [
      slot.preset.name,
      slot.preset.displayName!,
      ...slot.preset.styleAnchors!,
      slot.preset.style.creative_brief!,
    ])
      expect(text).not.toContain(value);
  });

  it('does not infer photographic negatives from pack ownership', () => {
    for (const packId of ['fixture_pack_a', 'fixture_pack_b', 'fixture_pack_c']) {
      const plan = createSelectedStylesGenerationPlan({
        slots: [{ ...slot, packId }],
        hasReferenceImages: false,
      });
      expect(plan?.negativePrompt).toBe('');
    }
  });

  it('searches new labels without changing canonical grouping keys', () => {
    const manifest: ExtensionManifest = {
      schemaVersion: 1,
      id: 'example.pack-a',
      kind: 'style-pack',
      version: '1.0.0',
      studio: '>=0.0.0',
      title: 'Fixture Pack',
      files: {
        pack: 'pack.json',
        runtime: 'runtime.json',
        search: 'search.json',
        thumbnails: 'thumbnails.json',
      },
      stylePack: {
        id: 'fixture_pack_a',
        name: 'Fixture Pack',
        description: '',
        presetCount: 1,
        categoryDisplayNames: { '2. Lighting Techniques': 'Light studies' },
      },
      assets: [],
    };
    registerInstalledStylePacks([manifest]);
    const fixture = { ...slot.preset, category: '2. Lighting Techniques' };
    const result = createStyleBrowserProcessedData({
      activePack: {
        id: 'fixture_pack_a',
        name: 'Fixture Pack',
        description: '',
        presets: [fixture],
      },
      currentPackId: 'fixture_pack_a',
      favoritesPackId: 'favorites',
      favoritePresets: [],
      favoriteIds: [],
      searchQuery: 'light studies',
      sortOrder: 'source',
      showFavoritesOnly: false,
      searchTagsForPreset: (preset) => [
        getStyleCategoryDisplayName('fixture_pack_a', preset.category!),
      ],
    });
    expect(Object.keys(result.groups)).toEqual(['2. Lighting Techniques']);
    expect(result.flatPresets.map((preset) => preset.id)).toEqual(['fixture']);
  });

  it('resolves display labels with actual pack ownership, never by preset ID prefixes', () => {
    const manifest: ExtensionManifest = {
      schemaVersion: 1,
      id: 'example.pack-a',
      kind: 'style-pack',
      version: '1.0.0',
      studio: '>=0.0.0',
      title: 'Fixture Pack',
      files: {
        pack: 'pack.json',
        runtime: 'runtime.json',
        search: 'search.json',
        thumbnails: 'thumbnails.json',
      },
      stylePack: {
        id: 'fixture_pack_a',
        name: 'Fixture Pack',
        description: '',
        presetCount: 1,
        categoryDisplayNames: { '2. Lighting Techniques': 'Light studies' },
      },
      assets: [],
    };
    registerInstalledStylePacks([manifest]);
    expect(getStyleCategoryDisplayName('fixture_pack_a', '2. Lighting Techniques')).toBe(
      'Light studies',
    );
    expect(getStyleCategoryDisplayName('unknown', '2. Lighting Techniques')).toBe(
      '2. Lighting Techniques',
    );
  });
});

afterEach(() => {
  registerInstalledStylePacks([]);
});
