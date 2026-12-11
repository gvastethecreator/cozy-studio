// Light position controls for the Relight workflow: a small disc in the dock and a drag surface
// on the preview. Both report x and y in [-1, 1] with y up.
import React, { useCallback, useRef } from 'react';

export interface LightPosition {
  x: number;
  y: number;
}

const round = (value: number) => Math.round(value * 100) / 100;

function clampToDisc(x: number, y: number): LightPosition {
  const length = Math.hypot(x, y);
  const scale = length > 1 ? 1 / length : 1;
  return { x: round(x * scale), y: round(y * scale) };
}

/** Pointer handlers that turn a drag over `element` into a light position. */
export function useLightDrag(onChange: (next: LightPosition) => void, disc: boolean) {
  const dragging = useRef(false);
  const place = useCallback(
    (event: React.PointerEvent<HTMLElement>) => {
      const rect = event.currentTarget.getBoundingClientRect();
      const x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      const y = 1 - ((event.clientY - rect.top) / rect.height) * 2;
      onChange(
        disc
          ? clampToDisc(x, y)
          : { x: round(Math.max(-1, Math.min(1, x))), y: round(Math.max(-1, Math.min(1, y))) },
      );
    },
    [disc, onChange],
  );
  return {
    onPointerDown: (event: React.PointerEvent<HTMLElement>) => {
      dragging.current = true;
      event.currentTarget.setPointerCapture(event.pointerId);
      place(event);
    },
    onPointerMove: (event: React.PointerEvent<HTMLElement>) => {
      if (dragging.current) place(event);
    },
    onPointerUp: () => {
      dragging.current = false;
    },
    onPointerCancel: () => {
      dragging.current = false;
    },
  };
}

export function LightPad({
  value,
  behind,
  color,
  label,
  hint,
  valueText,
  onChange,
}: {
  value: LightPosition;
  behind: boolean;
  color: string;
  label: string;
  hint: string;
  valueText: string;
  onChange: (next: LightPosition) => void;
}) {
  const drag = useLightDrag(onChange, true);
  const step = (dx: number, dy: number) => onChange(clampToDisc(value.x + dx, value.y + dy));
  return (
    <div
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuetext={valueText}
      data-tooltip={hint}
      {...drag}
      onKeyDown={(event) => {
        const moves: Record<string, [number, number]> = {
          ArrowLeft: [-0.1, 0],
          ArrowRight: [0.1, 0],
          ArrowUp: [0, 0.1],
          ArrowDown: [0, -0.1],
        };
        const move = moves[event.key];
        if (!move) return;
        event.preventDefault();
        step(move[0], move[1]);
      }}
      className="relative size-24 shrink-0 cursor-crosshair touch-none rounded-full border border-[color:var(--wb-line)] bg-[radial-gradient(circle_at_50%_50%,var(--wb-well),transparent_75%)] outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wb-accent-ink)]"
    >
      <span
        aria-hidden="true"
        className="absolute left-1/2 top-1/2 size-1 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[color:var(--wb-muted)]"
      />
      <span
        aria-hidden="true"
        className="absolute size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 shadow"
        style={{
          left: `${50 + value.x * 50}%`,
          top: `${50 - value.y * 50}%`,
          borderColor: color,
          background: behind ? 'transparent' : color,
          boxShadow: `0 0 0 1.5px rgb(0 0 0 / 0.55), 0 0 10px ${color}`,
        }}
      />
    </div>
  );
}
