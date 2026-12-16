// Settings → Wildcards (ADR 0021): the `@` menu, the batch mode and which sources' lists Studio uses.
// Each change saves at once; agents change the same fields with studio_update_settings.
import { lazy, Suspense, useEffect, useState } from 'react';
import {
  IconAlertTriangleFilled as Alert,
  IconFolderOpen as FolderOpen,
  IconPalette as Palette,
  IconPuzzle as Puzzle,
  IconRefresh as Refresh,
  IconUser as UserIcon,
} from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { useExtensionTitle } from '../../lib/codeExtensionState';
import { useT } from '../../lib/i18n';
import type { WildcardSettings } from '../../packages/shared/src/studioSettings';
import type {
  WildcardDefaultMode,
  WildcardSourceKind,
} from '../../packages/shared/src/wildcards/types';
import { publishWildcardSettings } from '../../hooks/useWildcardLists';
import {
  getEditableStudioSettings,
  updateEditableStudioSettings,
} from '../../services/studio-api/settings';
import {
  rescanWildcards,
  revealWildcardsFolder,
  searchWildcards,
  type WildcardSourceSummary,
} from '../../services/studio-api/wildcards';
import { EmptyState } from '../EmptyState';
import { SettingsGroup, SettingsRow } from './SettingsLayout';

const WildcardBrowserSheet = lazy(() =>
  import('../prompt/WildcardBrowserSheet').then((m) => ({ default: m.WildcardBrowserSheet })),
);

const SOURCE_ICONS: Record<WildcardSourceKind, typeof Palette> = {
  user: UserIcon,
  pack: Palette,
  extension: Puzzle,
};

const SOURCE_KIND_KEYS = {
  user: 'settings.wildcards.kindUser',
  pack: 'settings.wildcards.kindPack',
  extension: 'settings.wildcards.kindExtension',
} as const;

export function SettingsWildcardsPanel() {
  const { t } = useT();
  const extensionTitle = useExtensionTitle();
  const [settings, setSettings] = useState<WildcardSettings | null>(null);
  const [sources, setSources] = useState<WildcardSourceSummary[] | null>(null);
  /** What failed and how to do it again; the server's own words never reach the person. */
  const [problem, setProblem] = useState<{ kind: 'load' | 'save'; retry: () => void } | null>(null);
  const [busy, setBusy] = useState(false);
  const [manage, setManage] = useState<boolean | null>(null);

  const load = async (rescan = false) => {
    setBusy(true);
    try {
      if (rescan) await rescanWildcards();
      const [saved, result] = await Promise.all([
        getEditableStudioSettings(),
        searchWildcards('', { limit: 1 }),
      ]);
      setSettings(saved.wildcards);
      setSources(result.sources);
      setProblem(null);
    } catch {
      setProblem({ kind: 'load', retry: () => void load(rescan) });
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const save = async (patch: Partial<WildcardSettings>) => {
    setBusy(true);
    try {
      const saved = await updateEditableStudioSettings({ wildcards: patch });
      setSettings(saved.wildcards);
      publishWildcardSettings(saved.wildcards);
      setProblem(null);
    } catch {
      setProblem({ kind: 'save', retry: () => void save(patch) });
      return;
    } finally {
      setBusy(false);
    }
    if (patch.disabledSources) await load();
  };

  const toggleSource = (id: string, enabled: boolean) => {
    if (!settings) return;
    const rest = settings.disabledSources.filter((item) => item !== id);
    void save({ disabledSources: enabled ? rest : [...rest, id] });
  };

  const modes: { id: WildcardDefaultMode; label: string; tip: string }[] = [
    {
      id: 'perImage',
      label: t('settings.wildcards.perImage'),
      tip: t('settings.wildcards.perImageTip'),
    },
    {
      id: 'perBatch',
      label: t('settings.wildcards.perBatch'),
      tip: t('settings.wildcards.perBatchTip'),
    },
  ];

  return (
    <div className="settings-form-stack">
      <SettingsGroup id="wildcards.prompts">
        <SettingsRow id="wildcardMenu">
          <Switch
            aria-label={t('settings.row.wildcardMenu')}
            checked={settings?.enabled ?? true}
            disabled={!settings || busy}
            onCheckedChange={(enabled) => void save({ enabled })}
          />
        </SettingsRow>
        <SettingsRow id="wildcardBatchMode">
          <div
            className="flex gap-1.5"
            role="radiogroup"
            aria-label={t('settings.row.wildcardBatchMode')}
          >
            {modes.map((mode) => (
              <Button
                key={mode.id}
                type="button"
                variant="secondary"
                size="xs"
                role="radio"
                aria-checked={settings?.batchMode === mode.id}
                data-tooltip={mode.tip}
                disabled={!settings || busy}
                className="font-normal aria-checked:bg-[color:var(--accent-tint)] aria-checked:font-semibold"
                onClick={() => void save({ batchMode: mode.id })}
              >
                {mode.label}
              </Button>
            ))}
          </div>
        </SettingsRow>
      </SettingsGroup>
      {problem && (sources || problem.kind === 'save') ? (
        <div className="settings-wildcard-problem" role="alert">
          <Alert width={15} height={15} aria-hidden="true" />
          <span>
            {t(
              problem.kind === 'save'
                ? 'settings.wildcards.saveFailed'
                : 'wildcards.browser.failed',
            )}
          </span>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={busy}
            onClick={problem.retry}
          >
            {t('wildcards.browser.retry')}
          </Button>
        </div>
      ) : null}
      <SettingsGroup
        id="wildcards.sources"
        action={
          <div className="flex gap-1">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={busy}
              onClick={() => setManage(true)}
            >
              {t('wildcards.manage.title')}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={t('wildcards.browser.rescan')}
              data-tooltip={t('wildcards.browser.rescanTooltip')}
              disabled={busy}
              onClick={() => void load(true)}
            >
              <Refresh width={15} height={15} aria-hidden="true" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={t('wildcards.browser.openFolder')}
              data-tooltip={t('wildcards.browser.openFolderTooltip')}
              onClick={() => void revealWildcardsFolder().catch(() => {})}
            >
              <FolderOpen width={15} height={15} aria-hidden="true" />
            </Button>
          </div>
        }
      >
        <SettingsRow id="wildcardSources" layout="stack">
          {sources === null ? (
            problem?.kind === 'load' ? (
              <EmptyState
                size="compact"
                tone="error"
                role="alert"
                icon={<Alert />}
                title={t('wildcards.browser.failed')}
                actions={[
                  {
                    label: t('wildcards.browser.retry'),
                    onClick: problem.retry,
                    disabled: busy,
                  },
                ]}
              />
            ) : (
              <p className="text-sm text-muted-foreground" role="status">
                {t('wildcards.browser.loading')}
              </p>
            )
          ) : sources.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('settings.wildcards.noSources')}</p>
          ) : (
            <ul className="settings-wildcard-sources">
              {sources.map((source) => {
                const Icon = SOURCE_ICONS[source.kind];
                const skipped = source.skipped.length;
                return (
                  <li
                    key={source.id}
                    className="settings-wildcard-source"
                    data-off={!source.enabled || undefined}
                  >
                    <Icon width={14} height={14} aria-hidden="true" />
                    <span className="settings-wildcard-source-name" data-tooltip={source.id}>
                      {extensionTitle(source.id, source.title)}
                    </span>
                    <span className="settings-wildcard-source-meta">
                      {t(SOURCE_KIND_KEYS[source.kind])} ·{' '}
                      {t('settings.wildcards.counts', {
                        lists: String(source.listCount),
                        entries: String(source.entryCount),
                      })}
                    </span>
                    {skipped ? (
                      <span
                        className="settings-wildcard-source-meta"
                        data-tooltip={source.skipped
                          .slice(0, 8)
                          .map((skip) => `${skip.path}: ${skip.reason}`)
                          .join('\n')}
                      >
                        {t('wildcards.browser.skipped', { count: String(skipped) })}
                      </span>
                    ) : null}
                    <Switch
                      className="ms-auto shrink-0"
                      aria-label={t('settings.wildcards.sourceSwitch', {
                        name: extensionTitle(source.id, source.title),
                      })}
                      checked={source.enabled}
                      disabled={!settings || busy}
                      onCheckedChange={(enabled) => toggleSource(source.id, enabled)}
                    />
                  </li>
                );
              })}
            </ul>
          )}
        </SettingsRow>
      </SettingsGroup>
      {manage !== null && (
        <Suspense fallback={null}>
          <WildcardBrowserSheet
            open={manage}
            onOpenChange={(open) => {
              setManage(open);
              if (!open) void load();
            }}
          />
        </Suspense>
      )}
    </div>
  );
}
