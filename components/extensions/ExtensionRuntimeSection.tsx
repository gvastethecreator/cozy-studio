import { useCallback, useEffect, useId, useRef, useState } from 'react';
import {
  IconAlertTriangleFilled as Alert,
  IconDownload as Download,
  IconFolder as Folder,
  IconRobot as Robot,
  IconTrash as Trash,
  IconX as Close,
} from '@tabler/icons-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ProgressBar } from '@/components/ui/progress-bar';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { ConfirmationModal } from '../ConfirmationModal';
import { CozyLoader } from '../CozyMascot';
import { SettingsInfo } from '../settings/SettingsLayout';
import {
  formatDecimalBytes,
  formatNumber,
  formatPercent,
  useT,
  type TranslationKey,
} from '../../lib/i18n';
import type {
  ExtensionRuntimeErrorCode,
  ExtensionRuntimeFolderOptions,
  ExtensionRuntimeModelStatus,
  ExtensionRuntimeStatus,
} from '../../packages/shared/src/extensionApi/runtime';
import {
  answerExtensionRuntimeRequest,
  cancelExtensionRuntimeDownload,
  downloadExtensionRuntimeModel,
  getExtensionRuntime,
  getExtensionRuntimeFolders,
  removeExtensionRuntimeModel,
  setExtensionRuntimeFolder,
} from '../../services/studio-api/codeExtensions';
import type { ExtensionNotice } from './CodeExtensionsPanel';
import { createStudioEventStream } from '../../services/studioEventSource';

// Settings → Extensions → the local AI model of one enabled code extension (ADR 0016 →
// `ctx.runtime`). One row per model with its size on the button; explanations live in info
// tooltips and technical facts stay folded. Nothing downloads without a click; what an agent asks
// for waits here for the user's answer.

/** Memory in binary units, as the machine reports it. */
function formatMemory(mib: number) {
  return `${formatNumber(mib / 1024, { maximumFractionDigits: 1 })} GB`;
}

const ERROR_KEYS: Record<ExtensionRuntimeErrorCode, TranslationKey> = {
  runtime_unavailable: 'extensions.runtime.error.unavailable',
  unknown_model: 'extensions.runtime.error.generic',
  not_installed: 'extensions.runtime.error.notInstalled',
  busy: 'extensions.runtime.error.busy',
  folder_invalid: 'extensions.runtime.error.folderInvalid',
  folder_in_library: 'extensions.runtime.error.folderInLibrary',
  folder_not_writable: 'extensions.runtime.error.folderNotWritable',
  folder_has_files: 'extensions.runtime.changeLocked',
  disk_full: 'extensions.runtime.error.diskFull',
  host_not_allowed: 'extensions.runtime.error.source',
  http_error: 'extensions.runtime.error.source',
  network: 'extensions.runtime.error.network',
  mismatch: 'extensions.runtime.error.mismatch',
  archive_unsafe: 'extensions.runtime.error.engine',
  archive_failed: 'extensions.runtime.error.engine',
  engine_version: 'extensions.runtime.error.engine',
  cancelled: 'extensions.runtime.job.cancelled',
  gpu_busy: 'extensions.runtime.error.gpuBusy',
  start_failed: 'extensions.runtime.error.startFailed',
  crashed: 'extensions.runtime.error.crashed',
  request_not_found: 'extensions.runtime.error.requestGone',
};

const RUNTIME_EVENT = 'extensions.runtime';
const MUTED = 'text-[color:var(--wb-muted)]';
const INK = 'text-[color:var(--wb-ink)]';
const LIST =
  'grid min-w-0 divide-y divide-[color:var(--wb-line)] rounded-[var(--wb-radius)] border border-[color:var(--wb-line)]';
const ROW =
  'flex min-w-0 flex-wrap items-center gap-x-(--space-2) gap-y-1 px-(--space-3) py-(--space-2)';
const TONE = {
  accent:
    'border-[color:color-mix(in_oklab,var(--wb-accent)_45%,transparent)] text-[color:var(--wb-accent-ink)]',
  success:
    'border-[color:color-mix(in_oklab,var(--wb-success)_45%,transparent)] text-[color:var(--wb-success)]',
  warning:
    'border-[color:color-mix(in_oklab,var(--wb-warning)_45%,transparent)] text-[color:var(--wb-warning)]',
  muted: '',
};

const BADGE_TONES = {
  'extensions.runtime.badge.unavailable': TONE.muted,
  'extensions.runtime.badge.request': TONE.accent,
  'extensions.runtime.badge.downloading': TONE.accent,
  'extensions.runtime.badge.failed': TONE.warning,
  'extensions.process.failed': TONE.warning,
  'extensions.runtime.badge.ready': TONE.success,
  'extensions.runtime.badge.notSetUp': TONE.muted,
} as const;

function runtimeBadge(status: ExtensionRuntimeStatus): keyof typeof BADGE_TONES {
  if (!status.available) return 'extensions.runtime.badge.unavailable';
  if (status.request) return 'extensions.runtime.badge.request';
  if (status.job?.state === 'running') return 'extensions.runtime.badge.downloading';
  if (status.process.state === 'failed') return 'extensions.process.failed';
  if (status.models.some((model) => model.installed)) return 'extensions.runtime.badge.ready';
  return status.job?.state === 'failed'
    ? 'extensions.runtime.badge.failed'
    : 'extensions.runtime.badge.notSetUp';
}

function jobPercent({ job }: ExtensionRuntimeStatus) {
  return job?.state === 'running' && job.totalBytes > 0
    ? (job.bytesDone / job.totalBytes) * 100
    : 0;
}

export function ExtensionRuntimeSection({
  extensionId,
  extensionTitle,
  onNotice,
}: {
  extensionId: string;
  extensionTitle: string;
  /** What the closed row says about the model; null while it is ready. */
  onNotice?: (notice: ExtensionNotice | null) => void;
}) {
  const { t, language } = useT();
  const headingId = useId();
  const [status, setStatus] = useState<ExtensionRuntimeStatus | null>(null);
  const [folders, setFolders] = useState<ExtensionRuntimeFolderOptions | null>(null);
  const [picked, setPicked] = useState<string>('');
  const [customFolder, setCustomFolder] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState<ExtensionRuntimeModelStatus | null>(null);
  /** Each status read or action takes a number; a late answer from an older one is dropped. */
  const latest = useRef(0);
  const acting = useRef(false);
  const describe = useCallback(
    (reason: unknown) => {
      if (reason instanceof Error) return reason.message;
      const code = (reason as { code?: string } | null)?.code as
        | ExtensionRuntimeErrorCode
        | undefined;
      return t(
        code && Object.hasOwn(ERROR_KEYS, code)
          ? ERROR_KEYS[code]
          : 'extensions.runtime.error.generic',
      );
    },
    [t],
  );
  const load = useCallback(() => {
    const seq = ++latest.current;
    getExtensionRuntime(extensionId).then(
      (next) => {
        if (seq === latest.current) setStatus(next);
      },
      (reason: unknown) => {
        if (seq === latest.current) setError(describe(reason));
      },
    );
  }, [describe, extensionId]);

  useEffect(() => {
    load();
    const stream = createStudioEventStream();
    const off = stream.onEvent?.((event) => {
      const payload = (event as { type?: string; payload?: { extensionId?: string } }).payload;
      if (
        (event as { type?: string }).type === RUNTIME_EVENT &&
        payload?.extensionId === extensionId
      )
        load();
    });
    return () => {
      off?.();
      stream.close();
    };
  }, [extensionId, load]);

  const act = async (action: () => Promise<ExtensionRuntimeStatus>) => {
    if (acting.current) return false;
    acting.current = true;
    setError(null);
    setBusy(true);
    try {
      const seq = ++latest.current;
      const next = await action();
      if (seq === latest.current) setStatus(next);
      return true;
    } catch (reason) {
      setError(describe(reason));
      return false;
    } finally {
      acting.current = false;
      setBusy(false);
    }
  };
  const openPicker = async () => {
    setError(null);
    try {
      const options = await getExtensionRuntimeFolders(extensionId);
      setFolders(options);
      setPicked(options.options.find((option) => option.current)?.path ?? '');
      setCustomFolder('');
    } catch (reason) {
      setError(describe(reason));
    }
  };
  const applyPickedFolder = async () => {
    const custom = customFolder.trim();
    const option = folders?.options.find((entry) => entry.path === picked);
    const target = custom || (option?.isDefault ? null : (option?.path ?? null));
    if (await act(() => setExtensionRuntimeFolder(extensionId, target))) setFolders(null);
  };

  const badge = status ? runtimeBadge(status) : null;
  const asks = badge === 'extensions.runtime.badge.request';
  const warns =
    asks || badge === 'extensions.runtime.badge.failed' || badge === 'extensions.process.failed';
  const notice =
    !status || !badge || badge === 'extensions.runtime.badge.ready'
      ? null
      : badge === 'extensions.runtime.badge.notSetUp'
        ? t('extensions.runtime.notSetUp')
        : `${t('extensions.runtime.title')} · ${t(badge, { percent: Math.floor(jobPercent(status)) })}`;
  useEffect(() => {
    onNotice?.(notice ? { text: notice, tone: warns ? 'warning' : 'muted', ask: asks } : null);
  }, [onNotice, notice, asks, warns]);

  if (!status || !badge)
    return error ? (
      <p role="alert" className="text-xs text-[color:var(--wb-danger)]">
        {error}
      </p>
    ) : null;

  const running = status.job?.state === 'running' ? status.job : null;
  const failed =
    status.job && status.job.state !== 'running' && status.job.state !== 'done' ? status.job : null;
  const installed = status.models.filter((model) => model.installed);
  const hasFiles = installed.length > 0 || Boolean(status.engine?.installed);
  const engineToFetch = status.engine && !status.engine.installed ? status.engine.bytes : 0;
  const modelOf = (id: string | null | undefined) => status.models.find((model) => model.id === id);
  const summaryOf = (model: ExtensionRuntimeModelStatus) =>
    model.summary ? (model.summary[language as 'en' | 'es'] ?? model.summary.en) : null;
  const percent = jobPercent(status);
  const request = status.request;
  const requestModel = modelOf(request?.modelId);
  const folderName = status.folder.isDefault
    ? t('extensions.runtime.studioFolder')
    : status.folder.path;

  const left = (() => {
    if (!running || running.phase !== 'downloading' || running.bytesPerSecond <= 0) return null;
    const seconds = Math.ceil((running.totalBytes - running.bytesDone) / running.bytesPerSecond);
    return seconds < 90
      ? t('extensions.runtime.job.leftSeconds', { count: Math.max(1, seconds) })
      : t('extensions.runtime.job.leftMinutes', { count: Math.ceil(seconds / 60) });
  })();

  const engineLine = (() => {
    switch (status.process.state) {
      case 'waiting_gpu':
        return t('extensions.runtime.engine.waitingGpu');
      case 'loading':
        return t('extensions.runtime.engine.loading');
      case 'ready':
        return t('extensions.runtime.engine.ready', {
          model: modelOf(status.process.modelId)?.label ?? '',
        });
      case 'failed':
        return t('extensions.runtime.engine.failed', {
          reason: status.process.error ? describe({ code: status.process.error }) : '',
        });
      default:
        return t('extensions.runtime.engine.stopped');
    }
  })();

  const modelInfo = (model: ExtensionRuntimeModelStatus) =>
    [
      summaryOf(model),
      model.installed
        ? t('extensions.runtime.facts.disk', { size: formatDecimalBytes(model.bytes) })
        : t(
            engineToFetch
              ? 'extensions.runtime.facts.downloadWithEngine'
              : 'extensions.runtime.facts.download',
            { size: formatDecimalBytes(model.bytes + engineToFetch) },
          ),
      model.vramMiB
        ? t('extensions.runtime.facts.memory', { size: formatMemory(model.vramMiB) })
        : null,
      t('extensions.runtime.facts.license', { license: model.license }),
    ]
      .filter(Boolean)
      .map((part) => (part!.endsWith('.') ? part : `${part}.`))
      .join(' ');

  const title = t('extensions.runtime.title');
  return (
    <section
      data-extension-runtime={extensionId}
      aria-labelledby={headingId}
      className="grid min-w-0 gap-(--space-2) border-t border-[color:var(--wb-line)] pt-(--space-3)"
    >
      <header className="flex min-w-0 flex-wrap items-center gap-(--space-2)">
        <h4 id={headingId} className={`text-sm font-semibold ${INK}`}>
          {title}
        </h4>
        <SettingsInfo text={t('extensions.runtime.info', { name: extensionTitle })} label={title} />
        <Badge data-runtime-badge={badge} className={BADGE_TONES[badge]}>
          {t(badge, { percent: Math.floor(percent) })}
        </Badge>
      </header>

      {!status.available ? (
        <p className={`text-xs ${MUTED}`}>
          {t('extensions.runtime.unavailable', { platform: status.platform })}
        </p>
      ) : null}

      {request && requestModel ? (
        <div
          data-runtime-request={request.id}
          role="region"
          aria-label={t(
            request.action === 'download'
              ? 'extensions.runtime.request.download'
              : 'extensions.runtime.request.remove',
            { model: requestModel.label },
          )}
          className="flex min-w-0 flex-wrap items-center gap-(--space-2) rounded-[var(--wb-radius)] border border-[color:color-mix(in_oklab,var(--wb-accent)_40%,transparent)] bg-[color:var(--accent-tint)] px-(--space-3) py-(--space-2)"
        >
          <Robot width={16} height={16} aria-hidden="true" className={`shrink-0 ${INK}`} />
          <span className={`min-w-0 text-xs font-medium ${INK}`}>
            {t(
              request.action === 'download'
                ? 'extensions.runtime.request.download'
                : 'extensions.runtime.request.remove',
              { model: requestModel.label },
            )}
          </span>
          <SettingsInfo
            label={t('extensions.runtime.request.info')}
            text={[
              request.action === 'download'
                ? t('extensions.runtime.request.downloadFacts', {
                    size: formatDecimalBytes(request.bytes),
                    folder: request.folder ?? status.folder.path,
                  })
                : t('extensions.runtime.request.removeFacts', {
                    size: formatDecimalBytes(request.bytes),
                  }),
              request.note ? t('extensions.runtime.request.note', { note: request.note }) : null,
              t('extensions.runtime.request.footnote'),
            ]
              .filter(Boolean)
              .join(' ')}
          />
          <span className="ml-auto flex min-w-0 flex-wrap justify-end gap-(--space-1)">
            <Button
              type="button"
              size="xs"
              variant="ghost"
              disabled={busy}
              onClick={() =>
                void act(() => answerExtensionRuntimeRequest(extensionId, request.id, false))
              }
            >
              {t('extensions.runtime.request.dismiss')}
            </Button>
            <Button
              type="button"
              size="xs"
              variant={request.action === 'download' ? 'default' : 'destructive'}
              disabled={busy || running !== null}
              onClick={() =>
                void act(() => answerExtensionRuntimeRequest(extensionId, request.id, true))
              }
            >
              {request.action === 'download'
                ? t('extensions.runtime.request.confirmDownload', {
                    size: formatDecimalBytes(request.bytes),
                  })
                : t('extensions.runtime.request.confirmRemove')}
            </Button>
          </span>
        </div>
      ) : null}

      {status.available ? (
        <ul className={LIST} aria-label={t('extensions.runtime.models')}>
          {status.models.map((model) => {
            const downloadBytes = model.bytes + engineToFetch;
            const thisJob = running?.modelId === model.id ? running : null;
            return (
              <li
                key={model.id}
                data-runtime-model={model.id}
                data-installed={model.installed || undefined}
                className={ROW}
              >
                <span className={`text-sm font-medium ${INK}`}>{model.label}</span>
                <SettingsInfo
                  text={modelInfo(model)}
                  label={t('extensions.runtime.modelInfo', { model: model.label })}
                />
                {model.recommended ? (
                  <Badge className={TONE.accent}>{t('extensions.runtime.recommended')}</Badge>
                ) : null}
                {model.installed ? (
                  <Badge className={TONE.success}>{t('extensions.runtime.installed')}</Badge>
                ) : null}
                <span className="ml-auto flex min-w-0 items-center gap-(--space-2)">
                  {thisJob ? (
                    <span
                      data-runtime-job
                      aria-live="polite"
                      className="flex w-56 max-w-full min-w-0 items-center gap-(--space-2)"
                      data-tooltip={`${[
                        t('extensions.runtime.job.progress', {
                          done: formatDecimalBytes(thisJob.bytesDone),
                          total: formatDecimalBytes(thisJob.totalBytes),
                        }),
                        thisJob.bytesPerSecond > 0
                          ? t('extensions.runtime.job.speed', {
                              speed: formatDecimalBytes(thisJob.bytesPerSecond),
                            })
                          : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')}. ${t('extensions.runtime.job.hint')}`}
                    >
                      <CozyLoader
                        size={18}
                        variant="fill"
                        value={thisJob.phase === 'downloading' ? percent : undefined}
                      />
                      <ProgressBar
                        className="flex-1"
                        value={thisJob.phase === 'downloading' ? percent : null}
                        label={t('extensions.runtime.job.downloading', { model: model.label })}
                      />
                      <span className={`shrink-0 text-[11px] tabular-nums ${MUTED}`}>
                        {thisJob.phase === 'checking'
                          ? t('extensions.runtime.job.checking')
                          : thisJob.phase === 'unpacking'
                            ? t('extensions.runtime.job.unpacking')
                            : (left ?? formatPercent(Math.floor(percent)))}
                      </span>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="size-7 shrink-0"
                        aria-label={t('extensions.runtime.job.cancel')}
                        onClick={() => void act(() => cancelExtensionRuntimeDownload(extensionId))}
                      >
                        <Close aria-hidden="true" />
                      </Button>
                    </span>
                  ) : model.installed ? (
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="size-7"
                      disabled={busy || running !== null}
                      aria-label={t('extensions.runtime.deleteAria', { model: model.label })}
                      onClick={() => setDeleting(model)}
                    >
                      <Trash aria-hidden="true" />
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      size="xs"
                      variant={model.recommended && !request ? 'default' : 'secondary'}
                      disabled={busy || running !== null}
                      aria-label={t('extensions.runtime.downloadAria', {
                        model: model.label,
                        size: formatDecimalBytes(downloadBytes),
                      })}
                      onClick={() =>
                        void act(() => downloadExtensionRuntimeModel(extensionId, model.id))
                      }
                    >
                      <Download aria-hidden="true" />
                      {t('extensions.runtime.download', {
                        size: formatDecimalBytes(downloadBytes),
                      })}
                    </Button>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      ) : null}

      {failed ? (
        <p role="alert" className={`flex flex-wrap items-center gap-(--space-2) text-xs ${INK}`}>
          <Alert
            width={14}
            height={14}
            aria-hidden="true"
            className="shrink-0 text-[color:var(--wb-warning)]"
          />
          <span className="min-w-0 flex-1">
            {failed.state === 'cancelled'
              ? t('extensions.runtime.job.cancelled')
              : `${t('extensions.runtime.job.failed')} ${describe({ code: failed.error })}`}
          </span>
          <Button
            type="button"
            size="xs"
            variant="outline"
            disabled={busy}
            onClick={() =>
              void act(() => downloadExtensionRuntimeModel(extensionId, failed.modelId))
            }
          >
            {t('extensions.runtime.job.retry')}
          </Button>
        </p>
      ) : null}

      {status.process.state === 'failed' ? (
        <p role="alert" className="text-xs text-[color:var(--wb-danger)]">
          {engineLine}
        </p>
      ) : null}

      {status.available ? (
        <div
          data-runtime-where
          className="flex min-w-0 flex-wrap items-center gap-x-(--space-2) gap-y-1 text-xs"
        >
          <Folder width={14} height={14} aria-hidden="true" className={`shrink-0 ${MUTED}`} />
          <span className={`min-w-0 truncate font-medium ${INK}`} data-tooltip={status.folder.path}>
            {folderName}
          </span>
          <SettingsInfo
            text={t(hasFiles ? 'extensions.runtime.changeLocked' : 'extensions.runtime.folderInfo')}
            label={t('extensions.runtime.folder')}
          />
          {status.folder.freeBytes !== null ? (
            <span className={`shrink-0 ${MUTED}`}>
              {t('extensions.runtime.free', { size: formatDecimalBytes(status.folder.freeBytes) })}
            </span>
          ) : null}
          {!folders ? (
            <Button
              type="button"
              size="xs"
              variant="ghost"
              className="ml-auto"
              data-runtime-change-folder
              disabled={hasFiles || running !== null || busy}
              onClick={() => void openPicker()}
            >
              {t('extensions.runtime.change')}
            </Button>
          ) : null}
        </div>
      ) : null}

      {folders ? (
        <fieldset data-runtime-folders className="grid min-w-0 gap-(--space-2)">
          <legend className={`flex items-center gap-(--space-2) text-xs font-medium ${INK}`}>
            {t('extensions.runtime.picker.title')}
            <SettingsInfo
              text={t('extensions.runtime.picker.need', {
                size: formatDecimalBytes(folders.neededBytes),
              })}
              label={t('extensions.runtime.picker.title')}
            />
          </legend>
          <RadioGroup
            value={customFolder.trim() ? '' : picked}
            onValueChange={(value) => {
              setPicked(String(value));
              setCustomFolder('');
            }}
            className={`${LIST} gap-0`}
            aria-label={t('extensions.runtime.picker.title')}
          >
            {folders.options.map((option) => (
              <label
                key={option.path}
                data-runtime-folder-option={option.label}
                data-fits={option.fits || undefined}
                data-tooltip={option.path}
                className={`${ROW} cursor-pointer ${option.fits ? '' : 'cursor-not-allowed opacity-60'}`}
              >
                <RadioGroupItem
                  value={option.path}
                  disabled={!option.fits}
                  aria-label={
                    option.isDefault ? t('extensions.runtime.studioFolder') : option.label
                  }
                />
                <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-(--space-2)">
                  <span className={`shrink-0 text-xs font-medium ${INK}`}>
                    {option.isDefault ? t('extensions.runtime.studioFolder') : option.label}
                  </span>
                  {option.isDefault ? null : (
                    <span
                      className={`order-last min-w-0 basis-full truncate text-[11px] sm:order-none sm:flex-1 sm:basis-0 ${MUTED}`}
                    >
                      {option.path}
                    </span>
                  )}
                  <span
                    className={`ml-auto shrink-0 text-[11px] ${option.fits ? MUTED : 'text-[color:var(--wb-warning)]'}`}
                  >
                    {option.fits
                      ? t('extensions.runtime.free', {
                          size: formatDecimalBytes(option.freeBytes ?? 0),
                        })
                      : t('extensions.runtime.picker.notEnough')}
                  </span>
                </span>
              </label>
            ))}
          </RadioGroup>
          <div className="flex min-w-0 flex-wrap items-center gap-(--space-2)">
            <Input
              className="h-8 min-w-0 flex-1 basis-48 text-xs"
              value={customFolder}
              onChange={(event) => setCustomFolder(event.target.value)}
              placeholder={t('extensions.runtime.picker.customPlaceholder')}
              aria-label={t('extensions.runtime.picker.customPlaceholder')}
              spellCheck={false}
              autoComplete="off"
            />
            <span className="ml-auto flex gap-(--space-1)">
              <Button
                type="button"
                size="xs"
                variant="ghost"
                onClick={() => {
                  setFolders(null);
                  setError(null);
                }}
              >
                {t('extensions.runtime.picker.cancel')}
              </Button>
              <Button
                type="button"
                size="xs"
                disabled={busy || (!customFolder.trim() && !picked)}
                onClick={() => void applyPickedFolder()}
              >
                {t('extensions.runtime.picker.use')}
              </Button>
            </span>
          </div>
        </fieldset>
      ) : null}

      {error ? (
        <p role="alert" className="text-xs text-[color:var(--wb-danger)]">
          {error}
        </p>
      ) : null}

      {status.engine ? (
        <details className="studio-disclosure text-[11px]">
          <summary className={`w-fit ${MUTED} hover:text-[color:var(--wb-ink)]`}>
            {t('extensions.runtime.details')}
          </summary>
          <dl
            data-runtime-engine
            className="grid min-w-0 grid-cols-[auto_1fr] gap-x-(--space-3) gap-y-1"
          >
            <dt className={MUTED}>{t('extensions.runtime.engine.label')}</dt>
            <dd className={`min-w-0 ${INK}`}>{engineLine}</dd>
            <dt className={MUTED}>{t('extensions.runtime.details.engine')}</dt>
            <dd className={`min-w-0 ${INK}`}>
              {t('extensions.runtime.details.engineValue', {
                build: status.engine.build,
                accelerator: status.engine.accelerator,
                size: formatDecimalBytes(status.engine.bytes),
                license: status.engine.license,
              })}
            </dd>
            {status.engine.gpuMiB !== null ? (
              <>
                <dt className={MUTED}>{t('extensions.runtime.details.gpu')}</dt>
                <dd className={`min-w-0 ${INK}`}>
                  {t('extensions.runtime.details.gpuValue', {
                    size: formatMemory(status.engine.gpuMiB),
                  })}
                </dd>
              </>
            ) : null}
            <dt className={MUTED}>{t('extensions.runtime.details.folder')}</dt>
            <dd className={`min-w-0 [overflow-wrap:anywhere] ${INK}`}>{status.folder.path}</dd>
            <dt className={MUTED}>{t('extensions.runtime.details.check')}</dt>
            <dd className={`min-w-0 ${INK}`}>{t('extensions.runtime.details.checkValue')}</dd>
          </dl>
        </details>
      ) : null}

      <ConfirmationModal
        isOpen={deleting !== null}
        title={t('extensions.runtime.deleteTitle', { model: deleting?.label ?? '' })}
        description={t(
          installed.length === 1 && deleting?.installed && status.engine
            ? 'extensions.runtime.deleteDetailLast'
            : 'extensions.runtime.deleteDetail',
          {
            size: formatDecimalBytes(
              (deleting?.bytes ?? 0) +
                (installed.length === 1 && status.engine?.installed ? status.engine.bytes : 0),
            ),
          },
        )}
        confirmLabel={t('extensions.runtime.delete')}
        cancelLabel={t('extensions.runtime.picker.cancel')}
        onClose={() => setDeleting(null)}
        onConfirm={async () => {
          const model = deleting;
          setDeleting(null);
          if (model) await act(() => removeExtensionRuntimeModel(extensionId, model.id));
        }}
      />
    </section>
  );
}
