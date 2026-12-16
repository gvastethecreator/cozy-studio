import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { IconFileText, IconPlayerStop } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { ProviderGlyph } from '../ProviderBrandMark';
import { refreshComfyServer } from '../../hooks/useComfyServer';
import type { ComfyStatus } from '../../lib/comfyView';
import { useT } from '../../lib/i18n';
import { cn } from '../../lib/utils';
import { StudioApiError } from '../../services/studio-api/http';
import { openComfyStartLog, stopComfyServer } from '../../services/studio-api/comfyLauncher';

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

export function ComfyDot({ status, className }: { status: ComfyStatus; className?: string }) {
  return (
    <span
      aria-hidden="true"
      data-comfy-status={status}
      className={cn('size-2 shrink-0 rounded-full', DOTS[status], className)}
    />
  );
}

/** ComfyUI's mark, through the provider icons. */
export function ComfyIcon({ size }: { size: number }) {
  return (
    <span aria-hidden="true" className="grid shrink-0 place-items-center">
      <ProviderGlyph providerId="comfy" size={size} />
    </span>
  );
}

/** Minutes and seconds since the start began; a first start can take minutes. */
export function ComfyElapsed({ since }: { since: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const seconds = Math.max(0, Math.floor((now - Date.parse(since)) / 1000));
  return (
    <span className="tabular-nums">
      {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}
    </span>
  );
}

/** Follows its content's height softly, so a state change does not jump. */
export function SoftHeight({ children }: { children: ReactNode }) {
  const inner = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState<number | null>(null);
  useLayoutEffect(() => {
    const element = inner.current;
    if (!element) return;
    const measure = () => setHeight(element.offsetHeight);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return (
    // The negative margin keeps focus rings and shadows inside the clip.
    <div
      className="-m-1.5 overflow-hidden p-1.5 transition-[height] duration-200 ease-out motion-reduce:transition-none"
      style={{ height: height === null ? undefined : height + 12, boxSizing: 'border-box' }}
    >
      <div ref={inner} className="flex flex-col gap-3">
        {children}
      </div>
    </div>
  );
}

/** For a failed start that left a log. */
export function ComfyOpenLogButton() {
  const { t } = useT();
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      {error ? (
        <span role="alert" className="order-first basis-full text-[color:var(--wb-danger)]">
          {error}
        </span>
      ) : null}
      <Button
        type="button"
        size="sm"
        variant="secondary"
        data-comfy-open-log=""
        onClick={() => {
          setError(null);
          openComfyStartLog().catch((cause: unknown) =>
            setError(cause instanceof Error ? cause.message : String(cause)),
          );
        }}
      >
        <IconFileText aria-hidden="true" />
        {t('comfyWidget.openLog')}
      </Button>
    </>
  );
}

/** Stop for a server Studio started. While ComfyUI has work it asks first, in place. */
export function ComfyStopControl({
  handle,
  onAsking,
  stacked = false,
}: {
  handle: string;
  /** Tells the surface to hide its other actions while the question shows. */
  onAsking?: (asking: boolean) => void;
  /** In the popover the question takes its own row and the two answers share the next one. */
  stacked?: boolean;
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
        className={cn(
          'flex min-w-0 gap-(--space-2)',
          stacked ? 'basis-full flex-col' : 'flex-wrap items-center justify-end',
        )}
      >
        <span className="min-w-0 text-xs text-[color:var(--wb-ink)]">{asking}</span>
        <span className="flex gap-(--space-2)">
          <Button
            type="button"
            size="sm"
            variant="secondary"
            className={stacked ? 'flex-1' : undefined}
            onClick={() => setAsking(null)}
            autoFocus
          >
            {t('comfyWidget.keep')}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="destructive"
            className={stacked ? 'flex-1' : undefined}
            disabled={busy}
            onClick={() => void stop(true)}
          >
            {t('comfyWidget.stopAnyway')}
          </Button>
        </span>
      </div>
    );
  return (
    <>
      {error ? (
        <span role="alert" className="order-first basis-full text-[color:var(--wb-danger)]">
          {error}
        </span>
      ) : null}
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
    </>
  );
}
