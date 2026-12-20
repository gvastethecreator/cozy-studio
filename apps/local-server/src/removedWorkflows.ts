import { EDITABLE_STUDIO_SETTINGS_KEY, type StudioSettingsStorage } from './studioSettingsStore';

export const REMOVED_WORKFLOWS_KEY = 'removed_workflows';

// Frozen public module IDs from before removal. Character Sheet uses a different recipe ID.
const STARTERS = [
  'remaster',
  'character-sheet',
  'camera',
  'spritesheet',
  'timeline',
  'visual-perception',
  'relight',
];
const OPTIONAL = ['sprite-atlas', 'animation-sequence', 'character-lab', 'cinematic'];
const LAB_ALIASES = [
  'character-poses',
  'character-sprites',
  'character-scenes',
  'character-variants',
  'character-transforms',
];

// Older installations recorded the modules whose initial on/off state had been decided.
// Read the original IDs once, without consulting today's registry or rewriting the record.
function readWorkflowModuleDefaults(storage: StudioSettingsStorage) {
  const raw = storage.getSetting('workflow_module_defaults');
  try {
    const decided: unknown = JSON.parse(raw ?? '[]');
    return new Set<string>(Array.isArray(decided) ? decided : []);
  } catch {
    return new Set<string>();
  }
}

function previouslyEnabled(storage: StudioSettingsStorage, inUse: (ids: string[]) => boolean) {
  // Normalization would discard IDs that no longer have a registered module.
  const raw = storage.getSetting(EDITABLE_STUDIO_SETTINGS_KEY);
  let disabled: unknown;
  try {
    disabled = JSON.parse(raw ?? '{}')?.disabledWorkflowModules;
  } catch {
    disabled = [];
  }
  const off = new Set(Array.isArray(disabled) ? disabled : []);
  const decided = readWorkflowModuleDefaults(storage);
  const enabled = STARTERS.filter((id) => !off.has(id)).map((id) =>
    id === 'character-sheet' ? 'character' : id,
  );
  // A direct upgrade from 0.3.0 has no first-state decision for these four.
  for (const id of OPTIONAL) {
    if (off.has(id)) continue;
    if (decided.has(id) || inUse(id === 'character-lab' ? [id, ...LAB_ALIASES] : [id])) {
      enabled.push(id);
    }
  }
  return enabled;
}

/** A stored decision, including an empty or declined offer, survives every later start. */
export function captureRemovedWorkflows(
  storage: StudioSettingsStorage,
  fresh: boolean,
  inUse: (ids: string[]) => boolean,
) {
  if (storage.getSetting(REMOVED_WORKFLOWS_KEY) !== null) return;
  const pendingRecipeIds = fresh ? [] : previouslyEnabled(storage, inUse);
  storage.setSetting(
    REMOVED_WORKFLOWS_KEY,
    JSON.stringify({ pendingRecipeIds, reviewed: pendingRecipeIds.length === 0 }),
    new Date().toISOString(),
  );
}
