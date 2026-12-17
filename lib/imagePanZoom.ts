import { useCallback, useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { useLatestRef } from '../hooks/useLatestRef';
import { prefersReducedMotion } from './motionPreference';

// The share of the remaining way covered in 1/60 s. Longer and shorter frames cover their part.
const LERP_FACTOR = 0.32;
const LERP_FRAME_MS = 1000 / 60;
export const IMAGE_PAN_ZOOM_MIN_SCALE = 0.2;
export const IMAGE_PAN_ZOOM_MAX_SCALE = 15;
export const IMAGE_PAN_ZOOM_ACTUAL_SCALE = 1;
// From here each image pixel covers several screen pixels, so hard edges read better than a blur.
const SHOW_PIXELS_SCALE = 4;

function lerp(start: number, end: number, factor: number) {
  return start + (end - start) * factor;
}

export function clampImagePanZoomScale(
  scale: number,
  minScale = IMAGE_PAN_ZOOM_MIN_SCALE,
  maxScale = IMAGE_PAN_ZOOM_MAX_SCALE,
) {
  return Math.min(Math.max(scale, minScale), maxScale);
}

// Pixels per DOM_DELTA_PIXEL, DOM_DELTA_LINE and DOM_DELTA_PAGE unit.
const WHEEL_MODE_PX = [1, 40, 800];
// Trackpad pinch arrives as ctrlKey wheel events about ten times smaller than scrolling.
const WHEEL_PINCH_BOOST = 10;
// One mouse notch (100-120 px) is the largest step a single event can take.
const WHEEL_MAX_STEP_PX = 100;
// At sensitivity 1 a full notch zooms about 10%.
const WHEEL_ZOOM_PER_PX = 0.001;
export const IMAGE_WHEEL_ZOOM_MIN_SENSITIVITY = 0.25;
export const IMAGE_WHEEL_ZOOM_MAX_SENSITIVITY = 2;

let wheelZoomSensitivity = 1;

/** Settings sets this; the next wheel event uses it. */
export function setImageWheelZoomSensitivity(value: number) {
  wheelZoomSensitivity = Number.isFinite(value)
    ? Math.min(Math.max(value, IMAGE_WHEEL_ZOOM_MIN_SENSITIVITY), IMAGE_WHEEL_ZOOM_MAX_SENSITIVITY)
    : 1;
}

/** Mouse notches, trackpad scrolls and pinches as comparable pixels, capped at one notch. */
export function normalizeImageWheelDelta({
  deltaY,
  deltaMode,
  ctrlKey,
}: Pick<WheelEvent, 'deltaY' | 'deltaMode' | 'ctrlKey'>) {
  const px = deltaY * (WHEEL_MODE_PX[deltaMode] ?? 1) * (ctrlKey ? WHEEL_PINCH_BOOST : 1);
  return Math.min(Math.max(px, -WHEEL_MAX_STEP_PX), WHEEL_MAX_STEP_PX);
}

export function nextImageWheelScale(
  scale: number,
  event: Pick<WheelEvent, 'deltaY' | 'deltaMode' | 'ctrlKey'>,
  minScale = IMAGE_PAN_ZOOM_MIN_SCALE,
  sensitivity = wheelZoomSensitivity,
  maxScale = IMAGE_PAN_ZOOM_MAX_SCALE,
) {
  const delta = normalizeImageWheelDelta(event);
  if (delta === 0) return scale;
  return clampImagePanZoomScale(
    scale * Math.exp(-delta * WHEEL_ZOOM_PER_PX * sensitivity),
    minScale,
    maxScale,
  );
}

export function imageFitScale(
  imageWidth: number,
  imageHeight: number,
  viewportWidth: number,
  viewportHeight: number,
) {
  if (imageWidth <= 0 || imageHeight <= 0 || viewportWidth <= 0 || viewportHeight <= 0)
    return IMAGE_PAN_ZOOM_ACTUAL_SCALE;
  return Math.min(
    viewportWidth / imageWidth,
    viewportHeight / imageHeight,
    IMAGE_PAN_ZOOM_MAX_SCALE,
  );
}

/** The layout scale at which one image pixel covers one screen pixel, on any display density. */
function devicePixelScale() {
  return IMAGE_PAN_ZOOM_ACTUAL_SCALE / (globalThis.devicePixelRatio || 1);
}

interface ImagePanZoomOptions {
  /**
   * The scale that shows the content at its natural layout size. Without it that is 1, as for one
   * image laid out at its natural size; a grid of fitted cells is above 1 for a large original.
   */
  actualScale?: (viewport: HTMLDivElement) => number;
  /** The content's size when it is known before it loads, or when the content is not an image. */
  size?: { width: number; height: number } | null;
  /** The room a fitted image keeps free on every side. */
  inset?: number;
}

/**
 * Zoom and pan without a React render per frame: `scale` is a subscription, so only the control
 * that shows the level follows it. `useImagePanZoom` adds the level as state.
 */
export function useImagePanZoomEngine<T extends HTMLElement = HTMLImageElement>(
  enabled: boolean,
  imageKey?: string,
  { actualScale, size, inset = 0 }: ImagePanZoomOptions = {},
) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const actualScaleRef = useLatestRef(actualScale);
  const contentRef = useRef<T>(null);
  const target = useRef({ x: 0, y: 0, scale: IMAGE_PAN_ZOOM_ACTUAL_SCALE });
  const current = useRef({ x: 0, y: 0, scale: IMAGE_PAN_ZOOM_ACTUAL_SCALE });
  const fitScale = useRef(IMAGE_PAN_ZOOM_ACTUAL_SCALE);
  const autoFit = useRef(true);
  const dragStart = useRef({ x: 0, y: 0 });
  const isDragging = useRef(false);
  const rafId = useRef<number | null>(null);
  const lastFrame = useRef(0);
  const width = size?.width ?? 0;
  const height = size?.height ?? 0;
  const contentSize = useRef({ width, height });
  const level = useRef({ value: IMAGE_PAN_ZOOM_ACTUAL_SCALE, listeners: new Set<() => void>() });

  const subscribeScale = useCallback((listener: () => void) => {
    const { listeners } = level.current;
    listeners.add(listener);
    return () => void listeners.delete(listener);
  }, []);
  const getScale = useCallback(() => level.current.value, []);

  const readActualScale = useCallback(() => {
    const viewport = viewportRef.current;
    return (
      ((viewport && actualScaleRef.current?.(viewport)) || IMAGE_PAN_ZOOM_ACTUAL_SCALE) *
      devicePixelScale()
    );
  }, [actualScaleRef]);

  // The variable lets several wrappers inside one viewport follow the same transform.
  const paint = useCallback(() => {
    const { x, y, scale } = current.current;
    const transform = `translate(-50%, -50%) translate3d(${x}px, ${y}px, 0) scale(${scale})`;
    // The level counts image pixels on screen pixels: 100% is one to one.
    const shown = scale / readActualScale();
    if (contentRef.current) {
      contentRef.current.style.transform = transform;
      contentRef.current.style.imageRendering = shown >= SHOW_PIXELS_SCALE ? 'pixelated' : '';
    }
    viewportRef.current?.style.setProperty('--pan-zoom-transform', transform);
    if (level.current.value === shown) return;
    level.current.value = shown;
    for (const listener of level.current.listeners) listener();
  }, [readActualScale]);

  const animate = useCallback(
    (now = performance.now()) => {
      rafId.current = null;
      if (!enabled) return;
      const elapsed = lastFrame.current ? now - lastFrame.current : LERP_FRAME_MS;
      lastFrame.current = now;
      const factor = prefersReducedMotion()
        ? 1
        : 1 - (1 - LERP_FACTOR) ** (Math.min(Math.max(elapsed, 1), 100) / LERP_FRAME_MS);
      current.current.scale = lerp(current.current.scale, target.current.scale, factor);
      current.current.x = lerp(current.current.x, target.current.x, factor);
      current.current.y = lerp(current.current.y, target.current.y, factor);

      const isStillMoving =
        Math.abs(target.current.scale / current.current.scale - 1) > 0.0005 ||
        Math.abs(target.current.x - current.current.x) > 0.05 ||
        Math.abs(target.current.y - current.current.y) > 0.05;

      if (isStillMoving) {
        rafId.current = requestAnimationFrame(animate);
      } else {
        current.current = { ...target.current };
        lastFrame.current = 0;
      }

      paint();
    },
    [enabled, paint],
  );

  const startAnimation = useCallback(() => {
    if (rafId.current === null && enabled) rafId.current = requestAnimationFrame(animate);
  }, [animate, enabled]);

  const stopAnimation = useCallback(() => {
    if (rafId.current !== null) cancelAnimationFrame(rafId.current);
    rafId.current = null;
    lastFrame.current = 0;
  }, []);

  // 1:1 and the usual zoom range above it stay reachable when an original is fitted far down.
  const scaleBounds = useCallback(() => {
    const actual = readActualScale();
    return [
      Math.min(IMAGE_PAN_ZOOM_MIN_SCALE, fitScale.current * 0.2, actual * 0.2),
      IMAGE_PAN_ZOOM_MAX_SCALE * Math.max(1, actual),
    ] as const;
  }, [readActualScale]);

  /** The centre of the viewport stays over the image, so a pan never loses it. */
  const keepInView = useCallback(() => {
    const { width, height } = contentSize.current;
    if (!width || !height) return;
    const { scale, x, y } = target.current;
    const limitX = (width * scale) / 2;
    const limitY = (height * scale) / 2;
    target.current.x = Math.min(Math.max(x, -limitX), limitX);
    target.current.y = Math.min(Math.max(y, -limitY), limitY);
  }, []);

  const setZoom = useCallback(
    (nextScale: number, point = { x: 0, y: 0 }) => {
      autoFit.current = false;
      const clampedScale = clampImagePanZoomScale(nextScale, ...scaleBounds());
      const ratio = clampedScale / target.current.scale;
      target.current.x = point.x - (point.x - target.current.x) * ratio;
      target.current.y = point.y - (point.y - target.current.y) * ratio;
      target.current.scale = clampedScale;
      keepInView();
      startAnimation();
    },
    [keepInView, scaleBounds, startAnimation],
  );

  const measure = useCallback(() => {
    const content = contentRef.current;
    const viewport = viewportRef.current;
    const natural = content instanceof HTMLImageElement ? content : null;
    const next = {
      width: width || natural?.naturalWidth || 0,
      height: height || natural?.naturalHeight || 0,
    };
    contentSize.current = next;
    fitScale.current =
      content && viewport
        ? imageFitScale(
            next.width,
            next.height,
            viewport.clientWidth - inset * 2,
            viewport.clientHeight - inset * 2,
          )
        : IMAGE_PAN_ZOOM_ACTUAL_SCALE;
    return next;
  }, [height, inset, width]);

  const reset = useCallback(() => {
    autoFit.current = true;
    stopAnimation();
    isDragging.current = false;
    const content = contentRef.current;
    const { width, height } = measure();
    if (content && width && height && viewportRef.current) {
      Object.assign(content.style, {
        position: 'absolute',
        left: '50%',
        top: '50%',
        right: 'auto',
        bottom: 'auto',
        width: `${width}px`,
        height: `${height}px`,
        maxWidth: 'none',
        maxHeight: 'none',
        transformOrigin: 'center',
      });
    }
    target.current = { x: 0, y: 0, scale: fitScale.current };
    current.current = { ...target.current };
    paint();
    if (viewportRef.current) viewportRef.current.style.cursor = '';
  }, [measure, paint, stopAnimation]);

  const fit = useCallback(() => {
    autoFit.current = true;
    target.current = { x: 0, y: 0, scale: fitScale.current };
    startAnimation();
  }, [startAnimation]);

  const zoomIn = useCallback(() => setZoom(target.current.scale * 1.25), [setZoom]);
  const zoomOut = useCallback(() => setZoom(target.current.scale / 1.25), [setZoom]);
  const actualSize = useCallback(() => setZoom(readActualScale()), [readActualScale, setZoom]);

  /** A double click goes to 100% where the pointer is, and back to the whole image. */
  const toggleActualSize = useCallback(
    (event: React.MouseEvent<HTMLElement>) => {
      if (!autoFit.current) return fit();
      const rect = event.currentTarget.getBoundingClientRect();
      const actual = readActualScale();
      // An image already shown at or above its own size goes one step further instead.
      setZoom(fitScale.current * 1.05 < actual ? actual : fitScale.current * 2, {
        x: event.clientX - rect.left - rect.width / 2,
        y: event.clientY - rect.top - rect.height / 2,
      });
    },
    [fit, readActualScale, setZoom],
  );

  const handlePointerDown = useCallback(
    (event: React.PointerEvent) => {
      if (!enabled || event.button !== 0) {
        return;
      }
      event.preventDefault();
      const viewport = event.currentTarget as HTMLElement;
      viewport.focus({ preventScroll: true });
      viewport.style.cursor = 'grabbing';
      isDragging.current = true;
      dragStart.current = {
        x: event.clientX - target.current.x,
        y: event.clientY - target.current.y,
      };
      viewport.setPointerCapture(event.pointerId);
    },
    [enabled],
  );

  const handlePointerMove = useCallback(
    (event: React.PointerEvent) => {
      if (!enabled || !isDragging.current) return;
      autoFit.current = false;
      target.current.x = event.clientX - dragStart.current.x;
      target.current.y = event.clientY - dragStart.current.y;
      keepInView();
      // The image stays under the hand: a drag does not ease towards the pointer.
      current.current.x = target.current.x;
      current.current.y = target.current.y;
      startAnimation();
    },
    [enabled, keepInView, startAnimation],
  );

  const finishPointerDrag = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    isDragging.current = false;
    event.currentTarget.style.cursor = '';
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }, []);

  useLayoutEffect(() => {
    reset();
    const viewport = viewportRef.current;
    const observer =
      enabled && viewport && typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            if (autoFit.current) reset();
            else measure();
          })
        : null;
    if (viewport) observer?.observe(viewport);
    return () => {
      observer?.disconnect();
      stopAnimation();
      isDragging.current = false;
    };
  }, [enabled, imageKey, measure, reset, stopAnimation]);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!enabled || !viewport) return;

    const handleWheel = (event: WheelEvent) => {
      if (event.deltaY === 0) return;
      // An overflowing scroll wrapper keeps the plain wheel for scrolling; Ctrl+wheel and
      // trackpad pinch (which sets ctrlKey) still zoom.
      const scroller = viewport.closest<HTMLElement>('[data-pan-zoom-scroll]');
      if (!event.ctrlKey && scroller && scroller.scrollHeight > scroller.clientHeight) return;
      event.preventDefault();
      // In a compare grid the hovered item, caption included, zooms around the pointer in its
      // own cell; one image uses the viewport.
      const item = Array.from(viewport.children).find((child) =>
        child.contains(event.target as Node),
      );
      const rect = (
        item?.querySelector('[data-pan-zoom-cell]') ?? viewport
      ).getBoundingClientRect();
      const [minScale, maxScale] = scaleBounds();
      setZoom(nextImageWheelScale(target.current.scale, event, minScale, undefined, maxScale), {
        x: event.clientX - rect.left - rect.width / 2,
        y: event.clientY - rect.top - rect.height / 2,
      });
    };

    viewport.addEventListener('wheel', handleWheel, { passive: false });
    return () => viewport.removeEventListener('wheel', handleWheel);
  }, [enabled, scaleBounds, setZoom]);

  return {
    viewportRef,
    contentRef,
    subscribeScale,
    getScale,
    /** Draws again when what `actualScale` reads has changed. */
    repaint: paint,
    get fitScale() {
      return fitScale.current;
    },
    /** True until the user zooms or pans; a fitted view leaves the arrows and Escape alone. */
    get isFitted() {
      return autoFit.current;
    },
    setZoom,
    actualSize,
    toggleActualSize,
    onImageLoad: reset,
    zoomIn,
    zoomOut,
    reset,
    fit,
    viewportProps: {
      onPointerDown: handlePointerDown,
      onPointerMove: handlePointerMove,
      onPointerUp: finishPointerDrag,
      onPointerCancel: finishPointerDrag,
      onLostPointerCapture: finishPointerDrag,
      onKeyDown: (event: React.KeyboardEvent<HTMLDivElement>) => {
        if (!enabled || event.target !== event.currentTarget) return;
        const step = event.shiftKey ? 80 : 32;
        if (event.key === '+' || event.key === '=') zoomIn();
        else if (event.key === '-' || event.key === '_') zoomOut();
        else if (event.key === '0' || event.key === 'Escape') fit();
        else if (event.key === 'ArrowLeft') target.current.x -= step;
        else if (event.key === 'ArrowRight') target.current.x += step;
        else if (event.key === 'ArrowUp') target.current.y -= step;
        else if (event.key === 'ArrowDown') target.current.y += step;
        else return;
        if (event.key.startsWith('Arrow')) {
          autoFit.current = false;
          keepInView();
        }
        event.preventDefault();
        event.stopPropagation();
        startAnimation();
      },
    },
  };
}

/** Zoom and pan with the level as state. 100% shows one image pixel on one screen pixel. */
export function useImagePanZoom(
  enabled: boolean,
  imageKey?: string,
  options?: ImagePanZoomOptions,
) {
  const engine = useImagePanZoomEngine(enabled, imageKey, options);
  const scale = useSyncExternalStore(engine.subscribeScale, engine.getScale, engine.getScale);
  return Object.assign(engine, { scale });
}
