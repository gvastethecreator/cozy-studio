import * as React from 'react';

import { useControllableState } from '@/hooks/use-controllable-state';

/** Pointer travel, in pixels, that covers the full range during a relative drag. */
export const DEFAULT_DRAG_TRAVEL = 180;
/** Drag multiplier while Shift is held. */
export const FINE_DRAG_FACTOR = 0.1;

export type ControlOrientation = 'horizontal' | 'vertical';

export function clampValue(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max);
}

/** Snaps to a step grid anchored at `min`. The range ends stay reachable when the span is not a step multiple. */
export function snapValue(value: number, min: number, max: number, step: number) {
  const bounded = clampValue(value, min, max);
  if (bounded === min || bounded === max || !(step > 0)) return bounded;
  const snapped = min + Math.round((bounded - min) / step) * step;
  return Number(clampValue(snapped, min, max).toPrecision(12));
}

export function valueToRatio(value: number, min: number, max: number) {
  return max > min ? clampValue((value - min) / (max - min), 0, 1) : 0;
}

export function ratioToValue(ratio: number, min: number, max: number, step: number) {
  return snapValue(min + clampValue(ratio, 0, 1) * (max - min), min, max, step);
}

/** Decimal places implied by a step, for default value text. */
export function stepDecimals(step: number) {
  const [mantissa = '', exponent = '0'] = String(step).toLowerCase().split('e');
  const decimals = (mantissa.split('.')[1]?.length ?? 0) - Number(exponent);
  return clampValue(decimals, 0, 8);
}

export interface ValueControlProps {
  value?: number;
  defaultValue?: number;
  /** Runs on every value change, including drag moves and Escape restores. */
  onValueChange?: (value: number) => void;
  /** Runs once when a drag, key press, or reset settles on a new value. */
  onValueCommit?: (value: number) => void;
  /** Default: 0. */
  min?: number;
  /** Default: 100. */
  max?: number;
  /** Default: 1. */
  step?: number;
  /** Page Up, Page Down, and Shift+Arrow increment. Default: `step * 10`. */
  largeStep?: number;
  /** Double-click target. Default: `defaultValue`, then the first rendered value. */
  resetValue?: number;
  disabled?: boolean;
  readOnly?: boolean;
}

interface ValueControlOptions extends ValueControlProps {
  orientation: ControlOrientation;
  /** Full-range pointer travel in pixels, or a reader for the live track length. */
  dragTravel?: number | ((element: HTMLElement) => number);
  /** Maps a pointer position to a ratio so a press outside the thumb jumps there. */
  pointerRatio?: (event: React.PointerEvent<HTMLElement>) => number | null;
  /**
   * Maps a press that does not travel (a click or a tap) to a ratio, so one pointer action sets
   * the value without a drag (WCAG 2.5.7). A drag stays relative.
   */
  tapRatio?: (event: React.PointerEvent<HTMLElement>) => number | null;
  caller: string;
}

/** Pointer travel, in pixels, under which a press counts as a tap. */
const TAP_SLOP = 4;

type Gesture = {
  pointerId: number;
  startValue: number;
  lastValue: number;
  ratio: number;
  x: number;
  y: number;
  startX: number;
  startY: number;
};

/**
 * Shared value model for drag-based audio controls: step-snapped values, relative pointer drag
 * with Shift fine adjustment, Escape cancel, double-click reset, and the slider keyboard map.
 */
export function useValueControl({
  value,
  defaultValue,
  onValueChange,
  onValueCommit,
  min = 0,
  max = 100,
  step = 1,
  largeStep,
  resetValue,
  disabled = false,
  readOnly = false,
  orientation,
  dragTravel = DEFAULT_DRAG_TRAVEL,
  pointerRatio,
  tapRatio,
  caller,
}: ValueControlOptions) {
  const lo = Math.min(min, max);
  const hi = Math.max(min, max);
  const [rawValue, setRawValue] = useControllableState({
    prop: value,
    defaultProp: defaultValue ?? lo,
    onChange: onValueChange,
    caller,
  });
  const current = clampValue(rawValue, lo, hi);
  const [initialValue] = React.useState(() => value ?? defaultValue ?? lo);
  const [dragging, setDragging] = React.useState(false);
  const gestureRef = React.useRef<Gesture | null>(null);
  const interactive = !disabled && !readOnly;
  const big = largeStep ?? step * 10;

  const settle = (next: number) => {
    const snapped = snapValue(next, lo, hi, step);
    if (snapped === current) return;
    setRawValue(snapped);
    onValueCommit?.(snapped);
  };

  const endGesture = (element: HTMLElement, cancel: boolean) => {
    const gesture = gestureRef.current;
    if (!gesture) return;
    gestureRef.current = null;
    setDragging(false);
    if (element.hasPointerCapture?.(gesture.pointerId)) {
      element.releasePointerCapture(gesture.pointerId);
    }
    if (cancel) {
      setRawValue(gesture.startValue);
    } else if (gesture.lastValue !== gesture.startValue) {
      onValueCommit?.(gesture.lastValue);
    }
  };

  const onPointerDown = (event: React.PointerEvent<HTMLElement>) => {
    if (event.button !== 0 || !interactive || gestureRef.current) return;
    const element = event.currentTarget;
    event.preventDefault();
    element.focus({ preventScroll: true });
    element.setPointerCapture?.(event.pointerId);
    const gesture: Gesture = {
      pointerId: event.pointerId,
      startValue: current,
      lastValue: current,
      ratio: valueToRatio(current, lo, hi),
      x: event.clientX,
      y: event.clientY,
      startX: event.clientX,
      startY: event.clientY,
    };
    const jumpRatio = pointerRatio?.(event);
    if (jumpRatio != null) {
      gesture.ratio = clampValue(jumpRatio, 0, 1);
      gesture.lastValue = ratioToValue(gesture.ratio, lo, hi, step);
      if (gesture.lastValue !== current) setRawValue(gesture.lastValue);
    }
    gestureRef.current = gesture;
    setDragging(true);
  };

  const onPointerMove = (event: React.PointerEvent<HTMLElement>) => {
    const gesture = gestureRef.current;
    if (!gesture || event.pointerId !== gesture.pointerId) return;
    const delta =
      orientation === 'vertical' ? gesture.y - event.clientY : event.clientX - gesture.x;
    const travel = typeof dragTravel === 'function' ? dragTravel(event.currentTarget) : dragTravel;
    const factor = event.shiftKey ? FINE_DRAG_FACTOR : 1;
    gesture.ratio = clampValue(gesture.ratio + (delta / Math.max(1, travel)) * factor, 0, 1);
    gesture.x = event.clientX;
    gesture.y = event.clientY;
    const next = ratioToValue(gesture.ratio, lo, hi, step);
    if (next === gesture.lastValue) return;
    gesture.lastValue = next;
    setRawValue(next);
  };

  const onPointerUp = (event: React.PointerEvent<HTMLElement>) => {
    const gesture = gestureRef.current;
    if (gesture?.pointerId !== event.pointerId) return;
    const tapped =
      Math.hypot(event.clientX - gesture.startX, event.clientY - gesture.startY) < TAP_SLOP;
    const ratio = tapped ? tapRatio?.(event) : null;
    if (ratio != null) {
      gesture.lastValue = ratioToValue(clampValue(ratio, 0, 1), lo, hi, step);
      if (gesture.lastValue !== current) setRawValue(gesture.lastValue);
    }
    endGesture(event.currentTarget, false);
  };

  const onPointerCancel = (event: React.PointerEvent<HTMLElement>) => {
    if (gestureRef.current?.pointerId === event.pointerId) endGesture(event.currentTarget, true);
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
    if (event.key === 'Escape' && gestureRef.current) {
      event.preventDefault();
      event.stopPropagation();
      endGesture(event.currentTarget, true);
      return;
    }
    if (!interactive || gestureRef.current) return;
    let next: number;
    switch (event.key) {
      case 'ArrowUp':
      case 'ArrowRight':
        next = current + (event.shiftKey ? big : step);
        break;
      case 'ArrowDown':
      case 'ArrowLeft':
        next = current - (event.shiftKey ? big : step);
        break;
      case 'PageUp':
        next = current + big;
        break;
      case 'PageDown':
        next = current - big;
        break;
      case 'Home':
        next = lo;
        break;
      case 'End':
        next = hi;
        break;
      default:
        return;
    }
    event.preventDefault();
    settle(next);
  };

  const onDoubleClick = (event: React.MouseEvent<HTMLElement>) => {
    if (!interactive) return;
    event.preventDefault();
    settle(resetValue ?? defaultValue ?? initialValue);
  };

  return {
    value: current,
    min: lo,
    max: hi,
    ratio: valueToRatio(current, lo, hi),
    dragging,
    sliderProps: {
      role: 'slider',
      tabIndex: disabled ? -1 : 0,
      'aria-valuemin': lo,
      'aria-valuemax': hi,
      'aria-valuenow': current,
      'aria-orientation': orientation,
      'aria-disabled': disabled || undefined,
      'aria-readonly': readOnly || undefined,
      'data-dragging': dragging || undefined,
      onPointerDown,
      onPointerMove,
      onPointerUp,
      onPointerCancel,
      onKeyDown,
      onDoubleClick,
    } satisfies React.HTMLAttributes<HTMLElement> & { 'data-dragging'?: boolean },
  };
}
