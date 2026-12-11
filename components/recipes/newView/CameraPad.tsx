// Camera controls for New view: a small pad in the dock (sideways = orbit, up and down = tilt) and
// a drag surface on the preview that turns the camera by how far the pointer moves.
import React, { useRef } from 'react';
import {
  NEW_VIEW_AZIMUTH_RANGE,
  NEW_VIEW_ELEVATION_RANGE,
  NEW_VIEW_GUIDE_MAX_AZIMUTH,
  NEW_VIEW_GUIDE_MAX_ELEVATION,
} from '../../../packages/shared/src/newView';

export interface CameraAngle {
  azimuth: number;
  elevation: number;
}

export function clampAngle(azimuth: number, elevation: number): CameraAngle {
  return {
    azimuth: Math.round(
      Math.min(NEW_VIEW_AZIMUTH_RANGE, Math.max(-NEW_VIEW_AZIMUTH_RANGE, azimuth)),
    ),
    elevation: Math.round(
      Math.min(NEW_VIEW_ELEVATION_RANGE, Math.max(-NEW_VIEW_ELEVATION_RANGE, elevation)),
    ),
  };
}

/** Drag anywhere on an element to turn the camera; a full-width drag is a half turn. */
export function useOrbitDrag(value: CameraAngle, onChange: (next: CameraAngle) => void) {
  const start = useRef<{ x: number; y: number; angle: CameraAngle } | null>(null);
  return {
    onPointerDown: (event: React.PointerEvent<HTMLElement>) => {
      start.current = { x: event.clientX, y: event.clientY, angle: value };
      event.currentTarget.setPointerCapture(event.pointerId);
    },
    onPointerMove: (event: React.PointerEvent<HTMLElement>) => {
      const origin = start.current;
      if (!origin) return;
      const rect = event.currentTarget.getBoundingClientRect();
      onChange(
        clampAngle(
          origin.angle.azimuth + ((event.clientX - origin.x) / rect.width) * 180,
          origin.angle.elevation - ((event.clientY - origin.y) / rect.height) * 90,
        ),
      );
    },
    onPointerUp: () => {
      start.current = null;
    },
    onPointerCancel: () => {
      start.current = null;
    },
  };
}

const PAD_INSET = 8;

export function CameraPad({
  value,
  label,
  hint,
  valueText,
  onChange,
}: {
  value: CameraAngle;
  label: string;
  hint: string;
  valueText: string;
  onChange: (next: CameraAngle) => void;
}) {
  const dragging = useRef(false);
  const place = (event: React.PointerEvent<HTMLElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    // The marker moves inside an inset so it never leaves the pad.
    const x = ((event.clientX - rect.left - PAD_INSET) / (rect.width - PAD_INSET * 2)) * 2 - 1;
    const y = 1 - ((event.clientY - rect.top - PAD_INSET) / (rect.height - PAD_INSET * 2)) * 2;
    onChange(clampAngle(x * NEW_VIEW_AZIMUTH_RANGE, y * NEW_VIEW_ELEVATION_RANGE));
  };
  const guideWidth = (NEW_VIEW_GUIDE_MAX_AZIMUTH / NEW_VIEW_AZIMUTH_RANGE) * 100;
  const guideHeight = (NEW_VIEW_GUIDE_MAX_ELEVATION / NEW_VIEW_ELEVATION_RANGE) * 100;
  return (
    <div
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuetext={valueText}
      data-tooltip={hint}
      onPointerDown={(event) => {
        dragging.current = true;
        event.currentTarget.setPointerCapture(event.pointerId);
        place(event);
      }}
      onPointerMove={(event) => {
        if (dragging.current) place(event);
      }}
      onPointerUp={() => {
        dragging.current = false;
      }}
      onPointerCancel={() => {
        dragging.current = false;
      }}
      onKeyDown={(event) => {
        const moves: Record<string, [number, number]> = {
          ArrowLeft: [-10, 0],
          ArrowRight: [10, 0],
          ArrowUp: [0, 5],
          ArrowDown: [0, -5],
        };
        const move = moves[event.key];
        if (!move) return;
        event.preventDefault();
        onChange(clampAngle(value.azimuth + move[0], value.elevation + move[1]));
      }}
      className="relative h-20 w-32 shrink-0 cursor-crosshair touch-none rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wb-accent-ink)]"
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute"
        style={{ inset: PAD_INSET }}
      >
        {/* The area the local preview and camera guide reach. */}
        <span
          className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-sm border border-dashed border-[color:var(--wb-muted)] opacity-60"
          style={{ width: `${guideWidth}%`, height: `${guideHeight}%` }}
        />
        <span className="absolute left-1/2 top-1/2 size-1 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[color:var(--wb-muted)]" />
        <span
          className="absolute size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[color:var(--wb-accent)] bg-[color:var(--wb-accent)] shadow"
          style={{
            left: `${50 + (value.azimuth / NEW_VIEW_AZIMUTH_RANGE) * 50}%`,
            top: `${50 - (value.elevation / NEW_VIEW_ELEVATION_RANGE) * 50}%`,
            boxShadow: '0 0 0 1.5px rgb(0 0 0 / 0.45)',
          }}
        />
      </span>
    </div>
  );
}
