import {
  createDefaultEditableStudioSettings,
  mergeEditableStudioSettingsPatch,
  normalizeEditableStudioSettings,
  type EditableStudioSettings,
} from '../../../packages/shared/src/studioSettings';
import { serverHiddenWorkflowModules } from './workflowModuleUsage';
import { validateOutputTemplate } from '../../../packages/shared/src/outputLayout';
import { normalizeDisabledWorkflowModules } from '../../../packages/shared/src/workflowModules';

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
