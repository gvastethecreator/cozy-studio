import {
  IconAlertTriangle,
  IconCopy,
  IconDownload,
  IconFolder,
  IconRefresh,
  IconRobot,
} from '@tabler/icons-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ProgressBar } from '@/components/ui/progress-bar';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import type {
  ComfyModelDownloadErrorCode,
  ComfyModelDownloadStatus,
  ComfyModelSetupFile,
  ComfyModelSetupPlan,
  ComfySetupRequest,
} from '../../packages/shared/src/comfyModels';
import { addProviderFromPreset } from '../../services/studio-api/providers';
import {
  cancelComfyModelDownload,
  dismissComfySetupRequest,
  getComfySetupRequest,
  getComfyModelDownload,
  getComfyModelSetup,
  openComfyModelsFolder,
  startComfyModelDownload,
} from '../../services/studio-api/comfy';
import { createStudioEventStream } from '../../services/studioEventSource';
import { useT, type TranslationKey } from '../../lib/i18n';
import { isAllowedModelUrl } from '../../packages/shared/src/comfyModels';

/** Display the repository, never the download query or an opaque CDN path. */
function modelSource(value: string | null) {
  if (!isAllowedModelUrl(value)) return null;
  const { host, pathname } = new URL(value);
  const repo = /^\/([\w.-]+\/[\w.-]+)\/resolve\//.exec(pathname);
  return repo ? `${host}/${repo[1]}` : host;
}

export function ModelLicense({
  name,
  url,
  restricted,
}: {
  name?: string | null;
  url?: string | null;
  restricted: boolean;
}) {
  const { t } = useT();
  const text = restricted
    ? t('settings.providerPresets.nonCommercial', { license: name ?? '—' })
    : name || t('comfySetup.col.license');
  const note = t(
    restricted
      ? 'settings.providerPresets.nonCommercialNote'
      : 'settings.providerPresets.licenseNote',
  );
  return (
    <span
      className="min-w-0 [overflow-wrap:anywhere] data-attention:font-medium data-attention:text-[color:var(--wb-warning)]"
      data-attention={restricted ? '' : undefined}
      data-tooltip={note}
    >
      {restricted && <IconAlertTriangle className="mr-1 inline size-3" aria-hidden="true" />}
      {url?.startsWith('https://') ? (
        <a href={url} target="_blank" rel="noreferrer" className="underline underline-offset-2">
          {text}
        </a>
      ) : restricted || name ? (
        text
      ) : (
        '—'
      )}
    </span>
  );
}

/** The server's event for model downloads and setup requests (`comfyModelDownloads.ts`). */
export const COMFY_MODELS_EVENT = 'comfy.models';

const ERROR_KEYS: Record<ComfyModelDownloadErrorCode, TranslationKey> = {
  busy: 'comfySetup.error.busy',
  nothing_to_download: 'comfySetup.error.nothing',
  folder_unknown: 'comfySetup.error.folder',
  folder_not_writable: 'comfySetup.error.notWritable',
  disk_full: 'comfySetup.error.diskFull',
  file_exists: 'comfySetup.error.exists',
  host_not_allowed: 'comfySetup.error.host',
  http_error: 'comfySetup.error.http',
  network: 'comfySetup.error.network',
  mismatch: 'comfySetup.error.mismatch',
  cancelled: 'comfySetup.cancelled',
};

/** Why a setup or a download stopped, in the user's words. */
export function comfyDownloadErrorText(reason: unknown, t: ReturnType<typeof useT>['t']) {
  const { code, message } = (reason ?? {}) as { code?: string; message?: string };
  return code && Object.hasOwn(ERROR_KEYS, code)
    ? t(ERROR_KEYS[code as ComfyModelDownloadErrorCode])
    : message || t('comfySetup.error.generic');
}

const STATE_KEYS: Record<ComfyModelSetupFile['state'], TranslationKey> = {
  missing: 'comfySetup.state.missing',
  partial: 'comfySetup.state.partial',
  on_disk: 'comfySetup.state.onDisk',
  unpinned: 'comfySetup.state.unpinned',
  bad_url: 'comfySetup.state.badUrl',
};

/** Calls `onEvent` with each model download or setup request change the server announces. */
export function useComfyModelsEvents(
  onEvent: (payload: { state?: string; providerId?: string }) => void,
) {
  useEffect(() => {
    const stream = createStudioEventStream();
    const off = stream.onEvent?.((event) => {
      const typed = event as {
        type?: string;
        payload?: { state?: string; providerId?: string };
      };
      if (typed.type === COMFY_MODELS_EVENT) onEvent(typed.payload ?? {});
    });
    return () => {
      off?.();
      stream.close();
    };
  }, [onEvent]);
}

/**
 * Download missing files: names the exact ComfyUI models folder, each file with its size and
 * license (non-commercial flagged), the total and the free disk space. Nothing starts without the
 * Download click; Studio only adds new files there. Copy links and Open folder are the fallback.
 */
export function ComfyModelSetupDialog({
  providerId,
  onClose,
}: {
  providerId: string;
  onClose: () => void;
}) {
  const { t, formatBytes } = useT();
  const [plan, setPlan] = useState<ComfyModelSetupPlan | null>(null);
  const [download, setDownload] = useState<ComfyModelDownloadStatus | null>(null);
  const [installId, setInstallId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  /** Reads of the plan and writes to the download status are ordered apart: a progress event
   *  must not drop a plan answer that is still on its way. */
  const latest = useRef(0);
  const planLatest = useRef(0);
  const starting = useRef(false);

  const describe = useCallback((reason: unknown) => comfyDownloadErrorText(reason, t), [t]);

  const load = useCallback(
    (nextInstall?: string | null) => {
      const planSeq = ++planLatest.current;
      const seq = ++latest.current;
      getComfyModelSetup(providerId, nextInstall)
        .then((next) => {
          if (planSeq === planLatest.current) {
            setPlan(next);
            setInstallId(next.installId);
          }
          if (seq === latest.current)
            setDownload(next.download?.providerId === providerId ? next.download : null);
        })
        .catch((reason: unknown) => {
          if (planSeq === planLatest.current) setError(describe(reason));
        });
    },
    [describe, providerId],
  );

  useEffect(() => load(), [load]);

  // Progress arrives as events: a running download reads only its status, a stopped one the plan.
  useComfyModelsEvents(
    useCallback(
      (payload) => {
        if (payload.state === 'running') {
          const seq = ++latest.current;
          void getComfyModelDownload()
            .then((next) => {
              if (seq === latest.current)
                setDownload(next.download?.providerId === providerId ? next.download : null);
            })
            .catch(() => undefined);
        } else load(installId);
      },
      [installId, load, providerId],
    ),
  );

  const running = download?.state === 'running' ? download : null;
  const folder = plan?.folders.find((entry) => entry.installId === installId) ?? null;
  const downloadable =
    plan?.files.filter((file) => file.state === 'missing' || file.state === 'partial') ?? [];
  const links = plan?.files.flatMap((file) => (file.url ? [file.url] : [])) ?? [];
  const enoughSpace =
    !folder || folder.freeBytes === null || folder.freeBytes >= (plan?.downloadBytes ?? 0);
  const nonCommercial = downloadable.some((file) => file.commercial === false);
  const percent =
    running && running.totalBytes > 0 ? (running.bytesDone / running.totalBytes) * 100 : 0;

  const start = async () => {
    if (!installId || starting.current) return;
    starting.current = true;
    setError(null);
    setBusy(true);
    try {
      const seq = ++latest.current;
      const next = (await startComfyModelDownload(providerId, installId)).download;
      if (seq === latest.current) setDownload(next);
    } catch (reason) {
      setError(describe(reason));
    } finally {
      starting.current = false;
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        showCloseButton={false}
        className="w-full max-w-[min(760px,calc(100%-2rem))] gap-0 overflow-hidden p-0 sm:max-w-[min(760px,calc(100%-2rem))]"
        data-comfy-setup-dialog={providerId}
        initialFocus=".comfy-setup-heading"
      >
        <div
          tabIndex={-1}
          className="comfy-setup-heading flex items-start gap-3 border-b border-[color:var(--wb-line)] p-6 max-sm:p-4"
        >
          <span className="grid size-10 shrink-0 place-items-center rounded-[var(--wb-radius)] bg-[color:color-mix(in_oklab,var(--wb-accent)_14%,transparent)] text-[color:var(--wb-accent-ink)]">
            <IconDownload className="size-4.5" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <DialogTitle className="text-sm font-semibold text-[color:var(--wb-ink)]">
              {plan ? t('comfySetup.title', { label: plan.label }) : t('comfySetup.models')}
            </DialogTitle>
            <DialogDescription className="mt-1.5 text-xs leading-relaxed text-[color:var(--wb-muted)]">
              {t('comfySetup.lead')}
            </DialogDescription>
          </div>
        </div>

        <div className="grid max-h-[min(60vh,560px)] min-w-0 grid-cols-1 gap-(--space-4) overflow-y-auto px-6 py-5 wrap-anywhere max-sm:px-4">
          {!plan ? (
            <p
              role={error ? 'alert' : 'status'}
              className={
                error
                  ? 'text-xs text-[color:var(--wb-danger)]'
                  : 'text-xs text-[color:var(--wb-muted)]'
              }
            >
              {error ?? t('comfySetup.loading')}
            </p>
          ) : (
            <>
              <section className="grid min-w-0 gap-(--space-2)" aria-label={t('comfySetup.folder')}>
                <p className="text-xs font-semibold text-[color:var(--wb-ink)]">
                  {t('comfySetup.folder')}
                </p>
                {plan.folders.length === 0 ? (
                  <p className="text-xs leading-relaxed text-[color:var(--wb-muted)]">
                    {t('comfySetup.noFolder')}
                  </p>
                ) : plan.folders.length === 1 || running ? (
                  <FolderLine
                    path={folder?.path ?? ''}
                    label={folder?.label ?? ''}
                    free={folder?.freeBytes ?? null}
                  />
                ) : (
                  <RadioGroup
                    value={installId ?? ''}
                    onValueChange={(value) => {
                      setInstallId(String(value));
                      load(String(value));
                    }}
                    className="grid gap-(--space-2)"
                  >
                    {plan.folders.map((entry) => (
                      <label
                        key={entry.installId}
                        className="flex min-w-0 cursor-pointer items-start gap-2 rounded-[var(--wb-radius)] px-(--space-2) py-1.5 has-[[data-checked]]:bg-[color:color-mix(in_oklab,var(--wb-accent)_10%,transparent)]"
                      >
                        <RadioGroupItem value={entry.installId} className="mt-0.5" />
                        <FolderLine path={entry.path} label={entry.label} free={entry.freeBytes} />
                      </label>
                    ))}
                  </RadioGroup>
                )}
              </section>

              {downloadable.length > 0 && !running ? (
                <p
                  className="text-xs font-medium text-[color:var(--wb-ink)]"
                  data-comfy-setup-total=""
                >
                  {t('comfySetup.total', {
                    count: downloadable.length,
                    size: formatBytes(plan.downloadBytes),
                  })}
                </p>
              ) : null}
              {!enoughSpace ? (
                <p role="alert" className="text-xs text-[color:var(--wb-danger)]">
                  {t('comfySetup.error.diskFull')}
                </p>
              ) : null}
              {running ? (
                <div className="grid gap-(--space-2)" data-comfy-download="running">
                  <div className="flex min-w-0 items-center gap-(--space-3) max-sm:flex-col max-sm:items-stretch">
                    <ProgressBar
                      className="sm:flex-1"
                      value={percent}
                      label={t('comfySetup.progress')}
                    />
                    <span className="shrink-0 text-xs tabular-nums text-[color:var(--wb-muted)]">
                      {t('comfySetup.progressBytes', {
                        done: formatBytes(running.bytesDone),
                        total: formatBytes(running.totalBytes),
                      })}
                      {running.bytesPerSecond > 0
                        ? ` · ${formatBytes(running.bytesPerSecond)}/s`
                        : ''}
                    </span>
                  </div>
                  {running.fileName ? (
                    <p className="text-xs text-[color:var(--wb-muted)]">{running.fileName}</p>
                  ) : null}
                </div>
              ) : download?.state === 'done' ? (
                <p
                  role="status"
                  className="text-xs font-medium text-[color:var(--wb-success)]"
                  data-comfy-download="done"
                >
                  {t('comfySetup.done')}
                </p>
              ) : download?.state === 'cancelled' ? (
                <p
                  role="status"
                  className="text-xs text-[color:var(--wb-muted)]"
                  data-comfy-download="cancelled"
                >
                  {t('comfySetup.cancelled')}
                </p>
              ) : download?.error ? (
                <p
                  role="alert"
                  className="text-xs text-[color:var(--wb-danger)]"
                  data-comfy-download="failed"
                >
                  {comfyDownloadErrorText(download.error, t)}
                  {download.error.fileName ? ` (${download.error.fileName})` : ''}
                </p>
              ) : null}
              {error && plan ? (
                <p role="alert" className="text-xs text-[color:var(--wb-danger)]">
                  {error}
                </p>
              ) : null}

              {plan.code === 'comfy_not_running' ? (
                <p className="text-xs leading-relaxed text-[color:var(--wb-warning)]">
                  {t('comfySetup.notRunning')}
                </p>
              ) : plan.files.length === 0 && !running ? (
                <p className="text-xs text-[color:var(--wb-muted)]">{t('comfySetup.allThere')}</p>
              ) : (
                <section
                  className="grid min-w-0 gap-(--space-2)"
                  aria-label={t('comfySetup.files')}
                >
                  <p className="text-xs font-semibold text-[color:var(--wb-ink)]">
                    {t('comfySetup.files')}
                  </p>
                  <div className="min-w-0 overflow-x-auto rounded-[var(--wb-radius)] border border-[color:var(--wb-line)]">
                    <table className="w-full border-collapse text-xs max-sm:block">
                      <thead className="text-left text-[color:var(--wb-muted)] max-sm:sr-only">
                        <tr>
                          <th className="w-[44%] px-3 py-2 font-medium">
                            {t('comfySetup.col.file')}
                          </th>
                          <th className="px-3 py-2 text-right font-medium">
                            {t('comfySetup.col.size')}
                          </th>
                          <th className="px-3 py-2 font-medium">{t('comfySetup.col.license')}</th>
                          <th className="px-3 py-2 font-medium">{t('comfySetup.col.state')}</th>
                        </tr>
                      </thead>
                      <tbody className="max-sm:block">
                        {plan.files.map((file) => {
                          // Only a live or finished transfer overrides what the folder holds now.
                          const progress = download?.files.find(
                            (entry) =>
                              entry.name === file.name &&
                              (entry.state === 'running' || entry.state === 'done'),
                          );
                          return (
                            <tr
                              key={file.ref}
                              className="border-t border-[color:var(--wb-line)] align-top max-sm:grid max-sm:grid-cols-1 max-sm:pb-2 max-sm:first:border-t-0"
                              data-file-state={progress?.state ?? file.state}
                            >
                              <td className="px-3 py-2">
                                <code className="[overflow-wrap:anywhere] text-[color:var(--wb-ink)]">
                                  {file.name}
                                </code>
                                <span className="block text-[color:var(--wb-muted)]">
                                  {file.directory}
                                </span>
                                <span className="block [overflow-wrap:anywhere] text-[color:var(--wb-muted)]">
                                  {modelSource(file.url)}
                                </span>
                              </td>
                              <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums max-sm:flex max-sm:justify-between max-sm:py-0.5">
                                <span
                                  aria-hidden="true"
                                  className="text-[color:var(--wb-muted)] sm:hidden"
                                >
                                  {t('comfySetup.col.size')}
                                </span>
                                {file.size ? formatBytes(file.size) : '—'}
                              </td>
                              <td className="px-3 py-2 max-sm:flex max-sm:justify-between max-sm:gap-3 max-sm:py-0.5 max-sm:text-right">
                                <span
                                  aria-hidden="true"
                                  className="text-[color:var(--wb-muted)] sm:hidden"
                                >
                                  {t('comfySetup.col.license')}
                                </span>
                                <ModelLicense
                                  name={file.license}
                                  url={file.licenseUrl}
                                  restricted={file.commercial === false}
                                />
                              </td>
                              <td className="px-3 py-2 text-[color:var(--wb-muted)] max-sm:flex max-sm:justify-between max-sm:gap-3 max-sm:py-0.5 max-sm:text-right">
                                <span aria-hidden="true" className="sm:hidden">
                                  {t('comfySetup.col.state')}
                                </span>
                                {progress?.state === 'done'
                                  ? t('comfySetup.state.done')
                                  : progress?.state === 'running'
                                    ? t('comfySetup.state.running')
                                    : t(STATE_KEYS[file.state], {
                                        size: formatBytes(file.partialBytes),
                                      })}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}

              {nonCommercial && !running ? (
                <p className="text-xs leading-relaxed text-[color:var(--wb-warning)]">
                  {t('comfySetup.nonCommercial')}
                </p>
              ) : null}

              <p className="text-xs leading-relaxed text-[color:var(--wb-muted)]">
                {t('comfySetup.rule')}
              </p>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-(--space-2) border-t border-[color:var(--wb-line)] px-6 py-4">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={links.length === 0}
            data-tooltip={t('settings.comfyModels.copyLinksNote')}
            onClick={() => {
              void navigator.clipboard
                .writeText(links.join('\n'))
                .then(() => setCopied(true))
                .catch(() => setCopied(false));
            }}
          >
            <IconCopy aria-hidden="true" />
            {copied ? t('settings.comfyModels.copied') : t('settings.comfyModels.copyLinks')}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={!installId}
            data-tooltip={t('comfySetup.openFolderNote')}
            onClick={() => {
              if (installId)
                void openComfyModelsFolder(providerId, installId).catch((reason: unknown) =>
                  setError(describe(reason)),
                );
            }}
          >
            <IconFolder aria-hidden="true" />
            {t('comfySetup.openFolder')}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            disabled={Boolean(running)}
            aria-label={t('settings.comfyModels.checkAgain')}
            data-tooltip={t('settings.comfyModels.checkAgain')}
            onClick={() => {
              setError(null);
              load(installId);
            }}
          >
            <IconRefresh aria-hidden="true" />
          </Button>
          <span className="flex-1" />
          <Button type="button" variant="secondary" size="sm" onClick={onClose}>
            {t('comfySetup.close')}
          </Button>
          {running ? (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() =>
                void cancelComfyModelDownload().catch((reason: unknown) =>
                  setError(describe(reason)),
                )
              }
            >
              {t('comfySetup.cancel')}
            </Button>
          ) : downloadable.length > 0 ? (
            <Button
              type="button"
              size="sm"
              disabled={busy || !installId || !enoughSpace || plan?.code === 'comfy_not_running'}
              data-tooltip={t('comfySetup.downloadNote')}
              onClick={() => void start()}
            >
              <IconDownload aria-hidden="true" />
              {download?.state === 'failed' && download.error?.code === 'network'
                ? t('comfySetup.resume', { size: formatBytes(plan?.downloadBytes ?? 0) })
                : t('comfySetup.download', { size: formatBytes(plan?.downloadBytes ?? 0) })}
            </Button>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function FolderLine({ path, label, free }: { path: string; label: string; free: number | null }) {
  const { t, formatBytes } = useT();
  return (
    <span className="grid min-w-0 gap-0.5">
      <code className="break-all text-xs text-[color:var(--wb-ink)]" data-comfy-models-folder="">
        {path}
      </code>
      <span className="text-xs text-[color:var(--wb-muted)]">
        {label}
        {free !== null ? ` · ${t('comfySetup.free', { size: formatBytes(free) })}` : ''}
      </span>
    </span>
  );
}

/**
 * An agent's pending `studio_request_comfy_setup`: Review opens the setup dialog (after adding the
 * preset, for a preset request); the download still waits for the dialog's Download click.
 */
export function ComfySetupRequestCard({ onAdded }: { onAdded: (label: string) => Promise<void> }) {
  const { t } = useT();
  const [request, setRequest] = useState<ComfySetupRequest | null>(null);
  const [providerId, setProviderId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => {
    getComfySetupRequest()
      .then((next) => setRequest(next.request))
      .catch(() => undefined);
  }, []);
  useEffect(() => load(), [load]);
  useComfyModelsEvents(
    useCallback(
      (payload) => {
        if (payload.state !== 'running') load();
      },
      [load],
    ),
  );
  const dialog = providerId ? (
    <ComfyModelSetupDialog providerId={providerId} onClose={() => setProviderId(null)} />
  ) : null;
  if (!request) return dialog;
  const preset = 'presetId' in request.target ? request.target : null;
  const review = async () => {
    setBusy(true);
    setError(null);
    try {
      let target = 'providerId' in request.target ? request.target.providerId : null;
      if (preset) {
        const added = await addProviderFromPreset(preset);
        target = added.provider.descriptor.id;
        await onAdded(added.provider.descriptor.label);
      }
      await dismissComfySetupRequest(request.id);
      setRequest(null);
      setProviderId(target);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('comfySetup.error.generic'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section
      className="grid min-w-0 gap-(--space-2) rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:color-mix(in_oklab,var(--wb-accent)_8%,transparent)] p-(--space-3)"
      data-comfy-setup-request={request.id}
      aria-label={t('settings.comfyRequest.title', { label: request.label })}
    >
      <div className="flex min-w-0 items-start gap-2">
        <IconRobot
          className="mt-0.5 size-4 shrink-0 text-[color:var(--wb-accent-ink)]"
          aria-hidden="true"
        />
        <div className="grid min-w-0 gap-1">
          <strong className="text-xs font-semibold text-[color:var(--wb-ink)]">
            {t('settings.comfyRequest.title', { label: request.label })}
          </strong>
          <p className="text-xs leading-relaxed text-[color:var(--wb-ink)]">
            {preset ? t('settings.comfyRequest.preset') : t('settings.comfyRequest.provider')}
          </p>
          {request.note ? (
            <p className="break-words text-xs leading-relaxed text-[color:var(--wb-muted)]">
              {t('settings.comfyRequest.note', { note: request.note })}
            </p>
          ) : null}
          <p className="text-xs text-[color:var(--wb-muted)]">
            {t('settings.comfyRequest.footnote')}
          </p>
        </div>
      </div>
      {error ? (
        <p role="alert" className="text-xs text-[color:var(--wb-danger)]">
          {error}
        </p>
      ) : null}
      <div className="flex justify-end gap-(--space-2)">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={busy}
          onClick={() =>
            void dismissComfySetupRequest(request.id)
              .then(() => setRequest(null))
              .catch(() => load())
          }
        >
          {t('settings.comfyRequest.dismiss')}
        </Button>
        <Button type="button" size="sm" disabled={busy} onClick={() => void review()}>
          {preset ? t('settings.comfyRequest.openPreset') : t('settings.comfyRequest.open')}
        </Button>
      </div>
      {dialog}
    </section>
  );
}
