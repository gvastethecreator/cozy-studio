'use client';

import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { Checkbox as CheckboxPrimitive, CheckboxIndicator } from '@ui-sdk/react/checkbox';
import { renderElement } from '@ui-sdk/react/primitive';
import { useComposedRefs } from '@/lib/compose-refs';
import { useFieldControl } from '@ui-sdk/react/field';

import { AppIcon } from '@/components/theme/icon-library';
import type { AnimationEngine } from '@/lib/animation';
import { SelectionFeedback } from '@/lib/animation/selection-feedback';
import { cn } from '@/lib/utils';
import type { MotionPreference } from '@/lib/animation/motion';
import { withMotionStyle } from '@/lib/animation/motion-style';
import { useMotion } from '@/lib/animation/runtime';

/**
 * Instrument checkbox: a small square well. Checking it lights the well with the signal and a soft
 * glow; the mark enters through the selected engine. Press sinks it like a button.
 */
const checkboxVariants = cva(
  [
    // The box carries a `--control-edge` boundary (3:1 on every page surface); checked, it fills
    // with the signal edge to edge.
    'peer relative grid shrink-0 touch-manipulation place-items-center rounded-sm border-[length:var(--control-edge-size)] border-control-edge text-signal-foreground outline-hidden',
    // Release springs back; press sinks fast (same feel as Button).
    'transition-[translate,scale,box-shadow,background-color,border-color,color] duration-(--motion-spring-duration) ease-(--motion-spring)',
    'motion-safe:active:translate-y-(--interaction-press-translate) motion-safe:active:scale-(--interaction-press-scale) active:duration-(--motion-press-duration) active:ease-(--motion-ease-out)',
    'focus-visible:outline-(length:--focus-ring-width) focus-visible:outline-solid focus-visible:outline-offset-(--focus-ring-offset) focus-visible:outline-focus-ring',
    'not-data-checked:not-data-indeterminate:hover:border-[color-mix(in_oklab,var(--control-edge),var(--foreground)_30%)] not-data-checked:not-data-indeterminate:aria-invalid:border-destructive',
    // One signal says "checked": the fill and its mark. The glow joins them where the theme's State
    // light is "Fill and LED" (`--state-led`).
    'data-checked:border-control-edge data-checked:bg-signal data-checked:shadow-[var(--edge-highlight),0_0_10px_-1px_color-mix(in_oklab,var(--signal-glow)_calc(var(--state-led,0)*100%),transparent)] data-indeterminate:border-control-edge data-indeterminate:bg-signal data-indeterminate:shadow-[var(--edge-highlight),0_0_10px_-1px_color-mix(in_oklab,var(--signal-glow)_calc(var(--state-led,0)*100%),transparent)]',
    'data-disabled:pointer-events-none data-disabled:cursor-not-allowed data-disabled:opacity-(--disabled-opacity)',
    'motion-reduce:transform-none motion-reduce:translate-none motion-reduce:scale-none motion-reduce:transition-none',
  ].join(' '),
  {
    variants: {
      variant: {
        default: 'bg-well shadow-(--well-shadow)',
        outline: 'bg-transparent',
      },
      size: {
        sm: 'size-4 [&_svg]:size-3',
        md: 'size-4.5 [&_svg]:size-3.5',
        lg: 'size-6 rounded-md [&_svg]:size-4',
      },
    },
    defaultVariants: { variant: 'default', size: 'md' },
  },
);

function Checkbox({
  className,
  variant = 'default',
  size = 'md',
  indeterminate = false,
  indicator,
  indeterminateIndicator,
  animationEngine,
  motion,
  uncheckedValue,
  inputRef,
  ref,
  render,
  onCheckedChange,
  ...props
}: Omit<
  React.ComponentProps<typeof CheckboxPrimitive>,
  'checked' | 'defaultChecked' | 'onCheckedChange'
> & {
  checked?: boolean;
  defaultChecked?: boolean;
  onCheckedChange?: (
    checked: boolean,
    details: Parameters<
      NonNullable<React.ComponentProps<typeof CheckboxPrimitive>['onCheckedChange']>
    >[1],
  ) => void;
  indeterminate?: boolean;
  uncheckedValue?: string;
  inputRef?: React.Ref<HTMLInputElement>;
} & VariantProps<typeof checkboxVariants> & {
    /** Replaces the check mark. */
    indicator?: React.ReactNode;
    /** Replaces the mixed-state bar. */
    indeterminateIndicator?: React.ReactNode;
    animationEngine?: AnimationEngine;
    /** This instance's motion: a preset name, a partial config, or `false` for none. */
    motion?: MotionPreference;
  }) {
  const { motionStyle } = useMotion(motion);
  const field = useFieldControl();
  const formName = props.name ?? field?.name;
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
    // The SDK synchronizes its native input from the boolean checked state. Keep our independent
    // mixed property after that synchronization, without changing which value submits.
    const sync = () => {
      input.indeterminate = root.hasAttribute('data-indeterminate');
    };
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(root, {
      attributes: true,
      attributeFilter: ['data-checked', 'data-unchecked', 'data-indeterminate'],
    });
    return () => observer.disconnect();
  });
  return (
    <CheckboxPrimitive
      ref={composedRef}
      onCheckedChange={(checked, details) => onCheckedChange?.(checked === true, details)}
      render={(partProps, state) =>
        renderElement(
          'button',
          {
            ...partProps,
            ...(indeterminate ? { 'aria-checked': 'mixed', 'data-indeterminate': '' } : {}),
          },
          render,
          { ...state, indeterminate: indeterminate || state.indeterminate },
        )
      }
      data-variant={variant}
      data-size={size}
      className={cn(checkboxVariants({ variant, size }), className)}
      {...props}
      style={withMotionStyle(motionStyle, props.style)}
    >
      {(state) => (
        <>
          {uncheckedValue !== undefined && formName && !state.checked && (
            <input
              type="hidden"
              name={formName}
              form={props.form}
              value={uncheckedValue}
              disabled={state.disabled}
            />
          )}
          <CheckboxIndicator
            keepMounted
            className="grid place-content-center"
            render={(indicatorProps, state) => (
              <span {...indicatorProps}>
                <SelectionFeedback
                  active={state.checked || indeterminate || state.indeterminate}
                  animationEngine={animationEngine}
                  motion={motion}
                  className="grid place-items-center"
                >
                  {indeterminate || state.indeterminate
                    ? (indeterminateIndicator ?? (
                        <span className="block h-0.5 w-2.5 rounded-full bg-current" />
                      ))
                    : (indicator ?? <AppIcon name="check" />)}
                </SelectionFeedback>
              </span>
            )}
          />
        </>
      )}
    </CheckboxPrimitive>
  );
}

export { Checkbox, checkboxVariants };
