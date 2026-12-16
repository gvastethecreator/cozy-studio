import { useEffect, useState } from 'react';
import { IconPlayerStop } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { refreshComfyServer } from '../../hooks/useComfyServer';
import type { ComfyStatus } from '../../lib/comfyView';
import { useT } from '../../lib/i18n';
import { cn } from '../../lib/utils';
import { StudioApiError } from '../../services/studio-api/http';
import { stopComfyServer } from '../../services/studio-api/comfyLauncher';

const DOTS: Record<ComfyStatus, string> = {
  off: 'bg-[color:var(--wb-muted)] opacity-75',
  starting: 'bg-[color:var(--wb-warning)] animate-pulse motion-reduce:animate-none',
  running: 'bg-[color:var(--wb-success)]',
  // A ring: it runs, and Studio did not start it.
  external: 'shadow-[inset_0_0_0_2px_var(--wb-success)]',
  failed: 'bg-[color:var(--wb-danger)]',
};

export const COMFY_STATUS_LABELS = {
  off: 'comfyWidget.off',
  starting: 'comfyWidget.starting',
  running: 'comfyWidget.running',
  external: 'comfyWidget.external',
  failed: 'comfyWidget.failed',
} as const satisfies Record<ComfyStatus, string>;

export function ComfyDot({ status }: { status: ComfyStatus }) {
  return (
    <span
      aria-hidden="true"
      data-comfy-status={status}
      className={cn('size-2 shrink-0 rounded-full', DOTS[status])}
    />
  );
}

/** Stop for a server Studio started. While ComfyUI has work it asks first, in place. */
export function ComfyStopControl({
  handle,
  onAsking,
}: {
  handle: string;
  /** Tells the surface to hide its other actions while the question shows. */
  onAsking?: (asking: boolean) => void;
}) {
  const { t } = useT();
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    onAsking?.(asking !== null);
    return () => onAsking?.(false);
  }, [asking, onAsking]);

  const stop = async (force: boolean) => {
    setBusy(true);
    setError(null);
    try {
      await stopComfyServer(handle, force);
      setAsking(null);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      if (cause instanceof StudioApiError && cause.code === 'comfy_busy') setAsking(message);
      else setError(message);
    } finally {
      setBusy(false);
      refreshComfyServer();
    }
  };

  if (asking)
    return (
      <div
        role="alertdialog"
        aria-label={asking}
        data-comfy-stop-confirm=""
        className="flex min-w-0 flex-wrap items-center justify-end gap-(--space-2)"
      >
        <span className="min-w-0 text-xs text-[color:var(--wb-ink)]">{asking}</span>
        <Button type="button" size="sm" variant="ghost" onClick={() => setAsking(null)} autoFocus>
          {t('comfyWidget.keep')}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="destructive"
          disabled={busy}
          onClick={() => void stop(true)}
        >
          {t('comfyWidget.stopAnyway')}
        </Button>
      </div>
    );
  return (
    <>
      <Button
        type="button"
        size="sm"
        variant="secondary"
        disabled={busy}
        aria-busy={busy}
        onClick={() => void stop(false)}
      >
        <IconPlayerStop aria-hidden="true" />
        {t('comfyWidget.stop')}
      </Button>
      {error ? <span className="text-xs text-[color:var(--wb-danger)]">{error}</span> : null}
    </>
  );
}
