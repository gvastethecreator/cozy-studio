import type { SavedStyleMix, SavedStyleMixSlot } from '../../packages/shared/src/savedStyleMixes';
import type { UserStylePreset } from '../../packages/shared/src/userStyles';
import { listUserStylePresets } from '../../services/studio-api/userStyles';
import {
  clampStyleStrength,
  normalizeStyleLayerFieldControls,
  type SelectedStyleSlot,
} from './styleLayerComposer';
import { loadStyleRuntimePack } from './stylesData';
import {
  getStyleRuntimePresetDisplayName,
  type StyleRuntimePack,
  type StyleRuntimePreset,
} from './styles/runtimeTypes';
import {
  USER_STYLE_PACK_ID,
  USER_STYLE_PACK_NAME,
  userStylePresetToRuntimePreset,
} from './userStyleRuntimeAdapter';

export interface SavedStyleMixResolvers {
  loadRuntimePack: (packId: string) => Promise<StyleRuntimePack | null>;
  loadUserStyles: () => Promise<UserStylePreset[]>;
}

export interface MissingSavedStyle {
  presetId: string;
  presetName: string;
  packId: string;
  packName: string;
}

export interface ResolvedSavedStyleMix {
  appliedSlots: SelectedStyleSlot[];
  missingStyles: MissingSavedStyle[];
}

export function selectedStyleSlotsToSavedMixSlots(
  slots: readonly SelectedStyleSlot[],
): SavedStyleMixSlot[] {
  return slots.map((slot) => ({
    presetId: slot.preset.id,
    presetName: getStyleRuntimePresetDisplayName(slot.preset),
    packId: slot.packId,
    packName: slot.packName,
    strength: clampStyleStrength(slot.strength),
    enabled: slot.enabled ?? true,
    fieldControls: normalizeStyleLayerFieldControls(slot.fieldControls),
    avoidRulesMode: slot.avoidRulesMode ?? 'merge',
  }));
}

export async function resolveSavedStyleMix(
  mix: Pick<SavedStyleMix, 'slots'>,
  resolvers: SavedStyleMixResolvers,
  options: { maxSlots?: number } = {},
): Promise<ResolvedSavedStyleMix> {
  const needsUserStyles = mix.slots.some((slot) => slot.packId === USER_STYLE_PACK_ID);
  const packIds = Array.from(
    new Set(
      mix.slots.filter((slot) => slot.packId !== USER_STYLE_PACK_ID).map((slot) => slot.packId),
    ),
  );

  const [loadedPacks, loadedUserStyles] = await Promise.all([
    Promise.all(
      packIds.map(async (packId) => {
        try {
          return [packId, await resolvers.loadRuntimePack(packId)] as const;
        } catch {
          return [packId, null] as const;
        }
      }),
    ),
    needsUserStyles
      ? resolvers.loadUserStyles().catch(() => [] as UserStylePreset[])
      : Promise.resolve([] as UserStylePreset[]),
  ]);

  const packsById = new Map<string, StyleRuntimePack | null>(loadedPacks);
  const userPresetsById = new Map<string, StyleRuntimePreset>();
  for (const userStyle of loadedUserStyles) {
    if (userStyle.isArchived) continue;
    userPresetsById.set(userStyle.id, userStylePresetToRuntimePreset(userStyle));
  }

  const appliedSlots: SelectedStyleSlot[] = [];
  const missingStyles: MissingSavedStyle[] = [];

  for (const slot of mix.slots) {
    let preset: StyleRuntimePreset | undefined;
    let packName = slot.packName;

    if (slot.packId === USER_STYLE_PACK_ID) {
      preset = userPresetsById.get(slot.presetId);
      packName = USER_STYLE_PACK_NAME;
    } else {
      const pack = packsById.get(slot.packId) ?? null;
      if (pack) {
        preset = pack.presets.find((candidate) => candidate.id === slot.presetId);
        if (pack.name) packName = pack.name;
      }
    }

    if (!preset) {
      missingStyles.push({
        presetId: slot.presetId,
        presetName: slot.presetName || slot.presetId,
        packId: slot.packId,
        packName: slot.packName,
      });
      continue;
    }

    appliedSlots.push({
      preset,
      packId: slot.packId,
      packName,
      strength: clampStyleStrength(slot.strength),
      enabled: slot.enabled,
      fieldControls: normalizeStyleLayerFieldControls(slot.fieldControls),
      avoidRulesMode: slot.avoidRulesMode,
    });
  }

  const boundedSlots =
    options.maxSlots && options.maxSlots > 0
      ? appliedSlots.slice(0, options.maxSlots)
      : appliedSlots;

  return {
    appliedSlots: boundedSlots,
    missingStyles,
  };
}

export function resolveInstalledSavedStyleMix(
  mix: Pick<SavedStyleMix, 'slots'>,
  options: { maxSlots?: number } = {},
): Promise<ResolvedSavedStyleMix> {
  return resolveSavedStyleMix(
    mix,
    {
      loadRuntimePack: loadStyleRuntimePack,
      loadUserStyles: async () => (await listUserStylePresets()).styles,
    },
    options,
  );
}
