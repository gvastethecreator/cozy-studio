import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { CozyLoader as LoaderCircle } from '../CozyMascot';
import {
  IconCameraFilled as Camera,
  IconClockFilled as Clock,
  IconCube3dSphere as Sphere3d,
  IconStack2Filled as Layers,
  IconBulbFilled as Bulb,
  IconLayersSubtract as LayersSplit,
  IconCameraRotate as CameraRotate,
  IconDatabaseFilled as Database,
  IconLayoutGridFilled as ViewGrid,
  IconMicroscope as Microscope,
  IconMovieFilled as Movie,
  IconPlayerPlayFilled as Play,
  IconPuzzleFilled as Puzzle,
  IconRefresh as RefreshCw,
  IconSearchFilled as Search,
  IconSettingsFilled as Gear,
  IconTrashFilled as Trash,
  IconUserFilled as User,
  IconUsersGroup as Community,
  IconWandFilled as MagicWand,
} from '@tabler/icons-react';
import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { t, useT, formatNumber } from '../../lib/i18n';
import { getRecipeShellTitle } from '../../lib/recipeShellMetadata';
import { AnimatePresence, MotionDiv } from '../../lib/gsapMotion';
import type { ExtensionManifest } from '../../packages/shared/src/extensions';
import {
  WORKFLOW_MODULES,
  type WorkflowModule,
  type WorkflowModuleId,
} from '../../packages/shared/src/workflowModules';
import { SettingsInfo } from './SettingsLayout';
import {
  getEditableStudioSettings,
  updateEditableStudioSettings,
} from '../../services/studio-api/settings';
import { erasePromptWizardData, getPromptWizardData } from '../../services/studio-api/promptWizard';
import { promptWizardEraseError } from './promptWizardErase';
import { reloadInstalledStylePacks } from '../../lib/installedStylePacks';
import { openStudioSettings } from '../../lib/studioSettingsDomains';
import { PackCoverGrid, PackDetail, type BrowsablePack } from './StylePackBrowser';
import {
  forgetExtensionHub,
  getExtensionHub,
  getInstalledPackPreview,
  getRemotePackPreview,
  installExtension,
  listAvailableExtensions,
  removeExtension,
  unlockExtensionHub,
} from '../../services/studio-api/extensions';
import type {
  AvailableExtension,
  AvailableExtensionSource,
  ExtensionOrigin,
  InvalidExtensionFolder,
} from '../../packages/shared/src/extensions';

function formatBytes(value: number) {
  if (value < 1024 * 1024) return `${Math.max(1, Math.round(value / 1024))} KB`;
  return `${formatNumber(value / (1024 * 1024), { minimumFractionDigits: 1, maximumFractionDigits: 1 })} MB`;
}

function statusLabel(extension: AvailableExtension) {
  if (!extension.installedVersion) return t('settings.packs.missing');
  if (extension.updateAvailable)
    return t('settings.packs.updateAvailable', {
      from: extension.installedVersion,
      to: extension.version,
    });
  return extension.installedFrom === 'local'
    ? t('settings.packs.folderVersion', { version: extension.installedVersion })
    : t('settings.packs.installedVersion', { version: extension.installedVersion });
}

function errorText(reason: unknown) {
  return reason instanceof Error ? reason.message : String(reason);
}

interface InstalledListing {
  extensions: ExtensionManifest[];
  installedLayers: Record<string, string[]>;
  origins: Record<string, ExtensionOrigin>;
  invalid: InvalidExtensionFolder[];
}

/** Style packs Studio reads now, from downloads and local folders (ADR 0011). */
function InstalledPacksSection({
  listing,
  packs,
  onOpen,
}: {
  listing: InstalledListing | null;
  packs: readonly BrowsablePack[];
  onOpen: (pack: BrowsablePack) => void;
}) {
  if (!listing) {
    return <p className="text-xs studio-muted">{t('settings.packs.loading')}</p>;
  }
  const { extensions, origins, invalid } = listing;
  const localFolders = [
    ...new Set(
      extensions
        .map((item) => origins[item.id])
        .filter((origin): origin is ExtensionOrigin => origin?.from === 'local')
        .map((origin) => origin.folder),
    ),
  ];

  return (
    <section className="grid gap-(--space-2)" aria-label={t('settings.packs.installedLabel')}>
      {extensions.length === 0 ? (
        <p className="studio-list-row p-(--space-3) text-xs">{t('settings.packs.empty')}</p>
      ) : (
        <>
          {localFolders.map((folder) => (
            <div key={folder} className="flex items-center gap-1.5 text-xs studio-muted">
              <span className="font-mono break-all">{folder}</span>
              <SettingsInfo text={t('settings.packs.folderHint', { folder })} label={folder} />
            </div>
          ))}
          {packs.length ? (
            <PackCoverGrid packs={packs} onOpen={onOpen} compact />
          ) : (
            <p role="status" className="studio-muted">
              {t('settings.packs.emptyInstalled')}
            </p>
          )}
        </>
      )}
      {invalid.length > 0 ? (
        <details className="text-xs">
          <summary className="cursor-pointer text-[color:var(--wb-warning)]">
            {t('settings.packs.invalid', { count: invalid.length })}
          </summary>
          <ul className="mt-1 grid gap-1">
            {invalid.map((item) => (
              <li key={item.folder}>
                <span className="font-mono">{item.folder}</span>: {item.issues.join('; ')}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </section>
  );
}

/**
 * A turned-off Prompt Wizard keeps its library. Local presence and erase stay available here
 * with the same checked backup as the Wizard's own Settings.
 */
function PromptWizardDataFooter({ isEnabled }: { isEnabled: boolean }) {
  const { t } = useT();
  const [present, setPresent] = useState<boolean | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    let cancelled = false;
    getPromptWizardData()
      .then((data) => {
        if (!cancelled) setPresent(data.present);
      })
      .catch(() => {
        if (!cancelled) setPresent(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const erase = async () => {
    setConfirm(false);
    setBusy(true);
    setMessage('');
    try {
      const result = await erasePromptWizardData();
      setMessage(
        result.backupPath
          ? t('promptWizard.settings.erase.done', { path: result.backupPath })
          : t('promptWizard.settings.erase.nothing'),
      );
      setPresent(false);
    } catch (reason) {
      setMessage(promptWizardEraseError(reason));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-auto grid gap-(--space-2) border-t border-[color:var(--wb-line)] pt-(--space-3) text-xs">
      <div className="flex flex-wrap items-center justify-between gap-(--space-2)">
        <div className="flex min-w-0 items-center gap-1.5 text-[color:var(--wb-muted)]">
          <Database className="size-3.5 shrink-0" aria-hidden="true" />
          <span className="font-medium text-[color:var(--wb-ink)]">
            {t('settings.packs.local')}
          </span>
          <span>
            {present === null
              ? t('extensions.runtime.job.checking')
              : present
                ? isEnabled
                  ? t('settings.packs.saved')
                  : t('settings.packs.retained')
                : t('extensions.trust.noTools')}
          </span>
          {present && !isEnabled ? (
            <SettingsInfo
              text={t('promptWizard.settings.erase.offBody')}
              label={t('promptWizard.settings.erase.button')}
            />
          ) : null}
        </div>
        {present && !confirm ? (
          <Button
            variant="secondary"
            size="xs"
            type="button"
            disabled={busy}
            onClick={() => {
              setMessage('');
              setConfirm(true);
            }}
            className="shrink-0 text-[color:var(--wb-danger)]!"
          >
            <Trash className="size-3.5" aria-hidden="true" />
            {busy ? t('promptWizard.settings.erase.busy') : t('promptWizard.settings.erase.button')}
          </Button>
        ) : null}
      </div>
      {present && confirm ? (
        <div
          role="group"
          aria-label={t('promptWizard.settings.erase.confirmTitle')}
          className="grid gap-(--space-2) rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-panel)] p-(--space-3)"
        >
          <div className="flex items-center gap-1.5">
            <span className="font-semibold text-[color:var(--wb-ink)]">
              {t('promptWizard.settings.erase.confirmTitle')}
            </span>
            <SettingsInfo
              text={t('settings.packs.backup')}
              label={t('promptWizard.settings.erase.confirmTitle')}
            />
          </div>
          <div className="flex flex-wrap gap-(--space-2)">
            <Button
              variant="secondary"
              size="xs"
              type="button"
              disabled={busy}
              onClick={() => void erase()}
              className="text-[color:var(--wb-danger)]!"
            >
              <Trash className="size-3.5" aria-hidden="true" />
              {t('promptWizard.settings.erase.confirm')}
            </Button>
            <Button variant="secondary" size="xs" type="button" onClick={() => setConfirm(false)}>
              {t('promptWizard.settings.erase.cancel')}
            </Button>
          </div>
        </div>
      ) : null}
      {message ? (
        <p
          role="status"
          className="text-[11px] leading-snug break-all text-[color:var(--wb-muted)]"
        >
          {message}
        </p>
      ) : null}
    </div>
  );
}

const FEATURE_ICONS: Record<string, typeof Puzzle> = {
  'prompt-wizard': Microscope,
  remaster: MagicWand,
  'visual-perception': Sphere3d,
  parallax: Layers,
  relight: Bulb,
  layers: LayersSplit,
  'new-view': CameraRotate,
  'character-lab': Community,
  'character-sheet': User,
  camera: Camera,
  cinematic: Movie,
  timeline: Clock,
  'animation-sequence': Play,
  spritesheet: ViewGrid,
  'sprite-atlas': Database,
};

function isDefaultOffModule(workflowModule: WorkflowModule): boolean {
  return Boolean(workflowModule.defaultOff);
}

type RegisteredWorkflowModule = (typeof WORKFLOW_MODULES)[number];

function featureTooltipText(
  workflowModule: WorkflowModule,
  t: ReturnType<typeof useT>['t'],
): string {
  return `${workflowModule.description} ${t(
    isDefaultOffModule(workflowModule)
      ? 'settings.modules.tipDefaultOff'
      : 'settings.modules.tipOff',
  )}`;
}

/** Modules with their own settings. The gear opens them; a module that is off shows its kept data. */
const MODULES_WITH_SETTINGS = new Set<string>(['prompt-wizard']);

function ModuleSettingsButton({
  workflowModule,
  enabled,
}: {
  workflowModule: WorkflowModule;
  enabled: boolean;
}) {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const label = t('settings.modules.openSettings', { name: workflowModule.title });
  const trigger = (
    <Button
      variant="ghost"
      size="icon-sm"
      type="button"
      aria-label={label}
      data-tooltip={label}
      onClick={enabled ? () => openStudioSettings('prompt-wizard') : undefined}
      className="shrink-0 text-[color:var(--wb-muted)] hover:text-[color:var(--wb-ink)]"
    >
      <Gear className="size-4" aria-hidden="true" />
    </Button>
  );
  // While the module is off its settings section is hidden; its kept library still shows here.
  if (enabled) return trigger;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={trigger} aria-haspopup="dialog" aria-expanded={open} />
      <PopoverContent
        align="end"
        aria-label={label}
        className="grid w-80 gap-(--space-2) p-(--space-3) text-xs"
      >
        <strong className="text-sm text-[color:var(--wb-ink)]">{label}</strong>
        <p className="text-[color:var(--wb-muted)]">{t('settings.modules.offSettings')}</p>
        <PromptWizardDataFooter isEnabled={false} />
      </PopoverContent>
    </Popover>
  );
}

function FeatureCard({
  workflowModule,
  enabled,
  switchDisabled,
  onToggle,
}: {
  workflowModule: WorkflowModule;
  enabled: boolean;
  switchDisabled: boolean;
  onToggle: (nextChecked: boolean) => void;
}) {
  const { t } = useT();
  const switchId = useId();
  const Icon = FEATURE_ICONS[workflowModule.id] ?? Puzzle;
  const tooltip = featureTooltipText(workflowModule, t);

  return (
    <article
      data-workflow-module={workflowModule.id}
      data-enabled={enabled ? 'true' : 'false'}
      className={`flex flex-col gap-(--space-3) rounded-[var(--wb-radius)] border px-(--space-3) py-(--space-2) transition-colors ${
        enabled
          ? 'border-[color:var(--wb-line)] bg-[color:var(--wb-panel)]'
          : 'border-[color:var(--wb-line)] bg-[color:var(--wb-well)]'
      }`}
    >
      <div className="flex items-center justify-between gap-(--space-3)">
        <div className="flex min-w-0 items-center gap-(--space-3)">
          <span
            className={`inline-grid size-8 shrink-0 place-items-center rounded-[calc(var(--wb-radius)+2px)] border ${
              enabled
                ? 'border-transparent bg-[color:var(--accent-tint)] text-[color:var(--wb-ink)]'
                : 'border-[color:var(--wb-line)] bg-[color:var(--wb-panel)] text-[color:var(--wb-muted)]'
            }`}
            aria-hidden="true"
          >
            <Icon width={17} height={17} />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1">
              <label
                htmlFor={switchId}
                className="cursor-pointer text-sm leading-snug font-semibold text-[color:var(--wb-ink)]"
              >
                {workflowModule.title}
              </label>
              <SettingsInfo text={tooltip} label={workflowModule.title} />
            </div>
            {isDefaultOffModule(workflowModule) ? (
              <span className="text-2xs text-[color:var(--wb-muted)]">
                {t('settings.modules.optionalAddOn')}
              </span>
            ) : null}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {MODULES_WITH_SETTINGS.has(workflowModule.id) ? (
            <ModuleSettingsButton workflowModule={workflowModule} enabled={enabled} />
          ) : null}
          <Switch
            id={switchId}
            className="shrink-0"
            aria-label={t('settings.modules.switch', { name: workflowModule.title })}
            checked={enabled}
            disabled={switchDisabled}
            onCheckedChange={onToggle}
          />
        </div>
      </div>
    </article>
  );
}

/** Turns optional Studio features and workflow modules on or off; changes apply after a reload (ADR 0011). */
export function WorkflowModulesPanel() {
  const { t } = useT();
  const [needsReload, setNeedsReload] = useState(false);
  const [disabled, setDisabled] = useState<WorkflowModuleId[] | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | 'enabled' | 'disabled'>('all');

  useEffect(() => {
    getEditableStudioSettings()
      .then((settings) => setDisabled(settings.disabledWorkflowModules))
      .catch((reason: unknown) => setError(errorText(reason)));
  }, []);

  const toggle = async (id: WorkflowModuleId, enabled: boolean) => {
    if (!disabled) return;
    const next = enabled ? disabled.filter((item) => item !== id) : [...disabled, id];
    setSaving(true);
    setError(null);
    try {
      const saved = await updateEditableStudioSettings({ disabledWorkflowModules: next });
      setDisabled(saved.disabledWorkflowModules);
      setNeedsReload(true);
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setSaving(false);
    }
  };

  const orderedModules = useMemo<RegisteredWorkflowModule[]>(
    () =>
      [...WORKFLOW_MODULES].sort(
        (left, right) => Number(isDefaultOffModule(right)) - Number(isDefaultOffModule(left)),
      ),
    [],
  );

  const isModuleEnabled = (id: WorkflowModuleId) => (disabled ? !disabled.includes(id) : true);
  const enabledCount = orderedModules.filter((item) => isModuleEnabled(item.id)).length;
  const disabledCount = orderedModules.length - enabledCount;
  const visibleModules = orderedModules.filter((item) => {
    if (filter === 'enabled') return isModuleEnabled(item.id);
    if (filter === 'disabled') return !isModuleEnabled(item.id);
    return true;
  });

  return (
    <section className="grid gap-(--space-3)" aria-label={t('settings.group.modules')}>
      <div className="flex flex-wrap items-center gap-(--space-3)">
        <div
          className="flex flex-wrap items-center gap-1.5"
          role="group"
          aria-label={t('settings.modules.filter')}
        >
          {(
            [
              ['all', t('settings.modules.filterAll', { count: String(orderedModules.length) })],
              ['enabled', t('settings.modules.filterOn', { count: String(enabledCount) })],
              ['disabled', t('settings.modules.filterOff', { count: String(disabledCount) })],
            ] as const
          ).map(([id, label]) => (
            <Button
              key={id}
              type="button"
              variant="secondary"
              size="xs"
              aria-pressed={filter === id}
              className="font-normal aria-pressed:bg-[color:var(--accent-tint)] aria-pressed:font-semibold"
              onClick={() => setFilter(id)}
            >
              {label}
            </Button>
          ))}
        </div>
      </div>

      {needsReload ? (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-(--space-3) rounded-[var(--wb-radius)] border border-[color:color-mix(in_oklab,var(--wb-warning)_30%,transparent)] bg-[color:color-mix(in_oklab,var(--wb-warning)_10%,transparent)] px-(--space-4) py-(--space-3)"
        >
          <span className="text-xs font-medium text-[color:var(--wb-ink)]">
            {t('settings.modules.reloadHint')}
          </span>
          <Button
            variant="secondary"
            size="sm"
            type="button"
            onClick={() => window.location.reload()}
          >
            <RefreshCw className="size-3.5" aria-hidden="true" />
            {t('settings.modules.reloadNow')}
          </Button>
        </div>
      ) : null}

      {error ? (
        <p role="alert" className="text-xs text-[color:var(--wb-danger)]">
          {error}
        </p>
      ) : null}

      {visibleModules.length === 0 ? (
        <p
          role="status"
          className="rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] p-(--space-4) text-xs text-[color:var(--wb-muted)]"
        >
          {t(filter === 'enabled' ? 'settings.modules.noneOn' : 'settings.modules.noneOff')}
        </p>
      ) : (
        <div className="grid gap-(--space-3) sm:grid-cols-2">
          {visibleModules.map((workflowModule) => (
            <FeatureCard
              key={workflowModule.id}
              workflowModule={{
                ...workflowModule,
                title:
                  workflowModule.id === 'prompt-wizard'
                    ? t('nav.promptWizard')
                    : getRecipeShellTitle(workflowModule.recipeIds[0]!),
                description: t(`settings.modules.about.${workflowModule.id}`),
              }}
              enabled={isModuleEnabled(workflowModule.id)}
              switchDisabled={!disabled || saving}
              onToggle={(nextChecked) => void toggle(workflowModule.id, nextChecked)}
            />
          ))}
        </div>
      )}
    </section>
  );
}

/** Unlocks a private pack hub with the link and password its owner shared. */
function PrivateHubSection({ onChanged }: { onChanged: () => Promise<void> }) {
  const [hub, setHub] = useState<{ configured: boolean; url: string | null } | null>(null);
  const [url, setUrl] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getExtensionHub()
      .then(setHub)
      .catch((reason: unknown) => setError(errorText(reason)));
  }, []);

  const act = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      setPassword('');
      setHub(await getExtensionHub());
      await onChanged();
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setBusy(false);
    }
  };

  return (
    <details className="settings-disclosure" open={hub?.configured || undefined}>
      <summary aria-label={t('settings.packs.private')}>
        <span>{t('settings.packs.private')}</span>
        <SettingsInfo text={t('settings.packs.privateHint')} label={t('settings.packs.private')} />
      </summary>
      {hub?.configured ? (
        <div className="studio-list-row flex items-center justify-between gap-(--space-3) p-(--space-3)">
          <span className="min-w-0 text-xs">
            {t('settings.packs.unlocked')}{' '}
            {hub.url && <strong className="break-all">{hub.url}</strong>}
          </span>
          <Button
            variant="secondary"
            type="button"
            disabled={busy}
            onClick={() => void act(forgetExtensionHub)}
            className="px-(--space-3)"
          >
            {t('settings.packs.forget')}
          </Button>
        </div>
      ) : (
        <form
          className="grid gap-(--space-2)"
          onSubmit={(event) => {
            event.preventDefault();
            void act(() => unlockExtensionHub(url, password));
          }}
        >
          <Input
            type="url"
            inputMode="url"
            autoComplete="off"
            placeholder="https://…"
            aria-label={t('settings.packs.link')}
            value={url}
            onChange={(event) => setUrl(event.target.value)}
            required
          />
          <Input
            type="password"
            autoComplete="off"
            placeholder={t('settings.packs.password')}
            aria-label={t('settings.packs.hubPassword')}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            required
          />
          <Button
            variant="secondary"
            type="submit"
            disabled={busy}
            className="justify-self-start px-(--space-3)"
          >
            {busy ? t('extensions.runtime.job.checking') : t('settings.packs.unlock')}
          </Button>
        </form>
      )}
      {error ? (
        <p role="alert" className="text-xs text-[color:var(--wb-danger)]">
          {error}
        </p>
      ) : null}
    </details>
  );
}

/**
 * Shows the style packs Studio reads as a browsable cover grid, installs more from remote
 * Extension Sources and turns workflow modules on or off (ADR 0011).
 */
function packInstallState(extension: AvailableExtension, withCards: Record<string, boolean>) {
  const canInstall = !extension.installedVersion || extension.updateAvailable;
  const cardsLayer = extension.layers?.find((layer) => layer.name === 'cards');
  const hasCards = extension.installedLayers.includes('cards');
  const wantsCards = withCards[extension.id] ?? hasCards;
  const layers: 'cards'[] = cardsLayer && wantsCards ? ['cards'] : [];
  const canAddCards =
    Boolean(cardsLayer) &&
    extension.installedFrom === 'download' &&
    !extension.updateAvailable &&
    !hasCards;
  return { canInstall, cardsLayer, wantsCards, layers, canAddCards };
}

function RemotePackActions({
  source,
  extension,
  busyId,
  withCards,
  setWithCards,
  run,
}: {
  source: AvailableExtensionSource;
  extension: AvailableExtension;
  busyId: string | null;
  withCards: Record<string, boolean>;
  setWithCards: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;
  run: (id: string, action: () => Promise<unknown>) => Promise<void>;
}) {
  const busy = busyId === extension.id;
  const { canInstall, cardsLayer, wantsCards, layers, canAddCards } = packInstallState(
    extension,
    withCards,
  );
  return (
    <>
      {cardsLayer && canInstall ? (
        <label className="flex items-center gap-(--space-2) text-xs">
          <Switch
            checked={wantsCards}
            disabled={busyId !== null}
            onCheckedChange={(nextChecked) =>
              setWithCards((current) => ({ ...current, [extension.id]: nextChecked }))
            }
          />
          {t('settings.packs.quality', { size: formatBytes(cardsLayer.bytes) })}
        </label>
      ) : null}
      {canInstall ? (
        <Button
          variant="default"
          type="button"
          disabled={busyId !== null}
          onClick={() =>
            void run(extension.id, () => installExtension(source.id, extension.id, layers))
          }
          className="px-(--space-3)"
        >
          {busy
            ? t('settings.packs.installing')
            : extension.installedVersion
              ? t('settings.packs.update')
              : t('extensions.available.install')}
        </Button>
      ) : null}
      {canAddCards && cardsLayer ? (
        <Button
          variant="secondary"
          type="button"
          disabled={busyId !== null}
          onClick={() =>
            void run(extension.id, () => installExtension(source.id, extension.id, ['cards']))
          }
          className="px-(--space-3)"
        >
          {busy
            ? t('settings.packs.downloading')
            : t('settings.packs.addCards', { size: formatBytes(cardsLayer.bytes) })}
        </Button>
      ) : null}
    </>
  );
}

function AvailablePackSources({
  sources,
  remotePacks,
  onOpen,
  searching,
}: {
  sources: AvailableExtensionSource[] | null;
  searching: boolean;
  remotePacks: Map<string, BrowsablePack[]>;
  onOpen: (pack: BrowsablePack) => void;
}) {
  return (
    <>
      {sources?.map((source) => (
        <section
          key={source.id}
          className="grid gap-(--space-2)"
          aria-label={t('settings.packs.source', { name: source.label })}
        >
          <h4 className="text-xs font-semibold">{source.label}</h4>
          {source.error ? (
            <p className="text-xs text-[color:var(--wb-danger)]">{source.error}</p>
          ) : source.extensions.length === 0 ? (
            <p className="text-xs studio-muted">{t('settings.packs.nonePublished')}</p>
          ) : !remotePacks.get(source.id)?.length ? (
            <p className="text-xs studio-muted">
              {searching ? t('settings.packs.noneMatch') : t('settings.packs.noneHere')}
            </p>
          ) : (
            <PackCoverGrid packs={remotePacks.get(source.id) ?? []} onOpen={onOpen} />
          )}
        </section>
      ))}
    </>
  );
}

function BulkInstallControl({
  count,
  bulkBytes,
  busyId,
  installAll,
  bulkWithCards,
  setBulkWithCards,
  bulkProgress,
}: {
  count: number;
  bulkBytes: number;
  busyId: string | null;
  installAll: () => Promise<void>;
  bulkWithCards: boolean;
  setBulkWithCards: React.Dispatch<React.SetStateAction<boolean>>;
  bulkProgress: string | null;
}) {
  return (
    <>
      {count > 1 ? (
        <div className="studio-list-row flex flex-wrap items-center gap-(--space-3) p-(--space-3) text-xs">
          <Button
            variant="secondary"
            type="button"
            disabled={busyId !== null}
            onClick={() => void installAll()}
            className="px-(--space-3)"
          >
            {t('settings.packs.installAll', { count, size: formatBytes(bulkBytes) })}
          </Button>
          <label className="flex items-center gap-(--space-2)">
            <Switch
              checked={bulkWithCards}
              disabled={busyId !== null}
              onCheckedChange={(nextChecked) => setBulkWithCards(nextChecked)}
            />
            {t('settings.packs.includeCards')}
          </label>
          {bulkProgress ? <span role="status">{bulkProgress}</span> : null}
        </div>
      ) : null}
    </>
  );
}

function buildInstalledBrowsablePacks(installed: InstalledListing | null): BrowsablePack[] {
  const installedPackIds = new Set(installed?.extensions.map((item) => item.stylePack.id) ?? []);
  return (installed?.extensions ?? []).map((extension) => {
    const origin = installed?.origins[extension.id];
    const hasCards = installed?.installedLayers[extension.id]?.includes('cards') ?? false;
    const hidden = Object.values(extension.stylePack.copiedFrom ?? {}).filter((source) =>
      installedPackIds.has(source.packId),
    ).length;
    const count = extension.stylePack.presetCount;
    return {
      key: `installed:${extension.id}`,
      packId: extension.stylePack.id,
      icon: extension.stylePack.icon,
      version: extension.version,
      title: extension.title,
      subtitle: [
        t('settings.packs.included', { count }),
        hidden > 0
          ? t('settings.packs.overlap', { unique: Math.max(0, count - hidden), hidden })
          : null,
        t(origin?.from === 'download' ? 'settings.packs.installed' : 'settings.packs.localInstall'),
        t(hasCards ? 'settings.packs.fullCards' : 'settings.packs.previews'),
      ]
        .filter(Boolean)
        .join(' · '),
      loadPreview: () => getInstalledPackPreview(extension.id),
    };
  });
}

function buildRemoteBrowsablePacks(
  sources: AvailableExtensionSource[] | null,
): Map<string, BrowsablePack[]> {
  return new Map<string, BrowsablePack[]>(
    (sources ?? []).map((source) => [
      source.id,
      source.extensions
        .filter((extension) => !extension.installedVersion || extension.updateAvailable)
        .map((extension) => ({
          key: `remote:${source.id}:${extension.id}`,
          packId: extension.id,
          icon: extension.icon,
          version: extension.version,
          title: extension.title,
          subtitle: `${statusLabel(extension)} · ${formatBytes(extension.bytes)}`,
          loadPreview: () => getRemotePackPreview(source.id, extension.id),
        })),
    ]),
  );
}

function filterExtensionsBySection(
  sources: AvailableExtensionSource[] | null,
  remotePacks: Map<string, BrowsablePack[]>,
  section: 'installed' | 'discover' | 'updates',
  query: string,
  bulkWithCards: boolean,
) {
  const needle = query.trim().toLowerCase();
  const matches = (pack: BrowsablePack) =>
    `${pack.title} ${pack.packId} ${pack.subtitle}`.toLowerCase().includes(needle);
  const allRemote = (sources ?? []).flatMap((source) => source.extensions);
  const discoveryCount = allRemote.filter((extension) => !extension.installedVersion).length;
  const updateCount = allRemote.filter((extension) => extension.updateAvailable).length;
  const sectionMatches = (extension: AvailableExtension) =>
    section === 'updates' ? extension.updateAvailable : !extension.installedVersion;
  const sectionRemotePacks = new Map(
    (sources ?? []).map((source) => [
      source.id,
      (remotePacks.get(source.id) ?? []).filter(
        (pack) =>
          source.extensions.some(
            (extension) =>
              pack.key === `remote:${source.id}:${extension.id}` && sectionMatches(extension),
          ) && matches(pack),
      ),
    ]),
  );
  const installable = (sources ?? []).flatMap((source) =>
    source.extensions
      .filter(
        (extension) =>
          sectionMatches(extension) &&
          sectionRemotePacks
            .get(source.id)
            ?.some((pack) => pack.key === `remote:${source.id}:${extension.id}`),
      )
      .map((extension) => ({ source, extension })),
  );
  const bulkWantsCards = (extension: AvailableExtension) =>
    bulkWithCards || extension.installedLayers.includes('cards');
  const bulkBytes = installable.reduce(
    (total, { extension }) =>
      total +
      extension.bytes +
      (bulkWantsCards(extension)
        ? (extension.layers?.find((layer) => layer.name === 'cards')?.bytes ?? 0)
        : 0),
    0,
  );
  return {
    matches,
    discoveryCount,
    updateCount,
    sectionRemotePacks,
    installable,
    bulkWantsCards,
    bulkBytes,
  };
}

export function SettingsExtensionsPanel() {
  const { language } = useT();
  const [installed, setInstalled] = useState<InstalledListing | null>(null);
  const [sources, setSources] = useState<AvailableExtensionSource[] | null>(null);
  const [tokenConfigured, setTokenConfigured] = useState(false);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [needsReload, setNeedsReload] = useState(false);
  const [withCards, setWithCards] = useState<Record<string, boolean>>({});
  const [bulkWithCards, setBulkWithCards] = useState(false);
  const [bulkProgress, setBulkProgress] = useState<string | null>(null);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [section, setSection] = useState<'installed' | 'discover' | 'updates'>('installed');
  const [query, setQuery] = useState('');

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [installedResult, availableResult] = await Promise.allSettled([
        reloadInstalledStylePacks(),
        listAvailableExtensions(),
      ]);
      if (installedResult.status === 'fulfilled') setInstalled(installedResult.value);
      if (availableResult.status === 'fulfilled') {
        // Code extensions install from Settings → Code extensions, never as style packs.
        setSources(
          availableResult.value.sources.map((source) => ({
            ...source,
            extensions: source.extensions.filter((extension) => extension.kind !== 'code'),
          })),
        );
        setTokenConfigured(availableResult.value.tokenConfigured);
      }
      const failure = [installedResult, availableResult].find((item) => item.status === 'rejected');
      if (failure?.status === 'rejected') setError(errorText(failure.reason));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const run = async (id: string, action: () => Promise<unknown>) => {
    setBusyId(id);
    setError(null);
    try {
      await action();
      setNeedsReload(true);
      await refresh();
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setBusyId(null);
    }
  };

  const installedPacks = useMemo(
    () => buildInstalledBrowsablePacks(installed),
    [installed, language],
  );
  const remotePacks = useMemo(() => buildRemoteBrowsablePacks(sources), [sources, language]);
  const {
    matches,
    discoveryCount,
    updateCount,
    sectionRemotePacks,
    installable,
    bulkWantsCards,
    bulkBytes,
  } = filterExtensionsBySection(sources, remotePacks, section, query, bulkWithCards);

  const installAll = async () => {
    const failures: string[] = [];
    setBusyId('bulk');
    setError(null);
    for (const [index, { source, extension }] of installable.entries()) {
      setBulkProgress(
        t('settings.packs.progress', {
          index: index + 1,
          total: installable.length,
          name: extension.title,
        }),
      );
      try {
        // react-doctor-disable-next-line react-doctor/async-await-in-loop -- ordered installs share the extension catalog and preserve one-pack progress and bounded unpacking
        await installExtension(source.id, extension.id, bulkWantsCards(extension) ? ['cards'] : []);
      } catch (reason) {
        failures.push(`${extension.title}: ${errorText(reason)}`);
      }
    }
    setBulkProgress(null);
    setBusyId(null);
    if (failures.length < installable.length) setNeedsReload(true);
    if (failures.length > 0)
      setError(t('settings.packs.failures', { failures: failures.join(' · ') }));
    await refresh();
  };

  const openInstalled = installed?.extensions.find(
    (extension) => `installed:${extension.id}` === openKey,
  );
  const openRemote = (sources ?? [])
    .flatMap((source) => source.extensions.map((extension) => ({ source, extension })))
    .find(({ source, extension }) => `remote:${source.id}:${extension.id}` === openKey);
  const openPack =
    installedPacks.find((pack) => pack.key === openKey) ??
    [...remotePacks.values()].flat().find((pack) => pack.key === openKey);
  const packActions = openInstalled ? (
    installed?.origins[openInstalled.id]?.from === 'download' ? (
      <Button
        variant="secondary"
        type="button"
        disabled={busyId !== null}
        onClick={() => void run(openInstalled.id, () => removeExtension(openInstalled.id))}
        className="px-(--space-3)"
      >
        {busyId === openInstalled.id ? t('settings.packs.removing') : t('extensions.action.remove')}
      </Button>
    ) : null
  ) : openRemote ? (
    <RemotePackActions
      source={openRemote.source}
      extension={openRemote.extension}
      busyId={busyId}
      withCards={withCards}
      setWithCards={setWithCards}
      run={run}
    />
  ) : null;

  const installedStyleCount = (installed?.extensions ?? []).reduce(
    (total, item) => total + item.stylePack.presetCount,
    0,
  );

  return (
    <div className="grid gap-(--space-4)">
      <ExtensionsHeaderBar
        installed={installed}
        installedStyleCount={installedStyleCount}
        updateCount={updateCount}
        loading={loading}
        needsReload={needsReload}
        error={error}
        onRefresh={() => void refresh()}
      />
      <AnimatePresence mode="wait">
        {openPack ? (
          <MotionDiv
            key={openPack.key}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 6 }}
            transition={{ duration: 0.15 }}
          >
            <PackDetail pack={openPack} onBack={() => setOpenKey(null)} actions={packActions} />
          </MotionDiv>
        ) : (
          <MotionDiv
            key="pack-list"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            className="grid gap-(--space-4)"
          >
            <ExtensionsPackListSection
              section={section}
              onSectionChange={setSection}
              query={query}
              onQueryChange={setQuery}
              installed={installed}
              installedPacks={installedPacks.filter(matches)}
              sources={sources}
              discoveryCount={discoveryCount}
              updateCount={updateCount}
              tokenConfigured={tokenConfigured}
              sectionRemotePacks={sectionRemotePacks}
              installableCount={installable.length}
              bulkBytes={bulkBytes}
              busyId={busyId}
              bulkWithCards={bulkWithCards}
              setBulkWithCards={setBulkWithCards}
              bulkProgress={bulkProgress}
              error={error}
              onInstallAll={installAll}
              onRefresh={refresh}
              onOpenPack={(key) => setOpenKey(key)}
            />
          </MotionDiv>
        )}
      </AnimatePresence>
    </div>
  );
}

function ExtensionsHeaderBar({
  installed,
  installedStyleCount,
  updateCount,
  loading,
  needsReload,
  error,
  onRefresh,
}: {
  installed: InstalledListing | null;
  installedStyleCount: number;
  updateCount: number;
  loading: boolean;
  needsReload: boolean;
  error: string | null;
  onRefresh: () => void;
}) {
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-(--space-3) border-b border-[color:var(--wb-line)] pb-(--space-3)">
        <div className="flex flex-wrap items-center gap-(--space-2)">
          {installed ? (
            <div className="flex flex-wrap items-center gap-(--space-2) text-[11px]">
              <span className="inline-flex h-5 items-center rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] px-(--space-2) font-medium text-[color:var(--wb-ink)]">
                {t('settings.packs.installedCount', { count: installed.extensions.length })}
              </span>
              <span className="inline-flex h-5 items-center rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] px-(--space-2) font-medium text-[color:var(--wb-muted)]">
                {t('settings.packs.styleCount', { count: installedStyleCount })}
              </span>
              {updateCount > 0 ? (
                <span className="inline-flex h-5 items-center rounded-[var(--wb-radius)] border border-[color:color-mix(in_oklab,var(--wb-warning)_25%,transparent)] bg-[color:color-mix(in_oklab,var(--wb-warning)_12%,transparent)] px-(--space-2) font-semibold text-[color:var(--wb-warning)]">
                  {t('settings.packs.updateCount', { count: updateCount })}
                </span>
              ) : null}
            </div>
          ) : null}
          <SettingsInfo text={t('settings.packs.hint')} label={t('settings.group.packs')} />
        </div>
        <Button
          variant="secondary"
          type="button"
          onClick={onRefresh}
          disabled={loading}
          className="flex items-center gap-(--space-2) px-(--space-3)"
        >
          {loading ? (
            <LoaderCircle size={13} className="animate-spin" />
          ) : (
            <RefreshCw width={13} height={13} />
          )}
          {t('settings.providers.checkAgain')}
        </Button>
      </div>

      {needsReload ? (
        <div
          role="status"
          className="studio-list-row flex items-center justify-between gap-(--space-3) p-(--space-3)"
        >
          <span className="text-xs">{t('settings.packs.reload')}</span>
          <Button
            variant="secondary"
            type="button"
            onClick={() => window.location.reload()}
            className="px-(--space-3)"
          >
            {t('settings.modules.reloadNow')}
          </Button>
        </div>
      ) : null}

      {error ? (
        <p role="alert" className="text-xs text-[color:var(--wb-danger)]">
          {error}
        </p>
      ) : null}
    </>
  );
}

function ExtensionsPackListSection({
  section,
  onSectionChange,
  query,
  onQueryChange,
  installed,
  installedPacks,
  sources,
  discoveryCount,
  updateCount,
  tokenConfigured,
  sectionRemotePacks,
  installableCount,
  bulkBytes,
  busyId,
  bulkWithCards,
  setBulkWithCards,
  bulkProgress,
  error,
  onInstallAll,
  onRefresh,
  onOpenPack,
}: {
  section: 'installed' | 'discover' | 'updates';
  onSectionChange: (section: 'installed' | 'discover' | 'updates') => void;
  query: string;
  onQueryChange: (value: string) => void;
  installed: InstalledListing | null;
  installedPacks: BrowsablePack[];
  sources: AvailableExtensionSource[] | null;
  discoveryCount: number;
  updateCount: number;
  tokenConfigured: boolean;
  sectionRemotePacks: Map<string, BrowsablePack[]>;
  installableCount: number;
  bulkBytes: number;
  busyId: string | null;
  bulkWithCards: boolean;
  setBulkWithCards: React.Dispatch<React.SetStateAction<boolean>>;
  bulkProgress: string | null;
  error: string | null;
  onInstallAll: () => Promise<void>;
  onRefresh: () => Promise<void>;
  onOpenPack: (key: string) => void;
}) {
  return (
    <>
      <div className="sticky top-0 z-10 grid gap-(--space-3) bg-[color:var(--card)] py-(--space-2)">
        <nav aria-label={t('settings.packs.sections')} className="flex flex-wrap gap-(--space-2)">
          {(
            [
              [
                'installed',
                t('settings.packs.installedTab', { count: installed?.extensions.length ?? '…' }),
              ],
              [
                'discover',
                t('settings.packs.discoverTab', { count: sources ? discoveryCount : '…' }),
              ],
              ['updates', t('settings.packs.updatesTab', { count: sources ? updateCount : '…' })],
            ] as const
          ).map(([id, label]) => (
            <Button
              key={id}
              type="button"
              variant="secondary"
              aria-pressed={section === id}
              data-pack-section={id}
              className="min-h-(--control-height) font-normal aria-pressed:bg-[color:var(--accent-tint)]"
              onClick={() => onSectionChange(id)}
            >
              {label}
            </Button>
          ))}
        </nav>
        <div className="styles-catalog-search">
          <Input
            type="search"
            aria-label={t('settings.packs.search')}
            placeholder={t('settings.packs.searchHint')}
            leading={<Search width={16} height={16} aria-hidden="true" />}
            containerClassName="styles-catalog-search-well"
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
            onClear={() => onQueryChange('')}
          />
        </div>
      </div>
      {section === 'installed' && (
        <InstalledPacksSection
          listing={installed}
          packs={installedPacks}
          onOpen={(pack) => onOpenPack(pack.key)}
        />
      )}

      {(section === 'discover' || section === 'updates') && (
        <section
          className="grid gap-(--space-2) border-t border-[color:var(--wb-line)] pt-(--space-4)"
          aria-label={t('settings.packs.getMore')}
        >
          <div className="flex items-center gap-1.5">
            <h3 className="text-sm font-semibold">
              {section === 'updates' ? t('settings.packs.updates') : t('settings.packs.discover')}
            </h3>
            <SettingsInfo
              text={[
                t('settings.packs.installHint'),
                tokenConfigured ? t('settings.packs.token') : null,
              ]
                .filter(Boolean)
                .join(' ')}
              label={
                section === 'updates' ? t('settings.packs.updates') : t('settings.packs.discover')
              }
            />
          </div>

          <BulkInstallControl
            count={installableCount}
            bulkBytes={bulkBytes}
            busyId={busyId}
            installAll={onInstallAll}
            bulkWithCards={bulkWithCards}
            setBulkWithCards={setBulkWithCards}
            bulkProgress={bulkProgress}
          />

          {sources === null && !error ? (
            <p className="text-xs studio-muted">{t('settings.packs.checking')}</p>
          ) : null}

          <AvailablePackSources
            sources={sources}
            remotePacks={sectionRemotePacks}
            searching={Boolean(query.trim())}
            onOpen={(pack) => onOpenPack(pack.key)}
          />

          {section === 'discover' && <PrivateHubSection onChanged={onRefresh} />}
        </section>
      )}
    </>
  );
}
