// The Layers preview: the stack (or the original with the marked elements tinted) on a canvas the
// user clicks to point at an element, and a grid of the single layers on a checkerboard.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { rgbaToPngDataUrl, type RgbaImage } from '../depth/depthImage';

export type LayersView = 'stack' | 'layers' | 'original';

const CHECKER =
  'repeating-conic-gradient(var(--wb-well) 0% 25%, var(--wb-surface) 0% 50%) 50% / 16px 16px';

export interface StageLayer {
  key: string;
  name: string;
  image: RgbaImage | null;
}

function FittedCanvas({
  image,
  label,
  picking,
  onPick,
}: {
  image: RgbaImage;
  label: string;
  picking: boolean;
  onPick: (x: number, y: number) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ width: 0, height: 0 });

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
    if (!canvas) return;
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

  const scale = Math.min(box.width / image.width, box.height / image.height) || 0;
  return (
    <div ref={boxRef} className="flex h-full min-h-[240px] items-center justify-center p-3">
      <canvas
        ref={canvasRef}
        aria-label={label}
        onClick={(event) => {
          if (!picking) return;
          const rect = event.currentTarget.getBoundingClientRect();
          onPick(
            ((event.clientX - rect.left) / rect.width) * image.width,
            ((event.clientY - rect.top) / rect.height) * image.height,
          );
        }}
        className={`block rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] ${
          picking ? 'cursor-crosshair' : ''
        }`}
        style={{ width: image.width * scale, height: image.height * scale, background: CHECKER }}
      />
    </div>
  );
}

export function LayersStage({
  view,
  original,
  stack,
  layers,
  picking,
  emptyLabel,
  notMadeLabel,
  label,
  onPick,
}: {
  view: LayersView;
  original: RgbaImage | null;
  stack: RgbaImage | null;
  layers: readonly StageLayer[];
  picking: boolean;
  emptyLabel: string;
  notMadeLabel: string;
  label: string;
  onPick: (x: number, y: number) => void;
}) {
  const urls = useMemo(
    () =>
      view === 'layers'
        ? layers.map((layer) => (layer.image ? rgbaToPngDataUrl(layer.image) : null))
        : [],
    [layers, view],
  );

  if (!original) {
    return (
      <div className="flex h-full min-h-[240px] items-center justify-center p-6 text-center text-sm text-[color:var(--wb-muted)]">
        {emptyLabel}
      </div>
    );
  }

  if (view === 'layers') {
    return (
      <div
        className="grid h-full min-h-0 auto-rows-min gap-3 overflow-auto p-3"
        style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 240px), 1fr))' }}
      >
        {layers.map((layer, index) => (
          <figure key={layer.key} className="grid min-w-0 gap-1">
            {urls[index] ? (
              <img
                src={urls[index]!}
                alt={layer.name}
                draggable={false}
                className="w-full rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] object-contain"
                style={{ background: CHECKER }}
              />
            ) : (
              <div
                className="flex w-full items-center justify-center rounded-[var(--wb-radius)] border border-dashed border-[color:var(--wb-line)] text-[11px] text-[color:var(--wb-muted)]"
                style={{ aspectRatio: `${original.width} / ${original.height}` }}
              >
                {notMadeLabel}
              </div>
            )}
            <figcaption className="truncate text-[11px] text-[color:var(--wb-muted)]">
              {layer.name}
            </figcaption>
          </figure>
        ))}
      </div>
    );
  }

  return (
    <FittedCanvas
      image={view === 'original' ? original : (stack ?? original)}
      label={label}
      picking={picking}
      onPick={onPick}
    />
  );
}
