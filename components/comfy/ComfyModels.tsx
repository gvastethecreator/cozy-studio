import {
  IconChevronRight,
  IconCube,
  IconDownload,
  IconExternalLink,
  IconFolder,
  IconPencil,
  IconSparkles,
  IconX,
} from '@tabler/icons-react';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { ProgressBar } from '@/components/ui/progress-bar';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cn } from '@/lib/utils';
import type {
  ComfyModelDownloadStatus,
  ComfyModelsEntry,
  ComfyModelsResponse,
} from '../../packages/shared/src/comfyModels';
import { extensionWorkflowLabel } from '../../packages/shared/src/extensionApi';
import { useComfyServer, useComfyServerRefresh } from '../../hooks/useComfyServer';
import { useComfyStart } from '../../hooks/useComfyStart';
import { useExtensionTitle } from '../../lib/codeExtensionState';
import { comfyStatus } from '../../lib/comfyView';
import { useT } from '../../lib/i18n';
import { localizedServerText } from '../../lib/serverText';
import {
  cancelComfyModelDownload,
  getComfyModelDownload,
  getComfyModels,
  startComfyModelDownload,
} from '../../services/studio-api/comfy';
import { addProviderFromPreset } from '../../services/studio-api/providers';
import { ComfyLaunchGrantCard, Reveal } from '../extensions/ComfyLaunchGrantCard';
import {
  ComfyModelSetupDialog,
  comfyDownloadErrorText,
  ModelLicense,
  useComfyModelsEvents,
} from '../settings/ComfyModelSetupDialog';
import { WidgetNotice } from '../shell/widgetParts';
import { ComfyLaunchActions } from './ComfyLaunchActions';
import {
  COMFY_STATUS_LABELS,
  ComfyDot,
  ComfyElapsed,
  ComfyIcon,
  ComfyOpenLogButton,
} from './comfyParts';

const MUTED = 'text-[color:var(--wb-muted)]';
const INSTALL_URL = 'https://comfy.org/download';
const TASK_ICONS = {
  image_generation: IconSparkles,
  image_edit: IconPencil,
  model_generate: IconCube,
};
const TASK_ORDER = Object.keys(TASK_ICONS);

const keyOf = ({ preset }: ComfyModelsEntry) => `${preset.extensionId}/${preset.presetId}`;
const memoryOf = (entry: ComfyModelsEntry) => entry.preset.meta?.minVramGb ?? 0;

/** New images first, then edits; inside each, the model that needs the least memory first. */
function inOrder(models: readonly ComfyModelsEntry[]) {
  const task = (entry: ComfyModelsEntry) =>
    TASK_ORDER.indexOf(entry.preset.meta?.task ?? 'image_generation');
  return [...models].sort((a, b) => task(a) - task(b) || memoryOf(a) - memoryOf(b));
}

/**
 * The models the presets of enabled extensions add to ComfyUI: what each needs, and one button that
 * adds the provider, downloads its files and leaves it ready. The button is the user's consent, so
 * its size, the license, the folder and the free space are on screen with it.
 */
export function ComfyModels({
  title,
  onClose,
  onAdded,
  onUse,
  selectedProviderId,
}: {
  title: ReactNode;
  onClose: () => void;
  /** Settings lists the provider that a row added. */
  onAdded?: (label: string) => void | Promise<void>;
  /** Create selects the provider; without it a row only adds one. */
  onUse?: (providerId: string) => void | Promise<void>;
  selectedProviderId?: string;
}) {
  const { t, formatBytes } = useT();
  const [data, setData] = useState<ComfyModelsResponse | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [folderId, setFolderId] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [settingUp, setSettingUp] = useState<string | null>(null);
  const [failure, setFailure] = useState<{ key: string; text: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  /** The provider this list downloads for: ready means selected. */
  const wanted = useRef<string | null>(null);
  const latest = useRef(0);

  const load = useCallback(async () => {
    const revision = ++latest.current;
    try {
      const next = await getComfyModels();
      if (revision !== latest.current) return;
      setData(next);
      setLoadError(null);
    } catch (error) {
      if (revision !== latest.current) return;
      setLoadError(
        error instanceof Error ? error.message : t('settings.providerPresets.loadFailed'),
      );
    }
  }, [t]);

  useComfyServerRefresh(true);
  const comfy = useComfyServer();
  // What ComfyUI has is only known while it runs.
  const address = comfy?.server?.url ?? null;
  useEffect(() => {
    void load();
  }, [load, address]);
  // It just started and did not answer for its files yet: ask again until it does.
  const unsure = Boolean(address) && data?.models.some(({ state }) => state === 'unknown');
  useEffect(() => {
    if (!unsure) return;
    const timer = window.setTimeout(() => void load(), 2000);
    return () => window.clearTimeout(timer);
  }, [unsure, data, load]);

  const use = useRef(onUse);
  use.current = onUse;
  useComfyModelsEvents(
    useCallback(
      (payload: { state?: string; providerId?: string }) => {
        if (payload.state === 'running') {
          void getComfyModelDownload()
            .then(({ download }) => setData((old) => old && { ...old, download }))
            .catch(() => undefined);
          return;
        }
        const done = payload.state === 'done' && payload.providerId === wanted.current;
        if (payload.providerId === wanted.current) wanted.current = null;
        void load().then(() => {
          if (done && payload.providerId) void use.current?.(payload.providerId);
        });
      },
      [load],
    ),
  );

  /** The provider of a row, added from its preset the first time. */
  const providerOf = async (entry: ComfyModelsEntry) => {
    if (entry.providerId) return entry.providerId;
    const { extensionId, presetId } = entry.preset;
    const { descriptor } = (await addProviderFromPreset({ extensionId, presetId })).provider;
    await onAdded?.(descriptor.label);
    return descriptor.id;
  };
  const act = async (entry: ComfyModelsEntry, run: (providerId: string) => Promise<unknown>) => {
    const key = keyOf(entry);
    setBusy(key);
    setFailure(null);
    try {
      await run(await providerOf(entry));
    } catch (error) {
      wanted.current = null;
      setFailure({ key, text: comfyDownloadErrorText(error, t) });
    }
    await load();
    setBusy(null);
  };

  const folders = data?.folders ?? [];
  const folder = folders.find(({ installId }) => installId === folderId) ?? folders[0] ?? null;
  const download = data?.download ?? null;
  const running = download?.state === 'running' ? download : null;
  const models = inOrder(data?.models ?? []);
  const measured = models.filter((entry) => memoryOf(entry) > 0);
  const main = measured.length ? measured : models;
  const rest = measured.length ? models.filter((entry) => memoryOf(entry) === 0) : [];
  const small = rest.every(({ preset }) => preset.meta?.profile === 'low-vram');
  const several = new Set(models.map(({ preset }) => preset.extensionId)).size > 1;
  const anyReady = models.some(({ state }) => state === 'ready');
  const usingOne = models.some(
    ({ state, providerId }) => state === 'ready' && providerId && providerId === selectedProviderId,
  );
  /** With none in use, the first ready model is the main action. */
  const nextUse = usingOne ? undefined : models.find(({ state }) => state === 'ready');

  const row = (entry: ComfyModelsEntry, first = false) => {
    const key = keyOf(entry);
    const mine = download && download.providerId === entry.providerId ? download : null;
    const error =
      failure?.key === key
        ? failure.text
        : mine?.state === 'failed' && mine.error && entry.state !== 'ready'
          ? comfyDownloadErrorText(mine.error, t)
          : null;
    const noSpace = folder?.freeBytes != null && folder.freeBytes < entry.downloadBytes;
    const wait =
      entry.state === 'unknown'
        ? t(
            unsure
              ? 'comfySetup.loading'
              : folder
                ? 'comfyModels.wait.start'
                : 'comfyModels.wait.install',
          )
        : running
          ? t('comfyModels.wait.download')
          : noSpace
            ? t('comfyModels.wait.space', { size: formatBytes(folder.freeBytes!) })
            : null;
    return (
      <ModelRow
        key={key}
        entry={entry}
        first={first && !anyReady}
        main={entry === nextUse}
        several={several}
        running={mine?.state === 'running' ? mine : null}
        error={error}
        wait={wait}
        busy={busy === key}
        resumes={mine?.state === 'failed' && mine.error?.code === 'network'}
        folder={folder?.path ?? null}
        inUse={Boolean(onUse && entry.providerId && entry.providerId === selectedProviderId)}
        canUse={Boolean(onUse)}
        onDownload={() =>
          void act(entry, async (providerId) => {
            wanted.current = providerId;
            await startComfyModelDownload(providerId, folder!.installId);
          })
        }
        onCancel={() => void cancelComfyModelDownload().then(load, load)}
        onSetUp={() => void act(entry, async (providerId) => setSettingUp(providerId))}
        onUse={() => void act(entry, async (providerId) => onUse?.(providerId))}
      />
    );
  };

  return (
    <>
      <ComfyModelsHeader title={title} onClose={onClose} />
      <div className="min-h-0 overflow-y-auto px-2.5 pb-2" data-comfy-models="">
        {loadError ? (
          <div className="px-2 pb-2 text-xs">
            <WidgetNotice tone="danger" alert>
              <div className="flex flex-wrap items-center justify-between gap-2">
                {loadError}
                <Button type="button" size="xs" variant="secondary" onClick={() => void load()}>
                  {t('viewer.retry')}
                </Button>
              </div>
            </WidgetNotice>
          </div>
        ) : !data ? (
          <p role="status" className={cn('px-2 py-6 text-center text-xs', MUTED)}>
            {t('comfySetup.loading')}
          </p>
        ) : !models.length ? (
          <p className={cn('px-2 py-6 text-center text-xs', MUTED)}>
            {t('settings.providerPresets.empty')}
          </p>
        ) : (
          <>
            <ul className="comfy-models-rows">
              {main.map((entry, index) => row(entry, index === 0))}
            </ul>
            {rest.length ? (
              <>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className={cn('my-1 font-normal', MUTED)}
                  aria-expanded={open}
                  onClick={() => setOpen((value) => !value)}
                >
                  <IconChevronRight
                    aria-hidden="true"
                    className={cn(
                      'transition-transform duration-200 motion-reduce:transition-none',
                      open && 'rotate-90',
                    )}
                  />
                  {t(small ? 'comfyModels.lowMemory' : 'comfyModels.unmeasured', {
                    count: rest.length,
                  })}
                </Button>
                <div inert={!open}>
                  <Reveal open={open}>
                    <ul className="comfy-models-rows">{rest.map((entry) => row(entry))}</ul>
                  </Reveal>
                </div>
              </>
            ) : null}
          </>
        )}
      </div>
      {folder && models.length ? (
        <footer
          className={cn(
            'flex min-h-12 flex-wrap items-center gap-x-3 gap-y-1 border-t border-[color:var(--wb-line)] px-4.5 py-2 text-xs',
            MUTED,
          )}
        >
          <IconFolder size={15} aria-hidden="true" className="shrink-0" />
          {folders.length > 1 && !running ? (
            <Select
              value={folder.installId}
              onValueChange={(value: unknown) => setFolderId(String(value))}
            >
              <SelectTrigger size="sm" aria-label={t('comfySetup.folder')}>
                <SelectValue>{() => folderName(folder)}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {folders.map((entry) => (
                  <SelectItem key={entry.installId} value={entry.installId}>
                    {folderName(entry)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : (
            <span
              tabIndex={0}
              className="min-w-0 [overflow-wrap:anywhere]"
              data-comfy-models-folder=""
              data-tooltip={folder.path}
            >
              {folderName(folder)}
            </span>
          )}
          {folder.freeBytes !== null ? (
            <span className="ml-auto tabular-nums">
              {t('comfySetup.free', { size: formatBytes(folder.freeBytes) })}
            </span>
          ) : null}
        </footer>
      ) : null}
      {settingUp ? (
        <ComfyModelSetupDialog
          providerId={settingUp}
          onClose={() => {
            setSettingUp(null);
            void load();
          }}
        />
      ) : null}
    </>
  );
}

const folderName = ({ label, path }: { label: string; path: string }) =>
  `${label} · ${path.split(/[\\/]/).filter(Boolean).at(-1) ?? path}`;

/** What it is, how ComfyUI is doing and its start: nothing downloads while it is off. */
function ComfyModelsHeader({ title, onClose }: { title: ReactNode; onClose: () => void }) {
  const { t } = useT();
  const state = useComfyServer();
  const start = useComfyStart();
  const status = state ? comfyStatus(state, start.busy) : 'off';
  const found = !state || state.detected || Boolean(state.server);
  const failure = status === 'failed' ? state?.launcher?.failure : null;
  const reason = failure ? localizedServerText(failure.text, failure.message) : start.note;
  return (
    <header className="grid gap-3 px-4.5 pt-4 pb-3">
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
        <span className="grid size-9 shrink-0 place-items-center rounded-[var(--wb-radius)] bg-[color:var(--accent-tint)] text-[color:var(--wb-accent-ink)]">
          <ComfyIcon size={20} />
        </span>
        <span className="min-w-0 flex-1">{title}</span>
        {/* Narrow: the state takes its own line, under the title and Close. */}
        <span className="flex items-center gap-3 max-sm:order-last max-sm:min-h-8 max-sm:min-w-0 max-sm:basis-full max-sm:flex-wrap max-sm:justify-between max-sm:gap-y-2">
          <span role="status" className={cn('flex items-center gap-1.5 text-xs', MUTED)}>
            <ComfyDot status={status} />
            {t(found ? COMFY_STATUS_LABELS[status] : 'comfyModels.notFound')}
            {status === 'starting' && state?.launcher?.startingSince ? (
              <ComfyElapsed since={state.launcher.startingSince} />
            ) : null}
          </span>
          {!found ? (
            <a
              href={INSTALL_URL}
              target="_blank"
              rel="noreferrer"
              className={buttonVariants({ variant: 'secondary', size: 'sm' })}
              data-tooltip={t('comfyModels.installNote')}
            >
              <IconExternalLink aria-hidden="true" />
              {t('comfyModels.install')}
            </a>
          ) : state && !start.request ? (
            <ComfyLaunchActions state={state} start={start} onOpenSettings={onClose} />
          ) : null}
        </span>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={t('comfySetup.close')}
          data-tooltip={t('comfySetup.close')}
          onClick={onClose}
        >
          <IconX aria-hidden="true" />
        </Button>
      </div>
      {status === 'starting' ? <div aria-hidden="true" className="comfy-progress" /> : null}
      {reason && found && !start.request ? (
        <div className="text-xs">
          <WidgetNotice tone={failure ? 'danger' : 'warning'} alert>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="min-w-0">{reason}</span>
              {failure?.log ? <ComfyOpenLogButton /> : null}
            </div>
          </WidgetNotice>
        </div>
      ) : null}
      {start.request ? (
        <ComfyLaunchGrantCard
          request={start.request}
          busy={start.busy}
          onAnswer={(card, allow) => void start.answer(card, allow)}
        />
      ) : null}
    </header>
  );
}

function ModelRow({
  entry,
  first,
  main,
  several,
  running,
  error,
  wait,
  busy,
  resumes,
  folder,
  inUse,
  canUse,
  onDownload,
  onCancel,
  onSetUp,
  onUse,
}: {
  entry: ComfyModelsEntry;
  first: boolean;
  /** Its Use is the main action of the list. */
  main: boolean;
  /** Several extensions add models: the row names its own. */
  several: boolean;
  running: ComfyModelDownloadStatus | null;
  error: string | null;
  /** Why the download cannot start now. */
  wait: string | null;
  busy: boolean;
  resumes: boolean;
  folder: string | null;
  inUse: boolean;
  canUse: boolean;
  onDownload: () => void;
  onCancel: () => void;
  onSetUp: () => void;
  onUse: () => void;
}) {
  const { t, language, formatBytes } = useT();
  const extensionTitle = useExtensionTitle();
  const { preset, state } = entry;
  const { meta } = preset;
  const label = extensionWorkflowLabel(preset, language);
  const files = (preset.descriptor?.modelFiles ?? []).map(
    ({ files: options, offer }) => options.find(({ name }) => name === offer) ?? options[0]!,
  );
  const Icon = TASK_ICONS[meta?.task ?? 'image_generation'];
  const task =
    meta?.task === 'model_generate'
      ? t('jobs.task.model_generate')
      : t(
          meta?.task === 'image_edit'
            ? 'settings.providerPresets.taskEdit'
            : 'settings.providerPresets.taskGenerate',
        );
  const actions = useRef<HTMLDivElement>(null);
  const kind = running ? 'running' : inUse && state === 'ready' ? 'inUse' : state;
  // A focused button goes away with its state: its successor takes the focus.
  const held = useRef(false);
  useEffect(() => {
    if (held.current && !actions.current?.contains(document.activeElement))
      actions.current?.querySelector('button')?.focus();
  }, [kind]);
  const reason = localizedServerText(entry.messageText, entry.message);
  return (
    <li data-comfy-model={preset.presetId} data-state={kind}>
      <span
        role="img"
        aria-label={task}
        data-tooltip={task}
        className="comfy-models-icon grid size-9 place-items-center rounded-[var(--wb-radius)]"
      >
        <Icon size={18} aria-hidden="true" />
      </span>
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <strong className="text-sm font-semibold text-[color:var(--wb-ink)]">
            {label.title}
          </strong>
          {first ? <Badge className="font-medium">{t('comfyModels.startHere')}</Badge> : null}
        </div>
        <p className={cn('m-0 text-xs [overflow-wrap:anywhere]', MUTED)}>
          {label.description}
          {several ? ` · ${extensionTitle(preset.extensionId, preset.extensionTitle)}` : null}
          {meta ? (
            <>
              {' · '}
              <ModelLicense
                name={meta.license}
                url={meta.licenseUrl}
                restricted={
                  meta.commercial === false || files.some((file) => file.commercial === false)
                }
              />
            </>
          ) : null}
        </p>
        {error ? (
          <p role="alert" className="m-0 mt-0.5 text-xs text-[color:var(--wb-danger)]">
            {error}
          </p>
        ) : null}
      </div>
      <span
        className={cn('comfy-models-memory text-xs whitespace-nowrap tabular-nums', MUTED)}
        data-tooltip={t('settings.providerPresets.vramNote')}
      >
        {meta?.minVramGb
          ? t('settings.providerPresets.vram', { gb: meta.minVramGb })
          : t('comfyModels.memoryUnknown')}
      </span>
      <div
        ref={actions}
        className="comfy-models-action"
        onFocus={() => (held.current = true)}
        onBlur={({ target }) => {
          if (target.isConnected) held.current = false;
        }}
      >
        {running ? (
          <>
            <span className={cn('grid min-w-0 flex-1 gap-1.5 text-xs tabular-nums', MUTED)}>
              {t('comfySetup.progressBytes', {
                done: formatBytes(running.bytesDone),
                total: formatBytes(running.totalBytes),
              })}
              <ProgressBar
                value={running.totalBytes ? (100 * running.bytesDone) / running.totalBytes : 0}
                label={t('comfySetup.progress')}
                className="bg-[color:color-mix(in_srgb,var(--wb-ink)_16%,transparent)]"
              />
            </span>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={t('comfySetup.cancel')}
              data-tooltip={t('comfySetup.cancel')}
              onClick={onCancel}
            >
              <IconX aria-hidden="true" />
            </Button>
          </>
        ) : kind === 'inUse' ? (
          <Done>{t('comfyModels.inUse')}</Done>
        ) : state === 'ready' ? (
          entry.providerId && !canUse ? (
            <Done>{t('comfyModels.ready')}</Done>
          ) : (
            <Button
              type="button"
              size="sm"
              variant={main ? 'default' : 'secondary'}
              disabled={busy}
              onClick={onUse}
            >
              {t(canUse ? 'comfyModels.use' : 'settings.providerPresets.add')}
            </Button>
          )
        ) : state === 'blocked' ? (
          <span
            tabIndex={0}
            role="note"
            className="flex items-center gap-1.5 text-xs text-[color:var(--wb-ink)]"
            data-tooltip={reason}
            aria-label={reason}
          >
            <span aria-hidden="true" className="size-2 rounded-full bg-[color:var(--wb-warning)]" />
            {t(
              entry.code === 'comfy_nodes_missing'
                ? 'comfyModels.missingNodes'
                : entry.code === 'comfy_too_old'
                  ? 'comfyModels.outdated'
                  : 'comfyModels.unavailable',
            )}
          </span>
        ) : state === 'manual' ? (
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={busy}
            data-tooltip={t('create.comfySetUpNote')}
            onClick={onSetUp}
          >
            {t('create.comfySetUp')}
          </Button>
        ) : (
          <Button
            type="button"
            size="sm"
            variant="secondary"
            aria-disabled={Boolean(wait) || busy || !folder || undefined}
            className="aria-disabled:cursor-default aria-disabled:opacity-55"
            data-tooltip={
              wait ?? t('comfyModels.downloadNote', { count: files.length, folder: folder ?? '' })
            }
            onClick={() => {
              if (!wait && !busy && folder) onDownload();
            }}
          >
            <IconDownload aria-hidden="true" />
            {t(resumes ? 'comfySetup.resume' : 'comfySetup.download', {
              size: formatBytes(entry.downloadBytes),
            })}
          </Button>
        )}
      </div>
    </li>
  );
}

function Done({ children }: { children: ReactNode }) {
  return (
    <span role="status" className={cn('flex items-center gap-1.5 text-xs', MUTED)}>
      <span aria-hidden="true" className="size-2 rounded-full bg-[color:var(--wb-success)]" />
      {children}
    </span>
  );
}
