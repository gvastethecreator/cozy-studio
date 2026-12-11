// The New view stage: the local preview (or the original, or the depth) on a canvas the user can
// drag on to turn the camera.
import React, { useEffect, useRef, useState } from 'react';
import type { RgbaImage } from '../depth/depthImage';
import { useOrbitDrag, type CameraAngle } from './CameraPad';

export type NewViewView = 'preview' | 'original' | 'depth';

export function NewViewStage({
  image,
  angle,
  draggable,
  dimmed,
  emptyLabel,
  label,
  onAngleChange,
}: {
  image: RgbaImage | null;
  angle: CameraAngle;
  draggable: boolean;
  /** The preview cannot show this angle; the original stays visible, faded. */
  dimmed: boolean;
  emptyLabel: string;
  label: string;
  onAngleChange: (next: CameraAngle) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ width: 0, height: 0 });
  const drag = useOrbitDrag(angle, onAngleChange);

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
          className={`relative touch-none ${draggable ? 'cursor-grab active:cursor-grabbing' : ''}`}
          style={{ width: image.width * scale, height: image.height * scale }}
          {...(draggable ? drag : {})}
        >
          <canvas
            ref={canvasRef}
            aria-label={label}
            className={`block size-full rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] ${dimmed ? 'opacity-40' : ''}`}
          />
        </div>
      ) : (
        <p className="text-center text-sm text-[color:var(--wb-muted)]">{emptyLabel}</p>
      )}
    </div>
  );
}
