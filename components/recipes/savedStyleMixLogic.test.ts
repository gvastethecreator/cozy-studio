import { describe, expect, it } from 'vitest';

import {
  USER_STYLE_PRESET_SCHEMA_VERSION,
  type UserStylePreset,
} from '../../packages/shared/src/userStyles';
import { resolveSavedStyleMix, selectedStyleSlotsToSavedMixSlots } from './savedStyleMixLogic';
import { createDefaultStyleLayerFieldControls, type SelectedStyleSlot } from './styleLayerComposer';
import type { StyleRuntimePack, StyleRuntimePreset } from './styles/runtimeTypes';
import { USER_STYLE_PACK_ID, USER_STYLE_PACK_NAME } from './userStyleRuntimeAdapter';

function makePreset(id: string, name: string): StyleRuntimePreset {
  return {
    id,
    name,
    category: 'Illustration',
    negativePrompt: 'watermark',
    style: {
      aesthetic: `${name} aesthetic`,
      subject_treatment: 'clear silhouettes',
      color_and_tone: 'warm neutral palette',
      lighting_and_shadow: 'soft key light',
      texture_and_material: 'fine paper grain',
      camera_and_composition: 'balanced medium framing',
      atmosphere_and_mood: 'calm editorial focus',
      rendering_and_quality: 'crisp finish',
    },
  };
}

function makeUserStyle(id: string, name: string, isArchived = false): UserStylePreset {
  return {
    schemaVersion: USER_STYLE_PRESET_SCHEMA_VERSION,
    id,
    name,
    category: 'Custom Styles',
    domain: 'custom',
    tags: [],
    supportedTasks: ['image_generate'],
    visualDna: {
      aesthetic: `${name} aesthetic`,
      subject_treatment: 'clean shapes',
      color_and_tone: 'muted earth tones',
      lighting_and_shadow: 'gentle daylight',
      texture_and_material: 'matte pigment',
      camera_and_composition: 'centered framing',
      atmosphere_and_mood: 'quiet warmth',
      rendering_and_quality: 'sharp detail',
    },
    avoidRules: ['blur'],
    attributes: {},
    assets: {},
    source: null,
    isArchived,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

describe('saved style mix apply logic', () => {
  it('round-trips composer slots and restores installed pack and user styles with controls intact', async () => {
    const presetA = makePreset('fixture.preset-a', 'Charcoal Wash');
    const userPreset = makePreset('user-style-1', 'Custom Pastel');
    const customFields = {
      ...createDefaultStyleLayerFieldControls(),
      lightingShadow: { enabled: false, weight: 0.35 },
      textureMaterial: { enabled: true, weight: 0.6 },
    };

    const originalSlots: SelectedStyleSlot[] = [
      {
        preset: presetA,
        packId: 'example.pack-a',
        packName: 'Example Pack A',
        strength: 0.55,
        enabled: true,
        fieldControls: customFields,
        avoidRulesMode: 'strict',
      },
      {
        preset: userPreset,
        packId: USER_STYLE_PACK_ID,
        packName: USER_STYLE_PACK_NAME,
        strength: 0.85,
        enabled: false,
        fieldControls: createDefaultStyleLayerFieldControls(),
        avoidRulesMode: 'ignore',
      },
    ];

    const savedSlots = selectedStyleSlotsToSavedMixSlots(originalSlots);
    const packA: StyleRuntimePack = {
      id: 'example.pack-a',
      name: 'Example Pack A',
      description: 'Fixture pack A',
      presets: [presetA],
    };

    const resolved = await resolveSavedStyleMix(
      { slots: savedSlots },
      {
        loadRuntimePack: async (packId) => (packId === 'example.pack-a' ? packA : null),
        loadUserStyles: async () => [makeUserStyle('user-style-1', 'Custom Pastel')],
      },
    );

    expect(resolved.missingStyles).toEqual([]);
    expect(resolved.appliedSlots).toHaveLength(2);
    expect(resolved.appliedSlots[0]).toMatchObject({
      packId: 'example.pack-a',
      packName: 'Example Pack A',
      strength: 0.55,
      enabled: true,
      avoidRulesMode: 'strict',
      fieldControls: customFields,
      preset: expect.objectContaining({ id: 'fixture.preset-a', name: 'Charcoal Wash' }),
    });
    expect(resolved.appliedSlots[1]).toMatchObject({
      packId: USER_STYLE_PACK_ID,
      packName: USER_STYLE_PACK_NAME,
      strength: 0.85,
      enabled: false,
      avoidRulesMode: 'ignore',
      preset: expect.objectContaining({ id: 'user-style-1', name: 'Custom Pastel' }),
    });
  });

  it('applies remaining installed styles and reports missing uninstalled styles clearly', async () => {
    const installedPreset = makePreset('fixture.preset-a', 'Charcoal Wash');
    const missingPackPreset = makePreset('fixture.preset-gone', 'Retired Lithograph');
    const archivedUserPreset = makePreset('user-style-archived', 'Old Custom Ink');

    const savedSlots = selectedStyleSlotsToSavedMixSlots([
      {
        preset: installedPreset,
        packId: 'example.pack-a',
        packName: 'Example Pack A',
        strength: 0.7,
        enabled: true,
        fieldControls: createDefaultStyleLayerFieldControls(),
        avoidRulesMode: 'merge',
      },
      {
        preset: missingPackPreset,
        packId: 'example.pack-uninstalled',
        packName: 'Uninstalled Pack',
        strength: 0.5,
        enabled: true,
        fieldControls: createDefaultStyleLayerFieldControls(),
        avoidRulesMode: 'strict',
      },
      {
        preset: archivedUserPreset,
        packId: USER_STYLE_PACK_ID,
        packName: USER_STYLE_PACK_NAME,
        strength: 0.6,
        enabled: true,
        fieldControls: createDefaultStyleLayerFieldControls(),
        avoidRulesMode: 'ignore',
      },
    ]);

    const packA: StyleRuntimePack = {
      id: 'example.pack-a',
      name: 'Example Pack A',
      description: 'Fixture pack A',
      presets: [installedPreset],
    };

    const partial = await resolveSavedStyleMix(
      { slots: savedSlots },
      {
        loadRuntimePack: async (packId) => (packId === 'example.pack-a' ? packA : null),
        loadUserStyles: async () => [makeUserStyle('user-style-archived', 'Old Custom Ink', true)],
      },
    );

    expect(partial.appliedSlots).toHaveLength(1);
    expect(partial.appliedSlots[0]?.preset.id).toBe('fixture.preset-a');
    expect(partial.missingStyles).toEqual([
      {
        presetId: 'fixture.preset-gone',
        presetName: 'Retired Lithograph',
        packId: 'example.pack-uninstalled',
        packName: 'Uninstalled Pack',
      },
      {
        presetId: 'user-style-archived',
        presetName: 'Old Custom Ink',
        packId: USER_STYLE_PACK_ID,
        packName: USER_STYLE_PACK_NAME,
      },
    ]);

    // When every style in the mix is missing, nothing is applied and all missing styles are named.
    const noneInstalled = await resolveSavedStyleMix(
      { slots: savedSlots },
      {
        loadRuntimePack: async () => null,
        loadUserStyles: async () => [],
      },
    );
    expect(noneInstalled.appliedSlots).toEqual([]);
    expect(noneInstalled.missingStyles.map((item) => item.presetName)).toEqual([
      'Charcoal Wash',
      'Retired Lithograph',
      'Old Custom Ink',
    ]);
  });
});
