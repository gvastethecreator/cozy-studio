// The Relight preview: the locally shaded image (or the original, or the depth) on a canvas the
// user can drag on to move the light.
import React, { useEffect, useRef, useState } from 'react';
import type { RgbaImage } from '../depth/depthImage';
import { useLightDrag, type LightPosition } from './LightPad';

export type RelightView = 'preview' | 'original' | 'depth';

export function RelightStage({
  image,
  light,
  color,
  behind,
  showMarker,
  emptyLabel,
  label,
  onLightChange,
}: {
  image: RgbaImage | null;
  light: LightPosition;
  color: string;
  behind: boolean;
  showMarker: boolean;
  emptyLabel: string;
  label: string;
  onLightChange: (next: LightPosition) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ width: 0, height: 0 });
  const drag = useLightDrag(onLightChange, false);

  // Fit the image inside the stage; a canvas alone cannot size itself to a flex box.
  useEffect(() => {
    const element = boxRef.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) =>
      setBox({ width: entry.contentRect.width, height: entry.contentRect.height }),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !image) return;
    canvas.width = image.width;
    canvas.height = image.height;
    canvas
      .getContext('2d')
      ?.putImageData(
        new ImageData(new Uint8ClampedArray(image.data), image.width, image.height),
        0,
        0,
      );
  }, [image]);

  const scale = image ? Math.min(box.width / image.width, box.height / image.height) || 0 : 0;
  return (
    <div ref={boxRef} className="flex h-full min-h-[240px] items-center justify-center p-3">
      {image ? (
        <div
          className={`relative touch-none ${showMarker ? 'cursor-crosshair' : ''}`}
          style={{ width: image.width * scale, height: image.height * scale }}
          {...(showMarker ? drag : {})}
        >
          <canvas
            ref={canvasRef}
            aria-label={label}
            className="block size-full rounded-[var(--wb-radius)] border border-[color:var(--wb-line)]"
          />
          {showMarker ? (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute size-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2"
              style={{
                left: `${50 + light.x * 50}%`,
                top: `${50 - light.y * 50}%`,
                borderColor: color,
                background: behind ? 'transparent' : `${color}cc`,
                boxShadow: `0 0 0 2px rgb(0 0 0 / 0.5), 0 0 18px 4px ${color}`,
              }}
            />
          ) : null}
        </div>
      ) : (
        <p className="text-center text-sm text-[color:var(--wb-muted)]">{emptyLabel}</p>
      )}
    </div>
  );
}
