import * as React from 'react';

import { rectFromPoints, type Point, type Rect } from './geometry';

const DRAG_THRESHOLD = 3;

export type BoxSelectOptions = {
  /** Live rectangle in element-local pixels, `null` when the drag ends. */
  onChange?: (rect: Rect | null) => void;
  onSelect: (rect: Rect, details: { additive: boolean }) => void;
  /** Whether a pointerdown starts a box. Default: the event target is the element itself. */
  isEmptySpace?: (event: PointerEvent) => boolean;
  disabled?: boolean;
};

/** Drag from empty space draws a box; Shift adds to the selection. Moves flush once per frame. */
export function useBoxSelect(ref: React.RefObject<HTMLElement | null>, options: BoxSelectOptions) {
  const latest = React.useRef(options);
  React.useLayoutEffect(() => {
    latest.current = options;
  });
  const { disabled } = options;

  React.useEffect(() => {
    const element = ref.current;
    if (!element || disabled) return;
    let run: { id: number; origin: Point; active: boolean; additive: boolean } | null = null;
    let rect: Rect | null = null;
    let frame = 0;
    let latestPoint: Point | null = null;

    const local = (event: PointerEvent): Point => {
      const bounds = element.getBoundingClientRect();
      return { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
    };
    const flush = () => {
      frame = 0;
      if (run?.active && rect) latest.current.onChange?.(rect);
    };
    const finish = (event: PointerEvent, commit: boolean) => {
      if (!run || run.id !== event.pointerId) return;
      const done = run;
      run = null;
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      if (element.hasPointerCapture(event.pointerId)) {
        element.releasePointerCapture(event.pointerId);
      }
      if (!done.active) return;
      const final = commit && latestPoint ? rectFromPoints(done.origin, latestPoint) : null;
      latest.current.onChange?.(null);
      if (final) latest.current.onSelect(final, { additive: done.additive });
      rect = null;
    };
    const onPointerDown = (event: PointerEvent) => {
      if (event.button !== 0 || event.defaultPrevented || event.pointerType === 'touch') return;
      const isEmpty = latest.current.isEmptySpace ?? ((e: PointerEvent) => e.target === element);
      if (!isEmpty(event)) return;
      const origin = local(event);
      latestPoint = origin;
      run = { id: event.pointerId, origin, active: false, additive: event.shiftKey };
    };
    const onPointerMove = (event: PointerEvent) => {
      if (!run || run.id !== event.pointerId) return;
      const point = local(event);
      latestPoint = point;
      if (!run.active) {
        if (Math.hypot(point.x - run.origin.x, point.y - run.origin.y) < DRAG_THRESHOLD) return;
        run.active = true;
        element.setPointerCapture(event.pointerId);
      }
      run.additive = event.shiftKey;
      rect = rectFromPoints(run.origin, point);
      if (!frame) frame = requestAnimationFrame(flush);
    };
    const onPointerUp = (event: PointerEvent) => finish(event, true);
    const onPointerCancel = (event: PointerEvent) => finish(event, false);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !run?.active) return;
      const id = run.id;
      finish({ pointerId: id } as PointerEvent, false);
    };

    element.addEventListener('pointerdown', onPointerDown);
    element.addEventListener('pointermove', onPointerMove);
    element.addEventListener('pointerup', onPointerUp);
    element.addEventListener('pointercancel', onPointerCancel);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      element.removeEventListener('pointerdown', onPointerDown);
      element.removeEventListener('pointermove', onPointerMove);
      element.removeEventListener('pointerup', onPointerUp);
      element.removeEventListener('pointercancel', onPointerCancel);
      window.removeEventListener('keydown', onKeyDown);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [ref, disabled]);
}
