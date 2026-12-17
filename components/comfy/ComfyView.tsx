import { useEffect, useState } from 'react';
import { IconArrowLeft, IconExternalLink } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { refreshComfyServer, useComfyServer } from '../../hooks/useComfyServer';
import { comfyFrameUrl, comfyStatus, comfyTabUrl, leaveComfyView } from '../../lib/comfyView';
import { useT } from '../../lib/i18n';
import { holdComfyServer } from '../../services/studio-api/comfyLauncher';
import { COMFY_STATUS_LABELS, ComfyDot, ComfyIcon, ComfyStopControl } from './comfyParts';

/** After this long without a load, the view says so instead of staying blank. */
const LOAD_TIMEOUT_MS = 15_000;

/**
 * ComfyUI's own interface in a frame. It stays mounted while the user is elsewhere in Studio, so an
 * unsaved graph stays, and goes away with the server. The frame gets no Studio data or messages and
 * cannot navigate Studio's window.
 */
export function ComfyView({ active }: { active: boolean }) {
  const { t } = useT();
  const state = useComfyServer();
  const server = state?.server ?? null;
  const url = comfyFrameUrl(server);
  const frame = server?.frameable === false ? null : url;
  const tabUrl = comfyTabUrl(server);
  const [mounted, setMounted] = useState<string | null>(null);
  const [load, setLoad] = useState<'loading' | 'loaded' | 'slow'>('loading');

  // The first visit mounts the frame; only a server that is gone or moved drops it.
  if (mounted && mounted !== frame) setMounted(null);
  else if (active && frame && !mounted) {
    setMounted(frame);
    setLoad('loading');
  }

  useEffect(() => {
    if (!mounted || load !== 'loading') return;
    const timer = window.setTimeout(() => setLoad('slow'), LOAD_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [mounted, load]);

  // Studio must not stop, as idle, a ComfyUI whose interface the user opened.
  const unheld = active && server?.handle && server.idle !== 'held' ? server.handle : null;
  useEffect(() => {
    if (unheld)
      void holdComfyServer(unheld).then(
        () => refreshComfyServer(),
        () => undefined,
      );
  }, [unheld]);

  const status = state ? comfyStatus(state) : 'off';
  const openTab = tabUrl ? () => window.open(tabUrl, '_blank', 'noopener,noreferrer') : undefined;
  const message = !state
    ? null
    : !server
      ? t(state.launcher?.starting ? 'comfyWidget.starting' : 'comfyWidget.notRunning')
      : !url
        ? t('comfyWidget.tabOnly')
        : !frame || load === 'slow'
          ? t('comfyWidget.frameFailed')
          : load === 'loading'
            ? t('comfyWidget.loading')
            : null;

  return (
    <div
      className={
        active
          ? 'workbench-canvas relative flex min-w-0 flex-1 flex-col'
          : 'workbench-canvas pointer-events-none invisible absolute inset-0 flex flex-col'
      }
      inert={!active}
      data-comfy-view=""
    >
      <div className="studio-bar relative z-10 flex min-h-10 shrink-0 items-center gap-3 px-3 py-1.5">
        <Button
          data-tooltip={t('comfyWidget.back')}
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={t('comfyWidget.back')}
          onClick={leaveComfyView}
        >
          <IconArrowLeft aria-hidden="true" />
        </Button>
        <h1 className="m-0 flex items-center gap-2 text-base font-semibold">
          <ComfyIcon size={18} />
          ComfyUI
        </h1>
        <span
          role="status"
          className="flex min-w-0 items-center gap-1.5 text-xs text-[color:var(--wb-muted)]"
        >
          <ComfyDot status={status} />
          <span className="truncate">{t(COMFY_STATUS_LABELS[status])}</span>
        </span>
        <span className="ml-auto flex min-w-0 items-center justify-end gap-2">
          {openTab ? (
            <Button
              data-tooltip={t('comfyWidget.openTab')}
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={t('comfyWidget.openTab')}
              onClick={openTab}
            >
              <IconExternalLink aria-hidden="true" />
            </Button>
          ) : null}
          {server?.handle ? <ComfyStopControl key={server.handle} handle={server.handle} /> : null}
        </span>
      </div>
      <div className="relative min-h-0 flex-1">
        {mounted ? (
          <iframe
            key={mounted}
            src={mounted}
            title="ComfyUI"
            className="absolute inset-0 size-full border-0"
            sandbox="allow-scripts allow-same-origin allow-forms allow-downloads allow-modals allow-popups"
            allow="clipboard-write; fullscreen"
            referrerPolicy="no-referrer"
            onLoad={() => setLoad('loaded')}
          />
        ) : null}
        {message ? (
          <div
            data-comfy-view-message=""
            className="absolute inset-0 grid place-content-center justify-items-center gap-3 bg-[color:var(--wb-panel)] p-6 text-center text-sm text-[color:var(--wb-muted)]"
          >
            <p className="m-0 max-w-prose">{message}</p>
            {openTab && (!mounted || load !== 'loading') ? (
              <Button type="button" size="sm" variant="secondary" onClick={openTab}>
                <IconExternalLink aria-hidden="true" />
                {t('comfyWidget.openTab')}
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
