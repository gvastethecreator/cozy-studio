import type { ComponentProps, ReactNode } from 'react';
import { createContext, useContext, useEffect, useId } from 'react';
import {
  IconBellFilled as Bell,
  IconBookFilled as Book,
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
  IconLayoutNavbarFilled as WindowTabs,
  IconNetwork as Network,
  IconPaletteFilled as Palette,
  IconPuzzleFilled as Component,
  IconRobot as Robot,
  IconServerFilled as Server,
  IconSparklesFilled as Sparks,
  IconSquareArrowDownFilled as DownloadSquare,
  IconStarFilled as Star,
  IconTagFilled as Label,
  IconTerminal2 as Terminal,
  IconTypography as TextSquare,
  IconVolume as SoundHigh,
  IconGiftFilled as Gift,
  IconWandFilled as Wand,
  IconAlertTriangleFilled as Alert,
  IconAt as At,
  IconBook2 as BookHelpers,
  IconBoltFilled as Flash,
  IconBrightnessFilled as Brightness,
  IconPaintFilled as Paint,
} from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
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
 * Settings hosts pages that replace a section, such as a custom provider's page. Such a page has its
 * own Save, and Settings asks before it drops the page's unsaved changes.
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

/** What failed, in the words of the caller, with its way to try again. Every section uses this one. */
export function SettingsProblem({
  children,
  onRetry,
  busy = false,
}: {
  children: ReactNode;
  onRetry?: (() => void) | null;
  busy?: boolean;
}) {
  const { t } = useT();
  return (
    <div className="settings-problem" role="alert">
      <Alert width={15} height={15} aria-hidden="true" />
      <span>{children}</span>
      {onRetry ? (
        <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={onRetry}>
          {t('settings.retry')}
        </Button>
      ) : null}
    </div>
  );
}

/**
 * One item of a `.settings-list`: its mark, its name and detail, its actions. A thin line parts the
 * items, as in Providers; `children` go under the line of the item they belong to.
 */
export function SettingsListRow({
  mark,
  name,
  badge,
  detail,
  action,
  children,
  ...props
}: Omit<ComponentProps<'li'>, 'name'> & {
  mark?: ReactNode;
  name: ReactNode;
  badge?: ReactNode;
  detail?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <li className="settings-list-row" {...props}>
      <div className="settings-list-row-line" data-mark={mark ? '' : undefined}>
        {mark}
        <div className="settings-list-row-text">
          <div className="settings-list-row-name">
            <span>{name}</span>
            {badge}
          </div>
          {detail ? <div className="settings-list-row-detail">{detail}</div> : null}
        </div>
        {action ? <div className="settings-list-row-action">{action}</div> : null}
      </div>
      {children}
    </li>
  );
}

type IconComponent = typeof Book;

const SETTINGS_ICONS: Record<SettingsIconName, IconComponent> = {
  general: Compass,
  appearance: Brightness,
  providers: Sparks,
  output: DownloadSquare,
  library: Book,
  workspaces: FoldersFilled,
  extensions: Component,
  maintenance: Server,
  about: InfoCircle,
  startup: Flash,
  styles: Palette,
  userStyles: Wand,
  wildcards: At,
  helpers: BookHelpers,
  theme: Paint,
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
  packs: FolderFilled,
  gift: Gift,
  modules: Component,
  agents: Robot,
  storage: Database,
  diagnostics: Terminal,
  duplicates: CopyFilled,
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
function rowRepeatsGroup(t: (key: TranslationKey) => string, id: SettingsRowId) {
  const row = settingsRow(id);
  return (
    row.namesGroup ||
    t(row.labelKey).trim().toLowerCase() ===
      t(settingsGroup(row.group).labelKey).trim().toLowerCase()
  );
}

/** A titled card of rows. The heading and anchor come from the settings schema. */
export function SettingsGroup({
  id,
  action,
  hideHeading = false,
  count,
  children,
}: {
  id: SettingsGroupId;
  action?: ReactNode;
  /** How many items the list below holds. */
  count?: number;
  /** The one row inside says the same: the heading stays for screen readers. */
  hideHeading?: boolean;
  children: ReactNode;
}) {
  const { t } = useT();
  const group = settingsGroup(id);
  const headingId = useId();
  const label = t(group.labelKey);
  const repeatedRow = SETTINGS_ROWS.find((row) => row.group === id && rowRepeatsGroup(t, row.id));
  const tip = repeatedRow && 'tooltipKey' in repeatedRow ? t(repeatedRow.tooltipKey) : null;
  return (
    <section className="settings-group" data-settings-group={id} aria-labelledby={headingId}>
      <header className={hideHeading ? 'sr-only' : 'settings-group-header'}>
        <h3 id={headingId}>{label}</h3>
        {count === undefined ? null : <span className="settings-group-count">{count}</span>}
        {tip && !hideHeading ? <SettingsInfo text={tip} label={label} /> : null}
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
  const repeatsGroup = rowRepeatsGroup(t, id);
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
