import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Input } from '@/components/ui/input';
import {
  IconArrowLeft as ArrowLeft,
  IconDownload as Download,
  IconPlus as Plus,
  IconRefresh as RefreshCw,
  IconSearchFilled as Search,
  IconShoppingBag as Bag,
} from '@tabler/icons-react';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { formatBytes, t, useT } from '../../lib/i18n';
import { AnimatePresence, MotionDiv } from '../../lib/gsapMotion';
import type { ExtensionManifest } from '../../packages/shared/src/extensions';
import { ConfirmationModal } from '../ConfirmationModal';
import { SettingsGroup, SettingsInfo, SettingsProblem, SettingsRow } from './SettingsLayout';
import { reloadInstalledStylePacks } from '../../lib/installedStylePacks';
import { lookForNextGift } from '../../hooks/useGift';
import {
  refreshPackStore,
  usePackStore,
  useStoreConnecting,
  useStoreLink,
} from '../../hooks/usePackStore';
import { StoreConnectRow, StoreDoorRow, StorePacksSection } from './StorePacks';
import { PackCoverGrid, PackDetail, PackList, type BrowsablePack } from './StylePackBrowser';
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

/** `mine` needs a store and a signed-in person; without them it never shows. */
type PackSection = 'installed' | 'discover' | 'mine';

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
  updateAction,
}: {
  listing: InstalledListing | null;
  packs: readonly BrowsablePack[];
  onOpen: (pack: BrowsablePack) => void;
  updateAction: (pack: BrowsablePack) => ReactNode;
}) {
  if (!listing) {
    return <p className="settings-note">{t('settings.packs.loading')}</p>;
  }
  const { extensions, invalid } = listing;
  return (
    <section className="grid gap-(--space-2)" aria-label={t('settings.packs.installedLabel')}>
      {packs.length ? (
        <PackList packs={packs} onOpen={onOpen} action={updateAction} />
      ) : (
        <p role="status" className="settings-note">
          {t(extensions.length === 0 ? 'settings.packs.empty' : 'settings.packs.emptyInstalled')}
        </p>
      )}
      {invalid.length > 0 ? (
        <details className="text-xs [overflow-wrap:anywhere]">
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
        <div className="flex flex-wrap items-center justify-between gap-(--space-3) pt-(--space-2)">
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
 * Shows the style packs Studio reads as a browsable cover grid and installs more from remote
 * Extension Sources (ADR 0011).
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
  emptyLabel,
}: {
  sources: AvailableExtensionSource[] | null;
  /** What it means that no source has a pack to show. */
  emptyLabel: string;
  remotePacks: Map<string, BrowsablePack[]>;
  onOpen: (pack: BrowsablePack) => void;
}) {
  if (!sources?.length) return null;
  const shown = sources.filter((source) => source.error || remotePacks.get(source.id)?.length);
  if (shown.length === 0)
    return (
      <p role="status" className="text-xs studio-muted">
        {emptyLabel}
      </p>
    );
  // The name of the source tells packs apart only when there is more than one, or when it fails.
  const named = shown.length > 1 || shown.some((source) => source.error);
  return (
    <>
      {shown.map((source) => (
        <section
          key={source.id}
          className="grid gap-(--space-2)"
          aria-label={t('settings.packs.source', { name: source.label })}
        >
          {named ? <h4 className="text-xs font-semibold">{source.label}</h4> : null}
          {source.error ? (
            <p className="text-xs text-[color:var(--wb-danger)]">{source.error}</p>
          ) : (
            <PackCoverGrid packs={remotePacks.get(source.id) ?? []} onOpen={onOpen} />
          )}
        </section>
      ))}
    </>
  );
}

function BulkInstallControl({
  updates,
  count,
  bulkBytes,
  busyId,
  installAll,
  bulkWithCards,
  setBulkWithCards,
  bulkProgress,
}: {
  updates: boolean;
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
        <div className="flex flex-wrap items-center gap-(--space-3) text-xs">
          <Button
            variant={updates ? 'default' : 'secondary'}
            type="button"
            disabled={busyId !== null}
            onClick={() => void installAll()}
            className="max-w-full px-(--space-3) whitespace-normal"
          >
            {t(updates ? 'settings.packs.updateAll' : 'settings.packs.installAll', {
              count,
              size: formatBytes(bulkBytes),
            })}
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
        t('settings.packs.styles', { count }),
        t('settings.packs.version', { version: extension.version }),
      ].join(' · '),
      facts: [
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
  section: PackSection,
  query: string,
  bulkWithCards: boolean,
) {
  const needle = query.trim().toLowerCase();
  const matches = (pack: BrowsablePack) =>
    `${pack.title} ${pack.packId} ${pack.subtitle}`.toLowerCase().includes(needle);
  const allRemote = (sources ?? []).flatMap((source) => source.extensions);
  const discoveryCount = allRemote.filter((extension) => !extension.installedVersion).length;
  const sectionMatches = (extension: AvailableExtension) =>
    section === 'installed' ? extension.updateAvailable : !extension.installedVersion;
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
  // Trying again reads the lists; an install that failed starts again from its own button.
  const [loadFailed, setLoadFailed] = useState(false);
  const [removing, setRemoving] = useState<ExtensionManifest | null>(null);
  const [needsReload, setNeedsReload] = useState(false);
  const [withCards, setWithCards] = useState<Record<string, boolean>>({});
  const [bulkWithCards, setBulkWithCards] = useState(false);
  const [bulkProgress, setBulkProgress] = useState<string | null>(null);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [section, setSection] = useState<PackSection>('installed');
  const [query, setQuery] = useState('');
  const [storeNote, setStoreNote] = useState<string | null>(null);
  const store = usePackStore();
  const storeLink = useStoreLink();
  const signedIn = store !== null && store.account !== 'signed_out';
  const openSection = (next: PackSection) => {
    setSection(next);
    setQuery('');
    setOpenKey(null);
    setStoreNote(null);
  };
  useStoreConnecting(store, () => openSection('mine'));

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    setLoadFailed(false);
    try {
      const [installedResult, availableResult] = await Promise.allSettled([
        reloadInstalledStylePacks(),
        listAvailableExtensions(),
      ]);
      if (installedResult.status === 'fulfilled') setInstalled(installedResult.value);
      if (availableResult.status === 'fulfilled') {
        // Code extensions install from Settings → Extensions, never as style packs.
        setSources(
          availableResult.value.sources.map((source) => ({
            ...source,
            extensions: source.extensions.filter((extension) => extension.kind !== 'code'),
          })),
        );
        setTokenConfigured(availableResult.value.tokenConfigured);
      }
      const failure = [installedResult, availableResult].find((item) => item.status === 'rejected');
      if (failure?.status === 'rejected') {
        setError(errorText(failure.reason));
        setLoadFailed(true);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    void lookForNextGift();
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
  const { matches, discoveryCount, sectionRemotePacks, installable, bulkWantsCards, bulkBytes } =
    filterExtensionsBySection(sources, remotePacks, section, query, bulkWithCards);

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
    await refresh();
    if (failures.length > 0) {
      const message = t('settings.packs.failures', { failures: failures.join(' · ') });
      setError((refreshError) => (refreshError ? `${message} · ${refreshError}` : message));
    }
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
        onClick={() => setRemoving(openInstalled)}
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

  const updateAction = (pack: BrowsablePack) => {
    const update = (sources ?? [])
      .flatMap((source) => source.extensions.map((extension) => ({ source, extension })))
      .find(
        ({ extension }) => extension.updateAvailable && pack.key === `installed:${extension.id}`,
      );
    if (!update) return null;
    const { source, extension } = update;
    return (
      <Button
        variant="secondary"
        size="sm"
        type="button"
        disabled={busyId !== null}
        onClick={() =>
          void run(extension.id, () =>
            installExtension(
              source.id,
              extension.id,
              packInstallState(extension, withCards).layers,
            ),
          )
        }
      >
        <Download aria-hidden="true" />
        {busyId === extension.id
          ? t('settings.packs.installing')
          : t('settings.packs.updateTo', { version: extension.version })}
      </Button>
    );
  };
  const openOrigin = openInstalled && installed?.origins[openInstalled.id];

  return (
    <SettingsGroup
      id="styles.packs"
      count={installed?.extensions.length}
      action={
        <div className="flex flex-wrap justify-end gap-(--space-2)">
          <Button
            variant="ghost"
            size="sm"
            type="button"
            aria-label={t('settings.packs.check')}
            disabled={loading}
            onClick={() => void refresh()}
          >
            <RefreshCw
              aria-hidden="true"
              className={loading ? 'animate-spin motion-reduce:animate-none' : undefined}
            />
            <span className="max-sm:sr-only">{t('settings.packs.check')}</span>
          </Button>
          {signedIn ? (
            <Button
              variant="secondary"
              size="sm"
              type="button"
              aria-pressed={section === 'mine'}
              onClick={() => openSection('mine')}
            >
              <Bag aria-hidden="true" />
              {t('store.mine')}
            </Button>
          ) : null}
          <Button
            variant="secondary"
            size="sm"
            type="button"
            aria-pressed={section === 'discover'}
            onClick={() => openSection('discover')}
          >
            <Plus aria-hidden="true" />
            {t('settings.packs.discover')}
            {discoveryCount > 0 ? <span className="studio-muted">{discoveryCount}</span> : null}
          </Button>
        </div>
      }
    >
      <SettingsRow id="stylePacks" layout="stack">
        <div className="grid gap-(--space-3)">
          <ConfirmationModal
            isOpen={removing !== null}
            title={t('extensions.confirm.removeTitle', { name: removing?.title ?? '' })}
            description={t('settings.packs.removeDetail')}
            confirmLabel={t('extensions.action.remove')}
            onClose={() => setRemoving(null)}
            onConfirm={() => {
              if (!removing) return;
              setRemoving(null);
              return run(removing.id, () => removeExtension(removing.id));
            }}
          />
          {needsReload ? (
            <div role="status" className="settings-problem" data-tone="info">
              <span>{t('settings.packs.reload')}</span>
              <Button
                variant="secondary"
                size="sm"
                type="button"
                onClick={() => window.location.reload()}
              >
                {t('settings.modules.reloadNow')}
              </Button>
            </div>
          ) : null}
          {storeNote ? (
            <div role="status" className="settings-problem" data-tone="info">
              <span>{storeNote}</span>
            </div>
          ) : null}
          {error ? (
            <SettingsProblem onRetry={loadFailed ? () => void refresh() : null} busy={loading}>
              {error}
            </SettingsProblem>
          ) : null}
          <AnimatePresence mode="wait">
            {openPack ? (
              <MotionDiv
                key={openPack.key}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 6 }}
                transition={{ duration: 0.15 }}
              >
                <PackDetail
                  pack={openPack}
                  onBack={() => setOpenKey(null)}
                  actions={packActions}
                  note={
                    openOrigin?.from === 'local'
                      ? t('settings.packs.folderHint', { folder: openOrigin.folder })
                      : null
                  }
                />
              </MotionDiv>
            ) : (
              <MotionDiv
                key="pack-list"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.15 }}
                className="grid gap-(--space-3)"
              >
                {store && signedIn && section === 'mine' ? (
                  <StorePacksSection
                    store={store}
                    showLink={storeLink !== null}
                    onBack={() => openSection('installed')}
                    onInstalled={() => void refresh()}
                    onSignedOut={(told) => {
                      void refreshPackStore();
                      openSection('discover');
                      if (!told) setStoreNote(t('store.signOut.untold'));
                    }}
                  />
                ) : (
                  <ExtensionsPackListSection
                    section={section === 'mine' ? 'discover' : section}
                    onSectionChange={openSection}
                    query={query}
                    onQueryChange={setQuery}
                    installed={installed}
                    installedPacks={installedPacks.filter(matches)}
                    sources={sources}
                    discoveryCount={discoveryCount}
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
                    updateAction={updateAction}
                    storeRow={
                      store && !signedIn ? (
                        <StoreConnectRow store={store} showLink={storeLink !== null} />
                      ) : storeLink ? (
                        <StoreDoorRow href={storeLink} />
                      ) : null
                    }
                  />
                )}
              </MotionDiv>
            )}
          </AnimatePresence>
        </div>
      </SettingsRow>
    </SettingsGroup>
  );
}

/** From this many packs on, reading the list is slower than searching it. */
const SEARCH_FROM = 7;

function ExtensionsPackListSection({
  section,
  onSectionChange,
  query,
  onQueryChange,
  installed,
  installedPacks,
  sources,
  discoveryCount,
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
  updateAction,
  storeRow,
}: {
  section: 'installed' | 'discover';
  onSectionChange: (section: 'installed' | 'discover') => void;
  query: string;
  onQueryChange: (value: string) => void;
  installed: InstalledListing | null;
  installedPacks: BrowsablePack[];
  sources: AvailableExtensionSource[] | null;
  discoveryCount: number;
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
  updateAction: (pack: BrowsablePack) => ReactNode;
  /** The way to the store, after what is free here. */
  storeRow: ReactNode;
}) {
  const total = section === 'installed' ? (installed?.extensions.length ?? 0) : discoveryCount;
  const bulk = (
    <BulkInstallControl
      updates={section === 'installed'}
      count={installableCount}
      bulkBytes={bulkBytes}
      busyId={busyId}
      installAll={onInstallAll}
      bulkWithCards={bulkWithCards}
      setBulkWithCards={setBulkWithCards}
      bulkProgress={bulkProgress}
    />
  );
  return (
    <>
      {section === 'discover' ? (
        <div className="flex items-center gap-(--space-2)">
          <Button
            variant="secondary"
            size="sm"
            type="button"
            onClick={() => {
              onSectionChange('installed');
              onQueryChange('');
            }}
          >
            <ArrowLeft aria-hidden="true" />
            {t('settings.packs.back')}
          </Button>
          <SettingsInfo
            text={[
              t('settings.packs.installHint'),
              tokenConfigured ? t('settings.packs.token') : null,
            ]
              .filter(Boolean)
              .join(' ')}
            label={t('settings.packs.getMore')}
          />
        </div>
      ) : null}
      {total >= SEARCH_FROM ? (
        <div className="settings-sticky-header">
          <div className="styles-catalog-search">
            <Input
              type="search"
              aria-label={t('settings.packs.search')}
              placeholder={t('settings.packs.search')}
              data-tooltip={t('settings.packs.searchHint')}
              leading={<Search width={16} height={16} aria-hidden="true" />}
              containerClassName="styles-catalog-search-well"
              value={query}
              onChange={(event) => onQueryChange(event.target.value)}
              onClear={() => onQueryChange('')}
            />
          </div>
        </div>
      ) : null}
      {section === 'installed' ? bulk : null}
      {section === 'installed' && (installed || !error) && (
        <InstalledPacksSection
          listing={installed}
          packs={installedPacks}
          onOpen={(pack) => onOpenPack(pack.key)}
          updateAction={updateAction}
        />
      )}

      {section === 'discover' && (
        <section className="grid gap-(--space-3)" aria-label={t('settings.packs.getMore')}>
          {bulk}

          {sources?.length === 0 && !error ? (
            <p role="status" className="text-xs studio-muted">
              {t('settings.packs.noSources')}
            </p>
          ) : null}
          {sources === null && !error ? (
            <p className="text-xs studio-muted">{t('settings.packs.checking')}</p>
          ) : null}

          <AvailablePackSources
            sources={sources}
            remotePacks={sectionRemotePacks}
            emptyLabel={t(query.trim() ? 'settings.packs.noneMatch' : 'settings.packs.nothingNew')}
            onOpen={(pack) => onOpenPack(pack.key)}
          />

          {storeRow}
          <PrivateHubSection onChanged={onRefresh} />
        </section>
      )}
    </>
  );
}
