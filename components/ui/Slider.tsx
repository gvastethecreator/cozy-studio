import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import * as SliderPrimitive from '@ui-sdk/react/slider';
import { useDrag } from '@use-gesture/react';
import { useOptionalThemeConfig } from '@/components/theme/theme-config-context';
import { defaultTheme } from '@/components/theme/use-theme';
import { SkeletonBoundary } from '@/components/ui/skeleton';
import {
  dispatchAnimation,
  killEngineTweens,
  onNextFrame,
  useAnimationEngine,
  useEngineRuntimes,
  type AnimationEngine,
} from '@/lib/animation';
import { stepDecimals } from '@/lib/control-value';
import { cn } from '@/lib/utils';
import type { MotionPreference } from '@/lib/animation/motion';
import { withMotionStyle } from '@/lib/animation/motion-style';

const trackVariants = cva(
  'relative grow overflow-visible rounded-full bg-(--track) shadow-(--well-shadow) transition-[box-shadow,background-color] duration-(--motion-duration) ease-(--motion-ease-out) motion-reduce:transition-none',
  {
    variants: {
      trackSize: {
        theme:
          'data-[orientation=horizontal]:h-[var(--slider-track-size,0.75rem)] data-[orientation=horizontal]:w-full data-[orientation=vertical]:h-full data-[orientation=vertical]:w-[var(--slider-track-size,0.75rem)]',
        sm: 'data-[orientation=horizontal]:h-2 data-[orientation=horizontal]:w-full data-[orientation=vertical]:h-full data-[orientation=vertical]:w-2',
        md: 'data-[orientation=horizontal]:h-3 data-[orientation=horizontal]:w-full data-[orientation=vertical]:h-full data-[orientation=vertical]:w-3',
        lg: 'data-[orientation=horizontal]:h-4 data-[orientation=horizontal]:w-full data-[orientation=vertical]:h-full data-[orientation=vertical]:w-4',
      },
    },
    defaultVariants: {
      trackSize: 'theme',
    },
  },
);

const thumbVariants = cva(
  'group relative block shrink-0 cursor-grab border border-foreground/[calc(12%*var(--border-strength))] bg-[linear-gradient(var(--control-top),var(--control-bottom))] text-signal shadow-(--control-shadow) outline-hidden transition-[filter,border-color,background-color] duration-(--motion-duration-fast) ease-(--motion-ease-out) hover:brightness-[1.15] disabled:pointer-events-none disabled:opacity-(--disabled-opacity) has-[:focus-visible]:outline-(length:--focus-ring-width) has-[:focus-visible]:outline-offset-(--focus-ring-offset) has-[:focus-visible]:outline-focus-ring has-[:focus-visible]:outline-solid data-dragging:cursor-grabbing data-dragging:brightness-[1.15] motion-reduce:transition-none',
  {
    variants: {
      thumbVariant: {
        theme: '',
        square: 'size-5 rounded-sm border',
        pill: 'h-8 w-4.5 rounded-full border',
        circular: 'size-6 rounded-full border-[length:calc(var(--border-size)*1.5)]',
        rectangular: 'h-6 w-9 rounded-md border',
        diamond: 'size-5 rotate-45 rounded-sm border',
        notch: 'h-7 w-2.5 rounded-full border',
        capsule: 'h-5 w-10 rounded-full border',
        solid: 'size-6 rounded-full border border-primary bg-primary text-primary-foreground',
        ring: 'size-6 rounded-full border-[3px] border-primary bg-transparent',
        glass:
          'h-6 w-9 rounded-md border border-foreground/[calc(25%*var(--border-strength))] bg-background/55 backdrop-blur-md',
      },
    },
    defaultVariants: {
      thumbVariant: 'theme',
    },
  },
);

type SliderThumbVariant =
  | 'square'
  | 'pill'
  | 'circular'
  | 'rectangular'
  | 'solid'
  | 'ring'
  | 'glass'
  | 'diamond'
  | 'notch'
  | 'capsule';

type ResolvedSliderThumbVariant = 'theme' | SliderThumbVariant;

function normalizeThumbVariant(thumbVariant?: SliderThumbVariant): ResolvedSliderThumbVariant {
  switch (thumbVariant) {
    case undefined:
      return 'theme';
    default:
      return thumbVariant;
  }
}

function renderThumbAdornment(thumbVariant: ResolvedSliderThumbVariant) {
  if (thumbVariant === 'ring') return null;
  if (thumbVariant === 'solid')
    return <span className="size-1.5 rounded-full bg-primary-foreground" />;
  // The grip's grooves are texture, not edges: they keep 1 px at every Border width.
  if (thumbVariant === 'glass') return <span className="h-2.5 w-3 border-x-1 border-current/60" />;
  if (thumbVariant === 'theme') {
    return (
      <span
        data-slot="slider-thumb-adornment"
        data-thumb-variant="theme"
        className="pointer-events-none block"
        style={{
          width: 'var(--slider-thumb-adornment-width, 0.625rem)',
          height: 'var(--slider-thumb-adornment-height, 0.625rem)',
          borderRadius: 'var(--slider-thumb-adornment-radius, 9999px)',
          background: 'var(--slider-thumb-adornment-bg, var(--primary))',
          boxShadow:
            'var(--slider-thumb-adornment-shadow, 0 0 10px color-mix(in oklab, var(--primary) 28%, transparent))',
        }}
      />
    );
  }

  if (thumbVariant === 'pill') {
    return <span className="pointer-events-none block h-3.5 w-1 rounded-full bg-primary/85" />;
  }

  if (thumbVariant === 'rectangular') {
    return (
      <span className="pointer-events-none block h-2.5 w-4 rounded-full bg-primary/80 shadow-[0_0_12px_color-mix(in_oklab,var(--primary)_28%,transparent)]" />
    );
  }

  if (thumbVariant === 'diamond') {
    return (
      <span className="pointer-events-none block size-2 rotate-45 rounded-[1px] bg-primary shadow-[0_0_8px_color-mix(in_oklab,var(--primary)_30%,transparent)]" />
    );
  }

  if (thumbVariant === 'notch') {
    return <span className="pointer-events-none block h-3.5 w-0.75 rounded-full bg-primary/85" />;
  }

  if (thumbVariant === 'capsule') {
    return (
      <span className="pointer-events-none block h-1.5 w-6 rounded-full bg-primary shadow-[0_0_8px_color-mix(in_oklab,var(--primary)_25%,transparent)]" />
    );
  }

  return (
    <span className="pointer-events-none block size-2.5 rounded-full bg-primary shadow-[0_0_10px_color-mix(in_oklab,var(--primary)_28%,transparent)]" />
  );
}

function renderMotionThumbAdornment(variant: string) {
  if (variant === 'solid' || variant === 'glass') return renderThumbAdornment(variant);
  switch (variant) {
    case 'pill':
      return <span className="pointer-events-none block h-3.5 w-1 rounded-full bg-primary/85" />;
    case 'square':
      return (
        <span className="pointer-events-none block h-2.5 w-2.5 rounded-[1px] bg-primary/80 shadow-[0_0_12px_color-mix(in_oklab,var(--primary)_28%,transparent)]" />
      );
    case 'ring':
      return null;
    case 'notch':
      return <span className="pointer-events-none block h-2.5 w-0.5 rounded-full bg-primary/70" />;
    case 'capsule':
      return <span className="pointer-events-none block h-1.5 w-6 rounded-full bg-primary/60" />;
    default:
      return (
        <span className="pointer-events-none block size-2.5 rounded-full bg-primary shadow-[0_0_10px_color-mix(in_oklab,var(--primary)_28%,transparent)]" />
      );
  }
}

type SliderTrackVariant = 'solid' | 'gradient' | 'segmented' | 'rail';
type SliderTrackOptions = { trackVariant?: SliderTrackVariant; segmentCount?: number };

function rangeClipStyle(
  variant: SliderTrackVariant,
  segments: number,
  vertical = false,
): React.CSSProperties {
  if (variant !== 'segmented') return {};
  const count = Number.isFinite(segments) ? Math.max(2, Math.min(80, Math.round(segments))) : 12;
  return {
    maskImage: `repeating-linear-gradient(${vertical ? 'to top' : 'to right'}, var(--foreground) 0 calc(100% / ${count} - var(--slider-segment-gap, 2px)), transparent calc(100% / ${count} - var(--slider-segment-gap, 2px)) calc(100% / ${count}))`,
  };
}

function rangeTreatment(variant: SliderTrackVariant, vertical = false): React.CSSProperties {
  if (variant === 'solid')
    return {
      backgroundImage: `linear-gradient(${vertical ? 'to top' : 'to right'}, color-mix(in oklab, var(--signal) 32%, transparent), var(--signal))`,
      boxShadow: '0 0 10px -2px var(--signal-glow)',
    };
  if (variant === 'gradient')
    return {
      // The second stop is the theme's border accent, a neutral by default: one accent per page.
      backgroundImage: `linear-gradient(${vertical ? 'to top' : 'to right'}, var(--primary), var(--border-accent, var(--muted-foreground)))`,
    };
  if (variant === 'rail')
    return vertical
      ? { width: '2px', left: 'calc(50% - 1px)' }
      : { height: '2px', top: 'calc(50% - 1px)' };
  return {};
}

type SdkSliderRootProps = Omit<
  React.ComponentProps<typeof SliderPrimitive.Slider>,
  'thumbAlignment' | 'locale'
> & {
  thumbAlignment?: 'center' | 'edge' | 'edge-client-only';
  locale?: Intl.LocalesArgument;
  thumbCollisionBehavior?: 'push' | 'swap' | 'none';
};

type SdkSliderProps = Omit<SdkSliderRootProps, 'style'> &
  SliderTrackOptions &
  VariantProps<typeof trackVariants> & {
    thumbVariant?: SliderThumbVariant;
    fillThickness?: number;
    style?: React.CSSProperties;
    /** Applies a stable accessible name to the rendered thumb inputs. */
    ariaLabel?: string;
    /** Uses the active global engine when omitted. */
    animationEngine?: AnimationEngine;
    /** This instance's motion: a preset name, a partial config, or `false` for none. */
    motion?: MotionPreference;
    trackClassName?: string;
    sliderThumbClassName?: string;
    showValue?: boolean;
    valueFormat?: (value: number) => string;
    slotProps?: MotionSliderSlotProps;
    renderThumb?: MotionSliderProps['renderThumb'];
    marks?: readonly SliderMark[];
    detents?: SliderDetents;
    detentPull?: number;
  };

export type SliderMark = { value: number; label?: React.ReactNode };

/**
 * Values the thumb is pulled to while dragging. A number places a detent every N units from
 * `min`; an array lists the values. Each detent draws a tick that lights when the value lands on it.
 */
export type SliderDetents = number | readonly number[];

function resolveDetents(detents: SliderDetents | undefined, min: number, max: number) {
  if (detents === undefined) return [];
  if (typeof detents === 'number') {
    if (!Number.isFinite(detents) || detents <= 0) return [];
    const count = Math.floor((max - min) / detents + 1e-9);
    return Array.from({ length: count + 1 }, (_, index) => min + index * detents);
  }
  return [...new Set(detents)]
    .filter((value) => Number.isFinite(value) && value >= min && value <= max)
    .sort((a, b) => a - b);
}

function detentSpacing(values: readonly number[], min: number, max: number) {
  let spacing = max - min;
  for (let index = 1; index < values.length; index += 1) {
    spacing = Math.min(spacing, values[index] - values[index - 1]);
  }
  return spacing;
}

function SliderDetentTicks({
  detents,
  min,
  max,
  vertical,
  engine,
  register,
}: {
  detents: readonly number[];
  min: number;
  max: number;
  vertical: boolean;
  engine: AnimationEngine;
  register: (value: number, element: HTMLSpanElement | null) => void;
}) {
  return detents.map((detent) => {
    const position = ((detent - min) / (max - min)) * 100;
    return (
      <span
        key={detent}
        aria-hidden="true"
        data-slot="slider-detent"
        data-value={detent}
        className={cn(
          'pointer-events-none absolute bg-foreground/22',
          vertical
            ? 'start-full ms-[5px] h-px w-[5px] translate-y-1/2'
            : 'top-full mt-[5px] h-[5px] w-px -translate-x-1/2 rtl:translate-x-1/2',
        )}
        style={vertical ? { bottom: `${position}%` } : { insetInlineStart: `${position}%` }}
      >
        <span
          ref={(element) => register(detent, element)}
          data-slot="slider-detent-light"
          data-animation-engine={engine}
          className="absolute -inset-px rounded-[1px] bg-signal opacity-0 shadow-[0_0_6px_var(--signal-glow)]"
        />
      </span>
    );
  });
}

function SliderMarks({
  marks,
  min,
  max,
  vertical = false,
}: {
  marks: readonly SliderMark[];
  min: number;
  max: number;
  vertical?: boolean;
}) {
  return marks.reduce<React.ReactNode[]>((items, mark) => {
    if (!Number.isFinite(mark.value) || mark.value < min || mark.value > max) return items;
    const position = ((mark.value - min) / (max - min)) * 100;
    items.push(
      <span
        key={mark.value}
        aria-hidden="true"
        data-slot="slider-mark"
        className={cn(
          'pointer-events-none absolute text-2xs text-muted-foreground tabular-nums',
          vertical
            ? 'start-full ms-3 translate-y-1/2'
            : 'top-full mt-3 -translate-x-1/2 rtl:translate-x-1/2',
        )}
        style={vertical ? { bottom: `${position}%` } : { insetInlineStart: `${position}%` }}
      >
        <span
          className={cn(
            'absolute bg-border',
            vertical ? 'end-full top-1/2 me-2 h-px w-1.5' : 'start-1/2 bottom-full mb-1 h-1.5 w-px',
          )}
        />
        {mark.label ?? mark.value}
      </span>,
    );
    return items;
  }, []);
}

const subscribeHydration = () => () => {};

function SdkSlider({
  defaultValue,
  value,
  min = 0,
  max = 100,
  step = 1,
  trackSize,
  trackVariant = 'solid',
  segmentCount = 12,
  thumbVariant,
  fillThickness,
  className,
  style,
  ariaLabel,
  animationEngine,
  motion,
  trackClassName,
  sliderThumbClassName,
  showValue = false,
  valueFormat,
  slotProps,
  renderThumb,
  marks = [],
  detents,
  detentPull,
  orientation = 'horizontal',
  onValueChange,
  onValueCommit,
  thumbAlignment = 'edge-client-only',
  minStepsBetweenThumbs,
  thumbCollisionBehavior = 'push',
  format,
  locale,
  controller: externalController,
  'aria-label': nativeAriaLabel,
  'aria-labelledby': nativeAriaLabelledBy,
  'aria-valuetext': nativeAriaValueText,
  'aria-describedby': nativeAriaDescribedBy,
  'aria-invalid': nativeAriaInvalid,
  ...props
}: SdkSliderProps) {
  const hydrated = React.useSyncExternalStore(
    subscribeHydration,
    () => true,
    () => false,
  );
  const deferEdge = thumbAlignment === 'edge-client-only' && !hydrated;
  const lightRefs = React.useRef(new Map<number, HTMLSpanElement>());
  const thumbRefs = React.useRef(new Map<number, HTMLDivElement>());
  const {
    effectiveAnimationEngine,
    reduceMotion,
    motion: timing,
    motionStyle,
  } = useAnimationEngine(animationEngine, { motion });
  const runtimes = useEngineRuntimes(effectiveAnimationEngine, timing);
  const detentValues = React.useMemo(() => resolveDetents(detents, min, max), [detents, min, max]);
  const detentSet = React.useMemo(() => new Set(detentValues), [detentValues]);
  const spacing = detentSpacing(detentValues, min, max);
  const pull = detentPull ?? spacing * 0.16;
  const [uncontrolledValue, setUncontrolledValue] = React.useState(defaultValue);
  const ownsValue = detentValues.length > 0 && value === undefined;
  const previousRef = React.useRef<readonly number[]>([]);
  const registerLight = React.useCallback((detent: number, element: HTMLSpanElement | null) => {
    if (element) lightRefs.current.set(detent, element);
    else lightRefs.current.delete(detent);
  }, []);
  const values = React.useMemo(
    () =>
      Array.isArray(value)
        ? value
        : Array.isArray(defaultValue)
          ? defaultValue
          : [value ?? defaultValue ?? min],
    [defaultValue, min, value],
  );

  const [localController] = React.useState(() => SliderPrimitive.createSliderController());
  const controller = externalController ?? localController;
  const drag = React.useRef<{
    pointer: number;
    index: number;
    offset: number;
    changed: boolean;
    track: HTMLElement;
    reason: 'track-press' | 'drag';
  } | null>(null);
  const [dragIndex, setDragIndex] = React.useState<number | null>(null);
  const gap = (minStepsBetweenThumbs ?? 0) * step;
  const maxStep = min + Math.floor((max - min) / step + 1e-9) * step;

  // SDK owns values, forms and keys; only pointer collisions need custom handling.
  function moveRange(
    event: React.PointerEvent<HTMLDivElement>,
    reason: 'track-press' | 'drag' = 'drag',
  ) {
    const active = drag.current;
    if (!active || active.pointer !== event.pointerId) return;
    const current = controller.getValue();
    if (!Array.isArray(current)) return;
    const rect = active.track.getBoundingClientRect();
    const vertical = orientation === 'vertical';
    const rtl = !vertical && getComputedStyle(active.track).direction === 'rtl';
    const thumb = thumbRefs.current.get(active.index);
    const inset =
      thumbAlignment === 'center'
        ? 0
        : (vertical ? (thumb?.offsetHeight ?? 0) : (thumb?.offsetWidth ?? 0)) / 2;
    const length = (vertical ? rect.height : rect.width) - 2 * inset;
    if (length <= 0) return;
    const coordinate = vertical
      ? rect.bottom - event.clientY
      : rtl
        ? rect.right - event.clientX
        : event.clientX - rect.left;
    let target = Math.max(
      min,
      Math.min(
        maxStep,
        min +
          Math.round((((coordinate - inset - active.offset) / length) * (max - min)) / step) * step,
      ),
    );
    const next = [...current];
    let index = active.index;
    if (thumbCollisionBehavior === 'swap') {
      while (index < next.length - 1 && target > next[index + 1]!) {
        next[index] = next[index + 1]!;
        index += 1;
      }
      while (index > 0 && target < next[index - 1]!) {
        next[index] = next[index - 1]!;
        index -= 1;
      }
      target = Math.max(
        index === 0 ? min : next[index - 1]! + gap,
        Math.min(index === next.length - 1 ? maxStep : next[index + 1]! - gap, target),
      );
      next[index] = target;
    } else {
      target = Math.max(
        min + index * gap,
        Math.min(maxStep - (next.length - index - 1) * gap, target),
      );
      next[index] = target;
      for (let i = index + 1; i < next.length; i += 1)
        next[i] = Math.max(next[i]!, next[i - 1]! + gap);
      for (let i = index - 1; i >= 0; i -= 1) next[i] = Math.min(next[i]!, next[i + 1]! - gap);
    }
    if (next.every((v, i) => v === current[i])) return;
    if (controller.setValue(next, { reason, event: event.nativeEvent })) {
      active.reason = reason;
      active.changed = true;
      if (index !== active.index) {
        active.index = index;
        setDragIndex(index);
        controller.focus(index);
      }
    }
  }

  function startRange(event: React.PointerEvent<HTMLDivElement>) {
    if (
      event.defaultPrevented ||
      drag.current ||
      values.length < 2 ||
      thumbCollisionBehavior === 'none' ||
      props.disabled ||
      props.readOnly ||
      event.button !== 0 ||
      event.currentTarget.closest('[data-disabled]')
    )
      return;
    const track = event.currentTarget.querySelector<HTMLElement>('[data-slot="slider-track"]');
    if (!track) return;
    const rect = track.getBoundingClientRect();
    const vertical = orientation === 'vertical';
    const rtl = !vertical && getComputedStyle(track).direction === 'rtl';
    const position = vertical ? event.clientY : event.clientX;
    const target = (event.target as HTMLElement).closest<HTMLElement>('[data-slot="slider-thumb"]');
    const centers = [...thumbRefs.current.entries()].map(([index, element]) => {
      const box = element.getBoundingClientRect();
      return { index, center: vertical ? box.top + box.height / 2 : box.left + box.width / 2 };
    });
    const nearest = centers.reduce<{ index: number; center: number } | undefined>(
      (best, candidate) =>
        !best || Math.abs(candidate.center - position) < Math.abs(best.center - position)
          ? candidate
          : best,
      undefined,
    );
    const selected = target
      ? centers.find((item) => item.index === Number(target.dataset.index))
      : nearest;
    if (!selected || (vertical ? rect.height : rect.width) <= 0) return;
    event.preventDefault();
    const offset = target
      ? vertical || rtl
        ? selected.center - position
        : position - selected.center
      : 0;
    drag.current = {
      pointer: event.pointerId,
      index: selected.index,
      offset,
      changed: false,
      track,
      reason: target ? 'drag' : 'track-press',
    };
    setDragIndex(selected.index);
    controller.focus(selected.index);
    event.currentTarget.setPointerCapture(event.pointerId);
    if (!target) moveRange(event, 'track-press');
  }

  function endRange(event: React.PointerEvent<HTMLDivElement>) {
    const active = drag.current;
    if (!active || active.pointer !== event.pointerId) return;
    drag.current = null;
    setDragIndex(null);
    if (active.changed)
      onValueCommit?.(controller.getValue(), {
        reason: active.reason,
        event: event.nativeEvent,
        thumb: active.index,
        source:
          event.pointerType === 'touch' ? 'touch' : event.pointerType === 'pen' ? 'pen' : 'mouse',
      });
  }

  const normalizedThumbVariant = normalizeThumbVariant(thumbVariant);
  const resolvedTrackSize = trackSize ?? 'theme';
  const resolvedAriaLabel = ariaLabel ?? nativeAriaLabel ?? 'Slider';
  // A visible label (`aria-labelledby`) names the one handle, the element with role="slider". A
  // range keeps "<label> handle <n>" so each handle has its own name.
  const handleLabelledBy =
    nativeAriaLabelledBy && ariaLabel == null && nativeAriaLabel == null
      ? nativeAriaLabelledBy
      : undefined;
  const thumbVariantClass =
    normalizedThumbVariant === 'theme'
      ? thumbVariants({ thumbVariant: 'theme' })
      : thumbVariants({ thumbVariant: normalizedThumbVariant });
  const thumbStyle =
    normalizedThumbVariant === 'theme'
      ? {
          width: 'var(--slider-thumb-width, 1.5rem)',
          height: 'var(--slider-thumb-height, 1.5rem)',
          borderRadius: 'var(--slider-thumb-radius, 9999px)',
          borderWidth: 'var(--slider-thumb-border-width, 1.5px)',
        }
      : undefined;
  const { className: trackSlotClassName, ...trackSlotProps } = slotProps?.track ?? {};
  const {
    className: rangeSlotClassName,
    style: rangeSlotStyle,
    ...rangeSlotProps
  } = slotProps?.range ?? {};
  const {
    className: thumbSlotClassName,
    style: thumbSlotStyle,
    ref: thumbSlotRef,
    ...thumbSlotProps
  } = slotProps?.thumb ?? {};
  const { className: valueSlotClassName, ...valueSlotProps } = slotProps?.value ?? {};

  const lightDetent = React.useCallback(
    (detent: number) => {
      const light = lightRefs.current.get(detent);
      if (!light || reduceMotion) return;
      dispatchAnimation('css', runtimes, [
        { element: light, props: { opacity: 1, transition: 'none' } },
      ]);
      onNextFrame(() => {
        dispatchAnimation(
          effectiveAnimationEngine,
          runtimes,
          [{ element: light, props: { opacity: 0 } }],
          {
            duration: 260,
            ease: 'snappy',
          },
        );
      });
    },
    [effectiveAnimationEngine, reduceMotion, runtimes],
  );

  React.useEffect(() => {
    const lights = lightRefs.current;
    return () => killEngineTweens(runtimes, ...lights.values());
  }, [runtimes]);

  React.useEffect(() => {
    if (nativeAriaInvalid === undefined) return;
    const inputs = [...thumbRefs.current.values()].flatMap((thumb) => [
      ...thumb.querySelectorAll('input'),
    ]);
    for (const input of inputs) input.setAttribute('aria-invalid', String(nativeAriaInvalid));
    return () => {
      for (const input of inputs) {
        if (input.getAttribute('aria-invalid') === String(nativeAriaInvalid))
          input.removeAttribute('aria-invalid');
      }
    };
  }, [nativeAriaInvalid, values.length]);

  const resolvedLocale = React.useMemo(
    () => (locale == null ? undefined : new Intl.NumberFormat(locale).resolvedOptions().locale),
    [locale],
  );
  return (
    <SliderPrimitive.Slider
      data-slot="slider"
      data-engine="ui-sdk"
      data-animation-engine={effectiveAnimationEngine}
      defaultValue={ownsValue ? undefined : defaultValue}
      value={ownsValue ? uncontrolledValue : value}
      min={min}
      max={max}
      step={step}
      largeStep={detentValues.length > 1 ? spacing : undefined}
      orientation={orientation}
      thumbAlignment={thumbAlignment === 'center' ? 'center' : 'edge'}
      minStepsBetweenThumbs={minStepsBetweenThumbs}
      controller={controller}
      format={
        nativeAriaValueText !== undefined ? () => nativeAriaValueText : (valueFormat ?? format)
      }
      locale={resolvedLocale}
      onValueCommit={(next, details) => {
        if (!drag.current) onValueCommit?.(next, details);
      }}
      className={cn(
        'relative flex touch-none items-center select-none data-disabled:opacity-(--disabled-opacity)',
        orientation === 'vertical' ? 'h-44 min-h-24 w-auto flex-col px-3' : 'w-full py-3',
        marks.length > 0 && (orientation === 'vertical' ? 'me-8' : 'mb-6'),
        marks.length === 0 &&
          detentValues.length > 0 &&
          (orientation === 'vertical' ? 'me-3' : 'mb-2'),
        showValue && (orientation === 'vertical' ? 'ms-10' : 'mt-8'),
        className,
      )}
      aria-labelledby={nativeAriaLabelledBy}
      aria-label={values.length > 1 && !nativeAriaLabelledBy ? resolvedAriaLabel : undefined}
      {...props}
      style={{
        ...motionStyle,
        ...(fillThickness !== undefined
          ? ({ '--slider-track-size': `${fillThickness}px` } as React.CSSProperties)
          : {}),
        ...style,
      }}
      onValueChange={(nextValue, eventDetails) => {
        let settled = nextValue;
        if (detentValues.length > 0) {
          const toDetent = (candidate: number) => {
            if (eventDetails.reason !== 'drag') return candidate;
            const nearest = detentValues.reduce((best, detent) =>
              Math.abs(detent - candidate) < Math.abs(best - candidate) ? detent : best,
            );
            return Math.abs(nearest - candidate) <= pull ? nearest : candidate;
          };
          settled = Array.isArray(nextValue)
            ? nextValue.map(toDetent)
            : toDetent(nextValue as number);
          const landed = Array.isArray(settled) ? settled : [settled];
          landed.forEach((current, index) => {
            if (current !== previousRef.current[index] && detentSet.has(current)) {
              lightDetent(current);
            }
          });
          previousRef.current = landed;
          if (ownsValue) setUncontrolledValue(settled as typeof defaultValue);
        }
        onValueChange?.(settled, eventDetails);
      }}
    >
      <SliderPrimitive.SliderControl
        onPointerDown={startRange}
        onPointerMoveCapture={(event) => moveRange(event)}
        onPointerUpCapture={endRange}
        onPointerCancelCapture={endRange}
        onLostPointerCapture={endRange}
        className="relative flex grow cursor-pointer items-center data-[orientation=vertical]:h-full"
      >
        <SliderPrimitive.SliderTrack
          {...trackSlotProps}
          data-slot="slider-track"
          data-track-size={resolvedTrackSize}
          data-track-variant={trackVariant}
          className={cn(
            trackVariants({ trackSize: resolvedTrackSize }),
            trackClassName,
            trackSlotClassName,
          )}
        >
          <span
            aria-hidden="true"
            data-slot="slider-range-clip"
            className="pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit]"
            style={rangeClipStyle(trackVariant, segmentCount, orientation === 'vertical')}
          >
            <SliderPrimitive.SliderIndicator
              {...rangeSlotProps}
              data-name="slider-range"
              style={{
                position: 'absolute',
                ...(orientation === 'vertical' ? { width: '100%' } : { height: '100%' }),
                ...rangeTreatment(trackVariant, orientation === 'vertical'),
                ...rangeSlotStyle,
              }}
              className={cn(
                'absolute rounded-[inherit] bg-signal data-[orientation=horizontal]:h-full data-[orientation=vertical]:w-full',
                rangeSlotClassName,
                deferEdge && 'invisible',
              )}
            />
          </span>
          <SliderMarks marks={marks} min={min} max={max} vertical={orientation === 'vertical'} />
          <SliderDetentTicks
            detents={detentValues}
            min={min}
            max={max}
            vertical={orientation === 'vertical'}
            engine={effectiveAnimationEngine}
            register={registerLight}
          />

          {Array.from({ length: values.length }, (_, index) => (
            <SliderPrimitive.SliderThumb
              data-slot="slider-thumb"
              data-thumb-variant={normalizedThumbVariant}
              key={index}
              index={index}
              {...thumbSlotProps}
              ref={(thumb) => {
                if (thumb) thumbRefs.current.set(index, thumb);
                else thumbRefs.current.delete(index);
                if (typeof thumbSlotRef === 'function') {
                  const cleanup = thumbSlotRef(thumb);
                  if (typeof cleanup === 'function')
                    return () => {
                      thumbRefs.current.delete(index);
                      cleanup();
                    };
                } else if (thumbSlotRef) thumbSlotRef.current = thumb;
              }}
              aria-labelledby={values.length === 1 ? handleLabelledBy : undefined}
              aria-label={
                values.length > 1
                  ? `${resolvedAriaLabel} handle ${index + 1}`
                  : handleLabelledBy
                    ? undefined
                    : resolvedAriaLabel
              }
              aria-describedby={nativeAriaDescribedBy}
              aria-invalid={nativeAriaInvalid}
              className={cn(
                thumbVariantClass,
                sliderThumbClassName,
                thumbSlotClassName,
                dragIndex === index && 'cursor-grabbing brightness-[1.15]',
                deferEdge && 'invisible',
              )}
              style={{ ...thumbStyle, ...thumbSlotStyle }}
              render={(thumbProps, state) => {
                const current = state.thumbValue;
                const formattedValue = valueFormat?.(current) ?? String(current);
                return (
                  <div {...thumbProps} style={thumbProps.style}>
                    {thumbProps.children}
                    <span
                      aria-hidden="true"
                      className="pointer-events-none relative flex h-full w-full items-center justify-center"
                    >
                      {renderThumb
                        ? renderThumb({
                            value: current,
                            isDragging: state.dragging || dragIndex === index,
                            variant: normalizedThumbVariant,
                            formattedValue,
                          })
                        : renderThumbAdornment(normalizedThumbVariant)}
                    </span>
                    {showValue && (
                      <span
                        {...valueSlotProps}
                        aria-hidden="true"
                        data-slot="slider-value"
                        className={cn(
                          'pointer-events-none absolute rounded-md border border-border bg-popover px-2 py-1 text-xs font-medium whitespace-nowrap text-popover-foreground tabular-nums shadow-xs',
                          orientation === 'vertical'
                            ? 'end-full top-1/2 me-3 -translate-y-1/2'
                            : 'bottom-full left-1/2 mb-2 -translate-x-1/2',
                          valueSlotClassName,
                        )}
                      >
                        {formattedValue}
                      </span>
                    )}
                  </div>
                );
              }}
            />
          ))}
        </SliderPrimitive.SliderTrack>
      </SliderPrimitive.SliderControl>
    </SliderPrimitive.Slider>
  );
}

// ─── MotionSlider ────────────────────────────────────────────────────────────

type MotionSliderSlotProps = {
  track?: React.ComponentProps<'div'>;
  range?: React.ComponentProps<'div'>;
  thumb?: React.ComponentProps<'div'>;
  value?: React.ComponentProps<'span'>;
};

const MOTION_SLIDER_THUMB_WIDTH: Record<string, number> = {
  default: 24,
  square: 20,
  pill: 18,
  ring: 24,
  notch: 10,
  diamond: 20,
  capsule: 40,
  solid: 24,
  glass: 36,
};

export interface MotionSliderProps
  extends
    SliderTrackOptions,
    Omit<React.ComponentProps<'div'>, 'defaultValue' | 'onChange' | 'value'> {
  value?: number;
  defaultValue?: number;
  min?: number;
  max?: number;
  step?: number;
  onChange?: (val: number) => void;
  disabled?: boolean;
  trackClassName?: string;
  thumbClassName?: string;
  width?: number | string;
  elastic?: boolean;
  fillThickness?: number;
  thumbVariant?:
    | 'default'
    | 'square'
    | 'pill'
    | 'ring'
    | 'notch'
    | 'diamond'
    | 'capsule'
    | 'solid'
    | 'glass';
  showValue?: boolean;
  valueFormat?: (value: number) => string;
  ariaLabel?: string;
  /** Uses the active global engine when omitted. */
  animationEngine?: AnimationEngine;
  /** This instance's motion: a preset name, a partial config, or `false` for none. */
  motion?: MotionPreference;
  /** Configures the internal track, thumb, and value slots. */
  slotProps?: MotionSliderSlotProps;
  marks?: readonly SliderMark[];
  /** Replaces the default thumb adornment. */
  renderThumb?: (context: {
    value: number;
    isDragging: boolean;
    variant: string;
    formattedValue: string;
  }) => React.ReactNode;
}

function MotionSlider({
  value,
  defaultValue = 50,
  min = 0,
  max = 100,
  step = 1,
  onChange,
  disabled = false,
  className,
  style,
  trackClassName,
  trackVariant = 'solid',
  segmentCount = 12,
  thumbClassName,
  width = '100%',
  elastic,
  fillThickness,
  thumbVariant,
  showValue = false,
  valueFormat,
  ariaLabel,
  'aria-label': rootAriaLabel,
  'aria-labelledby': rootAriaLabelledBy,
  animationEngine,
  motion,
  slotProps,
  marks = [],
  renderThumb,
  ...rootProps
}: MotionSliderProps) {
  const theme = useOptionalThemeConfig() ?? defaultTheme;
  const trackRef = React.useRef<HTMLDivElement>(null);
  const thumbRef = React.useRef<HTMLDivElement>(null);
  const fillRef = React.useRef<HTMLDivElement>(null);
  const valueRef = React.useRef<HTMLSpanElement>(null);
  const positionRef = React.useRef(0);
  const hasVisualPositionRef = React.useRef(false);
  const [bounds, setBounds] = React.useState({ width: 0 });
  const [isDragging, setIsDragging] = React.useState(false);
  const {
    effectiveAnimationEngine,
    reduceMotion,
    motion: timing,
    motionStyle,
  } = useAnimationEngine(animationEngine, { motion });
  const runtimes = useEngineRuntimes(effectiveAnimationEngine, timing);

  const [internalValue, setInternalValue] = React.useState(value ?? defaultValue);
  const isControlled = value !== undefined;
  const currentValue = isControlled ? value : internalValue;
  const safeStep = Math.max(step, Number.EPSILON);
  const valueRange = Math.max(max - min, safeStep);
  const resolvedAriaLabel = ariaLabel ?? rootAriaLabel ?? 'Elastic slider';

  const clampToStep = React.useCallback(
    (nextValue: number) => {
      const steppedValue = Math.round((nextValue - min) / safeStep) * safeStep + min;
      return Math.max(min, Math.min(max, steppedValue));
    },
    [max, min, safeStep],
  );

  const getPositionForValue = React.useCallback(
    (nextValue: number) => {
      if (bounds.width <= 0) return 0;
      const percentage = Math.max(0, Math.min(1, (nextValue - min) / valueRange));
      return percentage * bounds.width;
    },
    [bounds.width, min, valueRange],
  );

  const applyVisualPosition = React.useCallback(
    (nextX: number, cancelAnimations = false) => {
      positionRef.current = nextX;
      const scale =
        bounds.width > 0 ? Math.max(0, Math.min(1, nextX / bounds.width)) : Math.max(0, nextX);

      if (cancelAnimations) {
        killEngineTweens(runtimes, thumbRef.current, fillRef.current);
      }

      if (thumbRef.current) {
        if (cancelAnimations) thumbRef.current.style.transition = 'none';
        thumbRef.current.style.transform = `translate3d(${nextX}px, 0, 0)`;
      }
      if (fillRef.current) {
        if (cancelAnimations) fillRef.current.style.transition = 'none';
        fillRef.current.style.transform = `scaleX(${scale})`;
      }
    },
    [bounds.width, runtimes],
  );

  const moveVisualPosition = React.useCallback(
    (nextX: number, immediate = false, duration = 200) => {
      positionRef.current = nextX;
      const scale =
        bounds.width > 0 ? Math.max(0, Math.min(1, nextX / bounds.width)) : Math.max(0, nextX);

      if (immediate || reduceMotion) {
        applyVisualPosition(nextX, immediate || reduceMotion);
        return;
      }

      const targets: Array<{ element: Element; props: Record<string, unknown> }> = [];
      if (thumbRef.current) targets.push({ element: thumbRef.current, props: { x: nextX } });
      if (fillRef.current) targets.push({ element: fillRef.current, props: { scaleX: scale } });

      if (targets.length > 0) {
        dispatchAnimation(effectiveAnimationEngine, runtimes, targets, {
          duration,
          ease: 'power2.out',
        });
      }
    },
    [applyVisualPosition, bounds.width, effectiveAnimationEngine, reduceMotion, runtimes],
  );

  const commitValue = React.useCallback(
    (nextValue: number, immediate = false) => {
      const resolvedValue = clampToStep(nextValue);

      if (!isControlled) {
        setInternalValue(resolvedValue);
      }

      onChange?.(resolvedValue);
      moveVisualPosition(getPositionForValue(resolvedValue), immediate);
    },
    [clampToStep, getPositionForValue, isControlled, moveVisualPosition, onChange],
  );

  React.useEffect(() => {
    const updateBounds = () => {
      const width = trackRef.current?.getBoundingClientRect().width ?? 0;
      setBounds({ width });
    };

    updateBounds();
    if (typeof ResizeObserver === 'undefined' || !trackRef.current) return;

    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        setBounds({ width: entry.contentRect.width });
      }
    });
    observer.observe(trackRef.current);
    return () => observer.disconnect();
  }, []);

  React.useEffect(() => {
    if (isDragging || bounds.width <= 0) return;

    moveVisualPosition(getPositionForValue(currentValue), !hasVisualPositionRef.current);
    hasVisualPositionRef.current = true;
  }, [bounds.width, currentValue, getPositionForValue, isDragging, moveVisualPosition]);

  React.useEffect(() => {
    const valueBubble = valueRef.current;
    if (!showValue || !valueBubble) return;

    const target = isDragging ? { opacity: 1, y: 0, scale: 1 } : { opacity: 0, y: 4, scale: 0.88 };
    if (reduceMotion) {
      killEngineTweens(runtimes, valueBubble);
      valueBubble.style.opacity = String(target.opacity);
      valueBubble.style.transform = `translate3d(0, ${target.y}px, 0) scale(${target.scale})`;
      return;
    }

    dispatchAnimation(
      effectiveAnimationEngine,
      runtimes,
      [{ element: valueBubble, props: target }],
      {
        duration: 180,
        ease: 'power2.out',
      },
    );
  }, [effectiveAnimationEngine, isDragging, reduceMotion, runtimes, showValue]);

  React.useEffect(
    () => () => {
      killEngineTweens(runtimes, thumbRef.current, fillRef.current, valueRef.current);
    },
    [runtimes],
  );

  const effectiveVariant = (thumbVariant ?? theme.sliderHandlerStyle) || 'default';
  const thumbWidth = MOTION_SLIDER_THUMB_WIDTH[effectiveVariant] ?? 24;

  const bind = useDrag(
    ({ movement: [movementX], first, last, memo, event }) => {
      const startPosition = typeof memo === 'number' ? memo : positionRef.current;
      if (disabled) return startPosition;

      if (first) {
        setIsDragging(true);
        event?.stopPropagation();
      }

      const nextX = startPosition + movementX;
      const clampedX = Math.max(0, Math.min(bounds.width, nextX));
      const isOutOfBounds = nextX !== clampedX;
      const isElastic = elastic ?? theme.sliderElasticity;
      const rubberbandLimit = isElastic ? 30 : 0;
      let visualX = clampedX;

      if (isElastic && isOutOfBounds) {
        visualX =
          nextX < 0
            ? Math.max(-rubberbandLimit, nextX * 0.15)
            : Math.min(
                bounds.width + rubberbandLimit,
                bounds.width + (nextX - bounds.width) * 0.15,
              );
      }

      applyVisualPosition(visualX, true);
      const nextValue = clampToStep(
        (bounds.width > 0 ? clampedX / bounds.width : 0) * valueRange + min,
      );

      if (nextValue !== currentValue) {
        if (!isControlled) setInternalValue(nextValue);
        onChange?.(nextValue);
      }

      if (last) {
        setIsDragging(false);
        if (visualX !== clampedX) {
          moveVisualPosition(clampedX, false, 220);
        }
      }

      return startPosition;
    },
    {
      eventOptions: { passive: false },
      filterTaps: true,
    },
  );

  const { onPointerDown: onDragPointerDown, ...dragBind } =
    bind() as React.HTMLAttributes<HTMLDivElement>;
  const {
    className: trackSlotClassName,
    style: trackSlotStyle,
    onPointerDown: onTrackSlotPointerDown,
    onKeyDown: onTrackSlotKeyDown,
    ...trackSlotProps
  } = slotProps?.track ?? {};
  const {
    className: thumbSlotClassName,
    style: thumbSlotStyle,
    onPointerDown: onThumbSlotPointerDown,
    ...thumbSlotProps
  } = slotProps?.thumb ?? {};
  const {
    className: valueSlotClassName,
    style: valueSlotStyle,
    ...valueSlotProps
  } = slotProps?.value ?? {};
  const {
    className: rangeSlotClassName,
    style: rangeSlotStyle,
    ...rangeSlotProps
  } = slotProps?.range ?? {};

  const handleTrackPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    onTrackSlotPointerDown?.(event);
    if (event.defaultPrevented || disabled || event.button !== 0 || !trackRef.current) return;

    const rect = trackRef.current.getBoundingClientRect();
    if (rect.width <= 0) return;
    const pointerX = Math.max(0, Math.min(rect.width, event.clientX - rect.left));
    commitValue((pointerX / rect.width) * valueRange + min);
  };

  const handleTrackKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    onTrackSlotKeyDown?.(event);
    if (event.defaultPrevented || disabled) return;

    let nextValue = currentValue;
    switch (event.key) {
      case 'ArrowLeft':
      case 'ArrowDown':
        nextValue = currentValue - safeStep;
        break;
      case 'ArrowRight':
      case 'ArrowUp':
        nextValue = currentValue + safeStep;
        break;
      case 'PageDown':
        nextValue = currentValue - safeStep * 10;
        break;
      case 'PageUp':
        nextValue = currentValue + safeStep * 10;
        break;
      case 'Home':
        nextValue = min;
        break;
      case 'End':
        nextValue = max;
        break;
      default:
        return;
    }

    event.preventDefault();
    commitValue(nextValue);
  };

  let trackHeight = 'h-2';
  const controlSize = fillThickness ?? theme.sliderControlSize;
  if (controlSize <= 16) trackHeight = 'h-1.5';
  else if (controlSize <= 20) trackHeight = 'h-2';
  else if (controlSize <= 28) trackHeight = 'h-3';
  else trackHeight = 'h-4';

  const defaultHandlerClasses = 'size-6 rounded-full border-[length:calc(var(--border-size)*1.5)]';
  const handlerClasses =
    {
      default: defaultHandlerClasses,
      square: 'size-5 rounded-[0.25rem] border',
      pill: 'h-8 w-4.5 rounded-full border',
      ring: 'size-6 rounded-full border-[3px] border-primary bg-transparent backdrop-blur-none shadow-sm',
      notch: 'h-7 w-2.5 rounded-full border',
      diamond: 'size-5 rotate-45 rounded-sm border',
      capsule: 'h-5 w-10 rounded-full border',
      solid: 'size-6 rounded-full border border-primary bg-primary text-primary-foreground',
      glass:
        'h-6 w-9 rounded-md border border-foreground/[calc(25%*var(--border-strength))] bg-background/55 backdrop-blur-md',
    }[effectiveVariant] || defaultHandlerClasses;
  const formattedValue = valueFormat ? valueFormat(currentValue) : String(currentValue);

  return (
    <div
      {...rootProps}
      data-slot="slider"
      data-engine="motion"
      data-animation-engine={effectiveAnimationEngine}
      className={cn(
        'group relative flex touch-none items-center py-4 select-none',
        marks.length > 0 && 'mb-6',
        disabled && 'pointer-events-none opacity-(--disabled-opacity)',
        className,
      )}
      style={{ ...motionStyle, width, ...style }}
    >
      <div
        {...trackSlotProps}
        ref={trackRef}
        data-slot="slider-track"
        data-track-variant={trackVariant}
        data-animation-engine={effectiveAnimationEngine}
        onPointerDown={handleTrackPointerDown}
        onKeyDown={handleTrackKeyDown}
        role="slider"
        tabIndex={disabled ? -1 : 0}
        // A visible label names the slider itself, not only its wrapper.
        aria-labelledby={
          ariaLabel == null && rootAriaLabel == null ? rootAriaLabelledBy : undefined
        }
        aria-label={
          ariaLabel == null && rootAriaLabel == null && rootAriaLabelledBy
            ? undefined
            : resolvedAriaLabel
        }
        aria-disabled={disabled}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={currentValue}
        aria-valuetext={valueFormat?.(currentValue)}
        className={cn(
          'relative w-full cursor-pointer overflow-visible rounded-full outline-hidden focus-visible:outline-(length:--focus-ring-width) focus-visible:outline-offset-(--focus-ring-offset) focus-visible:outline-focus-ring focus-visible:outline-solid',
          trackHeight,
          trackClassName,
          trackSlotClassName,
        )}
        style={trackSlotStyle}
      >
        <div className="absolute inset-0 rounded-[inherit] bg-muted ring-(length:--border-size) ring-border" />
        <div
          className="pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit]"
          data-slot="slider-range-clip"
          style={rangeClipStyle(trackVariant, segmentCount)}
        >
          <div
            {...rangeSlotProps}
            ref={fillRef}
            aria-hidden="true"
            data-slot="slider-range"
            data-animation-engine={effectiveAnimationEngine}
            className={cn(
              'absolute inset-y-0 left-0 w-full origin-left rounded-[inherit] bg-primary forced-colors:bg-[Highlight] forced-colors:forced-color-adjust-none',
              rangeSlotClassName,
            )}
            style={{ ...rangeTreatment(trackVariant), transform: 'scaleX(0)', ...rangeSlotStyle }}
          />
        </div>
        <SliderMarks marks={marks} min={min} max={max} />
      </div>

      <div className="pointer-events-none absolute inset-y-0 left-0 flex h-full w-full items-center">
        <div
          {...thumbSlotProps}
          {...dragBind}
          ref={thumbRef}
          data-slot="slider-thumb"
          data-animation-engine={effectiveAnimationEngine}
          onPointerDown={(event) => {
            onThumbSlotPointerDown?.(event);
            if (!event.defaultPrevented) onDragPointerDown?.(event);
          }}
          style={
            {
              '--thumb-width': `${thumbWidth}px`,
              transform: 'translate3d(0, 0, 0)',
              ...thumbSlotStyle,
            } as React.CSSProperties
          }
          className={cn(
            'pointer-events-auto absolute left-[calc(-1*var(--thumb-width,24px)/2)] flex cursor-grab touch-none items-center justify-center shadow-sm active:cursor-grabbing',
            thumbSlotClassName,
          )}
        >
          {showValue && (
            <span
              {...valueSlotProps}
              ref={valueRef}
              aria-hidden="true"
              data-slot="slider-value"
              data-animation-engine={effectiveAnimationEngine}
              className={cn(
                'pointer-events-none absolute -top-8 left-1/2 -translate-x-1/2 rounded-md bg-foreground px-2 py-0.5 text-2xs font-semibold whitespace-nowrap text-background tabular-nums shadow-md',
                valueSlotClassName,
              )}
              style={{
                opacity: 0,
                transform: 'translate3d(0, 4px, 0) scale(0.88)',
                ...valueSlotStyle,
              }}
            >
              {formattedValue}
            </span>
          )}
          <div
            className={cn(
              'flex h-full w-full items-center justify-center border-primary/30 bg-background/95 text-primary backdrop-blur-sm transition-[transform,translate,scale,rotate,box-shadow,border-color,background-color] duration-(--motion-duration) hover:[box-shadow:0_12px_28px_-16px_color-mix(in_oklab,var(--primary)_42%,transparent)] focus-visible:ring-0 focus-visible:outline-hidden motion-reduce:transition-none',
              handlerClasses,
              theme.sliderElasticity && isDragging
                ? 'scale-[0.85] border-primary/60 bg-primary/20 backdrop-blur-md'
                : 'scale-100',
              thumbClassName,
            )}
          >
            {renderThumb?.({
              value: currentValue,
              isDragging,
              variant: effectiveVariant,
              formattedValue,
            }) ?? renderMotionThumbAdornment(effectiveVariant)}
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── Panel appearance ────────────────────────────────────────────────────────

const PANEL_DEAD_ZONE = 32;
const PANEL_MAX_CURSOR_RANGE = 200;
const PANEL_MAX_STRETCH = 8;

const panelVariants = cva('relative isolate w-full min-w-0', {
  variants: {
    tone: {
      default: '',
      quiet: '[&_[data-slot=slider-indicator]]:saturate-75 [&_[data-slot=slider-track]]:opacity-80',
      contrast:
        '[&_[data-slot=slider-indicator]]:brightness-110 [&_[data-slot=slider-track]]:ring-foreground/[calc(25%*var(--border-strength))]',
    },
    size: {
      sm: 'text-xs [--slider-panel-height:var(--control-height-sm)]',
      md: 'text-sm [--slider-panel-height:var(--control-height)]',
      lg: 'text-base [--slider-panel-height:var(--control-height-lg)]',
    },
  },
  defaultVariants: { tone: 'default', size: 'md' },
});

export type SliderAppearance = 'default' | 'panel';
export type SliderPanelTone = 'default' | 'quiet' | 'contrast';
export type SliderPanelSize = 'sm' | 'md' | 'lg';

type SliderSlotProps = MotionSliderSlotProps & {
  /** Panel label. */
  label?: Omit<React.ComponentProps<'span'>, 'children'>;
  /** Panel error message. */
  message?: Omit<React.ComponentProps<'p'>, 'children'>;
  /** Panel element that stretches at the edges. */
  visual?: Omit<React.ComponentProps<'div'>, 'children'>;
};

type PanelSliderProps = Omit<
  SdkSliderProps,
  'value' | 'defaultValue' | 'onValueChange' | 'showValue' | 'slotProps' | 'valueFormat'
> & {
  value?: SliderValue;
  defaultValue?: SliderValue;
  onValueChange?: (value: SliderValue) => void;
  label?: React.ReactNode;
  tone?: SliderPanelTone;
  size?: SliderPanelSize;
  ticks?: boolean | number;
  formatValue?: (value: number) => string;
  renderValue?: SliderProps<SliderValue>['renderValue'];
  showValue?: boolean;
  elastic?: boolean;
  readOnly?: boolean;
  loading?: boolean;
  error?: React.ReactNode;
  slotProps?: SliderSlotProps;
};

function PanelSlider({
  label,
  value: valueProp,
  defaultValue,
  onValueChange,
  min = 0,
  max = 100,
  step = 1,
  formatValue,
  renderValue,
  showValue = true,
  ticks = true,
  elastic,
  disabled = false,
  readOnly = false,
  loading = false,
  error,
  animationEngine,
  motion,
  slotProps,
  tone,
  size,
  className,
  style,
  ariaLabel,
  'aria-label': nativeAriaLabel,
  'aria-describedby': describedByProp,
  ...sliderProps
}: PanelSliderProps) {
  const resolvedStep = step > 0 && Number.isFinite(step) ? step : 1;
  const safeMax = max > min ? max : min + resolvedStep;
  const range = safeMax - min;
  const controlled = valueProp !== undefined;
  // An array value or default value makes a range with one thumb per entry.
  const isRange = Array.isArray(valueProp ?? defaultValue);
  const clamp = (next: number) => Math.min(Math.max(next, min), safeMax);
  const [uncontrolledValues, setUncontrolledValues] = React.useState(() =>
    ([] as number[]).concat(defaultValue ?? min).map(clamp),
  );
  const values = (controlled ? ([] as number[]).concat(valueProp) : uncontrolledValues).map(clamp);
  const first = values[0] ?? min;
  const last = values.at(-1) ?? first;
  const theme = useOptionalThemeConfig();
  const isElastic = elastic ?? theme?.sliderElasticity ?? true;
  const inputDisabled = disabled || readOnly || loading;
  const {
    effectiveAnimationEngine,
    reduceMotion,
    motion: timing,
    motionStyle,
  } = useAnimationEngine(animationEngine, { motion });
  const runtimes = useEngineRuntimes(effectiveAnimationEngine, timing);
  const motionDisabled = reduceMotion || !isElastic;
  const shellRef = React.useRef<HTMLDivElement>(null);
  const visualRef = React.useRef<HTMLDivElement>(null);
  const pointerActiveRef = React.useRef(false);
  const stretchRef = React.useRef(0);
  const [isHovered, setIsHovered] = React.useState(false);
  const [isInteracting, setIsInteracting] = React.useState(false);
  const [hasFocusWithin, setHasFocusWithin] = React.useState(false);
  const errorId = React.useId();

  const decimals = stepDecimals(resolvedStep);
  const startPercentage = ((first - min) / range) * 100;
  const endPercentage = ((last - min) / range) * 100;
  const formatOne = (next: number) => (formatValue ? formatValue(next) : next.toFixed(decimals));
  const formattedValue = values.map(formatOne).join('–');
  const labelText = typeof label === 'string' ? label : 'Slider';
  const isActive = isHovered || isInteracting || hasFocusWithin;

  const { className: labelClassName, style: labelStyle, ...labelProps } = slotProps?.label ?? {};
  const { className: valueClassName, style: valueStyle, ...valueProps } = slotProps?.value ?? {};
  const {
    className: messageClassName,
    style: messageStyle,
    ...messageProps
  } = slotProps?.message ?? {};
  const {
    className: visualClassName,
    style: visualStyle,
    ...visualProps
  } = slotProps?.visual ?? {};

  React.useEffect(() => {
    if (!controlled) {
      setUncontrolledValues((current) =>
        current.map((next) => Math.min(Math.max(next, min), safeMax)),
      );
    }
  }, [controlled, min, safeMax]);

  const setVisualImmediately = React.useCallback(
    (stretch: number) => {
      const visual = visualRef.current;
      if (!visual) return;

      const scale = 1 + Math.min(Math.abs(stretch) / 420, 0.028);
      stretchRef.current = stretch;
      killEngineTweens(runtimes, visual);
      visual.style.transition = 'none';
      visual.style.transform = `translate3d(${stretch}px, 0, 0) scale(${scale})`;
    },
    [runtimes],
  );

  const settleVisual = React.useCallback(() => {
    const visual = visualRef.current;
    if (!visual || stretchRef.current === 0) return;

    stretchRef.current = 0;
    if (motionDisabled) {
      setVisualImmediately(0);
      return;
    }

    visual.style.transition = '';
    dispatchAnimation(
      effectiveAnimationEngine,
      runtimes,
      [{ element: visual, props: { x: 0, scale: 1 } }],
      { duration: 220, ease: 'power2.out' },
    );
  }, [effectiveAnimationEngine, motionDisabled, runtimes, setVisualImmediately]);

  React.useEffect(() => {
    if (motionDisabled) setVisualImmediately(0);
  }, [motionDisabled, setVisualImmediately]);

  React.useEffect(
    () => () => {
      killEngineTweens(runtimes, visualRef.current);
    },
    [runtimes],
  );

  const updateRubberBand = (clientX: number) => {
    if (!pointerActiveRef.current || motionDisabled) return;
    const bounds = shellRef.current?.getBoundingClientRect();
    if (!bounds) return;

    const distancePast =
      clientX < bounds.left
        ? clientX - bounds.left
        : clientX > bounds.right
          ? clientX - bounds.right
          : 0;
    const overflow = Math.max(0, Math.abs(distancePast) - PANEL_DEAD_ZONE);
    const stretch =
      overflow === 0
        ? 0
        : Math.sign(distancePast) *
          PANEL_MAX_STRETCH *
          Math.sqrt(Math.min(overflow / PANEL_MAX_CURSOR_RANGE, 1));

    if (stretch !== stretchRef.current) setVisualImmediately(stretch);
  };

  const commitValue = (nextValue: number | readonly number[]) => {
    if (inputDisabled) return;
    const normalized = ([] as number[])
      .concat(nextValue)
      .map((raw) =>
        Number((Math.round(clamp(raw) / resolvedStep) * resolvedStep).toFixed(decimals)),
      );
    if (!controlled) setUncontrolledValues(normalized);
    if (normalized.some((next, index) => next !== values[index])) {
      onValueChange?.(isRange ? normalized : (normalized[0] ?? min));
    }
  };

  const endPointer = () => {
    pointerActiveRef.current = false;
    setIsInteracting(false);
    settleVisual();
  };

  const discreteSteps = range / resolvedStep;
  const autoTicks = discreteSteps <= 10 ? Math.floor(discreteSteps) - 1 : 9;
  const tickCount =
    ticks === false ? 0 : Math.max(0, Math.min(9, typeof ticks === 'number' ? ticks : autoTicks));
  const rootStyle = {
    '--slider-panel-height': 'var(--control-height)',
    '--slider-panel-label': 'var(--foreground)',
    '--slider-panel-value': 'var(--foreground)',
    '--slider-panel-tick': 'color-mix(in oklab, var(--muted-foreground) 30%, transparent)',
    '--slider-panel-fill': 'color-mix(in oklab, var(--primary) 18%, var(--muted))',
    ...style,
  } as React.CSSProperties;

  return (
    <SkeletonBoundary
      name="slider"
      loading={loading}
      label="Loading slider"
      animationEngine={effectiveAnimationEngine}
      motion={motion}
    >
      <div
        ref={shellRef}
        data-slot="slider-panel"
        data-animation-engine={effectiveAnimationEngine}
        data-tone={tone ?? 'default'}
        data-size={size ?? 'md'}
        data-state={error ? 'error' : loading ? 'loading' : 'ready'}
        data-active={isActive || undefined}
        data-elastic={isElastic || undefined}
        data-reduced-motion={motionDisabled || undefined}
        data-disabled={inputDisabled || undefined}
        data-readonly={readOnly || undefined}
        className={cn(panelVariants({ tone, size }), className)}
        style={withMotionStyle(motionStyle, rootStyle)}
        onPointerDown={() => {
          if (inputDisabled) return;
          pointerActiveRef.current = true;
          setIsInteracting(true);
        }}
        onPointerMove={(event) => updateRubberBand(event.clientX)}
        onPointerUp={endPointer}
        onPointerCancel={endPointer}
        onPointerEnter={() => setIsHovered(true)}
        onPointerLeave={() => {
          setIsHovered(false);
          if (!pointerActiveRef.current) settleVisual();
        }}
        onFocusCapture={() => setHasFocusWithin(true)}
        onBlurCapture={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) setHasFocusWithin(false);
        }}
      >
        <div
          {...visualProps}
          ref={visualRef}
          data-slot="slider-panel-visual"
          data-animation-engine={effectiveAnimationEngine}
          className={cn(
            'relative will-change-transform motion-reduce:transition-none',
            visualClassName,
          )}
          style={{
            transform: 'translate3d(0, 0, 0) scale(1)',
            transformOrigin: 'var(--interaction-transform-origin, center center)',
            ...visualStyle,
          }}
        >
          <SdkSlider
            {...sliderProps}
            slotProps={{
              track: slotProps?.track,
              range: slotProps?.range,
              thumb: slotProps?.thumb,
            }}
            value={isRange ? values : first}
            min={min}
            max={safeMax}
            step={resolvedStep}
            disabled={inputDisabled}
            animationEngine={effectiveAnimationEngine}
            motion={motion}
            ariaLabel={ariaLabel ?? nativeAriaLabel ?? labelText}
            valueFormat={formatOne}
            aria-describedby={error ? errorId : describedByProp}
            aria-invalid={error ? true : undefined}
            className={cn(
              '[&_[data-slot=slider-thumb]]:z-[calc(var(--layer-raised)+1)][&_[data-slot=slider-track]]:h-full relative flex h-(--slider-panel-height) w-full touch-none items-stretch py-0 select-none [&_[data-slot=slider-indicator]]:bg-(--slider-panel-fill) [&_[data-slot=slider-track]]:rounded-[var(--radius-lg)] [&_[data-slot=slider-value-feedback]]:rounded-[var(--radius-lg)]',
              inputDisabled && 'pointer-events-none opacity-(--disabled-opacity)',
            )}
            onValueChange={commitValue}
          />

          {tickCount > 0 ? (
            <div
              data-slot="slider-panel-ticks"
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 z-(--layer-raised)"
            >
              {Array.from({ length: tickCount }, (_, index) => (
                <span
                  key={index}
                  data-slot="slider-panel-tick"
                  className="absolute top-1/2 h-2 w-px -translate-x-1/2 -translate-y-1/2 rounded-full bg-(--slider-panel-tick)"
                  style={{ left: `${((index + 1) / (tickCount + 1)) * 100}%` }}
                />
              ))}
            </div>
          ) : null}

          {label != null && (
            <span
              {...labelProps}
              data-slot="slider-panel-label"
              aria-hidden="true"
              className={cn(
                'pointer-events-none absolute top-1/2 left-3 z-(--layer-raised) -translate-y-1/2 truncate font-medium text-(--slider-panel-label)',
                labelClassName,
              )}
              // Near the start the edge-aligned first thumb would cover the label, so it rides just past it.
              style={
                startPercentage < 34
                  ? {
                      left: `calc(${startPercentage}% + ${1 - startPercentage / 100} * var(--slider-thumb-width, 1.5rem) + 0.5rem)`,
                      ...labelStyle,
                    }
                  : labelStyle
              }
            >
              {label}
            </span>
          )}

          {showValue ? (
            <span
              {...valueProps}
              data-slot="slider-panel-value"
              aria-hidden="true"
              className={cn(
                'pointer-events-none absolute top-1/2 right-3 z-(--layer-raised) -translate-y-1/2 font-mono font-medium text-(--slider-panel-value) tabular-nums',
                valueClassName,
              )}
              // Near the end the value rides just before the last thumb instead of hiding under it.
              style={
                endPercentage > 66
                  ? {
                      right: `calc(${100 - endPercentage}% + ${endPercentage / 100} * var(--slider-thumb-width, 1.5rem) + 0.5rem)`,
                      ...valueStyle,
                    }
                  : valueStyle
              }
            >
              {renderValue?.({ value: isRange ? values : first, formattedValue, isActive }) ??
                formattedValue}
            </span>
          ) : null}
        </div>

        {error ? (
          <p
            {...messageProps}
            id={errorId}
            data-slot="slider-panel-message"
            role="alert"
            className={cn('mt-2 text-xs text-destructive-text', messageClassName)}
            style={messageStyle}
          >
            {error}
          </p>
        ) : null}
      </div>
    </SkeletonBoundary>
  );
}

// ─── Unified Slider ──────────────────────────────────────────────────────────

export type SliderEngine = 'ui-sdk' | 'motion';
export type SliderValue = number | number[];

export type SliderProps<T extends SliderValue = SliderValue> = SliderTrackOptions &
  Omit<SdkSliderRootProps, 'className' | 'defaultValue' | 'onValueChange' | 'style' | 'value'> & {
    /** Selects the interaction model. `ui-sdk` is the accessible default. */
    engine?: SliderEngine;
    /**
     * `panel` puts the label and value inside a tall rail with tick marks and an elastic edge
     * stretch. An array value gives a range with one thumb per entry; always uses the UI SDK
     * engine. Default: `default`.
     */
    appearance?: SliderAppearance;
    /** Panel: visible label inside the rail; also the accessible name fallback. */
    label?: React.ReactNode;
    /** Panel: contrast treatment. Default: `default`. */
    tone?: SliderPanelTone;
    /** Panel: rail height. Default: `md`. */
    size?: SliderPanelSize;
    /** Panel: unlabeled ticks. `true` derives the count from the range (max 9). Default: true. */
    ticks?: boolean | number;
    /** Panel: replaces the in-rail value; `value` keeps the shape of the slider value. */
    renderValue?: (context: {
      value: T;
      formattedValue: string;
      isActive: boolean;
    }) => React.ReactNode;
    /** Panel: blocks input but keeps the value readable. */
    readOnly?: boolean;
    /** Panel: shows the skeleton and blocks input. */
    loading?: boolean;
    /** Panel: alert message linked to the thumb with `aria-describedby` and `aria-invalid`. */
    error?: React.ReactNode;
    value?: T;
    defaultValue?: T;
    className?: string;
    style?: React.CSSProperties;
    min?: number;
    max?: number;
    step?: number;
    onValueChange?: (value: T) => void;
    trackSize?: VariantProps<typeof trackVariants>['trackSize'];
    thumbVariant?: SliderThumbVariant;
    fillThickness?: number;
    elastic?: boolean;
    showValue?: boolean;
    valueFormat?: (value: number) => string;
    trackClassName?: string;
    sliderThumbClassName?: string;
    width?: number | string;
    ariaLabel?: string;
    /** Uses the active global engine when omitted. */
    animationEngine?: AnimationEngine;
    /** This instance's motion: a preset name, a partial config, or `false` for none. */
    motion?: MotionPreference;
    /** Panel adds `label`, `message`, and `visual`; its `value` slot is the in-rail value. */
    slotProps?: SliderSlotProps;
    renderThumb?: MotionSliderProps['renderThumb'];
    /** Scale labels; use step to set the input granularity. */
    marks?: readonly SliderMark[];
    /** UI SDK engine: values that pull the thumb while dragging and light up when reached. */
    detents?: SliderDetents;
    /** UI SDK engine: pull distance in value units. Default: 16% of the detent spacing. */
    detentPull?: number;
  };

function toNumberValue(val: number | number[] | undefined): number | undefined {
  if (val == null) return undefined;
  return Array.isArray(val) ? val[0] : val;
}

function mapThumbVariantToMotion(tv?: SliderThumbVariant): MotionSliderProps['thumbVariant'] {
  if (!tv) return undefined;
  const normalized = normalizeThumbVariant(tv);
  if (normalized === 'theme') return 'default';
  if (normalized === 'circular') return 'ring';
  if (normalized === 'rectangular') return 'square';
  return (normalized as MotionSliderProps['thumbVariant']) ?? 'default';
}

function Slider<T extends SliderValue = SliderValue>({
  engine = 'ui-sdk',
  appearance = 'default',
  label,
  tone,
  size,
  ticks,
  renderValue,
  readOnly,
  loading,
  error,
  value,
  defaultValue,
  min = 0,
  max = 100,
  step = 1,
  onValueChange,
  disabled,
  className,
  trackSize,
  trackVariant,
  segmentCount,
  thumbVariant,
  fillThickness,
  // Motion-specific
  elastic,
  showValue,
  valueFormat,
  trackClassName,
  sliderThumbClassName,
  width,
  ariaLabel,
  animationEngine,
  motion,
  slotProps,
  renderThumb,
  marks,
  detents,
  detentPull,
  // Rest for ui-sdk
  ...baseProps
}: SliderProps<T>) {
  if (appearance === 'panel') {
    return (
      <PanelSlider
        {...baseProps}
        value={value}
        defaultValue={defaultValue}
        min={min}
        max={max}
        step={step}
        onValueChange={(nextValue) => onValueChange?.(nextValue as T)}
        disabled={disabled}
        className={className}
        style={{ width, ...baseProps.style }}
        label={label}
        tone={tone}
        size={size}
        ticks={ticks}
        renderValue={renderValue as PanelSliderProps['renderValue']}
        readOnly={readOnly}
        loading={loading}
        error={error}
        elastic={elastic}
        showValue={showValue}
        formatValue={valueFormat}
        trackSize={trackSize}
        trackVariant={trackVariant}
        segmentCount={segmentCount}
        thumbVariant={thumbVariant}
        fillThickness={fillThickness}
        trackClassName={trackClassName}
        sliderThumbClassName={sliderThumbClassName}
        ariaLabel={ariaLabel}
        animationEngine={animationEngine}
        motion={motion}
        slotProps={slotProps}
        renderThumb={renderThumb}
        marks={marks}
      />
    );
  }

  if (engine === 'motion') {
    const motionValue = toNumberValue(value);
    const motionDefaultValue = toNumberValue(defaultValue);
    const motionRootProps = Object.fromEntries(
      Object.entries(baseProps).filter(
        ([key]) =>
          key === 'id' ||
          key === 'title' ||
          key === 'style' ||
          key === 'dir' ||
          key === 'lang' ||
          key.startsWith('aria-') ||
          key.startsWith('data-'),
      ),
    ) as React.ComponentProps<'div'>;

    return (
      <MotionSlider
        {...motionRootProps}
        value={motionValue}
        defaultValue={motionDefaultValue}
        min={min}
        max={max}
        step={step}
        onChange={(nextValue) => onValueChange?.(nextValue as T)}
        disabled={disabled}
        className={className}
        trackClassName={trackClassName}
        trackVariant={trackVariant}
        segmentCount={segmentCount}
        thumbClassName={sliderThumbClassName}
        width={width}
        elastic={elastic}
        fillThickness={fillThickness}
        thumbVariant={mapThumbVariantToMotion(thumbVariant)}
        showValue={showValue}
        valueFormat={valueFormat}
        ariaLabel={ariaLabel}
        animationEngine={animationEngine}
        motion={motion}
        slotProps={slotProps}
        renderThumb={renderThumb}
        marks={marks}
      />
    );
  }

  return (
    <SdkSlider
      value={value}
      defaultValue={defaultValue}
      min={min}
      max={max}
      step={step}
      trackSize={trackSize}
      trackVariant={trackVariant}
      segmentCount={segmentCount}
      thumbVariant={thumbVariant}
      fillThickness={fillThickness}
      disabled={disabled}
      className={className}
      animationEngine={animationEngine}
      motion={motion}
      ariaLabel={ariaLabel}
      trackClassName={trackClassName}
      sliderThumbClassName={sliderThumbClassName}
      showValue={showValue}
      valueFormat={valueFormat}
      slotProps={slotProps}
      renderThumb={renderThumb}
      marks={marks}
      detents={detents}
      detentPull={detentPull}
      // onValueChange and other SliderPrimitive.Slider props go through ...baseProps
      {...baseProps}
      style={{ width, ...baseProps.style }}
      onValueChange={(val) => {
        const expectsArray = Array.isArray(value ?? defaultValue);
        const nextValue = expectsArray
          ? Array.isArray(val)
            ? [...val]
            : [val]
          : Array.isArray(val)
            ? (val[0] ?? min)
            : val;
        onValueChange?.(nextValue as T);
      }}
    />
  );
}

export { Slider, MotionSlider };
export type { SliderThumbVariant, SliderSlotProps };
