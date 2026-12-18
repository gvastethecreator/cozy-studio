// Settings → Helpers (ADR 0021): every helper by source, with an on/off switch and a pin. Each
// change saves at once; agents change the same fields with studio_update_settings.
import { useEffect, useState } from 'react';
import {
  IconFolderOpen as FolderOpen,
  IconPalette as Palette,
  IconPinned as Pinned,
  IconPuzzle as Puzzle,
  IconRefresh as Refresh,
  IconSparkles as Sparkles,
  IconUser as UserIcon,
} from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { useExtensionTitle } from '../../lib/codeExtensionState';
import { useT } from '../../lib/i18n';
import { CORE_HELPER_ID } from '../../packages/shared/src/helpers/coreHelperText';
import type { HelperSourceKind } from '../../packages/shared/src/helpers/types';
import { saveHelperSettings, toggleHelperPin, useHelperSettings } from '../../hooks/useHelpers';
import {
  listHelpers,
  rescanHelpers,
  revealHelpersFolder,
  type HelperListItem,
  type HelperSourceSummary,
} from '../../services/studio-api/helpers';
import { SettingsGroup, SettingsRow } from './SettingsLayout';

const SOURCE_ICONS: Record<HelperSourceKind, typeof Palette> = {
  user: UserIcon,
  pack: Palette,
  extension: Puzzle,
  core: Sparkles,
};

const SOURCE_KIND_KEYS = {
  user: 'settings.helpers.kindUser',
  pack: 'settings.helpers.kindPack',
  extension: 'settings.helpers.kindExtension',
  core: 'settings.helpers.kindCore',
} as const;

function errorText(reason: unknown) {
  return reason instanceof Error ? reason.message : String(reason);
}

export function SettingsHelpersPanel() {
  const { t } = useT();
  const extensionTitle = useExtensionTitle();
  const titleOf = (helper: HelperListItem) =>
    helper.id === CORE_HELPER_ID ? t('helpers.core.title') : helper.title;
  const settings = useHelperSettings();
  const [sources, setSources] = useState<HelperSourceSummary[] | null>(null);
  const [helpers, setHelpers] = useState<HelperListItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = () => {
    setError(null);
    return listHelpers()
      .then((result) => {
        setSources(result.sources);
        setHelpers(result.helpers);
      })
      .catch((reason: unknown) => setError(errorText(reason)));
  };

  useEffect(() => {
    void load();
  }, []);

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      await load();
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setBusy(false);
    }
  };

  const toggle = (id: string, enabled: boolean) => {
    const rest = settings.disabled.filter((item) => item !== id);
    void run(() => saveHelperSettings({ disabled: enabled ? rest : [...rest, id] }));
  };

  return (
    <div className="settings-form-stack">
      <SettingsGroup
        id="helpers.list"
        action={
          <div className="flex gap-1">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={t('settings.helpers.rescan')}
              data-tooltip={t('settings.helpers.rescanTooltip')}
              disabled={busy}
              onClick={() => void run(rescanHelpers)}
            >
              <Refresh width={15} height={15} aria-hidden="true" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={t('settings.helpers.openFolder')}
              data-tooltip={t('settings.helpers.openFolderTooltip')}
              onClick={() => void revealHelpersFolder().catch(() => {})}
            >
              <FolderOpen width={15} height={15} aria-hidden="true" />
            </Button>
          </div>
        }
      >
        <SettingsRow id="helperList" layout="stack">
          {sources === null ? (
            error ? null : (
              <p className="text-sm text-muted-foreground" role="status">
                {t('settings.helpers.loading')}
              </p>
            )
          ) : (
            <div className="settings-helper-sources">
              {sources
                .filter((source) => source.helperCount > 0 || source.skipped.length > 0)
                .map((source) => {
                  const Icon = SOURCE_ICONS[source.kind];
                  const own = helpers.filter((helper) => helper.source === source.id);
                  return (
                    <section key={source.id} className="settings-helper-source">
                      <header className="settings-helper-source-head">
                        <Icon width={14} height={14} aria-hidden="true" />
                        <span
                          className="settings-wildcard-source-name"
                          data-tooltip={extensionTitle(source.id, source.title)}
                        >
                          {extensionTitle(source.id, source.title)}
                        </span>
                        <span className="settings-wildcard-source-meta">
                          {t(SOURCE_KIND_KEYS[source.kind])}
                          {source.version ? ` · ${source.version}` : ''}
                        </span>
                        {source.skipped.length ? (
                          <span
                            className="settings-wildcard-source-meta"
                            data-tooltip={source.skipped
                              .slice(0, 3)
                              .map((skip) => `${skip.path}: ${skip.reason}`)
                              .join('\n')}
                          >
                            {t('settings.helpers.skipped', {
                              count: String(source.skipped.length),
                            })}
                          </span>
                        ) : null}
                      </header>
                      <ul className="settings-wildcard-sources">
                        {own.map((helper) => (
                          <li
                            key={helper.id}
                            className="settings-wildcard-source settings-helper-row"
                            data-off={!helper.enabled || undefined}
                          >
                            <span
                              className="settings-wildcard-source-name"
                              data-tooltip-title={titleOf(helper)}
                              data-tooltip={
                                helper.id === CORE_HELPER_ID
                                  ? t('settings.helpers.coreDescription')
                                  : helper.description
                              }
                            >
                              {titleOf(helper)}
                            </span>
                            {helper.hasBrief ? null : (
                              <span
                                className="settings-helper-badge"
                                data-tooltip={t('settings.helpers.noBriefTooltip')}
                              >
                                {t('settings.helpers.noBrief')}
                              </span>
                            )}
                            <span className="settings-wildcard-source-meta">
                              {t('settings.helpers.tokens', { count: String(helper.fullTokens) })}
                            </span>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              className="ms-auto shrink-0 aria-pressed:bg-[color:var(--accent-tint)]"
                              aria-pressed={helper.pinned}
                              aria-label={t(helper.pinned ? 'helpers.unpin' : 'helpers.pin')}
                              data-tooltip={t(
                                helper.pinned ? 'helpers.unpinTooltip' : 'helpers.pinTooltip',
                              )}
                              disabled={busy || !helper.enabled}
                              onClick={() =>
                                void run(() => toggleHelperPin(helper.id, !helper.pinned))
                              }
                            >
                              <Pinned width={15} height={15} aria-hidden="true" />
                            </Button>
                            <Switch
                              className="shrink-0"
                              aria-label={t('settings.helpers.helperSwitch', {
                                name: titleOf(helper),
                              })}
                              checked={helper.enabled}
                              disabled={busy}
                              onCheckedChange={(enabled) => toggle(helper.id, enabled)}
                            />
                          </li>
                        ))}
                      </ul>
                    </section>
                  );
                })}
              {helpers.every((helper) => helper.sourceKind === 'core') ? (
                <p className="text-sm text-muted-foreground">{t('settings.helpers.onlyCore')}</p>
              ) : null}
            </div>
          )}
        </SettingsRow>
      </SettingsGroup>
      {error ? (
        <p
          className="flex flex-wrap items-center gap-2 text-sm text-[color:var(--wb-danger)] [overflow-wrap:anywhere]"
          role="alert"
        >
          {error}
          {sources === null && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={busy}
              onClick={() => void load()}
            >
              {t('settings.retry')}
            </Button>
          )}
        </p>
      ) : null}
    </div>
  );
}
