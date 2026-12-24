import {
  JOINED_SETTINGS_SECTIONS,
  SETTINGS_SECTIONS,
  settingsGroup,
  settingsRow,
  type JoinedSettingsSection,
  type SettingsRowId,
  type SettingsSectionId,
} from './settingsSchema';

export type StudioSettingsDomainId = SettingsSectionId;

export function visibleStudioSettingsDomainTabs() {
  return SETTINGS_SECTIONS;
}

export type OrganizationTab = 'tag' | 'collection';

type SettingsRequestTarget =
  | StudioSettingsDomainId
  | JoinedSettingsSection
  | { section: 'organization'; tab: OrganizationTab };

export interface StudioSettingsRequest {
  section: StudioSettingsDomainId;
  row?: SettingsRowId;
  tab?: OrganizationTab;
}

let request: StudioSettingsRequest | null = null;

/**
 * Keep the section, row and optional tab together until Settings opens. A row names its own
 * section, and a section that joined another names where it went, so a link written before a move
 * still finds its place.
 */
export function requestStudioSettingsDomain(target: SettingsRequestTarget, row?: SettingsRowId) {
  if (typeof target !== 'string')
    request = { section: 'library', row: 'tagsCollections', tab: target.tab };
  else if (row) request = { section: settingsGroup(settingsRow(row).group).section, row };
  else
    request =
      target in JOINED_SETTINGS_SECTIONS
        ? { ...JOINED_SETTINGS_SECTIONS[target as JoinedSettingsSection] }
        : { section: target as StudioSettingsDomainId };
}

export function takeRequestedStudioSettingsDomain() {
  const next = request;
  request = null;
  return next;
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
