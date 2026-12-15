import { isWorkflowModuleEnabled } from './workflowModuleState';
import { SETTINGS_SECTIONS, type SettingsRowId, type SettingsSectionId } from './settingsSchema';

export type StudioSettingsDomainId = SettingsSectionId;

/** The sections Settings shows. Prompt Wizard's section disappears while its module is off. */
export function visibleStudioSettingsDomainTabs() {
  return SETTINGS_SECTIONS.filter(
    (section) => section.id !== 'prompt-wizard' || isWorkflowModuleEnabled('prompt-wizard'),
  );
}

/** Older names that still open the section that took them in. */
const SECTION_ALIASES = {
  organization: { section: 'library', row: 'tagsCollections' },
} as const satisfies Record<string, { section: SettingsSectionId; row: SettingsRowId }>;

type SettingsRequestTarget = StudioSettingsDomainId | keyof typeof SECTION_ALIASES;

let requestedDomain: StudioSettingsDomainId | null = null;
let requestedRow: SettingsRowId | null = null;

/** Asks Studio Settings to show this section (and row) the next time it opens. */
export function requestStudioSettingsDomain(target: SettingsRequestTarget, row?: SettingsRowId) {
  const alias =
    target in SECTION_ALIASES ? SECTION_ALIASES[target as keyof typeof SECTION_ALIASES] : null;
  requestedDomain = alias ? alias.section : (target as StudioSettingsDomainId);
  requestedRow = row ?? alias?.row ?? null;
}

/** Returns the requested section once, then forgets it. */
export function takeRequestedStudioSettingsDomain() {
  const domain = requestedDomain;
  requestedDomain = null;
  return domain;
}

/** Returns the requested row once, then forgets it. */
export function takeRequestedStudioSettingsRow() {
  const row = requestedRow;
  requestedRow = null;
  return row;
}

/** Window event that opens Studio Settings from surfaces far from the settings state. */
export const STUDIO_OPEN_SETTINGS_EVENT = 'studio:open-settings';

export function openStudioSettings(target?: SettingsRequestTarget, row?: SettingsRowId) {
  if (target) requestStudioSettingsDomain(target, row);
  window.dispatchEvent(new Event(STUDIO_OPEN_SETTINGS_EVENT));
}

let requestedExtensionEntry: string | null = null;
const extensionEntryListeners = new Set<(extensionId: string) => void>();

/**
 * Opens Settings → Extensions on one extension's entry: its row when it is installed, else the
 * entry a source publishes. It only shows the entry; nothing installs or turns on.
 */
export function openStudioSettingsExtension(extensionId: string) {
  requestedExtensionEntry = extensionId;
  for (const listener of extensionEntryListeners) listener(extensionId);
  openStudioSettings('extensions', 'codeExtensions');
}

/** The requested extension entry, without forgetting it (safe to call while rendering). */
export function peekRequestedExtensionEntry() {
  return requestedExtensionEntry;
}

/** Returns the requested extension entry once, then forgets it. */
export function takeRequestedExtensionEntry() {
  const id = requestedExtensionEntry;
  requestedExtensionEntry = null;
  return id;
}

/** Tells an open extensions panel which entry to show; returns the unsubscribe. */
export function subscribeExtensionEntry(listener: (extensionId: string) => void) {
  extensionEntryListeners.add(listener);
  return () => {
    extensionEntryListeners.delete(listener);
  };
}
