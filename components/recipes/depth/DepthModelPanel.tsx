// The shared depth model row: state, opt-in download, folder and removal. Texts come from
// `registerDepthMessages`, which each depth workflow loads with its own texts.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  IconDownload as DownloadIcon,
  IconFolderFilled as FolderIcon,
  IconTrash as TrashIcon,
} from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import type { DepthModelStatus } from '../../../packages/shared/src/depthModel';
import { useT } from '../../../lib/i18n';
import {
  cancelDepthModelDownload,
  downloadDepthModel,
  getCachedDepthModelStatus,
  getDepthModel,
  removeDepthModel,
  setCachedDepthModelStatus,
  setDepthModelFolder,
} from '../../../services/studio-api/depthModel';
import { pickFolder } from '../../../services/studio-api/system';
import { Hint, Note, errorText } from '../workflowControls';

/** Reads the model state once and polls while a download runs. */
export function useDepthModelStatus() {
  const [status, setStatus] = useState<DepthModelStatus | null>(getCachedDepthModelStatus);
  const [statusError, setStatusError] = useState<string | null>(null);
  /** Each read takes a number; a late answer from an older read cannot undo a newer status. */
  const latest = useRef(0);
  const refresh = useCallback((next?: DepthModelStatus) => {
    const seq = ++latest.current;
    if (next) {
      setCachedDepthModelStatus(next);
      setStatus(next);
      return;
    }
    getDepthModel()
      .then((value) => {
        if (seq !== latest.current) return;
        setCachedDepthModelStatus(value);
        setStatus(value);
        setStatusError(null);
      })
      .catch((reason: unknown) => {
        if (seq === latest.current) setStatusError(errorText(reason));
      });
  }, []);
  useEffect(() => refresh(), [refresh]);
  useEffect(() => {
    if (status?.state !== 'downloading') return;
    const timer = window.setInterval(() => refresh(), 1000);
    return () => window.clearInterval(timer);
  }, [status?.state, refresh]);
  return { status, statusError, refresh, ready: status?.state === 'ready' };
}

export function DepthModelPanel({
  status,
  statusError,
  busy,
  onRefresh,
}: {
  status: DepthModelStatus | null;
  statusError: string | null;
  busy: boolean;
  onRefresh: (next?: DepthModelStatus) => void;
}) {
  const { t, formatBytes } = useT();
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);
  const run = (action: () => Promise<DepthModelStatus | void>) => {
    // A double click sends one request.
    if (inFlight.current) return;
    inFlight.current = true;
    setError(null);
    void action()
      .then((next) => onRefresh(next ?? undefined))
      .catch((reason: unknown) => setError(errorText(reason)))
      .finally(() => {
        inFlight.current = false;
      });
  };
  if (!status) {
    return statusError ? (
      <Note tone="warn">{t('depth.model.statusError', { message: statusError })}</Note>
    ) : (
      <div className="min-h-6" aria-hidden="true" />
    );
  }
  const size = formatBytes(status.model.size);
  const percent = Math.floor((status.bytesDone / Math.max(1, status.model.size)) * 100);
  const stateLabel =
    status.state === 'ready'
      ? t('depth.model.ready')
      : status.state === 'downloading'
        ? t('depth.model.downloading', { percent })
        : t('depth.model.missing');
  const changeFolder = t('depth.model.changeFolder');
  const removeLabel = t('depth.model.remove');
  return (
    <div className="grid gap-1.5">
      <div className="flex min-w-0 items-center gap-1.5 text-[11px]">
        <span className="text-[color:var(--wb-muted)]">{t('depth.model.title')}</span>
        <span
          className={
            status.state === 'ready'
              ? 'font-medium text-[color:var(--wb-ink)]'
              : 'text-[color:var(--wb-muted)]'
          }
        >
          · {stateLabel}
        </span>
        <Hint
          text={t('depth.model.about', {
            model: status.model.label,
            license: status.model.license,
            folder: status.folder,
          })}
        />
        <span className="ml-auto flex items-center gap-0.5">
          {status.state !== 'downloading' ? (
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              aria-label={changeFolder}
              data-tooltip={changeFolder}
              disabled={busy}
              onClick={() =>
                run(async () => {
                  const picked = await pickFolder({
                    purpose: 'studio-data',
                    title: changeFolder,
                    initialPath: status.folder,
                  });
                  if ('unavailable' in picked) throw new Error(picked.reason);
                  return 'path' in picked ? setDepthModelFolder(picked.path) : undefined;
                })
              }
            >
              <FolderIcon width={13} height={13} aria-hidden="true" />
            </Button>
          ) : null}
          {status.state === 'ready' ? (
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              aria-label={removeLabel}
              data-tooltip={removeLabel}
              disabled={busy}
              onClick={() => run(removeDepthModel)}
            >
              <TrashIcon width={13} height={13} aria-hidden="true" />
            </Button>
          ) : null}
        </span>
      </div>
      {status.state === 'failed' && status.error ? (
        <Note tone="warn">{t('depth.model.failed', { message: status.error.message })}</Note>
      ) : null}
      {status.state === 'downloading' ? (
        <Button
          type="button"
          size="xs"
          variant="secondary"
          onClick={() => run(cancelDepthModelDownload)}
        >
          {t('depth.model.cancel')}
        </Button>
      ) : status.state !== 'ready' ? (
        <Button
          type="button"
          size="xs"
          variant="secondary"
          disabled={busy}
          data-tooltip={t('depth.model.downloadHint')}
          onClick={() => run(downloadDepthModel)}
        >
          <DownloadIcon width={13} height={13} aria-hidden="true" />
          {t('depth.model.download', { size })}
        </Button>
      ) : null}
      {status.state !== 'downloading' && status.folder !== status.defaultFolder ? (
        <Button
          type="button"
          size="xs"
          variant="ghost"
          disabled={busy}
          onClick={() => run(() => setDepthModelFolder(null))}
        >
          {t('depth.model.defaultFolder')}
        </Button>
      ) : null}
      {error ? <Note tone="warn">{error}</Note> : null}
    </div>
  );
}
