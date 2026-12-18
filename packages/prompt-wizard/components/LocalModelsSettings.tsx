import { useCallback, useEffect, useRef, useState } from 'react';
import {
  IconCheck,
  IconCpu,
  IconDownload,
  IconFolder,
  IconRefresh,
  IconSparkles,
  IconTrash,
  IconX,
} from '@tabler/icons-react';
import { formatDecimalBytes, formatNumber, t, useT } from '../../../lib/i18n';
import { getStudioApiBase, request, StudioApiError } from '../../../services/studio-api/http';
import { Badge } from '../../../components/ui/badge';
import { ProgressBar } from '../../../components/ui/progress-bar';
import { Button } from '../../../components/ui/button';
import { Input } from '../../../components/ui/input';
import { SettingsInfo } from '../../../components/settings/SettingsLayout';

/**
 * Built-in local model manager settings card (llama.cpp). Lazy-loaded only when Settings opens
 * the Prompt Wizard section so startup stays lean.
 * Wire shapes mirror `server/localModels/index.ts` without importing server code.
 */

type EntryId = string;
type JobPhase = 'checking' | 'downloading' | 'installing' | 'ready' | 'error' | 'cancelled';
type EngineState =
  | 'unavailable'
  | 'no_engine'
  | 'no_model'
  | 'stopped'
  | 'waiting_gpu'
  | 'loading'
  | 'ready'
  | 'sleeping'
  | 'failed';

interface Fit {
  modelId: string;
  available: boolean;
  unavailableReason?: 'platform' | 'no_nvidia' | 'vram' | 'ram';
  mode: 'gpu' | 'cpu-experts';
  missingBytes: number;
  diskFits: boolean;
}

interface Entry {
  id: EntryId;
  kind: 'model' | 'engine';
  label: string;
  license: string;
  totalBytes: number;
  installed: boolean;
  files: { fileName: string; size: number; present: boolean; external: boolean }[];
  folderBytes: number;
  partialBytes: number;
  version?: string;
}

interface Job {
  kind: 'download' | 'register';
  entryId?: EntryId;
  phase: JobPhase;
  fileName?: string;
  fileIndex: number;
  fileCount: number;
  bytesDone: number;
  totalBytes: number;
  bytesPerSecond: number;
  error?: { code: string; message: string };
  registered?: string[];
  rejected?: string[];
}

interface Engine {
  state: EngineState;
  modelId?: string;
  waitReason?: 'comfy' | 'vram';
  error?: string;
}

interface Status {
  settings: {
    folder: string;
    folderIsDefault: boolean;
    idleMinutes: number;
    modelId: string | null;
  };
  hardware: {
    platformSupported: boolean;
    ramTotalBytes: number;
    gpu: { name: string; totalMb: number; freeMb: number } | null;
    diskFreeBytes: number | null;
  };
  recommendation: {
    modelId: string | null;
    reason: 'best_quality' | 'less_disk' | 'less_vram' | 'none_fits';
    fits: Fit[];
  };
  entries: Entry[];
  job: Job | null;
  engine: Engine & { processRamBytes?: number };
}

const ROOT = '/api/prompt-wizard/v1/local-models';
const WORKING: JobPhase[] = ['checking', 'downloading', 'installing'];

/** Binary units for hardware RAM/VRAM readings. */
function formatMemory(bytes: number) {
  return `${formatNumber(bytes / 1024 ** 3, { maximumFractionDigits: 1 })} GB`;
}

const call = <T,>(path: string, method: string, body?: unknown) =>
  request<T>(`${ROOT}${path}`, {
    method,
    headers: { 'X-Requested-With': 'PromptWizard' },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: 'no-store',
  });

const isWorking = (job: Job | null) => !!job && WORKING.includes(job.phase);

function errorText(error: unknown) {
  if (error instanceof StudioApiError && error.code) {
    const key = `promptWizard.localModels.error.${error.code}`;
    const text = t(key as Parameters<typeof t>[0]);
    return text === key ? t('promptWizard.localModels.error.generic') : text;
  }
  if (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    typeof (error as { code: unknown }).code === 'string'
  ) {
    const key = `promptWizard.localModels.error.${(error as { code: string }).code}`;
    const text = t(key as Parameters<typeof t>[0]);
    return text === key ? t('promptWizard.localModels.error.generic') : text;
  }
  return t('promptWizard.localModels.error.generic');
}

function eta(job: Job) {
  if (job.bytesPerSecond <= 0) return '';
  const seconds = Math.ceil((job.totalBytes - job.bytesDone) / job.bytesPerSecond);
  if (seconds < 90) return t('promptWizard.localModels.eta.seconds', { count: seconds });
  if (seconds < 5400)
    return t('promptWizard.localModels.eta.minutes', { count: Math.ceil(seconds / 60) });
  return t('promptWizard.localModels.eta.hours', {
    count: formatNumber(seconds / 3600, { maximumFractionDigits: 1 }),
  });
}

function engineLine(status: Status) {
  const { engine, settings } = status;
  switch (engine.state) {
    case 'stopped':
      return t('promptWizard.localModels.engine.stopped', { minutes: settings.idleMinutes });
    case 'waiting_gpu':
      return t('promptWizard.localModels.engine.waiting_gpu', {
        reason: engine.waitReason
          ? t(`promptWizard.localModels.engine.waiting_gpu.${engine.waitReason}`)
          : '',
      });
    case 'ready':
      return t('promptWizard.localModels.engine.ready', { model: engine.modelId ?? '' });
    case 'failed':
      return t('promptWizard.localModels.engine.failed', { error: engine.error ?? '' });
    default:
      return t(`promptWizard.localModels.engine.${engine.state}`);
  }
}

function engineDotClass(state: EngineState): string {
  if (state === 'ready' || state === 'sleeping') return 'bg-[var(--wb-success)]';
  if (state === 'failed' || state === 'unavailable') return 'bg-[var(--wb-danger)]';
  return 'bg-[var(--wb-warning)]';
}

function JobProgressView({ job, onCancel }: { job: Job; onCancel: () => void }) {
  const working = isWorking(job);
  const percent = job.totalBytes > 0 ? Math.min(100, (job.bytesDone / job.totalBytes) * 100) : 0;
  const file = job.fileName ?? '';
  const title =
    job.phase === 'installing'
      ? t('promptWizard.localModels.job.installing')
      : job.phase === 'checking'
        ? t('promptWizard.localModels.job.checking', { file })
        : job.kind === 'register'
          ? t('promptWizard.localModels.job.register', { file })
          : t('promptWizard.localModels.job.download', {
              index: job.fileIndex + 1,
              count: job.fileCount,
              file,
            });

  return (
    <div
      className="space-y-(--space-2) rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[var(--wb-panel)] p-(--space-3) text-xs"
      aria-live="polite"
    >
      {working ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-(--space-2)">
            <span className="min-w-0 break-all font-medium text-[color:var(--wb-ink)]">
              {title}
            </span>
            {job.phase === 'downloading' && job.totalBytes > 0 && (
              <span className="font-mono text-2xs text-[color:var(--wb-muted)]">
                {job.bytesPerSecond > 0
                  ? t('promptWizard.localModels.progress', {
                      done: formatDecimalBytes(job.bytesDone),
                      total: formatDecimalBytes(job.totalBytes),
                      speed: formatDecimalBytes(job.bytesPerSecond),
                      eta: eta(job),
                    })
                  : t('promptWizard.localModels.progress.noEta', {
                      done: formatDecimalBytes(job.bytesDone),
                      total: formatDecimalBytes(job.totalBytes),
                    })}
              </span>
            )}
          </div>
          <ProgressBar value={percent} label={title} />
          <div className="flex flex-wrap items-center justify-between gap-(--space-2)">
            <span className="text-[color:var(--wb-muted)]">
              {t('promptWizard.localModels.checkHint')}
            </span>
            <Button type="button" variant="secondary" size="xs" onClick={onCancel}>
              <IconX className="size-3.5" aria-hidden="true" />
              {t('promptWizard.localModels.cancel')}
            </Button>
          </div>
        </>
      ) : job.phase === 'error' ? (
        <p role="alert" className="text-[color:var(--wb-danger)]">
          {t('promptWizard.localModels.job.error', {
            message: job.error ? errorText({ code: `local_models_${job.error.code}` }) : '',
          })}
        </p>
      ) : job.phase === 'cancelled' ? (
        <p className="text-[color:var(--wb-muted)]">
          {t('promptWizard.localModels.job.cancelled')}
        </p>
      ) : job.kind === 'register' ? (
        <div className="space-y-1 text-[color:var(--wb-muted)]" role="status">
          {job.registered?.length ? (
            <p className="text-[color:var(--wb-success)]">
              {t('promptWizard.localModels.job.registered', { files: job.registered.join(', ') })}
            </p>
          ) : (
            <p>{t('promptWizard.localModels.job.none')}</p>
          )}
          {!!job.rejected?.length && (
            <p className="text-[color:var(--wb-warning)]">
              {t('promptWizard.localModels.job.rejected', { files: job.rejected.join(', ') })}
            </p>
          )}
        </div>
      ) : (
        <p role="status" className="text-[color:var(--wb-success)]">
          {t('promptWizard.localModels.job.ready')}
        </p>
      )}
    </div>
  );
}

export default function LocalModelsSettings() {
  useT();
  const [status, setStatus] = useState<Status | null>(null);
  const [problem, setProblem] = useState<'off' | 'unavailable' | null>(null);
  const [eventsEnabled, setEventsEnabled] = useState(false);
  const [actionError, setActionError] = useState('');
  const [folderDraft, setFolderDraft] = useState<string | null>(null);
  const [registerDraft, setRegisterDraft] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<EntryId | null>(null);
  const [busy, setBusy] = useState(false);
  const [more, setMore] = useState(false);
  const mounted = useRef(true);
  const loadGeneration = useRef(0);

  const load = useCallback(async () => {
    const generation = ++loadGeneration.current;
    try {
      const next = await call<Status>('', 'GET');
      if (!mounted.current || generation !== loadGeneration.current) return;
      setStatus(next);
      setProblem(null);
      setEventsEnabled(true);
    } catch (error) {
      if (!mounted.current || generation !== loadGeneration.current) return;
      setStatus(null);
      setProblem(error instanceof StudioApiError && error.status === 404 ? 'off' : 'unavailable');
      setEventsEnabled(false);
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    void load();
    return () => {
      mounted.current = false;
    };
  }, [load]);

  useEffect(() => {
    if (!eventsEnabled || typeof EventSource === 'undefined') return;
    const source = new EventSource(`${getStudioApiBase()}${ROOT}/events`);
    const patch = (event: MessageEvent) => {
      try {
        const data = JSON.parse(String(event.data)) as { job?: Job; engine?: Engine };
        setStatus((current) =>
          current
            ? {
                ...current,
                ...(data.job ? { job: data.job } : {}),
                ...(data.engine ? { engine: { ...current.engine, ...data.engine } } : {}),
              }
            : current,
        );
        if (data.job && !WORKING.includes(data.job.phase)) void load();
      } catch {
        /* Ignore malformed event payloads; the next event or manual refresh syncs state. */
      }
    };
    source.addEventListener('job', patch);
    source.addEventListener('engine', patch);
    source.addEventListener('changed', () => void load());
    return () => {
      source.close();
    };
  }, [eventsEnabled, load]);

  const act = async (run: () => Promise<unknown>) => {
    setBusy(true);
    setActionError('');
    try {
      await run();
      await load();
    } catch (error) {
      setActionError(errorText(error));
    } finally {
      if (mounted.current) setBusy(false);
    }
  };

  if (!status) {
    return (
      <div className="space-y-(--space-3) rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[var(--wb-panel)] p-(--space-4)">
        <div className="flex items-center gap-(--space-2)">
          <span className="grid size-8 place-items-center rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[var(--wb-well)] text-[color:var(--wb-ink)]">
            <IconCpu className="size-4" aria-hidden="true" />
          </span>
          <div>
            <h4 className="text-sm font-semibold text-[color:var(--wb-ink)]">
              {t('promptWizard.localModels.heading')}
            </h4>
            <p className="text-xs text-[color:var(--wb-muted)]">
              {t('promptWizard.localModels.intro')}
            </p>
          </div>
        </div>
        {problem ? (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-(--space-3) rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[var(--wb-well)] px-(--space-3) py-(--space-3) text-xs text-[color:var(--wb-ink)]"
          >
            <p className="min-w-0 flex-1">
              {t(
                problem === 'off'
                  ? 'promptWizard.localModels.off'
                  : 'promptWizard.localModels.unavailable',
              )}
            </p>
            {problem === 'unavailable' && (
              <Button type="button" variant="secondary" size="sm" onClick={() => void load()}>
                <IconRefresh className="size-3.5" aria-hidden="true" />
                {t('promptWizard.localModels.retry')}
              </Button>
            )}
          </div>
        ) : (
          <p role="status" className="text-xs text-[color:var(--wb-muted)]">
            {t('promptWizard.localModels.loading')}
          </p>
        )}
      </div>
    );
  }

  const { hardware, settings, recommendation, job, engine } = status;
  const working = isWorking(job);
  const models = status.entries.filter((entry) => entry.kind === 'model');
  const engineEntry = status.entries.find((entry) => entry.kind === 'engine');
  const shown = [...models].sort(
    (a, b) =>
      Number(b.id === recommendation.modelId) - Number(a.id === recommendation.modelId) ||
      b.totalBytes - a.totalBytes,
  );
  const installedModels = models.filter((entry) => entry.installed);
  const activeModelId =
    settings.modelId ?? installedModels.find((entry) => entry.kind === 'model')?.id ?? null;
  const free = hardware.diskFreeBytes;
  const editingFolder = folderDraft !== null;
  const canReleaseGpu = ['ready', 'loading', 'waiting_gpu', 'sleeping'].includes(engine.state);

  const renderDeleteConfirmation = (entry: Entry, external: boolean, actionLabel: string) => (
    <div
      role="region"
      aria-label={`${actionLabel} ${entry.label}`}
      className="flex flex-wrap items-center justify-between gap-(--space-2) rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[var(--wb-panel)] px-(--space-3) py-(--space-2) text-xs"
    >
      <p className="min-w-0 flex-1 text-[color:var(--wb-ink)]">
        {t(
          external
            ? 'promptWizard.localModels.deleteConfirm.unregister'
            : 'promptWizard.localModels.deleteConfirm.delete',
          { name: entry.label, size: formatDecimalBytes(entry.folderBytes) },
        )}
      </p>
      <div className="flex flex-wrap items-center gap-(--space-2)">
        <Button
          type="button"
          variant="destructive"
          size="xs"
          disabled={busy || working}
          onClick={() =>
            void act(async () => {
              setConfirming(null);
              await call(`/entries/${entry.id}`, 'DELETE');
            })
          }
        >
          {t('promptWizard.localModels.deleteConfirm.yes', {
            action: actionLabel.toLowerCase(),
          })}
        </Button>
        <Button type="button" variant="secondary" size="xs" onClick={() => setConfirming(null)}>
          {t('promptWizard.localModels.deleteConfirm.no')}
        </Button>
      </div>
    </div>
  );

  const renderModelCard = (entry: Entry) => {
    const fit = recommendation.fits.find((item) => item.modelId === entry.id);
    const isRecommended = entry.id === recommendation.modelId;
    const thisJob = job?.entryId === entry.id ? job : null;
    const downloading = working && thisJob;
    const chosen = entry.installed && activeModelId === entry.id;
    const external = entry.files.some((file) => file.external);
    const removeLabel = t(
      external ? 'promptWizard.localModels.unregister' : 'promptWizard.localModels.delete',
    );
    const statusLabel = downloading
      ? t('promptWizard.localModels.job.download', {
          index: thisJob.fileIndex + 1,
          count: thisJob.fileCount,
          file: '',
        }).replace(/\s*·\s*$/, '')
      : chosen
        ? t('promptWizard.localModels.inUse')
        : entry.installed
          ? t('promptWizard.localModels.installed')
          : t('promptWizard.localModels.notInstalled');

    return (
      <div
        key={entry.id}
        className={`space-y-(--space-3) rounded-[var(--wb-radius)] border p-(--space-4) text-xs transition-colors ${
          chosen
            ? 'border-[color:var(--wb-line)] bg-[var(--accent-tint)]'
            : 'border-[color:var(--wb-line)] bg-[var(--wb-well)]'
        }`}
      >
        <div className="flex flex-wrap items-start justify-between gap-(--space-2)">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-(--space-2)">
              <span
                aria-hidden="true"
                className={`size-2 shrink-0 rounded-full ${
                  entry.installed
                    ? 'bg-[var(--wb-success)]'
                    : downloading
                      ? 'bg-[var(--wb-warning)]'
                      : 'bg-[var(--wb-dim)]'
                }`}
              />
              <strong className="text-sm font-semibold text-[color:var(--wb-ink)]">
                {entry.label}
              </strong>
              {isRecommended && (
                <Badge tone="accent">
                  <IconSparkles className="size-3" aria-hidden="true" />
                  {t('promptWizard.localModels.recommended')}
                </Badge>
              )}
            </div>
            <p className="text-[color:var(--wb-muted)]">
              {t('promptWizard.localModels.meta', {
                size: formatDecimalBytes(entry.totalBytes),
                license: entry.license,
              })}
              {fit?.available &&
                ` · ${t(fit.mode === 'gpu' ? 'promptWizard.localModels.mode.gpu' : 'promptWizard.localModels.mode.cpuExperts')}`}
            </p>
          </div>
          <Badge tone={entry.installed ? 'success' : downloading ? 'warning' : 'neutral'}>
            {statusLabel}
          </Badge>
        </div>

        {isRecommended && (
          <p className="text-[color:var(--wb-muted)]">
            {t(`promptWizard.localModels.reason.${recommendation.reason}`)}
          </p>
        )}
        {fit && !fit.available && fit.unavailableReason && (
          <p className="text-[color:var(--wb-warning)]">
            {t(`promptWizard.localModels.unavailable.${fit.unavailableReason}`)}
          </p>
        )}
        {fit?.available && !entry.installed && !fit.diskFits && (
          <p className="text-[color:var(--wb-warning)]">
            {t('promptWizard.localModels.noDisk', {
              missing: formatDecimalBytes(fit.missingBytes),
            })}
          </p>
        )}

        {downloading && thisJob ? (
          <JobProgressView job={thisJob} onCancel={() => void act(() => call('/job', 'DELETE'))} />
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-(--space-2) pt-0.5">
            <div className="flex flex-wrap items-center gap-(--space-2)">
              {entry.installed ? (
                <>
                  {!chosen && (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={busy || working}
                      onClick={() =>
                        void act(() => call('/settings', 'PATCH', { modelId: entry.id }))
                      }
                    >
                      <IconCheck className="size-3.5" aria-hidden="true" />
                      {t('promptWizard.localModels.use')}
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={busy || working}
                    aria-label={`${removeLabel} · ${entry.label}`}
                    onClick={() => setConfirming(entry.id)}
                  >
                    <IconTrash className="size-3.5" aria-hidden="true" />
                    {removeLabel}
                  </Button>
                </>
              ) : (
                <>
                  <Button
                    type="button"
                    variant="default"
                    size="sm"
                    disabled={busy || working || !fit?.available || !fit.diskFits}
                    aria-label={t('promptWizard.localModels.downloadEntry', { name: entry.label })}
                    onClick={() =>
                      void act(() => call('/downloads', 'POST', { entryId: entry.id }))
                    }
                  >
                    <IconDownload className="size-3.5" aria-hidden="true" />
                    {entry.partialBytes > 0
                      ? t('promptWizard.localModels.resume', {
                          size: formatDecimalBytes(entry.partialBytes),
                        })
                      : t('promptWizard.localModels.download')}
                  </Button>
                  {entry.partialBytes > 0 && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={busy || working}
                      onClick={() => void act(() => call(`/partials/${entry.id}`, 'DELETE'))}
                    >
                      {t('promptWizard.localModels.discardPartial')}
                    </Button>
                  )}
                </>
              )}
            </div>
            {entry.installed && (
              <span className="font-mono text-2xs text-[color:var(--wb-muted)]">
                {formatDecimalBytes(external ? entry.totalBytes : entry.folderBytes)} ·{' '}
                {t('promptWizard.localModels.installed.verified')}
                {external ? ` · ${t('promptWizard.localModels.installed.external')}` : ''}
              </span>
            )}
          </div>
        )}

        {confirming === entry.id && renderDeleteConfirmation(entry, external, removeLabel)}
      </div>
    );
  };

  // The one button of the row: the next missing download, else freeing the GPU. A computer that
  // cannot run the engine is offered no download.
  const next =
    engine.state === 'unavailable'
      ? undefined
      : engineEntry && !engineEntry.installed
        ? engineEntry
        : installedModels.length
          ? undefined
          : shown[0];
  const nextFit = recommendation.fits.find((item) => item.modelId === next?.id);
  const nextBlocked =
    next?.kind === 'model' && (!nextFit?.available || !nextFit.diskFits) ? nextFit : undefined;
  const activeModel = installedModels.find((entry) => entry.id === activeModelId);
  const sized = next ?? activeModel;
  const stateText = ['stopped', 'sleeping', 'failed'].includes(engine.state)
    ? t(`promptWizard.localModels.engine.short.${engine.state as 'stopped'}`)
    : engineLine(status);
  const downloadLabel =
    next &&
    t(
      next.kind === 'engine'
        ? 'promptWizard.localModels.downloadEngine'
        : 'promptWizard.localModels.downloadModel',
    );

  return (
    <div className="space-y-(--space-2) rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[var(--wb-panel)] px-(--space-3) py-(--space-2) text-xs">
      <div className="flex flex-wrap items-center justify-between gap-(--space-2)">
        <div className="flex min-w-0 flex-1 basis-56 items-center gap-(--space-3)">
          <span className="relative grid size-8 shrink-0 place-items-center rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[var(--wb-well)] text-[color:var(--wb-ink)]">
            <IconCpu className="size-4" aria-hidden="true" />
            <span
              aria-hidden="true"
              className={`absolute -right-0.5 -bottom-0.5 size-2 rounded-full ring-2 ring-[var(--wb-panel)] ${engineDotClass(engine.state)}`}
            />
          </span>
          <div className="min-w-0 space-y-0.5">
            <h4 className="flex items-center gap-1 text-sm font-semibold text-[color:var(--wb-ink)]">
              {t('promptWizard.localModels.heading')}
              <SettingsInfo
                label={t('promptWizard.localModels.heading')}
                text={`${t('promptWizard.localModels.intro')} ${engineLine(status)}`}
              />
            </h4>
            <p role="status" className="text-[color:var(--wb-muted)]">
              {stateText}
              {sized && ` · ${sized.label} · ${formatDecimalBytes(sized.totalBytes)}`}
            </p>
          </div>
        </div>
        {next && !working && (
          <Button
            type="button"
            variant="default"
            size="sm"
            disabled={busy || !hardware.platformSupported || !!nextBlocked}
            aria-label={t('promptWizard.localModels.downloadEntry', { name: next.label })}
            onClick={() => void act(() => call('/downloads', 'POST', { entryId: next.id }))}
          >
            <IconDownload className="size-3.5" aria-hidden="true" />
            {downloadLabel}
          </Button>
        )}
        {!next && canReleaseGpu && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={busy}
            onClick={() => void act(() => call('/engine/release', 'POST'))}
          >
            {t('promptWizard.localModels.engine.release')}
          </Button>
        )}
      </div>

      {!hardware.platformSupported && (
        <p className="text-[color:var(--wb-warning)]">
          {t('promptWizard.localModels.hw.unsupported')}
        </p>
      )}
      {nextBlocked && (
        <p className="text-[color:var(--wb-warning)]">
          {nextBlocked.unavailableReason
            ? t(`promptWizard.localModels.unavailable.${nextBlocked.unavailableReason}`)
            : t('promptWizard.localModels.noDisk', {
                missing: formatDecimalBytes(nextBlocked.missingBytes),
              })}
        </p>
      )}
      {job && !more && !(job.kind === 'download' && job.phase === 'ready') && (
        <JobProgressView job={job} onCancel={() => void act(() => call('/job', 'DELETE'))} />
      )}
      {actionError && (
        <p role="alert" className="leading-relaxed text-[color:var(--wb-warning)]">
          {actionError}
        </p>
      )}

      <details
        className="settings-disclosure min-w-0"
        onToggle={(event) => setMore(event.currentTarget.open)}
      >
        <summary>{t('promptWizard.localModels.more')}</summary>
        <div className="space-y-(--space-3) pt-(--space-2)">
          <div className="flex flex-wrap items-center justify-between gap-(--space-2) rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[var(--wb-well)] px-(--space-3) py-(--space-2) text-xs text-[color:var(--wb-muted)]">
            <span className="min-w-0">
              {hardware.gpu
                ? t('promptWizard.localModels.hw.gpu', {
                    name: hardware.gpu.name,
                    total: formatMemory(hardware.gpu.totalMb * 1024 * 1024),
                    free: formatMemory(hardware.gpu.freeMb * 1024 * 1024),
                  })
                : t('promptWizard.localModels.hw.noGpu')}
              {' · '}
              {t('promptWizard.localModels.hw.ram', {
                total: formatMemory(hardware.ramTotalBytes),
              })}
              {engine.processRamBytes
                ? ` · ${t('promptWizard.localModels.engine.ram', { ram: formatMemory(engine.processRamBytes) })}`
                : ''}
            </span>
            <span className="shrink-0 font-mono text-2xs">
              {free === null
                ? t('promptWizard.localModels.folder.unknownFree')
                : t('promptWizard.localModels.folder.free', { free: formatDecimalBytes(free) })}
            </span>
          </div>

          <div className="space-y-(--space-3)">{shown.map(renderModelCard)}</div>

          {more &&
            job &&
            !(job.kind === 'download' && job.phase === 'ready') &&
            !(job.entryId && models.some((m) => m.id === job.entryId) && working) &&
            !(job.entryId && engineEntry?.id === job.entryId && working) && (
              <JobProgressView job={job} onCancel={() => void act(() => call('/job', 'DELETE'))} />
            )}

          {engineEntry && (
            <div className="space-y-(--space-2) rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[var(--wb-well)] p-(--space-3) text-xs">
              <div className="flex flex-wrap items-center justify-between gap-(--space-2)">
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-(--space-2)">
                    <span
                      aria-hidden="true"
                      className={`size-2 shrink-0 rounded-full ${engineEntry.installed ? 'bg-[var(--wb-success)]' : 'bg-[var(--wb-warning)]'}`}
                    />
                    <span className="font-semibold text-[color:var(--wb-ink)]">
                      {engineEntry.version
                        ? `${engineEntry.label} (${engineEntry.version})`
                        : engineEntry.label}
                    </span>
                    <span className="text-[color:var(--wb-muted)]">
                      ·{' '}
                      {formatDecimalBytes(
                        engineEntry.installed ? engineEntry.folderBytes : engineEntry.totalBytes,
                      )}
                    </span>
                  </div>
                </div>
                {engineEntry.installed ? (
                  <div className="flex items-center gap-(--space-2)">
                    <span className="text-[color:var(--wb-success)]">
                      {t('promptWizard.localModels.installed')}
                    </span>
                    {(() => {
                      const external = engineEntry.files.some((file) => file.external);
                      const removeLabel = t(
                        external
                          ? 'promptWizard.localModels.unregister'
                          : 'promptWizard.localModels.delete',
                      );
                      return (
                        <Button
                          type="button"
                          variant="outline"
                          size="xs"
                          disabled={busy || working}
                          aria-label={`${removeLabel} · ${engineEntry.label}`}
                          onClick={() => setConfirming(engineEntry.id)}
                        >
                          <IconTrash className="size-3" aria-hidden="true" />
                          {removeLabel}
                        </Button>
                      );
                    })()}
                  </div>
                ) : job?.entryId === engineEntry.id && working ? null : (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={busy || working || !hardware.platformSupported}
                    aria-label={t('promptWizard.localModels.downloadEntry', {
                      name: engineEntry.label,
                    })}
                    onClick={() =>
                      void act(() => call('/downloads', 'POST', { entryId: engineEntry.id }))
                    }
                  >
                    <IconDownload className="size-3.5" aria-hidden="true" />
                    {t('promptWizard.localModels.download')}
                  </Button>
                )}
              </div>
              {job?.entryId === engineEntry.id && working && (
                <JobProgressView
                  job={job}
                  onCancel={() => void act(() => call('/job', 'DELETE'))}
                />
              )}
              {confirming === engineEntry.id &&
                (() => {
                  const external = engineEntry.files.some((file) => file.external);
                  const removeLabel = t(
                    external
                      ? 'promptWizard.localModels.unregister'
                      : 'promptWizard.localModels.delete',
                  );
                  return renderDeleteConfirmation(engineEntry, external, removeLabel);
                })()}
            </div>
          )}

          <div className="space-y-(--space-3) rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[var(--wb-well)] p-(--space-3) text-xs">
            <div className="flex flex-wrap items-center justify-between gap-(--space-2)">
              <span className="font-semibold text-[color:var(--wb-ink)]">
                {t('promptWizard.localModels.folder.heading')}
              </span>
              {settings.folderIsDefault && (
                <Badge>{t('promptWizard.localModels.folder.default')}</Badge>
              )}
            </div>
            {editingFolder ? (
              <div className="flex flex-wrap items-center gap-(--space-2)">
                <Input
                  aria-label={t('promptWizard.localModels.folder.heading')}
                  containerClassName="min-w-0 flex-1"
                  size="sm"
                  value={folderDraft}
                  placeholder={t('promptWizard.localModels.folder.placeholder')}
                  onChange={(event) => setFolderDraft(event.target.value)}
                />
                <Button
                  type="button"
                  variant="default"
                  size="sm"
                  disabled={busy || !folderDraft.trim()}
                  onClick={() =>
                    void act(async () => {
                      await call('/settings', 'PATCH', { folder: folderDraft.trim() });
                      setFolderDraft(null);
                    })
                  }
                >
                  {t('promptWizard.localModels.folder.save')}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setFolderDraft(null)}
                >
                  {t('promptWizard.localModels.cancel')}
                </Button>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-(--space-2)">
                <code
                  className="min-w-0 flex-1 basis-48 break-all rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[var(--wb-panel)] px-(--space-3) py-1.5 font-mono text-2xs text-[color:var(--wb-ink)]"
                  title={settings.folder}
                >
                  {settings.folder}
                </code>
                <div className="flex flex-wrap items-center gap-(--space-2)">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={busy || working}
                    title={working ? t('promptWizard.localModels.folder.locked') : undefined}
                    onClick={() => setFolderDraft(settings.folder)}
                  >
                    {t('promptWizard.localModels.folder.change')}
                  </Button>
                  {!settings.folderIsDefault && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={busy || working}
                      onClick={() => void act(() => call('/settings', 'PATCH', { folder: null }))}
                    >
                      {t('promptWizard.localModels.folder.reset')}
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={busy || working}
                    onClick={() => setRegisterDraft(registerDraft === null ? '' : null)}
                  >
                    <IconFolder className="size-3.5" aria-hidden="true" />
                    {t('promptWizard.localModels.register.button')}
                  </Button>
                </div>
              </div>
            )}

            {registerDraft !== null && (
              <div className="space-y-(--space-2) border-t border-[color:var(--wb-line)] pt-(--space-3)">
                <label className="block space-y-1.5">
                  <span className="font-semibold text-[color:var(--wb-ink)]">
                    {t('promptWizard.localModels.register.heading')}
                  </span>
                  <div className="flex flex-wrap items-center gap-(--space-2)">
                    <Input
                      containerClassName="min-w-0 flex-1"
                      size="sm"
                      value={registerDraft}
                      placeholder={t('promptWizard.localModels.folder.placeholder')}
                      onChange={(event) => setRegisterDraft(event.target.value)}
                    />
                    <Button
                      type="button"
                      variant="default"
                      size="sm"
                      disabled={busy || !registerDraft.trim()}
                      onClick={() =>
                        void act(async () => {
                          await call('/register', 'POST', { path: registerDraft.trim() });
                          setRegisterDraft(null);
                        })
                      }
                    >
                      {t('promptWizard.localModels.register.go')}
                    </Button>
                  </div>
                </label>
                <p className="text-[color:var(--wb-muted)]">
                  {t('promptWizard.localModels.register.hint')}
                </p>
              </div>
            )}
          </div>
        </div>
      </details>
    </div>
  );
}
