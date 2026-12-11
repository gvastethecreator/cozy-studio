import { isRecord } from './types';

export const SAVED_STYLE_MIX_SCHEMA_VERSION = 'saved-style-mix/v1' as const;

export const SAVED_STYLE_MIX_FIELD_IDS = [
  'aesthetic',
  'subjectTreatment',
  'colorTone',
  'lightingShadow',
  'textureMaterial',
  'cameraComposition',
  'atmosphereMood',
  'renderingQuality',
] as const;

export const SAVED_STYLE_MIX_AVOID_RULES_MODES = ['merge', 'ignore', 'strict'] as const;

export const DEFAULT_SAVED_STYLE_MIX_STRENGTH = 0.75;
export const MAX_SAVED_STYLE_MIX_SLOTS = 12;
export const MAX_SAVED_STYLE_MIX_NAME_LENGTH = 96;

export type SavedStyleMixFieldId = (typeof SAVED_STYLE_MIX_FIELD_IDS)[number];
export type SavedStyleMixAvoidRulesMode = (typeof SAVED_STYLE_MIX_AVOID_RULES_MODES)[number];

export interface SavedStyleMixFieldControl {
  enabled: boolean;
  weight: number;
}

export type SavedStyleMixFieldControls = Record<SavedStyleMixFieldId, SavedStyleMixFieldControl>;

export interface SavedStyleMixSlot {
  presetId: string;
  presetName: string;
  packId: string;
  packName: string;
  strength: number;
  enabled: boolean;
  fieldControls: SavedStyleMixFieldControls;
  avoidRulesMode: SavedStyleMixAvoidRulesMode;
}

export interface SavedStyleMix {
  schemaVersion: typeof SAVED_STYLE_MIX_SCHEMA_VERSION;
  id: string;
  name: string;
  slots: SavedStyleMixSlot[];
  createdAt: string;
  updatedAt: string;
}

export interface CreateSavedStyleMixInput {
  name: string;
  slots: SavedStyleMixSlot[];
}

export interface UpdateSavedStyleMixInput {
  name?: string;
  slots?: SavedStyleMixSlot[];
}

export interface SavedStyleMixValidationResult<T> {
  ok: boolean;
  value: T | null;
  issues: string[];
}

export function clampSavedStyleMixStrength(value: unknown): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return DEFAULT_SAVED_STYLE_MIX_STRENGTH;
  return Math.max(0.1, Math.min(1, Number(num.toFixed(2))));
}

export function clampSavedStyleMixFieldWeight(value: unknown): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return 1;
  return Math.max(0.1, Math.min(1, Number(num.toFixed(2))));
}

export function createDefaultSavedStyleMixFieldControls(): SavedStyleMixFieldControls {
  return SAVED_STYLE_MIX_FIELD_IDS.reduce((controls, fieldId) => {
    controls[fieldId] = { enabled: true, weight: 1 };
    return controls;
  }, {} as SavedStyleMixFieldControls);
}

export function normalizeSavedStyleMixFieldControls(value: unknown): SavedStyleMixFieldControls {
  const defaults = createDefaultSavedStyleMixFieldControls();
  if (!isRecord(value)) return defaults;

  for (const fieldId of SAVED_STYLE_MIX_FIELD_IDS) {
    const rawControl = value[fieldId];
    if (!isRecord(rawControl)) continue;
    defaults[fieldId] = {
      enabled:
        typeof rawControl.enabled === 'boolean' ? rawControl.enabled : defaults[fieldId].enabled,
      weight:
        rawControl.weight === undefined
          ? defaults[fieldId].weight
          : clampSavedStyleMixFieldWeight(rawControl.weight),
    };
  }

  return defaults;
}

function cleanString(value: unknown, maxLength: number): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim().replace(/\s+/g, ' ');
  return trimmed ? trimmed.slice(0, maxLength) : null;
}

function cleanAvoidRulesMode(value: unknown): SavedStyleMixAvoidRulesMode {
  return SAVED_STYLE_MIX_AVOID_RULES_MODES.find((mode) => mode === value) ?? 'merge';
}

function cleanSlots(value: unknown, issues: string[]): SavedStyleMixSlot[] | null {
  if (!Array.isArray(value)) {
    issues.push('slots must be an array.');
    return null;
  }

  if (value.length === 0) {
    issues.push('slots must include at least one style.');
    return null;
  }

  const seenPresetIds = new Set<string>();
  const cleaned: SavedStyleMixSlot[] = [];

  for (let index = 0; index < value.length && cleaned.length < MAX_SAVED_STYLE_MIX_SLOTS; index++) {
    const rawSlot = value[index];
    if (!isRecord(rawSlot)) {
      issues.push(`slots[${index}] must be an object.`);
      continue;
    }

    const presetId = cleanString(rawSlot.presetId, 160);
    const packId = cleanString(rawSlot.packId, 160);
    if (!presetId) {
      issues.push(`slots[${index}].presetId is required.`);
      continue;
    }
    if (!packId) {
      issues.push(`slots[${index}].packId is required.`);
      continue;
    }
    if (seenPresetIds.has(presetId)) continue;
    seenPresetIds.add(presetId);

    const presetName = cleanString(rawSlot.presetName, 160) ?? presetId;
    const packName = cleanString(rawSlot.packName, 160) ?? packId;

    cleaned.push({
      presetId,
      presetName,
      packId,
      packName,
      strength: clampSavedStyleMixStrength(rawSlot.strength),
      enabled: typeof rawSlot.enabled === 'boolean' ? rawSlot.enabled : true,
      fieldControls: normalizeSavedStyleMixFieldControls(rawSlot.fieldControls),
      avoidRulesMode: cleanAvoidRulesMode(rawSlot.avoidRulesMode),
    });
  }

  if (issues.length > 0 || cleaned.length === 0) {
    if (cleaned.length === 0 && issues.length === 0) {
      issues.push('slots must include at least one valid style.');
    }
    return null;
  }

  return cleaned;
}

export function sanitizeCreateSavedStyleMixInput(
  value: unknown,
): SavedStyleMixValidationResult<CreateSavedStyleMixInput> {
  const issues: string[] = [];
  if (!isRecord(value)) {
    return {
      ok: false,
      value: null,
      issues: ['Saved style mix payload must be an object.'],
    };
  }

  const name = cleanString(value.name, MAX_SAVED_STYLE_MIX_NAME_LENGTH);
  if (!name) issues.push('name is required.');

  const slots = cleanSlots(value.slots, issues);

  if (!name || !slots) {
    return { ok: false, value: null, issues };
  }

  return {
    ok: true,
    value: { name, slots },
    issues,
  };
}

export function sanitizeUpdateSavedStyleMixInput(
  value: unknown,
): SavedStyleMixValidationResult<UpdateSavedStyleMixInput> {
  const issues: string[] = [];
  if (!isRecord(value)) {
    return {
      ok: false,
      value: null,
      issues: ['Saved style mix patch must be an object.'],
    };
  }

  const patch: UpdateSavedStyleMixInput = {};

  if ('name' in value) {
    const name = cleanString(value.name, MAX_SAVED_STYLE_MIX_NAME_LENGTH);
    if (!name) issues.push('name cannot be empty.');
    else patch.name = name;
  }

  if ('slots' in value) {
    const slots = cleanSlots(value.slots, issues);
    if (slots) patch.slots = slots;
  }

  if (issues.length > 0) return { ok: false, value: null, issues };
  return { ok: true, value: patch, issues };
}
