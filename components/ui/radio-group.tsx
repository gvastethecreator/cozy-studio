'use client';

import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { Radio, RadioIndicator, RadioGroup as RadioGroupPrimitive } from '@ui-sdk/react/radio';
import { renderElement } from '@ui-sdk/react/primitive';
import { useComposedRefs } from '@/lib/compose-refs';

import {
  dispatchAnimation,
  killEngineTweens,
  useAnimationEngine,
  useEngineRuntimes,
  type AnimationEngine,
} from '@/lib/animation';
import { cn } from '@/lib/utils';
import type { MotionPreference } from '@/lib/animation/motion';
import { withMotionStyle } from '@/lib/animation/motion-style';
import { useMotion } from '@/lib/animation/runtime';

/**
 * Instrument radio: a round well. The chosen item lights a signal LED that springs in through the
 * selected engine; press sinks it like a button.
 */
const radioItemVariants = cva(
  [
    // The ring carries a `--control-edge` boundary (3:1 on every page surface); checked, the edge
    // takes the signal around the lit dot. A 1 px circle never draws one full pixel at device
    // scale 1, so the ring is 1.5 × Border width and keeps the edge's own 3:1.
    'relative grid aspect-square size-4.5 shrink-0 touch-manipulation place-items-center rounded-full border-[length:calc(var(--border-size)*1.5)] border-control-edge outline-hidden',
    // Release springs back; press sinks fast (same feel as Button).
    'transition-[translate,scale,box-shadow,background-color,border-color] duration-(--motion-spring-duration) ease-(--motion-spring)',
    'motion-safe:active:translate-y-(--interaction-press-translate) motion-safe:active:scale-(--interaction-press-scale) active:duration-(--motion-press-duration) active:ease-(--motion-ease-out)',
    'focus-visible:outline-(length:--focus-ring-width) focus-visible:outline-solid focus-visible:outline-offset-(--focus-ring-offset) focus-visible:outline-focus-ring',
    'hover:border-[color-mix(in_oklab,var(--control-edge),var(--foreground)_30%)] aria-invalid:border-destructive data-checked:border-signal',
    'data-disabled:pointer-events-none data-disabled:cursor-not-allowed data-disabled:opacity-(--disabled-opacity)',
    'motion-reduce:transform-none motion-reduce:translate-none motion-reduce:scale-none motion-reduce:transition-none',
  ].join(' '),
  {
    variants: {
      variant: {
        default: 'bg-well shadow-(--well-shadow)',
        outline: 'bg-transparent',
      },
    },
    defaultVariants: { variant: 'default' },
  },
);

function RadioGroup({
  className,
  inputRef,
  ref,
  onValueChange,
  ...props
}: React.ComponentProps<typeof RadioGroupPrimitive> & { inputRef?: React.Ref<HTMLInputElement> }) {
  const rootRef = React.useRef<HTMLDivElement>(null);
  const [, setSelectionRevision] = React.useState(0);
  const composedRef = useComposedRefs(ref, rootRef);
  React.useImperativeHandle(
    inputRef,
    () =>
      (rootRef.current?.querySelector('[data-slot="radio-input"]:checked') ??
        rootRef.current?.querySelector('[data-slot="radio-input"]')) as HTMLInputElement,
  );

  return (
    <RadioGroupPrimitive
      ref={composedRef}
      onValueChange={(value, details) => {
        const radios = rootRef.current?.querySelectorAll<HTMLInputElement>(
          'input[data-slot="radio-input"]',
        );
        const target = Array.from(radios ?? []).find((input) => input.value === value);
        if (
          target?.previousElementSibling?.hasAttribute('data-item-readonly') &&
          (details.reason === 'item-press' || details.reason === 'list-navigation')
        ) {
          details.cancel();
          return;
        }
        onValueChange?.(value, details);
        if (inputRef && !details.canceled) setSelectionRevision((revision) => revision + 1);
      }}
      className={cn('grid gap-3', className)}
      {...props}
    />
  );
}

/** The LED: scales in on the shared spring, out in 150 ms ease-out. Reduced motion is instant. */
function RadioLed({
  checked,
  animationEngine,
  motion,
  ref,
  ...props
}: React.ComponentProps<'span'> & {
  checked: boolean;
  animationEngine?: AnimationEngine;
  /** This instance's motion: a preset name, a partial config, or `false` for none. */
  motion?: MotionPreference;
}) {
  const elementRef = React.useRef<HTMLSpanElement>(null);
  const initializedRef = React.useRef(false);
  const {
    effectiveAnimationEngine,
    reduceMotion,
    motion: timing,
  } = useAnimationEngine(animationEngine, { motion });
  const runtimes = useEngineRuntimes(effectiveAnimationEngine, timing);
  const setRef = React.useCallback(
    (element: HTMLSpanElement | null) => {
      elementRef.current = element;
      if (typeof ref === 'function') return ref(element);
      if (ref) ref.current = element;
    },
    [ref],
  );

  React.useLayoutEffect(() => {
    const element = elementRef.current;
    if (!element) return;
    const instant = !initializedRef.current || reduceMotion;
    initializedRef.current = true;
    killEngineTweens(runtimes, element);
    element.style.transition = 'none';
    // Hold the current frame so an interrupted change continues from where it is. An instant
    // change (the first placement, or reduced motion) jumps to its end, so it reads no style.
    if (!instant) {
      const { transform, opacity } = getComputedStyle(element);
      // Held as scale(n): a singular matrix(0, …) cannot be interpolated by WAAPI or Anime.js.
      const heldScale = Number(/^matrix\(([^,]+)/.exec(transform)?.[1] ?? 1);
      element.style.transform = `scale(${heldScale})`;
      element.style.opacity = opacity;
    }
    dispatchAnimation(
      instant ? 'css' : effectiveAnimationEngine,
      runtimes,
      // Off is scale 0.4 at opacity 0: a scale of 0 is a singular matrix WAAPI cannot interpolate.
      [{ element, props: { scale: checked ? 1 : 0.4, opacity: checked ? 1 : 0 } }],
      instant
        ? { duration: 0 }
        : checked
          ? { ease: 'spring' }
          : { duration: 150, ease: 'ease-out' },
    );
    return () => killEngineTweens(runtimes, element);
  }, [checked, effectiveAnimationEngine, reduceMotion, runtimes]);

  return <span {...props} ref={setRef} data-animation-engine={effectiveAnimationEngine} />;
}

function RadioGroupItem({
  className,
  variant = 'default',
  animationEngine,
  motion,
  inputRef,
  ref,
  readOnly,
  required,
  render,
  ...props
}: React.ComponentProps<typeof Radio> & {
  inputRef?: React.Ref<HTMLInputElement>;
  readOnly?: boolean;
  required?: boolean;
} & VariantProps<typeof radioItemVariants> & {
    animationEngine?: AnimationEngine;
    /** This instance's motion: a preset name, a partial config, or `false` for none. */
    motion?: MotionPreference;
  }) {
  const { motionStyle } = useMotion(motion);
  const rootRef = React.useRef<HTMLButtonElement>(null);
  const composedRef = useComposedRefs(ref, rootRef);
  React.useImperativeHandle(
    inputRef,
    () => rootRef.current?.nextElementSibling as HTMLInputElement,
    [],
  );
  React.useLayoutEffect(() => {
    const root = rootRef.current;
    const input = root?.nextElementSibling;
    if (!root || !(input instanceof HTMLInputElement)) return;
    const sync = () => {
      const required = root.hasAttribute('data-required');
      if (input.required !== required) input.required = required;
    };
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(root, {
      attributes: true,
      attributeFilter: ['data-required', 'data-checked', 'data-unchecked'],
    });
    observer.observe(input, { attributes: true, attributeFilter: ['required'] });
    return () => observer.disconnect();
  }, [required]);

  return (
    <Radio
      ref={composedRef}
      data-name="radio-group-item"
      data-item-readonly={readOnly ? '' : undefined}
      render={(partProps, state) =>
        renderElement(
          'button',
          {
            ...partProps,
            ...(readOnly ? { 'aria-readonly': true, 'data-readonly': '' } : {}),
            ...(required ? { 'data-required': '' } : {}),
          },
          render,
          { ...state, readOnly: readOnly || state.readOnly, required: required || state.required },
        )
      }
      data-variant={variant}
      className={cn(radioItemVariants({ variant }), className)}
      {...props}
      style={withMotionStyle(motionStyle, props.style)}
    >
      <RadioIndicator
        keepMounted
        data-name="radio-group-indicator"
        render={(indicatorProps, state) => (
          <RadioLed
            {...indicatorProps}
            checked={state.checked}
            animationEngine={animationEngine}
            motion={motion}
          />
        )}
        className="block size-[7px] rounded-full bg-signal shadow-[0_0_9px_var(--signal-glow)]"
      />
    </Radio>
  );
}

export { RadioGroup, RadioGroupItem, radioItemVariants };
