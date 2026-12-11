import type { ReactNode } from 'react';
import { createContext, useContext, useEffect, useId } from 'react';
import {
  IconArchiveFilled as Archive,
  IconBellFilled as Bell,
  IconBookFilled as Book,
  IconBookmarkFilled as Bookmark,
  IconClockFilled as Clock,
  IconCompassFilled as Compass,
  IconCopyFilled as CopyFilled,
  IconDatabaseFilled as Database,
  IconDropletFilled as Droplet,
  IconFolderFilled as FolderFilled,
  IconFoldersFilled as FoldersFilled,
  IconHelpCircleFilled as HelpCircle,
  IconInfoCircleFilled as InfoCircle,
  IconKeyFilled as KeyFilled,
  IconLanguage as ChatBubbleTranslate,
  IconLayoutNavbarFilled as WindowTabs,
  IconMicroscopeFilled as Microscope,
  IconNetwork as Network,
  IconPaletteFilled as Palette,
  IconPlugConnected as ServerConnection,
  IconPuzzleFilled as Component,
  IconServerFilled as Server,
  IconSparklesFilled as Sparks,
  IconSquareArrowDownFilled as DownloadSquare,
  IconStarFilled as Star,
  IconTagFilled as Label,
  IconTerminal2 as Terminal,
  IconTypography as TextSquare,
  IconArrowBackUp as UndoCircle,
  IconVolume as SoundHigh,
  IconWandFilled as Wand,
  IconAt as At,
  IconBook2 as BookHelpers,
  IconBoltFilled as Flash,
} from '@tabler/icons-react';
import { useT } from '../../lib/i18n';
import {
  SETTINGS_ROWS,
  settingsGroup,
  settingsRow,
  type SettingsGroupId,
  type SettingsIconName,
  type SettingsRowId,
} from '../../lib/settingsSchema';
import type { TranslationKey } from '../../lib/i18n';

/**
 * Settings hosts pages that replace a section, such as a custom provider's page. While one is open
 * Settings hides its own Close and Save, and asks before it drops the page's unsaved changes.
 */
export interface SettingsSubpageHost {
  /** Marks a page open, with or without unsaved changes; null when it closes. */
  setSubpage: (page: { dirty: boolean } | null) => void;
  /** Runs leave now, or after the user agrees to discard the open page's changes. */
  confirmLeave: (leave: () => void) => void;
}

export const SettingsSubpageContext = createContext<SettingsSubpageHost | null>(null);

/** Registers the calling page with Settings; returns a guard for the page's own way out. */
export function useSettingsSubpage(dirty: boolean) {
  const host = useContext(SettingsSubpageContext);
  useEffect(() => host?.setSubpage({ dirty }), [host, dirty]);
  useEffect(() => () => host?.setSubpage(null), [host]);
  return (leave: () => void) => (host ? host.confirmLeave(leave) : leave());
}

type IconComponent = typeof Book;

const SETTINGS_ICONS: Record<SettingsIconName, IconComponent> = {
  general: Compass,
  appearance: Palette,
  providers: Sparks,
  output: DownloadSquare,
  library: Book,
  workspaces: FoldersFilled,
  extensions: Component,
  promptWizard: Microscope,
  maintenance: Server,
  about: InfoCircle,
  language: ChatBubbleTranslate,
  startup: Flash,
  styles: Palette,
  userStyles: Wand,
  workspaceStyles: Bookmark,
  wildcards: At,
  helpers: BookHelpers,
  theme: Palette,
  display: TextSquare,
  fineTune: Droplet,
  sounds: SoundHigh,
  layout: WindowTabs,
  history: Clock,
  defaultProvider: Star,
  accounts: KeyFilled,
  folder: FolderFilled,
  naming: Label,
  dataFolder: Database,
  sources: Network,
  tags: Label,
  archive: Archive,
  packs: FolderFilled,
  modules: Component,
  agents: ServerConnection,
  storage: Database,
  diagnostics: Terminal,
  duplicates: CopyFilled,
  repair: UndoCircle,
  updates: Bell,
  guide: HelpCircle,
};

/** A monochrome icon for a settings section. */
export function SettingsIcon({
  name,
  size = 'md',
  active = false,
}: {
  name: SettingsIconName;
  size?: 'sm' | 'md';
  active?: boolean;
}) {
  const Icon = SETTINGS_ICONS[name];
  const glyph = size === 'sm' ? 14 : 16;
  return (
    <span
      className="settings-icon"
      data-size={size}
      data-active={active ? 'true' : undefined}
      aria-hidden="true"
    >
      <Icon width={glyph} height={glyph} />
    </span>
  );
}

/**
 * A row whose label says the same as its group heading. The heading already names it, so the row
 * shows only its control and its explanation moves next to the heading.
 */
function rowRepeatsGroup(
  t: (key: TranslationKey) => string,
  rowLabelKey: TranslationKey,
  groupId: SettingsGroupId,
) {
  return (
    t(rowLabelKey).trim().toLowerCase() === t(settingsGroup(groupId).labelKey).trim().toLowerCase()
  );
}

/** A titled card of rows. The heading and anchor come from the settings schema. */
export function SettingsGroup({
  id,
  action,
  children,
}: {
  id: SettingsGroupId;
  action?: ReactNode;
  children: ReactNode;
}) {
  const { t } = useT();
  const group = settingsGroup(id);
  const headingId = useId();
  const label = t(group.labelKey);
  const repeatedRow = SETTINGS_ROWS.find(
    (row) => row.group === id && rowRepeatsGroup(t, row.labelKey, id),
  );
  const tip = repeatedRow && 'tooltipKey' in repeatedRow ? t(repeatedRow.tooltipKey) : null;
  return (
    <section className="settings-group" data-settings-group={id} aria-labelledby={headingId}>
      <header className="settings-group-header">
        <h3 id={headingId}>{label}</h3>
        {tip ? <SettingsInfo text={tip} label={label} /> : null}
        {action ? <div className="settings-group-action">{action}</div> : null}
      </header>
      <div className="settings-group-body">{children}</div>
    </section>
  );
}

/** Info icon that shows a row's explanation as a tooltip (hover or keyboard focus). */
export function SettingsInfo({ text, label }: { text: string; label: string }) {
  const { t } = useT();
  const textId = useId();
  return (
    <>
      <button
        type="button"
        className="settings-info"
        data-tooltip={text}
        aria-label={t('settings.chrome.moreAbout', { name: label })}
        aria-describedby={textId}
        onClick={(event) => event.preventDefault()}
      >
        <InfoCircle width={15} height={15} aria-hidden="true" />
      </button>
      <span id={textId} className="sr-only">
        {text}
      </span>
    </>
  );
}

/**
 * One setting: label with an info tooltip on the left, the control on the right, one control
 * height plus padding. `layout="stack"` puts a wide control (a list, a picker) under the label.
 * A label that repeats the group heading stays for screen readers only.
 */
export function SettingsRow({
  id,
  layout = 'inline',
  status,
  children,
}: {
  id: SettingsRowId;
  layout?: 'inline' | 'stack';
  /** Inline note that must stay visible (a warning or a result), not a description. */
  status?: ReactNode;
  children: ReactNode;
}) {
  const { t } = useT();
  const row = settingsRow(id);
  const label = t(row.labelKey);
  const tip = row.tooltipKey ? t(row.tooltipKey) : null;
  const repeatsGroup = rowRepeatsGroup(t, row.labelKey, row.group);
  return (
    <div
      className="settings-row"
      data-layout={layout}
      data-settings-row={id}
      data-label={repeatsGroup ? 'group' : undefined}
    >
      {repeatsGroup ? (
        <div className="settings-row-label">
          <span className="sr-only">{label}</span>
          {status ? <div className="settings-row-status">{status}</div> : null}
        </div>
      ) : (
        <div className="settings-row-label">
          <span>{label}</span>
          {tip ? <SettingsInfo text={tip} label={label} /> : null}
          {status ? <div className="settings-row-status">{status}</div> : null}
        </div>
      )}
      <div className="settings-row-control">{children}</div>
    </div>
  );
}
