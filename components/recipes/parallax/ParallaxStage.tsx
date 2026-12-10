import React, { useEffect, useMemo, useRef } from 'react';
import type { RgbaImage } from '../depth/depthImage';
import { rgbaToPngDataUrl } from '../depth/depthImage';
import type { ParallaxIntensity } from './parallaxLayers';
import {
  cameraAt,
  drawParallaxFrame,
  sceneFromLayers,
  type ParallaxMotion,
} from './parallaxRender';

export type ParallaxView = 'preview' | 'layers' | 'depth';

const CHECKER =
  'repeating-conic-gradient(var(--wb-well) 0% 25%, var(--wb-surface) 0% 50%) 50% / 16px 16px';

function useReducedMotion() {
  return useMemo(
    () =>
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true,
    [],
  );
}

function PreviewCanvas({
  layers,
  focusLayer,
  intensity,
  motion,
  label,
}: {
  layers: RgbaImage[];
  focusLayer: number;
  intensity: ParallaxIntensity;
  motion: ParallaxMotion;
  label: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pointer = useRef({ cx: 0, cy: 0 });
  const reducedMotion = useReducedMotion();
  const scene = useMemo(
    () => sceneFromLayers(layers, focusLayer, intensity),
    [layers, focusLayer, intensity],
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context) return;
    canvas.width = scene.width;
    canvas.height = scene.height;
    let frame = 0;
    const started = performance.now();
    const render = () => {
      const camera =
        motion === 'pointer'
          ? pointer.current
          : reducedMotion
            ? { cx: 0, cy: 0 }
            : cameraAt(motion, (performance.now() - started) / 1000);
      drawParallaxFrame(context, scene, camera);
      if (!reducedMotion || motion === 'pointer') frame = requestAnimationFrame(render);
    };
    render();
    return () => cancelAnimationFrame(frame);
  }, [motion, reducedMotion, scene]);

  return (
    <canvas
      ref={canvasRef}
      role="img"
      aria-label={label}
      onPointerMove={(event) => {
        const rect = event.currentTarget.getBoundingClientRect();
        pointer.current = {
          cx: ((event.clientX - rect.left) / rect.width) * 2 - 1,
          cy: ((event.clientY - rect.top) / rect.height) * 2 - 1,
        };
      }}
      onPointerLeave={() => {
        pointer.current = { cx: 0, cy: 0 };
      }}
      className="max-h-full max-w-full rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] object-contain shadow-sm"
    />
  );
}

export function ParallaxStage({
  view,
  layers,
  layerNames,
  depth,
  focusLayer,
  intensity,
  motion,
  emptyLabel,
  previewLabel,
}: {
  view: ParallaxView;
  layers: RgbaImage[];
  layerNames: string[];
  depth: RgbaImage | null;
  focusLayer: number;
  intensity: ParallaxIntensity;
  motion: ParallaxMotion;
  emptyLabel: string;
  previewLabel: string;
}) {
  const layerUrls = useMemo(
    () => (view === 'layers' ? layers.map(rgbaToPngDataUrl) : []),
    [layers, view],
  );
  const depthUrl = useMemo(
    () => (view === 'depth' && depth ? rgbaToPngDataUrl(depth) : null),
    [depth, view],
  );

  if (layers.length === 0) {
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
        style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 260px), 1fr))' }}
      >
        {layerUrls.map((url, index) => (
          <figure key={index} className="grid min-w-0 gap-1">
            <img
              src={url}
              alt={layerNames[index] ?? ''}
              draggable={false}
              className="w-full rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] object-contain"
              style={{ background: CHECKER }}
            />
            <figcaption className="truncate text-[11px] text-[color:var(--wb-muted)]">
              {layerNames[index]}
            </figcaption>
          </figure>
        ))}
      </div>
    );
  }

  if (view === 'depth') {
    return (
      <div className="flex h-full min-h-0 items-center justify-center p-3">
        {depthUrl ? (
          <img
            src={depthUrl}
            alt=""
            draggable={false}
            className="max-h-full max-w-full rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] object-contain"
          />
        ) : null}
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 items-center justify-center p-3">
      <PreviewCanvas
        layers={layers}
        focusLayer={focusLayer}
        intensity={intensity}
        motion={motion}
        label={previewLabel}
      />
    </div>
  );
}
