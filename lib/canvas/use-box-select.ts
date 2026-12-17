import * as React from 'react';

import { rectFromPoints, trackClientRect, type Point, type Rect } from './geometry';

const DRAG_THRESHOLD = 3;
/** A finger wobbles more than a mouse before it means to drag. */
const TOUCH_THRESHOLD = 8;

export type BoxSelectOptions = {
  /** Live rectangle in element-local pixels, `null` when the drag ends. */
  onChange?: (rect: Rect | null) => void;
  onSelect: (rect: Rect, details: { additive: boolean }) => void;
  /** Whether a pointerdown starts a box. Default: the event target is the element itself. */
  isEmptySpace?: (event: PointerEvent) => boolean;
  disabled?: boolean;
};

/**
 * Drag from empty space draws a box, with one finger too; Shift adds to the selection. Moves flush
 * once per frame. A second finger, Escape, `pointercancel` or a lost capture drops the box.
 */
export function useBoxSelect(ref: React.RefObject<HTMLElement | null>, options: BoxSelectOptions) {
  const latest = React.useRef(options);
  React.useLayoutEffect(() => {
    latest.current = options;
  });
  const { disabled } = options;

  React.useEffect(() => {
    const element = ref.current;
    if (!element || disabled) return;
    const listeners = new AbortController();
    const { signal } = listeners;
    const bounds = trackClientRect(element, signal);
    let run: { id: number; origin: Point; active: boolean; additive: boolean } | null = null;
    let rect: Rect | null = null;
    let frame = 0;
    let latestPoint: Point | null = null;

    const local = (event: PointerEvent): Point => {
      const { left, top } = bounds.read();
      return { x: event.clientX - left, y: event.clientY - top };
    };
    const flush = () => {
      frame = 0;
      if (run?.active && rect) latest.current.onChange?.(rect);
    };
    const finish = (commit: boolean) => {
      if (!run) return;
      const done = run;
      run = null;
      cancelAnimationFrame(frame);
      frame = 0;
      if (element.hasPointerCapture?.(done.id)) element.releasePointerCapture(done.id);
      if (!done.active) return;
      const final = commit && latestPoint ? rectFromPoints(done.origin, latestPoint) : null;
      latest.current.onChange?.(null);
      if (final) latest.current.onSelect(final, { additive: done.additive });
      rect = null;
    };
    // A second finger pinches, whatever it lands on.
    const onAnyPointerDown = (event: PointerEvent) => {
      if (run && run.id !== event.pointerId) finish(false);
    };
    const onPointerDown = (event: PointerEvent) => {
      if (event.button !== 0 || event.defaultPrevented) return;
      const isEmpty = latest.current.isEmptySpace ?? ((e: PointerEvent) => e.target === element);
      if (!isEmpty(event)) return;
      bounds.drop();
      const origin = local(event);
      latestPoint = origin;
      run = { id: event.pointerId, origin, active: false, additive: event.shiftKey };
    };
    const onPointerMove = (event: PointerEvent) => {
      if (!run || run.id !== event.pointerId) return;
      const point = local(event);
      latestPoint = point;
      if (!run.active) {
        const threshold = event.pointerType === 'touch' ? TOUCH_THRESHOLD : DRAG_THRESHOLD;
        if (Math.hypot(point.x - run.origin.x, point.y - run.origin.y) < threshold) return;
        run.active = true;
        element.setPointerCapture?.(event.pointerId);
      }
      run.additive = event.shiftKey;
      rect = rectFromPoints(run.origin, point);
      if (!frame) frame = requestAnimationFrame(flush);
    };
    const onPointerUp = (event: PointerEvent) => {
      if (run?.id === event.pointerId) finish(true);
    };
    const onPointerCancel = (event: PointerEvent) => {
      if (run?.id === event.pointerId) finish(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !run?.active) return;
      event.preventDefault();
      event.stopPropagation();
      finish(false);
    };

    element.addEventListener('pointerdown', onPointerDown, { signal });
    element.addEventListener('pointermove', onPointerMove, { signal });
    element.addEventListener('lostpointercapture', onPointerCancel, { signal });
    // On the window: a press that has not moved yet holds no capture, so it can end anywhere.
    window.addEventListener('pointerdown', onAnyPointerDown, { capture: true, signal });
    window.addEventListener('pointerup', onPointerUp, { capture: true, signal });
    window.addEventListener('pointercancel', onPointerCancel, { capture: true, signal });
    window.addEventListener('keydown', onKeyDown, { capture: true, signal });
    return () => {
      listeners.abort();
      finish(false);
    };
  }, [ref, disabled]);
}
