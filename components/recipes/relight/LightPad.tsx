// Light position controls for the Relight workflow: a small disc in the advanced panel and a drag
// surface on the picture. Both report x and y in [-1, 1] with y up.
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

const KEY_MOVES: Record<string, [number, number]> = {
  ArrowLeft: [-0.1, 0],
  ArrowRight: [0.1, 0],
  ArrowUp: [0, 0.1],
  ArrowDown: [0, -0.1],
};

/** Arrow keys move the light the same way on the disc and on the picture. */
export function moveLightWithKeys(
  event: React.KeyboardEvent,
  value: LightPosition,
  onChange: (next: LightPosition) => void,
) {
  const move = KEY_MOVES[event.key];
  if (!move) return;
  event.preventDefault();
  onChange(clampToDisc(value.x + move[0], value.y + move[1]));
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
  return (
    <div
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={-1}
      aria-valuemax={1}
      aria-valuenow={value.x}
      aria-valuetext={valueText}
      data-tooltip={hint}
      {...drag}
      onKeyDown={(event) => moveLightWithKeys(event, value, onChange)}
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
