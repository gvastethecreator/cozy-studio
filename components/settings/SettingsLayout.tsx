import type { CSSProperties, ReactNode } from 'react';
import { useId } from 'react';
import {
  IconInfoCircleFilled as InfoCircle,
  IconBookFilled as Book,
  IconLanguage as ChatBubbleTranslate,
  IconClockFilled as Clock,
  IconCompassFilled as Compass,
  IconPuzzleFilled as Component,
  IconDatabaseFilled as Database,
  IconPaletteFilled as DesignNib,
  IconLayoutGridFilled as DotsGrid3x3,
  IconCircleArrowDownFilled as DownloadCircle,
  IconSquareArrowDownFilled as DownloadSquare,
  IconDropletFilled as Droplet,
  IconPaletteFilled as FillColor,
  IconBoltFilled as Flash,
  IconHelpCircleFilled as HelpCircle,
  IconTagFilled as Label,
  IconNetwork as Network,
  IconFolderFilled as Pocket,
  IconRefresh as RefreshCircle,
  IconServerFilled as Server,
  IconPlugConnected as ServerConnection,
  IconVolume as SoundHigh,
  IconSparklesFilled as Sparks,
  IconStarFilled as Star,
  IconTypography as TextSquare,
  IconArrowBackUp as UndoCircle,
  IconLayoutNavbarFilled as WindowTabs,
  IconMicroscope as Microscope,
  IconWallet as Wallet,
  IconInfoCircleFilled as InfoCircleSolid,
} from '@tabler/icons-react';
import { useT } from '../../lib/i18n';
import {
  settingsGroup,
  settingsRow,
  settingsSection,
  type SettingsGroupId,
  type SettingsIconName,
  type SettingsRowId,
} from '../../lib/settingsSchema';

type IconComponent = typeof Book;

const SETTINGS_ICONS: Record<SettingsIconName, IconComponent> = {
  general: Compass,
  appearance: FillColor,
  providers: Sparks,
  output: DownloadSquare,
  library: Book,
  extensions: Component,
  promptWizard: Microscope,
  maintenance: Server,
  about: InfoCircleSolid,
  language: ChatBubbleTranslate,
  startup: Flash,
  styles: DesignNib,
  theme: FillColor,
  display: TextSquare,
  fineTune: Droplet,
  sounds: SoundHigh,
  layout: WindowTabs,
  history: Clock,
  defaultProvider: Star,
  accounts: Wallet,
  folder: DownloadCircle,
  naming: Label,
  dataFolder: Database,
  sources: Network,
  tags: Label,
  archive: Pocket,
  packs: DesignNib,
  modules: Component,
  agents: ServerConnection,
  storage: Database,
  duplicates: DotsGrid3x3,
  repair: UndoCircle,
  updates: RefreshCircle,
  guide: HelpCircle,
};

/** An icon for a settings section or group. Shows a soft color-filled tile only when `active`. */
export function SettingsIcon({
  name,
  hue,
  size = 'md',
  active = false,
}: {
  name: SettingsIconName;
  hue: number;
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
      style={active ? ({ '--settings-icon-hue': hue } as CSSProperties) : undefined}
      aria-hidden="true"
    >
      <Icon width={glyph} height={glyph} />
    </span>
  );
}

/** A titled card of rows. The heading, icon and anchor come from the settings schema. */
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
  return (
    <section className="settings-group" data-settings-group={id} aria-labelledby={headingId}>
      <header className="settings-group-header">
        <SettingsIcon name={group.icon} hue={settingsSection(group.section).hue} size="sm" />
        <h3 id={headingId}>{t(group.labelKey)}</h3>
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
 * One setting: label with an info tooltip on the left, the control on the right, 44 px tall.
 * `layout="stack"` puts a wide control (a list, a picker) under the label.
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
  return (
    <div className="settings-row" data-layout={layout} data-settings-row={id}>
      <div className="settings-row-label">
        <span>{label}</span>
        {tip ? <SettingsInfo text={tip} label={label} /> : null}
        {status ? <div className="settings-row-status">{status}</div> : null}
      </div>
      <div className="settings-row-control">{children}</div>
    </div>
  );
}
