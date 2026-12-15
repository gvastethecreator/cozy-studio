'use client';

import * as React from 'react';
import { FieldControl, useFieldControl } from '@ui-sdk/react/field';
import { useFieldInteractionAttributes } from '@/components/ui/field';
import {
  NumberInput,
  NumberInputGroup,
  NumberInputControl,
  NumberInputIncrement,
  NumberInputDecrement,
} from '@ui-sdk/react/number-input';

import { AppIcon } from '@/components/theme/icon-library';
import { SkeletonBoundary } from '@/components/ui/skeleton';
import { useControllableState } from '@/hooks/use-controllable-state';
import {
  animateFromTo,
  killEngineTweens,
  readFrame,
  setFrame,
  useAnimationEngine,
  useEngineRuntimes,
  type AnimationEngine,
  type EngineRuntimes,
} from '@/lib/animation';
import { clampValue, FINE_DRAG_FACTOR, stepDecimals, valueToRatio } from '@/lib/control-value';
import { cn } from '@/lib/utils';
import type { MotionPreference } from '@/lib/animation/motion';
import { withMotionStyle } from '@/lib/animation/motion-style';
import { t } from '../../lib/i18n';

/**
 * Instrument number field: a recessed well with machined − and + keys and a mono readout.
 * `scrub` turns the readout into a drag surface; `meter` draws the value's place between `min` and
 * `max` as a fill or a marker; `range` edits a start and end pair in two wells over one span
 * meter; the stepper appearance rolls its digits on the shared spring. Value light (the meter, the
 * rolling digits) runs through the selected engine; press and hover are CSS on every engine. Every
 * height follows the theme's Density token through the control heights.
 */

export type NumberFieldSize = 'sm' | 'md' | 'lg';
export type NumberFieldStepperVariant = 'default' | 'quiet' | 'outlined';
/** `fill` lights the span to the value and marks its edge; `marker` shows only the mark. */
export type NumberFieldMeter = 'none' | 'fill' | 'marker';
/** A start and an end, the same shape as Date Field's range. Both ends are always set. */
export interface NumberRangeValue {
  start: number;
  end: number;
}

interface NumberFieldBaseProps extends Omit<
  React.InputHTMLAttributes<HTMLInputElement>,
  'size' | 'value' | 'defaultValue' | 'onChange' | 'prefix' | 'suffix' | 'min' | 'max' | 'step'
> {
  /** Default: `md`. */
  size?: NumberFieldSize;
  value?: number;
  defaultValue?: number;
  /** Runs on every change, including each scrub move. */
  onValueChange?: (value: number) => void;
  /** Runs once when typing, a key, a button press, or a scrub settles on a value. */
  onValueCommit?: (value: number) => void;
  min?: number;
  max?: number;
  /** Default: 1. */
  step?: number;
  decrementAriaLabel?: string;
  incrementAriaLabel?: string;
  error?: React.ReactNode;
  loading?: boolean;
  /** Uses the active global engine when omitted. */
  animationEngine?: AnimationEngine;
  /** This instance's motion: a preset name, a partial config, or `false` for none. */
  motion?: MotionPreference;
}

interface NumberFieldEntryProps {
  /**
   * Drag sideways on the readout to change the value; Shift drags finely and Escape restores the
   * value the drag started from. A click without movement places the caret to type.
   */
  scrub?: boolean;
  /** Pixels of drag per step while scrubbing. Default: 4. */
  scrubSensitivity?: number;
  /** Page Up, Page Down, and Shift+Arrow increment. Default: `step * 10`. */
  largeStep?: number;
  /** Default: as many fraction digits as `step` has. */
  formatOptions?: Intl.NumberFormatOptions;
  prefix?: React.ReactNode;
  suffix?: React.ReactNode;
  /**
   * The value's place between `min` and `max`, under the readout. Needs both limits. Default:
   * `fill` with `scrub`, otherwise `none`.
   */
  meter?: NumberFieldMeter;
  /** The meter fills from the middle of the range, for values around a center such as pan. */
  bipolar?: boolean;
}

export interface NumberFieldInputProps extends NumberFieldBaseProps, NumberFieldEntryProps {
  /** Editable readout between − and + keys. Default. */
  appearance?: 'input';
  range?: false;
}

export interface NumberFieldRangeProps
  extends
    Omit<NumberFieldBaseProps, 'value' | 'defaultValue' | 'onValueChange' | 'onValueCommit'>,
    Omit<NumberFieldEntryProps, 'bipolar'> {
  appearance?: 'input';
  /** Two wells for a start and an end that cannot cross, over one span meter. */
  range: true;
  value?: NumberRangeValue;
  /** Default: `{ start: min, end: max }`, or 0 for an end without a limit. */
  defaultValue?: NumberRangeValue;
  onValueChange?: (value: NumberRangeValue) => void;
  onValueCommit?: (value: NumberRangeValue) => void;
  /** Names the start well. Default: "Minimum". */
  startLabel?: string;
  /** Names the end well. Default: "Maximum". */
  endLabel?: string;
}

type NumberFieldStepperSlotProps = {
  decrement?: React.ButtonHTMLAttributes<HTMLButtonElement>;
  value?: React.HTMLAttributes<HTMLDivElement>;
  track?: React.HTMLAttributes<HTMLDivElement>;
  increment?: React.ButtonHTMLAttributes<HTMLButtonElement>;
  error?: React.HTMLAttributes<HTMLParagraphElement>;
};

export interface NumberFieldStepperProps extends NumberFieldBaseProps {
  /** Whole-number stepper whose digits roll on the shared spring. */
  appearance: 'stepper';
  /** Default: `default`. */
  variant?: NumberFieldStepperVariant;
  slotProps?: NumberFieldStepperSlotProps;
}

export type NumberFieldProps =
  | NumberFieldInputProps
  | NumberFieldRangeProps
  | NumberFieldStepperProps;

export function NumberField(props: NumberFieldProps) {
  if (props.appearance === 'stepper') return <StepperNumberField {...props} />;
  if (props.range) return <RangeNumberField {...props} />;
  return <InputNumberField {...props} />;
}

const HEIGHT = {
  sm: 'h-(--control-height-sm)',
  md: 'h-(--control-height)',
  lg: 'h-(--control-height-lg)',
} as const satisfies Record<NumberFieldSize, string>;

/** Raised key: press sinks in 60 ms, release springs back on the shared spring. */
const keyClassName = cn(
  'relative inline-flex aspect-square h-full shrink-0 items-center justify-center rounded-md text-muted-foreground outline-hidden select-none',
  'bg-[linear-gradient(var(--control-top),var(--control-bottom))] shadow-(--control-shadow)',
  'transition-[translate,scale,box-shadow,filter,color] duration-(--motion-spring-duration) ease-(--motion-spring)',
  'hover:text-foreground hover:brightness-[1.12]',
  'active:shadow-(--control-shadow-press) active:brightness-100 active:duration-(--motion-press-duration) active:ease-(--motion-ease-out) motion-safe:active:translate-y-(--interaction-press-translate) motion-safe:active:scale-(--interaction-press-scale)',
  'focus-visible:outline-(length:--focus-ring-width) focus-visible:outline-offset-(--focus-ring-offset) focus-visible:outline-focus-ring focus-visible:outline-solid',
  'disabled:pointer-events-none disabled:opacity-(--disabled-opacity) data-disabled:pointer-events-none data-disabled:opacity-(--disabled-opacity)',
  'motion-reduce:translate-none motion-reduce:scale-none motion-reduce:transform-none motion-reduce:transition-none',
);

/** Recessed surface; depth from the well shadow, live state from a signal hairline. */
const wellClassName =
  'relative flex items-stretch gap-1 rounded-lg bg-well p-1 shadow-(--well-shadow) transition-[box-shadow] duration-(--motion-duration) ease-(--motion-ease-out) motion-reduce:transition-none';
const invalidWellClassName =
  'shadow-[var(--well-shadow),inset_0_0_0_var(--border-size)_color-mix(in_oklab,var(--destructive)_70%,transparent)]';

function ErrorMessage({ id, children, ...props }: React.ComponentProps<'p'>) {
  return (
    <p
      id={id}
      role="alert"
      {...props}
      className={cn(
        // `w-0 min-w-full` keeps a long message from widening the field; it wraps instead.
        'w-0 min-w-full px-0.5 text-xs text-pretty text-destructive-text',
        props.className,
      )}
    >
      {children}
    </p>
  );
}

// ─── Meter ────────────────────────────────────────────────────────────────────

type MeterMotion = {
  engine: AnimationEngine;
  runtimes: EngineRuntimes;
  reduceMotion: boolean;
};

/**
 * Moves a value part to `to`. A spring starts from the frame on screen (mid-tween included), so
 * Motion and Anime.js, which keep their own transform values, do not jump from zero; an instant
 * move writes the frame through the same engine, so its next spring starts from there.
 */
function moveTo(
  { engine, runtimes }: Omit<MeterMotion, 'reduceMotion'>,
  element: Element,
  to: Record<string, number>,
  instant: boolean,
) {
  if (instant) {
    setFrame(engine, runtimes, element, to);
    return;
  }
  const frame = readFrame(element) as Record<string, number>;
  const from = Object.fromEntries(Object.keys(to).map((key) => [key, frame[key] ?? 0]));
  animateFromTo(engine, runtimes, element, from, to, { ease: 'spring' });
}

/**
 * The value's place between the limits: a lit span from `start` to `end` (ratios 0–1) and a mark
 * at each mark ratio. The span is one element moved with `x` and sized with `scaleX`, and each
 * mark moves with `x`, so every engine animates transforms only. It follows a drag with no lag
 * (`instant`) and springs to values set by keys or buttons; reduced motion sets it at once.
 */
function NumberMeter({
  kind,
  start,
  end,
  markStart,
  markEnd,
  origin,
  instant,
  active,
  motion: { engine, runtimes, reduceMotion },
  className,
}: {
  kind: Exclude<NumberFieldMeter, 'none'>;
  start: number;
  end: number;
  /** A second mark, for the start of a range. */
  markStart?: number;
  markEnd: number;
  /** A center mark, for a bipolar meter. */
  origin?: number;
  instant: boolean;
  /** Lit brighter while the value is being dragged. */
  active: boolean;
  motion: MeterMotion;
  className?: string;
}) {
  const trackRef = React.useRef<HTMLSpanElement>(null);
  const spanRef = React.useRef<HTMLSpanElement>(null);
  const markRefs = React.useRef<Array<HTMLSpanElement | null>>([]);
  const readyRef = React.useRef(false);
  const [width, setWidth] = React.useState(0);
  const marks = markStart === undefined ? [markEnd] : [markStart, markEnd];

  React.useLayoutEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    setWidth(track.clientWidth);
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => setWidth(track.clientWidth));
    observer.observe(track);
    return () => observer.disconnect();
  }, []);

  const lastWidth = React.useRef(width);
  React.useLayoutEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    const resized = lastWidth.current !== width;
    lastWidth.current = width;
    // Logical direction: in a right-to-left layout the meter runs from the right edge.
    const sign = getComputedStyle(track).direction === 'rtl' ? -1 : 1;
    const now = instant || reduceMotion || !readyRef.current || resized;
    const route = { engine, runtimes };
    if (spanRef.current && kind === 'fill') {
      moveTo(
        route,
        spanRef.current,
        { x: sign * start * width, scaleX: Math.max(0, end - start) },
        now,
      );
    }
    const ratios = markStart === undefined ? [markEnd] : [markStart, markEnd];
    ratios.forEach((ratio, index) => {
      const element = markRefs.current[index];
      if (element) moveTo(route, element, { x: sign * ratio * width }, now);
    });
    readyRef.current = true;
  }, [engine, end, instant, kind, markEnd, markStart, reduceMotion, runtimes, start, width]);

  React.useEffect(() => {
    const span = spanRef.current;
    const markElements = markRefs.current;
    return () => killEngineTweens(runtimes, span, ...markElements);
  }, [runtimes]);

  return (
    <span
      ref={trackRef}
      aria-hidden="true"
      data-slot="number-field-meter"
      data-meter={kind}
      data-active={active || undefined}
      className={cn(
        'pointer-events-none relative block h-0.5 rounded-full bg-foreground/[calc(10%*var(--track-strength))]',
        className,
      )}
    >
      {origin !== undefined ? (
        <span
          data-slot="number-field-meter-origin"
          className="absolute -top-0.5 h-1.5 w-px -translate-x-1/2 bg-foreground/30 rtl:translate-x-1/2"
          style={{ insetInlineStart: `${origin * 100}%` }}
        />
      ) : null}
      {kind === 'fill' ? (
        <span
          ref={spanRef}
          data-slot="number-field-meter-fill"
          className={cn(
            'absolute inset-0 origin-left rounded-full bg-signal opacity-70 transition-opacity duration-(--motion-duration-fast) ease-(--motion-ease-out) group-hover/value:opacity-100 rtl:origin-right',
            active && 'opacity-100 shadow-[0_0_6px_var(--signal-glow)]',
          )}
          style={{ transform: 'scaleX(0)' }}
        />
      ) : null}
      {marks.map((_, index) => (
        <span
          key={index}
          ref={(node) => {
            markRefs.current[index] = node;
          }}
          data-slot="number-field-meter-marker"
          className="absolute start-0 -top-0.5 h-1.5 w-0.5 -translate-x-1/2 rtl:translate-x-1/2"
        >
          <span
            className={cn(
              'block size-full rounded-full bg-foreground/70 transition-[background-color,box-shadow] duration-(--motion-duration-fast) ease-(--motion-ease-out) motion-reduce:transition-none',
              (active || kind === 'fill') && 'bg-signal',
              active && 'shadow-[0_0_6px_var(--signal-glow)]',
            )}
          />
        </span>
      ))}
    </span>
  );
}

// ─── Input well ───────────────────────────────────────────────────────────────

type ScrubGesture = {
  pointerId: number;
  x: number;
  start: number;
  travel: number;
  accumulated: number;
  moved: boolean;
};

type NumberWellProps = Omit<NumberFieldInputProps, 'meter' | 'bipolar' | 'range' | 'error'> & {
  slot: string;
  invalid: boolean;
  /** Rendered inside the readout, such as the meter. */
  readoutChildren?: React.ReactNode;
  /** Rendered after the well inside the UI SDK root, such as the error. */
  after?: React.ReactNode;
  onScrubbingChange?: (scrubbing: boolean) => void;
  motionStyle?: React.CSSProperties;
  engine: AnimationEngine;
};

/** One UI SDK number input: the well, its keys, the readout, and the scrub gesture. */
function NumberWell({
  appearance: _appearance,
  slot,
  invalid: invalidProp,
  readoutChildren,
  after,
  onScrubbingChange,
  motionStyle,
  engine,
  className,
  size = 'md',
  value,
  defaultValue = 0,
  onValueChange,
  onValueCommit,
  min,
  max,
  step = 1,
  largeStep,
  scrub = false,
  scrubSensitivity = 4,
  formatOptions,
  prefix,
  suffix,
  decrementAriaLabel = t('ui.numberField.decrease'),
  incrementAriaLabel = t('ui.numberField.increase'),
  loading = false,
  disabled: disabledProp = false,
  readOnly = false,
  animationEngine: _animationEngine,
  motion: _motion,
  id,
  name,
  form,
  required,
  onKeyDown,
  onKeyDownCapture,
  'aria-describedby': describedBy,
  ...inputProps
}: NumberWellProps) {
  const field = useFieldControl();
  const fieldAttrs = useFieldInteractionAttributes();
  const disabled = disabledProp || !!field?.disabled;
  const invalid =
    invalidProp || !!(field?.props({}) as React.AriaAttributes | undefined)?.['aria-invalid'];
  const lo = min ?? -Infinity;
  const hi = max ?? Infinity;
  const big = largeStep ?? step * 10;
  const decimals = stepDecimals(step);
  const interactive = !disabled && !readOnly && !loading;
  const [current, setCurrent] = useControllableState({
    prop: value,
    defaultProp: clampValue(defaultValue, lo, hi),
    onChange: onValueChange,
    caller: 'NumberField',
  });
  const format = React.useMemo(
    () =>
      formatOptions ?? {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      },
    [decimals, formatOptions],
  );

  const inputRef = React.useRef<HTMLInputElement>(null);
  const gestureRef = React.useRef<ScrubGesture | null>(null);
  const [scrubbing, setScrubbingState] = React.useState(false);
  const setScrubbing = React.useCallback(
    (next: boolean) => {
      setScrubbingState(next);
      onScrubbingChange?.(next);
    },
    [onScrubbingChange],
  );

  const settle = React.useCallback(
    (next: number) => {
      const snapped = Number(clampValue(next, lo, hi).toFixed(decimals));
      setCurrent(snapped);
      onValueCommit?.(snapped);
    },
    [decimals, hi, lo, onValueCommit, setCurrent],
  );

  const endScrub = React.useCallback(
    (cancel: boolean, target?: HTMLElement) => {
      const gesture = gestureRef.current;
      if (!gesture) return;
      gestureRef.current = null;
      setScrubbing(false);
      if (target?.hasPointerCapture?.(gesture.pointerId)) {
        target.releasePointerCapture(gesture.pointerId);
      }
      if (cancel) {
        setCurrent(gesture.start);
        return;
      }
      if (!gesture.moved) {
        // A click with no drag places the caret to type an exact value.
        inputRef.current?.focus();
        inputRef.current?.select();
      }
    },
    [setCurrent, setScrubbing],
  );

  // Escape restores the value the drag started from, wherever focus is.
  const onScrubEscape = React.useEffectEvent((event: KeyboardEvent) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    endScrub(true);
  });
  React.useEffect(() => {
    if (!scrubbing) return;
    const onKey = (event: KeyboardEvent) => onScrubEscape(event);
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [scrubbing]);

  const scrubHandlers = scrub
    ? {
        onPointerDown: (event: React.PointerEvent<HTMLDivElement>) => {
          if (!interactive || event.button !== 0 || gestureRef.current) return;
          // While typing, the pointer selects text as in any input.
          if (inputRef.current && document.activeElement === inputRef.current) return;
          event.preventDefault();
          event.currentTarget.setPointerCapture?.(event.pointerId);
          gestureRef.current = {
            pointerId: event.pointerId,
            x: event.clientX,
            start: current,
            travel: 0,
            accumulated: 0,
            moved: false,
          };
        },
        onPointerMove: (event: React.PointerEvent<HTMLDivElement>) => {
          const gesture = gestureRef.current;
          if (!gesture || gesture.pointerId !== event.pointerId) return;
          const dx = event.clientX - gesture.x;
          gesture.x = event.clientX;
          gesture.travel += Math.abs(dx);
          gesture.accumulated += dx * (event.shiftKey ? FINE_DRAG_FACTOR : 1);
          if (!gesture.moved) {
            if (gesture.travel < 3) return;
            gesture.moved = true;
            setScrubbing(true);
          }
          const steps = Math.round(gesture.accumulated / Math.max(1, scrubSensitivity));
          const next = Number(clampValue(gesture.start + steps * step, lo, hi).toFixed(decimals));
          if (next !== current) setCurrent(next);
        },
        onPointerUp: (event: React.PointerEvent<HTMLDivElement>) => {
          const gesture = gestureRef.current;
          if (!gesture || gesture.pointerId !== event.pointerId) return;
          const moved = gesture.moved;
          endScrub(false, event.currentTarget);
          if (moved && current !== gesture.start) onValueCommit?.(current);
        },
        onPointerCancel: (event: React.PointerEvent<HTMLDivElement>) => {
          if (gestureRef.current?.pointerId === event.pointerId) {
            endScrub(true, event.currentTarget);
          }
        },
      }
    : undefined;

  return (
    <NumberInput
      name={field?.name ?? name}
      form={form}
      required={required}
      value={current}
      min={min}
      max={max}
      step={step}
      largeStep={big}
      smallStep={step * FINE_DRAG_FACTOR}
      format={format}
      disabled={disabled || loading}
      readOnly={readOnly}
      onValueChange={(next) => {
        if (next === null) return;
        setCurrent(next);
      }}
      onValueCommit={(next) => {
        if (next !== null && gestureRef.current === null) onValueCommit?.(next);
      }}
      data-name={slot}
      data-appearance="input"
      data-state={loading ? 'loading' : invalid ? 'error' : disabled ? 'disabled' : 'ready'}
      className={cn(
        'grid min-w-0 gap-2',
        disabled && 'opacity-(--disabled-opacity) [&_button]:opacity-100',
      )}
    >
      <NumberInputGroup
        data-name="number-field"
        data-appearance="input"
        data-size={size}
        data-scrub={scrub || undefined}
        data-scrubbing={scrubbing || undefined}
        data-animation-engine={engine}
        data-invalid={invalid || undefined}
        className={cn(
          wellClassName,
          HEIGHT[size],
          'w-full has-[input:focus-visible]:outline-(length:--focus-ring-width) has-[input:focus-visible]:outline-offset-(--focus-ring-offset) has-[input:focus-visible]:outline-focus-ring has-[input:focus-visible]:outline-solid',
          scrubbing &&
            'shadow-[var(--well-shadow),inset_0_0_0_var(--border-size)_color-mix(in_oklab,var(--signal)_45%,transparent)]',
          invalid && invalidWellClassName,
          disabled && 'pointer-events-none',
          className,
        )}
        style={withMotionStyle(motionStyle, undefined)}
      >
        <NumberInputDecrement
          data-name="number-field-decrement"
          aria-label={decrementAriaLabel}
          className={keyClassName}
        >
          <AppIcon name="minus" className="size-3.5" />
        </NumberInputDecrement>

        <div
          data-slot="number-field-value"
          data-scrubbing={scrubbing || undefined}
          {...scrubHandlers}
          className={cn(
            'group/value relative flex min-w-0 flex-1 items-center justify-center gap-1 overflow-hidden px-2 font-mono tabular-nums',
            scrub && interactive && 'cursor-ew-resize touch-none has-[input:focus]:cursor-text',
          )}
        >
          {scrub && interactive && (
            <>
              <span
                aria-hidden="true"
                className="pointer-events-none absolute start-1 top-1/2 h-3 w-px -translate-y-1/2 bg-foreground/25 opacity-0 transition-opacity duration-(--motion-duration-fast) ease-(--motion-ease-out) group-hover/value:opacity-100 group-data-scrubbing/value:opacity-0 motion-reduce:transition-none"
              />
              <span
                aria-hidden="true"
                className="pointer-events-none absolute end-1 top-1/2 h-3 w-px -translate-y-1/2 bg-foreground/25 opacity-0 transition-opacity duration-(--motion-duration-fast) ease-(--motion-ease-out) group-hover/value:opacity-100 group-data-scrubbing/value:opacity-0 motion-reduce:transition-none"
              />
            </>
          )}
          {prefix != null && (
            <span
              data-slot="number-field-prefix"
              className="shrink-0 text-xs text-muted-foreground select-none"
            >
              {prefix}
            </span>
          )}
          <NumberInputControl
            {...fieldAttrs}
            {...inputProps}
            ref={inputRef}
            inputMode={inputProps.inputMode ?? (decimals > 0 ? 'decimal' : undefined)}
            id={id}
            data-name="number-field-input"
            aria-invalid={invalid || undefined}
            aria-describedby={describedBy || undefined}
            aria-busy={loading || undefined}
            onKeyDownCapture={(event) => {
              onKeyDownCapture?.(event);
              if (!interactive || (event.key !== 'PageUp' && event.key !== 'PageDown')) return;
              onKeyDown?.(event);
              if (event.defaultPrevented) {
                event.stopPropagation();
                return;
              }
              // Page steps commit immediately, rather than waiting for the SDK keyup.
              event.preventDefault();
              event.stopPropagation();
              settle(current + (event.key === 'PageUp' ? big : -big));
            }}
            onKeyDown={onKeyDown}
            className={cn(
              '[field-sizing:content] max-w-full min-w-[2ch] bg-transparent text-center text-[0.8125rem]/5 font-normal text-foreground tabular-nums outline-hidden selection:bg-signal/30 selection:text-foreground placeholder:text-muted-foreground',
              scrub && interactive && 'cursor-ew-resize focus:cursor-text',
              scrubbing && 'text-signal',
            )}
          />
          {suffix != null && (
            <span
              data-slot="number-field-suffix"
              className="shrink-0 text-xs text-muted-foreground select-none"
            >
              {suffix}
            </span>
          )}
          {readoutChildren}
        </div>

        <NumberInputIncrement
          data-name="number-field-increment"
          aria-label={incrementAriaLabel}
          className={keyClassName}
        >
          <AppIcon name="plus" className="size-3.5" />
        </NumberInputIncrement>
      </NumberInputGroup>
      {after}
    </NumberInput>
  );
}

function useMeterMotion(animationEngine?: AnimationEngine, motion?: MotionPreference) {
  const {
    effectiveAnimationEngine,
    reduceMotion,
    motion: timing,
    motionStyle,
  } = useAnimationEngine(animationEngine, { motion });
  const runtimes = useEngineRuntimes(effectiveAnimationEngine, timing);
  return {
    motionStyle,
    meterMotion: { engine: effectiveAnimationEngine, runtimes, reduceMotion } as MeterMotion,
  };
}

/** Single-value input; callers that never use ranges or rolling steppers can import it directly. */
export function InputNumberField({
  meter,
  bipolar = false,
  error,
  range: _range,
  ...props
}: NumberFieldInputProps) {
  const errorId = React.useId();
  const { min, max, scrub = false, loading = false, disabled = false, readOnly = false } = props;
  const { motionStyle, meterMotion } = useMeterMotion(props.animationEngine, props.motion);
  const [scrubbing, setScrubbing] = React.useState(false);
  const bounded =
    min !== undefined && max !== undefined && Number.isFinite(min) && Number.isFinite(max);
  const kind = bounded && max > min ? (meter ?? (scrub ? 'fill' : 'none')) : 'none';
  const [shown, setShown] = useControllableState({
    prop: props.value,
    defaultProp: clampValue(props.defaultValue ?? 0, min ?? -Infinity, max ?? Infinity),
    onChange: props.onValueChange,
    caller: 'NumberField',
  });
  const ratio = kind === 'none' ? 0 : valueToRatio(shown, min!, max!);
  const origin = bipolar ? 0.5 : 0;
  const interactive = !disabled && !readOnly && !loading;
  const describedBy = [props['aria-describedby'], error ? errorId : undefined]
    .filter(Boolean)
    .join(' ');

  return (
    <SkeletonBoundary name="number-field" loading={loading} label={t('ui.loading.numberField')}>
      <NumberWell
        {...props}
        value={shown}
        onValueChange={setShown}
        slot="number-field-root"
        engine={meterMotion.engine}
        motionStyle={motionStyle}
        invalid={Boolean(error)}
        aria-describedby={describedBy}
        onScrubbingChange={setScrubbing}
        readoutChildren={
          kind === 'none' ? null : (
            <NumberMeter
              kind={kind}
              start={Math.min(origin, ratio)}
              end={Math.max(origin, ratio)}
              markEnd={ratio}
              origin={bipolar ? 0.5 : undefined}
              instant={scrubbing}
              active={scrubbing}
              motion={meterMotion}
              className={cn('absolute inset-x-1.5 bottom-0', !interactive && 'opacity-60')}
            />
          )
        }
        after={
          error ? (
            <ErrorMessage id={errorId} data-slot="number-field-error">
              {error}
            </ErrorMessage>
          ) : null
        }
      />
    </SkeletonBoundary>
  );
}

function RangeNumberField({
  range: _range,
  value,
  defaultValue,
  onValueChange,
  onValueCommit,
  startLabel = 'Minimum',
  endLabel = 'Maximum',
  meter,
  error,
  className,
  'aria-label': ariaLabel,
  'aria-labelledby': ariaLabelledBy,
  'aria-describedby': ariaDescribedBy,
  id,
  name,
  form,
  required,
  ...props
}: NumberFieldRangeProps) {
  const errorId = React.useId();
  const { min, max, scrub = false, loading = false, disabled = false, readOnly = false } = props;
  const lo = min ?? -Infinity;
  const hi = max ?? Infinity;
  const { motionStyle, meterMotion } = useMeterMotion(props.animationEngine, props.motion);
  const [scrubbing, setScrubbing] = React.useState(false);
  const order = (pair: NumberRangeValue): NumberRangeValue => {
    const start = clampValue(pair.start, lo, hi);
    return { start, end: clampValue(pair.end, start, hi) };
  };
  const [pair, setPair] = useControllableState<NumberRangeValue>({
    prop: value === undefined ? undefined : order(value),
    defaultProp: order(
      defaultValue ?? { start: Number.isFinite(lo) ? lo : 0, end: Number.isFinite(hi) ? hi : 0 },
    ),
    onChange: onValueChange,
    caller: 'NumberField',
  });
  const bounded = Number.isFinite(lo) && Number.isFinite(hi) && hi > lo;
  const kind = bounded ? (meter ?? (scrub ? 'fill' : 'none')) : 'none';
  const startRatio = kind === 'none' ? 0 : valueToRatio(pair.start, lo, hi);
  const endRatio = kind === 'none' ? 0 : valueToRatio(pair.end, lo, hi);
  const interactive = !disabled && !readOnly && !loading;
  const describedBy = [ariaDescribedBy, error ? errorId : undefined].filter(Boolean).join(' ');
  const shared = {
    ...props,
    engine: meterMotion.engine,
    motionStyle,
    invalid: Boolean(error),
    'aria-describedby': describedBy,
    onScrubbingChange: setScrubbing,
    form,
    required,
  };

  return (
    <SkeletonBoundary name="number-field" loading={loading} label={t('ui.loading.numberField')}>
      <div
        id={id}
        role="group"
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        data-slot="number-field-root"
        data-appearance="range"
        data-state={loading ? 'loading' : error ? 'error' : disabled ? 'disabled' : 'ready'}
        className="grid min-w-0 gap-2"
      >
        <div
          data-slot="number-field-range"
          className={cn(
            'grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2',
            className,
          )}
        >
          {/* The start cannot pass the end, nor the end the start: each well's limit is the other. */}
          <NumberWell
            {...shared}
            slot="number-field-range-start"
            aria-label={startLabel}
            name={name ? `${name}-start` : undefined}
            min={min}
            max={pair.end}
            value={pair.start}
            onValueChange={(start) => setPair({ start, end: pair.end })}
            onValueCommit={(start) => onValueCommit?.({ start, end: pair.end })}
          />
          <span
            aria-hidden="true"
            data-slot="number-field-range-separator"
            className="h-px w-2.5 bg-foreground/25"
          />
          <NumberWell
            {...shared}
            slot="number-field-range-end"
            aria-label={endLabel}
            name={name ? `${name}-end` : undefined}
            min={pair.start}
            max={max}
            value={pair.end}
            onValueChange={(end) => setPair({ start: pair.start, end })}
            onValueCommit={(end) => onValueCommit?.({ start: pair.start, end })}
          />
        </div>
        {kind === 'none' ? null : (
          <NumberMeter
            kind={kind}
            start={startRatio}
            end={endRatio}
            markStart={startRatio}
            markEnd={endRatio}
            instant={scrubbing}
            active={scrubbing}
            motion={meterMotion}
            className={cn('mx-2 my-1', !interactive && 'opacity-60')}
          />
        )}
        {error ? (
          <ErrorMessage id={errorId} data-slot="number-field-error">
            {error}
          </ErrorMessage>
        ) : null}
      </div>
    </SkeletonBoundary>
  );
}

/** Row height at default density, 4 px under the control height; the measured row wins. */
const STEPPER_ROW = { sm: 32, md: 36, lg: 40 } as const satisfies Record<NumberFieldSize, number>;
/** Rows, keys and the readout follow the Density token through the control heights. */
const STEPPER_ROW_CLASS = {
  sm: 'h-[calc(var(--control-height-sm)-0.25rem)]',
  md: 'h-[calc(var(--control-height)-0.25rem)]',
  lg: 'h-[calc(var(--control-height-lg)-0.25rem)]',
} as const satisfies Record<NumberFieldSize, string>;
const STEPPER_WIDTH_CLASS = {
  sm: 'w-[calc(3rem*var(--density,1))]',
  md: 'w-[calc(3.5rem*var(--density,1))]',
  lg: 'w-[calc(4rem*var(--density,1))]',
} as const satisfies Record<NumberFieldSize, string>;

const stepperSurface: Record<NumberFieldStepperVariant, string> = {
  default: 'bg-well shadow-(--well-shadow)',
  quiet: 'bg-transparent',
  outlined:
    'shadow-[inset_0_0_0_var(--border-size)_color-mix(in_oklab,var(--foreground)_calc(15%*var(--border-strength)),transparent)]',
};

function StepperNumberField({
  appearance: _appearance,
  animationEngine,
  motion,
  variant = 'default',
  value,
  defaultValue = 1,
  min = 0,
  max = 99,
  step = 1,
  onValueChange,
  onValueCommit,
  disabled: disabledProp = false,
  readOnly = false,
  loading = false,
  error,
  size = 'md',
  decrementAriaLabel = t('ui.numberField.decreaseQuantity'),
  incrementAriaLabel = t('ui.numberField.increaseQuantity'),
  slotProps,
  className,
  style,
  'aria-label': ariaLabel = 'Quantity',
  'aria-describedby': inputAriaDescribedBy,
  onBlur: onInputBlur,
  onFocus: onInputFocus,
  onInvalid: onInputInvalid,
  onKeyDown: onInputKeyDown,
  ...inputProps
}: NumberFieldStepperProps) {
  const field = useFieldControl();
  const fieldAttrs = useFieldInteractionAttributes();
  const disabled = disabledProp || !!field?.disabled;
  const valueRef = React.useRef<HTMLDivElement>(null);
  // The measured row, so the roll stays exact when Density changes the control height.
  const [row, setRow] = React.useState<number>(STEPPER_ROW[size]);
  React.useLayoutEffect(() => {
    const box = valueRef.current;
    if (!box) return;
    const measure = () => {
      if (box.offsetHeight > 0) setRow(box.offsetHeight);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    return () => observer.disconnect();
  }, [size]);
  const [currentValue, setCurrentValue] = useControllableState({
    prop: value === undefined ? undefined : clampValue(value, min, max),
    defaultProp: clampValue(defaultValue, min, max),
    onChange: onValueChange,
    caller: 'NumberField',
  });
  const [flashInvalid, setFlashInvalid] = React.useState(false);
  const {
    effectiveAnimationEngine,
    reduceMotion,
    motion: timing,
  } = useAnimationEngine(animationEngine, { motion });
  const runtimes = useEngineRuntimes(effectiveAnimationEngine, timing);
  const trackRef = React.useRef<HTMLDivElement>(null);
  const trackReadyRef = React.useRef(false);
  const invalidTimerRef = React.useRef<number | null>(null);
  const errorId = React.useId();
  const { onClick: onDecrementClick, ...decrementProps } = slotProps?.decrement ?? {};
  const { onClick: onIncrementClick, ...incrementProps } = slotProps?.increment ?? {};
  const interactive = !disabled && !loading && !readOnly;
  const canDecrement = interactive && currentValue - step >= min;
  const canIncrement = interactive && currentValue + step <= max;
  const trackNumbers = React.useMemo(
    () => Array.from({ length: Math.max(0, Math.floor(max - min)) + 1 }, (_, index) => min + index),
    [max, min],
  );
  const y = (min - currentValue) * row;

  // The digits roll on the shared spring through the selected engine.
  React.useLayoutEffect(() => {
    const element = trackRef.current;
    if (!element) return;
    const instant = !trackReadyRef.current || reduceMotion;
    moveTo({ engine: effectiveAnimationEngine, runtimes }, element, { y }, instant);
    trackReadyRef.current = true;
  }, [effectiveAnimationEngine, reduceMotion, runtimes, y]);

  React.useEffect(() => {
    const element = trackRef.current;
    return () => {
      killEngineTweens(runtimes, element);
      if (invalidTimerRef.current !== null) window.clearTimeout(invalidTimerRef.current);
    };
  }, [runtimes]);

  const markInvalid = React.useCallback(() => {
    setFlashInvalid(true);
    if (invalidTimerRef.current !== null) window.clearTimeout(invalidTimerRef.current);
    invalidTimerRef.current = window.setTimeout(() => {
      invalidTimerRef.current = null;
      setFlashInvalid(false);
    }, 520);
  }, []);

  const commit = (next: number) => {
    const normalized = clampValue(next, min, max);
    setCurrentValue(normalized);
    onValueCommit?.(normalized);
  };

  const invalid =
    flashInvalid ||
    Boolean(error) ||
    !!(field?.props({}) as React.AriaAttributes | undefined)?.['aria-invalid'];

  return (
    <SkeletonBoundary name="number-field" loading={loading} label={t('ui.loading.numberField')}>
      <div
        className={cn(
          'inline-flex flex-col gap-2',
          disabled && 'opacity-(--disabled-opacity) [&_button]:opacity-100',
        )}
        data-slot="number-field-root"
        data-variant={variant}
        data-state={loading ? 'loading' : error ? 'error' : disabled ? 'disabled' : 'ready'}
        aria-busy={loading || undefined}
      >
        <div
          data-slot="number-field"
          data-appearance="stepper"
          data-animation-engine={effectiveAnimationEngine}
          data-invalid={invalid || undefined}
          data-disabled={disabled || loading || undefined}
          data-size={size}
          data-variant={variant}
          className={cn(
            'relative inline-flex items-center gap-1 rounded-lg p-1 transition-[box-shadow] duration-(--motion-duration) ease-(--motion-ease-out) has-[input:focus-visible]:outline-(length:--focus-ring-width) has-[input:focus-visible]:outline-offset-(--focus-ring-offset) has-[input:focus-visible]:outline-focus-ring has-[input:focus-visible]:outline-solid motion-reduce:transition-none',
            stepperSurface[variant],
            invalid && invalidWellClassName,
            disabled && 'pointer-events-none',
            className,
          )}
          style={style}
        >
          <button
            {...decrementProps}
            type="button"
            tabIndex={-1}
            disabled={!canDecrement}
            aria-label={decrementAriaLabel}
            data-slot="number-field-decrement"
            className={cn(keyClassName, STEPPER_ROW_CLASS[size], slotProps?.decrement?.className)}
            style={slotProps?.decrement?.style}
            onClick={(event) => {
              onDecrementClick?.(event);
              if (event.defaultPrevented) return;
              if (canDecrement) commit(currentValue - step);
              else markInvalid();
            }}
          >
            <AppIcon name="minus" className="size-3.5" />
          </button>

          <div
            {...slotProps?.value}
            ref={valueRef}
            data-slot="number-field-value"
            className={cn(
              'relative overflow-hidden rounded-md',
              STEPPER_ROW_CLASS[size],
              STEPPER_WIDTH_CLASS[size],
              variant !== 'default' && 'bg-well shadow-(--well-shadow)',
              slotProps?.value?.className,
            )}
            style={slotProps?.value?.style}
          >
            <FieldControl
              {...fieldAttrs}
              {...inputProps}
              type="number"
              min={min}
              max={max}
              step={step}
              value={currentValue}
              disabled={disabled || loading}
              readOnly={readOnly}
              data-name="number-field-input"
              aria-label={ariaLabel}
              aria-invalid={invalid || undefined}
              aria-describedby={
                [inputAriaDescribedBy, error ? errorId : undefined].filter(Boolean).join(' ') ||
                undefined
              }
              className="absolute inset-0 z-(--layer-raised) size-full appearance-none bg-transparent text-center font-mono text-sm font-normal text-transparent tabular-nums caret-signal outline-hidden [-moz-appearance:textfield] focus:bg-well focus:text-foreground [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
              onChange={(event) => {
                const nextValue = event.currentTarget.valueAsNumber;
                if (Number.isFinite(nextValue)) setCurrentValue(clampValue(nextValue, min, max));
              }}
              onKeyDown={(event) => {
                onInputKeyDown?.(event);
                if (event.defaultPrevented || !interactive) return;
                const jump: Record<string, number> = {
                  PageUp: currentValue + step * 10,
                  PageDown: currentValue - step * 10,
                  Home: min,
                  End: max,
                };
                if (event.key in jump) {
                  event.preventDefault();
                  commit(jump[event.key]!);
                }
              }}
              onFocus={(event) => {
                setFlashInvalid(false);
                onInputFocus?.(event);
              }}
              onBlur={(event) => {
                onValueCommit?.(currentValue);
                onInputBlur?.(event);
              }}
              onInvalid={(event) => {
                onInputInvalid?.(event);
                if (!event.defaultPrevented) markInvalid();
              }}
            />
            <div
              {...slotProps?.track}
              ref={trackRef}
              aria-hidden="true"
              data-slot="number-field-track"
              className={cn(
                'pointer-events-none absolute inset-x-0 top-0 text-center font-mono text-sm font-normal text-foreground tabular-nums',
                slotProps?.track?.className,
              )}
              style={slotProps?.track?.style}
            >
              {trackNumbers.map((number) => (
                <div
                  key={number}
                  className={number === currentValue ? undefined : 'text-muted-foreground'}
                  style={{ height: row, lineHeight: `${row}px` }}
                >
                  {number}
                </div>
              ))}
            </div>
          </div>

          <button
            {...incrementProps}
            type="button"
            tabIndex={-1}
            disabled={!canIncrement}
            aria-label={incrementAriaLabel}
            data-slot="number-field-increment"
            className={cn(keyClassName, STEPPER_ROW_CLASS[size], slotProps?.increment?.className)}
            style={slotProps?.increment?.style}
            onClick={(event) => {
              onIncrementClick?.(event);
              if (event.defaultPrevented) return;
              if (canIncrement) commit(currentValue + step);
              else markInvalid();
            }}
          >
            <AppIcon name="plus" className="size-3.5" />
          </button>
        </div>
        {error ? (
          <ErrorMessage
            {...slotProps?.error}
            id={errorId}
            data-slot="number-field-error"
            className={slotProps?.error?.className}
          >
            {error}
          </ErrorMessage>
        ) : null}
      </div>
    </SkeletonBoundary>
  );
}
