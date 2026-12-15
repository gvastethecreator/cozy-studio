import { useCallback, useEffect, useRef, useState } from 'react';
import {
  IconDownloadFilled as Download,
  IconFolderFilled as Folder,
  IconTrashFilled as Trash,
} from '@tabler/icons-react';
import { formatNumber, t, useT } from '../../../lib/i18n';
import { getStudioApiBase, request, StudioApiError } from '../../../services/studio-api/http';
import { Button } from './ui/Button';

/**
 * Plan 6.2 and 6.4: the local model manager's screen. This file is a lazy chunk, loaded only when
 * Settings shows the Prompt Wizard section, so it adds nothing to Cozy's or the Wizard's start.
 * The wire shapes mirror `server/localModels/index.ts` (not imported: the browser build must not
 * reach server code).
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
/** Decimal units, as Hugging Face and the plan state sizes (32.9 GB), not Cozy's binary ones. */
function formatBytes(bytes: number) {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1000 && unit < units.length - 1) {
    value /= 1000;
    unit += 1;
  }
  return `${formatNumber(value, { maximumFractionDigits: unit === 0 ? 0 : 1 })} ${units[unit]}`;
}

/** Memory is binary, as the machine reports it (a 24 GB card is 24 576 MiB). */
function formatMemory(bytes: number) {
  return `${formatNumber(bytes / 1024 ** 3, { maximumFractionDigits: 1 })} GB`;
}

const WORKING: JobPhase[] = ['checking', 'downloading', 'installing'];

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
    // A code without a text falls back to the generic line, never to the server's English.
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

function JobView({ job, onCancel }: { job: Job; onCancel: () => void }) {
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
    <div className="space-y-2 text-xs" aria-live="polite">
      {working ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="min-w-0 break-all text-app-text">{title}</span>
            {job.phase === 'downloading' && job.totalBytes > 0 && (
              <span className="text-app-muted">
                {job.bytesPerSecond > 0
                  ? t('promptWizard.localModels.progress', {
                      done: formatBytes(job.bytesDone),
                      total: formatBytes(job.totalBytes),
                      speed: formatBytes(job.bytesPerSecond),
                      eta: eta(job),
                    })
                  : t('promptWizard.localModels.progress.noEta', {
                      done: formatBytes(job.bytesDone),
                      total: formatBytes(job.totalBytes),
                    })}
              </span>
            )}
          </div>
          <div
            role="progressbar"
            aria-label={title}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(percent)}
            className="h-1.5 overflow-hidden rounded-full bg-app-line"
          >
            <div className="h-full bg-brand-500" style={{ width: `${percent}%` }} />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-app-muted">{t('promptWizard.localModels.checkHint')}</span>
            <Button variant="secondary" onClick={onCancel}>
              {t('promptWizard.localModels.cancel')}
            </Button>
          </div>
        </>
      ) : job.phase === 'error' ? (
        <p role="alert" className="text-app-warning">
          {t('promptWizard.localModels.job.error', {
            message: job.error ? errorText({ code: `local_models_${job.error.code}` }) : '',
          })}
        </p>
      ) : job.phase === 'cancelled' ? (
        <p className="text-app-muted">{t('promptWizard.localModels.job.cancelled')}</p>
      ) : job.kind === 'register' ? (
        <div className="space-y-1 text-app-muted" role="status">
          {job.registered?.length ? (
            <p>
              {t('promptWizard.localModels.job.registered', { files: job.registered.join(', ') })}
            </p>
          ) : (
            <p>{t('promptWizard.localModels.job.none')}</p>
          )}
          {!!job.rejected?.length && (
            <p className="text-app-warning">
              {t('promptWizard.localModels.job.rejected', { files: job.rejected.join(', ') })}
            </p>
          )}
        </div>
      ) : (
        <p role="status" className="text-app-muted">
          {t('promptWizard.localModels.job.ready')}
        </p>
      )}
    </div>
  );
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

export default function LocalModelsPanel() {
  useT();
  const [status, setStatus] = useState<Status | null>(null);
  // `off`: the module's routes answer 404 until it is turned on and the page reloads.
  const [problem, setProblem] = useState<'off' | 'unavailable' | null>(null);
  const [actionError, setActionError] = useState('');
  const [folderDraft, setFolderDraft] = useState<string | null>(null);
  const [registerDraft, setRegisterDraft] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<EntryId | null>(null);
  const [busy, setBusy] = useState(false);
  const mounted = useRef(true);

  const load = useCallback(async () => {
    try {
      const next = await call<Status>('', 'GET');
      if (!mounted.current) return;
      setStatus(next);
      setProblem(null);
    } catch (error) {
      if (!mounted.current) return;
      setProblem(error instanceof StudioApiError && error.status === 404 ? 'off' : 'unavailable');
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    void load();
    if (typeof EventSource === 'undefined') return () => void (mounted.current = false);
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
        // A finished job changes the installed list and the disk space.
        if (data.job && !WORKING.includes(data.job.phase)) void load();
      } catch {
        /* A broken event is skipped; the next one or a reload corrects the screen. */
      }
    };
    source.addEventListener('job', patch);
    source.addEventListener('engine', patch);
    source.addEventListener('changed', () => void load());
    return () => {
      mounted.current = false;
      source.close();
    };
  }, [load]);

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
      <div className="settings-group space-y-3">
        <h3>{t('promptWizard.localModels.heading')}</h3>
        {problem ? (
          <div
            role="alert"
            className="studio-list-row flex flex-wrap items-center gap-3 px-3 py-2 text-xs"
          >
            <p className="flex-1">
              {t(
                problem === 'off'
                  ? 'promptWizard.localModels.off'
                  : 'promptWizard.localModels.unavailable',
              )}
            </p>
            {problem === 'unavailable' && (
              <Button variant="secondary" onClick={() => void load()}>
                {t('promptWizard.localModels.retry')}
              </Button>
            )}
          </div>
        ) : (
          <p role="status" className="text-xs text-app-muted">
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
  const installed = status.entries.filter((entry) => entry.installed);
  const free = hardware.diskFreeBytes;
  const editingFolder = folderDraft !== null;

  const modelCard = (entry: Entry) => {
    const fit = recommendation.fits.find((item) => item.modelId === entry.id);
    const isRecommended = entry.id === recommendation.modelId;
    const thisJob = job?.entryId === entry.id ? job : null;
    const downloading = working && thisJob;
    const chosen = settings.modelId === entry.id;
    return (
      <div key={entry.id} className="studio-list-row space-y-2 px-3 py-3 text-xs">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <strong className="text-sm text-app-text">{entry.label}</strong>
          {isRecommended && (
            <span className="text-app-accent">{t('promptWizard.localModels.recommended')}</span>
          )}
          {!isRecommended && (
            <span className="text-app-muted">{t('promptWizard.localModels.otherModel')}</span>
          )}
        </div>
        <p className="text-app-muted">
          {t('promptWizard.localModels.meta', {
            size: formatBytes(entry.totalBytes),
            license: entry.license,
          })}
          {fit?.available &&
            ` · ${t(fit.mode === 'gpu' ? 'promptWizard.localModels.mode.gpu' : 'promptWizard.localModels.mode.cpuExperts')}`}
        </p>
        {isRecommended && (
          <p className="text-app-muted">
            {t(`promptWizard.localModels.reason.${recommendation.reason}`)}
          </p>
        )}
        {fit && !fit.available && fit.unavailableReason && (
          <p className="text-app-warning">
            {t(`promptWizard.localModels.unavailable.${fit.unavailableReason}`)}
          </p>
        )}
        {fit?.available && !entry.installed && !fit.diskFits && (
          <p className="text-app-warning">
            {t('promptWizard.localModels.noDisk', { missing: formatBytes(fit.missingBytes) })}
          </p>
        )}
        {downloading && thisJob ? (
          <JobView job={thisJob} onCancel={() => void act(() => call('/job', 'DELETE'))} />
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            {entry.installed ? (
              <>
                <span className="text-app-success">{t('promptWizard.localModels.installed')}</span>
                {chosen ||
                (settings.modelId === null &&
                  entry.id === installed.find((item) => item.kind === 'model')?.id) ? (
                  <span className="text-app-muted">· {t('promptWizard.localModels.inUse')}</span>
                ) : (
                  <Button
                    variant="secondary"
                    disabled={busy || working}
                    onClick={() =>
                      void act(() => call('/settings', 'PATCH', { modelId: entry.id }))
                    }
                  >
                    {t('promptWizard.localModels.use')}
                  </Button>
                )}
              </>
            ) : (
              <>
                <Button
                  variant="primary"
                  icon={<Download width={14} height={14} />}
                  disabled={busy || working || !fit?.available || !fit.diskFits}
                  aria-label={t('promptWizard.localModels.downloadEntry', { name: entry.label })}
                  onClick={() => void act(() => call('/downloads', 'POST', { entryId: entry.id }))}
                >
                  {entry.partialBytes > 0
                    ? t('promptWizard.localModels.resume', {
                        size: formatBytes(entry.partialBytes),
                      })
                    : t('promptWizard.localModels.download')}
                </Button>
                {entry.partialBytes > 0 && (
                  <Button
                    variant="ghost"
                    disabled={busy || working}
                    onClick={() => void act(() => call(`/partials/${entry.id}`, 'DELETE'))}
                  >
                    {t('promptWizard.localModels.discardPartial')}
                  </Button>
                )}
              </>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="settings-group space-y-4">
      <div className="space-y-1">
        <h3>{t('promptWizard.localModels.heading')}</h3>
        <p className="text-xs leading-relaxed text-app-muted">
          {t('promptWizard.localModels.intro')}
        </p>
      </div>

      <div className="space-y-1 text-xs text-app-muted">
        <p>
          {hardware.gpu
            ? t('promptWizard.localModels.hw.gpu', {
                name: hardware.gpu.name,
                total: formatMemory(hardware.gpu.totalMb * 1024 * 1024),
                free: formatMemory(hardware.gpu.freeMb * 1024 * 1024),
              })
            : t('promptWizard.localModels.hw.noGpu')}
          {' · '}
          {t('promptWizard.localModels.hw.ram', { total: formatMemory(hardware.ramTotalBytes) })}
        </p>
        {!hardware.platformSupported && (
          <p className="text-app-warning">{t('promptWizard.localModels.hw.unsupported')}</p>
        )}
      </div>

      <div className="space-y-2">{shown.map(modelCard)}</div>

      {job &&
        !(job.kind === 'download' && job.phase === 'ready') &&
        !(job.entryId && models.some((m) => m.id === job.entryId) && working) && (
          <div className="studio-list-row px-3 py-3">
            <JobView job={job} onCancel={() => void act(() => call('/job', 'DELETE'))} />
          </div>
        )}

      <div className="space-y-2 text-xs">
        <h4 className="text-sm font-semibold text-app-text">
          {t('promptWizard.localModels.folder.heading')}
        </h4>
        <div className="flex flex-wrap items-center gap-2">
          {editingFolder ? (
            <>
              <input
                aria-label={t('promptWizard.localModels.folder.heading')}
                className="studio-field min-w-0 flex-1"
                value={folderDraft}
                placeholder={t('promptWizard.localModels.folder.placeholder')}
                onChange={(event) => setFolderDraft(event.target.value)}
              />
              <Button
                variant="primary"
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
              <Button variant="ghost" onClick={() => setFolderDraft(null)}>
                {t('promptWizard.localModels.cancel')}
              </Button>
            </>
          ) : (
            <>
              <span
                className="studio-field flex min-w-0 flex-1 items-center break-all"
                title={settings.folder}
              >
                {settings.folder}
                {settings.folderIsDefault && (
                  <span className="ml-2 text-app-muted">
                    ({t('promptWizard.localModels.folder.default')})
                  </span>
                )}
              </span>
              <Button
                variant="secondary"
                disabled={busy || working}
                title={working ? t('promptWizard.localModels.folder.locked') : undefined}
                onClick={() => setFolderDraft(settings.folder)}
              >
                {t('promptWizard.localModels.folder.change')}
              </Button>
              {!settings.folderIsDefault && (
                <Button
                  variant="ghost"
                  disabled={busy || working}
                  onClick={() => void act(() => call('/settings', 'PATCH', { folder: null }))}
                >
                  {t('promptWizard.localModels.folder.reset')}
                </Button>
              )}
              <Button
                variant="secondary"
                icon={<Folder width={14} height={14} />}
                disabled={busy || working}
                onClick={() => setRegisterDraft(registerDraft === null ? '' : null)}
              >
                {t('promptWizard.localModels.register.button')}
              </Button>
            </>
          )}
        </div>
        <p className="text-app-muted">
          {free === null
            ? t('promptWizard.localModels.folder.unknownFree')
            : t('promptWizard.localModels.folder.free', { free: formatBytes(free) })}
        </p>
        {registerDraft !== null && (
          <div className="studio-list-row space-y-2 px-3 py-3">
            <label className="block space-y-1">
              <span className="font-semibold text-app-text">
                {t('promptWizard.localModels.register.heading')}
              </span>
              <input
                className="studio-field w-full"
                value={registerDraft}
                placeholder={t('promptWizard.localModels.folder.placeholder')}
                onChange={(event) => setRegisterDraft(event.target.value)}
              />
            </label>
            <p className="text-app-muted">{t('promptWizard.localModels.register.hint')}</p>
            <Button
              variant="primary"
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
        )}
      </div>

      <div className="space-y-2 text-xs">
        <h4 className="text-sm font-semibold text-app-text">
          {t('promptWizard.localModels.installed.heading')}
        </h4>
        {installed.length === 0 ? (
          <p className="text-app-muted">{t('promptWizard.localModels.installed.none')}</p>
        ) : (
          <div className="divide-y divide-[color:var(--wb-line)]">
            {installed.map((entry) => {
              const external = entry.files.some((file) => file.external);
              const action = t(
                external
                  ? 'promptWizard.localModels.unregister'
                  : 'promptWizard.localModels.delete',
              );
              const name = entry.version ? `${entry.label} (${entry.version})` : entry.label;
              return (
                <div key={entry.id} className="space-y-2 py-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-app-text">
                      {name} · {t('promptWizard.localModels.installed.verified')}
                      {external && ` · ${t('promptWizard.localModels.installed.external')}`}
                    </span>
                    <span className="flex items-center gap-2 text-app-muted">
                      {formatBytes(external ? entry.totalBytes : entry.folderBytes)}
                      <Button
                        variant="ghost"
                        icon={<Trash width={14} height={14} />}
                        disabled={busy || working}
                        aria-label={`${action} · ${entry.label}`}
                        onClick={() => setConfirming(entry.id)}
                      >
                        {action}
                      </Button>
                    </span>
                  </div>
                  {confirming === entry.id && (
                    <div
                      role="region"
                      aria-label={`${action} ${entry.label}`}
                      className="studio-list-row flex flex-wrap items-center gap-2 px-3 py-2"
                    >
                      <p className="flex-1">
                        {t(
                          external
                            ? 'promptWizard.localModels.deleteConfirm.unregister'
                            : 'promptWizard.localModels.deleteConfirm.delete',
                          { name: entry.label, size: formatBytes(entry.folderBytes) },
                        )}
                      </p>
                      <Button
                        variant="danger"
                        onClick={() =>
                          void act(async () => {
                            setConfirming(null);
                            await call(`/entries/${entry.id}`, 'DELETE');
                          })
                        }
                      >
                        {t('promptWizard.localModels.deleteConfirm.yes', {
                          action: action.toLowerCase(),
                        })}
                      </Button>
                      <Button variant="ghost" onClick={() => setConfirming(null)}>
                        {t('promptWizard.localModels.deleteConfirm.no')}
                      </Button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
        {engineEntry && !engineEntry.installed && (
          <div className="flex flex-wrap items-center justify-between gap-2 py-1 text-app-muted">
            <span>
              {engineEntry.label} · {formatBytes(engineEntry.totalBytes)}
              {engineEntry.partialBytes > 0 && ` · ${formatBytes(engineEntry.partialBytes)}`}
            </span>
            {job?.entryId === engineEntry.id && working ? (
              <JobView job={job} onCancel={() => void act(() => call('/job', 'DELETE'))} />
            ) : (
              <Button
                variant="secondary"
                icon={<Download width={14} height={14} />}
                disabled={busy || working || !hardware.platformSupported}
                aria-label={t('promptWizard.localModels.downloadEntry', {
                  name: engineEntry.label,
                })}
                onClick={() =>
                  void act(() => call('/downloads', 'POST', { entryId: engineEntry.id }))
                }
              >
                {t('promptWizard.localModels.download')}
              </Button>
            )}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="min-w-0 text-app-muted" role="status">
          <span
            aria-hidden
            className={`mr-2 inline-block h-2 w-2 rounded-full ${engine.state === 'ready' ? 'bg-app-success' : engine.state === 'failed' ? 'bg-app-danger' : 'bg-app-muted'}`}
          />
          {t('promptWizard.localModels.engine.heading')}: {engineLine(status)}
          {engine.processRamBytes
            ? ` · ${t('promptWizard.localModels.engine.ram', { ram: formatMemory(engine.processRamBytes) })}`
            : ''}
        </span>
        <Button
          variant="secondary"
          disabled={busy || !['ready', 'loading', 'waiting_gpu', 'sleeping'].includes(engine.state)}
          onClick={() => void act(() => call('/engine/release', 'POST'))}
        >
          {t('promptWizard.localModels.engine.release')}
        </Button>
      </div>

      {actionError && (
        <p role="alert" className="text-xs leading-relaxed text-app-warning">
          {actionError}
        </p>
      )}
    </div>
  );
}
