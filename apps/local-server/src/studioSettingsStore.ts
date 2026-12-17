import {
  createDefaultEditableStudioSettings,
  mergeEditableStudioSettingsPatch,
  normalizeEditableStudioSettings,
  type EditableStudioSettings,
} from '../../../packages/shared/src/studioSettings';
import { serverHiddenWorkflowModules } from './workflowModuleUsage';
import { validateOutputTemplate } from '../../../packages/shared/src/outputLayout';
import {
  DEFAULT_OFF_WORKFLOW_MODULES,
  normalizeDisabledWorkflowModules,
  type WorkflowModuleId,
} from '../../../packages/shared/src/workflowModules';

export const EDITABLE_STUDIO_SETTINGS_KEY = 'editable_studio_settings';

export interface StudioSettingsStorage {
  getSetting(key: string): string | null;
  setSetting(key: string, value: string, updatedAt: string): void;
}

function parseStoredSettings(value: string | null): EditableStudioSettings {
  if (!value) return createDefaultEditableStudioSettings();

  try {
    return normalizeEditableStudioSettings(JSON.parse(value));
  } catch {
    return createDefaultEditableStudioSettings();
  }
}

function readStoredStudioSettings(storage: StudioSettingsStorage): EditableStudioSettings {
  return parseStoredSettings(storage.getSetting(EDITABLE_STUDIO_SETTINGS_KEY));
}

/** The unpublished modules count as off for everyone, whatever was stored (see workflowModules). */
function withHiddenModules(settings: EditableStudioSettings): EditableStudioSettings {
  const hidden = serverHiddenWorkflowModules();
  return {
    ...settings,
    hiddenWorkflowModules: hidden,
    disabledWorkflowModules: normalizeDisabledWorkflowModules([
      ...settings.disabledWorkflowModules,
      ...hidden,
    ]),
  };
}

export function readEditableStudioSettings(storage: StudioSettingsStorage): EditableStudioSettings {
  return withHiddenModules(readStoredStudioSettings(storage));
}

export function updateEditableStudioSettings(
  storage: StudioSettingsStorage,
  patch: unknown,
  updatedAt = new Date().toISOString(),
  outputDestination?: { id: string; path: string } | null,
): EditableStudioSettings {
  const current = readStoredStudioSettings(storage);
  const next = mergeEditableStudioSettingsPatch(current, patch, updatedAt);
  const rawTemplate = (patch as { outputOrganization?: { fileNameTemplate?: unknown } } | null)
    ?.outputOrganization?.fileNameTemplate;
  const error = validateOutputTemplate(
    typeof rawTemplate === 'string' ? rawTemplate : next.outputOrganization.fileNameTemplate,
  );
  if (error) throw new Error(error);
  if (outputDestination !== undefined) {
    next.outputDirectoryId = outputDestination?.id ?? null;
    next.outputDirectory = outputDestination?.path ?? null;
  }
  // The hidden modules are not the user's choice: the Settings page sends them back as off.
  const hidden = serverHiddenWorkflowModules();
  storage.setSetting(
    EDITABLE_STUDIO_SETTINGS_KEY,
    JSON.stringify({
      ...next,
      hiddenWorkflowModules: [],
      disabledWorkflowModules: next.disabledWorkflowModules.filter((id) => !hidden.includes(id)),
    }),
    updatedAt,
  );
  return withHiddenModules(next);
}

/** Ids of the default-off modules whose first state was already decided. */
export const WORKFLOW_MODULE_DEFAULTS_KEY = 'workflow_module_defaults';

/**
 * Decides once per installation the first state of each default-off module (ADR 0011): off,
 * unless `inUse` finds the user's data for it. Later choices in Settings are never overridden.
 */
export function applyWorkflowModuleDefaults(
  storage: StudioSettingsStorage,
  inUse: (id: WorkflowModuleId) => boolean,
  updatedAt = new Date().toISOString(),
) {
  let decided: unknown;
  try {
    decided = JSON.parse(storage.getSetting(WORKFLOW_MODULE_DEFAULTS_KEY) ?? '[]');
  } catch {
    decided = [];
  }
  const known = new Set(Array.isArray(decided) ? decided : []);
  const pending = DEFAULT_OFF_WORKFLOW_MODULES.filter((id) => !known.has(id));
  if (pending.length === 0) return;
  const off = pending.filter((id) => !inUse(id));
  if (off.length > 0) {
    const { disabledWorkflowModules } = readStoredStudioSettings(storage);
    updateEditableStudioSettings(
      storage,
      { disabledWorkflowModules: [...disabledWorkflowModules, ...off] },
      updatedAt,
    );
  }
  storage.setSetting(
    WORKFLOW_MODULE_DEFAULTS_KEY,
    JSON.stringify([...known, ...pending]),
    updatedAt,
  );
}
