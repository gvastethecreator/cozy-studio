import { useCallback, useEffect, useRef, useState } from 'react';

interface WorkbenchSplitHandleProps {
  label: string;
  controls: string;
  size: number;
  minSize: number;
  maxSize: number;
  defaultSize: number;
  onResize: (size: number) => void;
  panelSide?: 'left' | 'right';
  className?: string;
}

export function WorkbenchSplitHandle({
  label,
  controls,
  size,
  minSize,
  maxSize,
  defaultSize,
  onResize,
  panelSide = 'left',
  className,
}: WorkbenchSplitHandleProps) {
  const drag = useRef<{ pointerId: number; startX: number; startSize: number; moved: boolean }>(
    null,
  );
  const direction = panelSide === 'left' ? 1 : -1;
  const canResize = maxSize > minSize;
  const clamp = (width: number) => Math.min(maxSize, Math.max(minSize, Math.round(width)));
  const resize = (width: number) => {
    const next = clamp(width);
    if (next !== size) onResize(next);
  };
  const cycleSize = () => {
    const range = maxSize - minSize;
    const stops = [
      ...new Set([defaultSize, minSize + (range * 2) / 3, minSize + range / 3].map(clamp)),
    ];
    resize(stops[(stops.indexOf(size) + 1) % stops.length]);
  };

  return (
    <div
      role="separator"
      aria-label={label}
      aria-controls={controls}
      aria-orientation="vertical"
      aria-valuemin={minSize}
      aria-valuemax={maxSize}
      aria-valuenow={size}
      aria-valuetext={`${size} px`}
      aria-disabled={!canResize || undefined}
      tabIndex={canResize ? 0 : -1}
      className={['workbench-split-handle', className].filter(Boolean).join(' ')}
      data-tooltip={label}
      onKeyDown={(event) => {
        if (!canResize) return;
        const step = event.shiftKey ? 48 : 16;
        switch (event.key) {
          case 'ArrowLeft':
            resize(size - direction * step);
            break;
          case 'ArrowRight':
            resize(size + direction * step);
            break;
          case 'Home':
            resize(minSize);
            break;
          case 'End':
            resize(maxSize);
            break;
          case 'Enter':
          case ' ':
            cycleSize();
            break;
          case 'Escape': {
            const active = drag.current;
            if (!active) return;
            drag.current = null;
            onResize(clamp(active.startSize));
            if (event.currentTarget.hasPointerCapture(active.pointerId)) {
              event.currentTarget.releasePointerCapture(active.pointerId);
            }
            event.stopPropagation();
            break;
          }
          default:
            return;
        }
        event.preventDefault();
      }}
      onPointerDown={(event) => {
        if (!canResize || event.button !== 0 || drag.current) return;
        event.currentTarget.focus({ preventScroll: true });
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = {
          pointerId: event.pointerId,
          startX: event.clientX,
          startSize: size,
          moved: false,
        };
      }}
      onPointerMove={(event) => {
        const active = drag.current;
        if (active?.pointerId !== event.pointerId) return;
        const delta = event.clientX - active.startX;
        if (!active.moved && Math.abs(delta) < 4) return;
        active.moved = true;
        resize(active.startSize + delta * direction);
      }}
      onPointerUp={(event) => {
        const active = drag.current;
        if (active?.pointerId !== event.pointerId) return;
        drag.current = null;
        const delta = event.clientX - active.startX;
        if (active.moved || Math.abs(delta) >= 4) {
          onResize(clamp(active.startSize + delta * direction));
        } else cycleSize();
      }}
      onPointerCancel={(event) => {
        if (drag.current?.pointerId === event.pointerId) {
          onResize(clamp(drag.current.startSize));
          drag.current = null;
        }
      }}
      onLostPointerCapture={(event) => {
        if (drag.current?.pointerId === event.pointerId) drag.current = null;
      }}
    />
  );
}

/** Panel widths are browser preferences. Coalesce writes while dragging. */
export function useWorkbenchPanelSize(
  key: string,
  defaultSize: number,
): [number, (size: number) => void] {
  const storageKey = `cozy-studio:panel-width:${key}`;
  const [size, setSize] = useState(() => {
    try {
      const stored = Number(window.localStorage.getItem(storageKey));
      return Number.isFinite(stored) && stored > 0 ? stored : defaultSize;
    } catch {
      return defaultSize;
    }
  });
  const pending = useRef<{ size: number; timer: number } | null>(null);
  const persist = useCallback(() => {
    const change = pending.current;
    if (!change) return;
    pending.current = null;
    window.clearTimeout(change.timer);
    try {
      window.localStorage.setItem(storageKey, String(change.size));
    } catch {
      // The panel still works when storage is unavailable.
    }
  }, [storageKey]);

  useEffect(() => {
    window.addEventListener('pagehide', persist);
    return () => {
      window.removeEventListener('pagehide', persist);
      persist();
    };
  }, [persist]);

  const resize = useCallback(
    (width: number) => {
      setSize(width);
      if (pending.current) window.clearTimeout(pending.current.timer);
      pending.current = { size: width, timer: window.setTimeout(persist, 180) };
    },
    [persist],
  );

  return [size, resize];
}
