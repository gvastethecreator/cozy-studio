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
