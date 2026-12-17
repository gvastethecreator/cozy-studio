'use client';

import * as React from 'react';
import { Input as InputPrimitive } from '@ui-sdk/react/input';
import { useFieldControl } from '@ui-sdk/react/field';
import { useFieldInteractionAttributes } from '@/components/ui/field';
import { cva, type VariantProps } from 'class-variance-authority';

import { AppIcon } from '@/components/theme/icon-library';
import type { AnimationEngine } from '@/lib/animation';
import { SelectionFeedback } from '@/lib/animation/selection-feedback';
import { cn } from '@/lib/utils';
import type { MotionPreference } from '@/lib/animation/motion';
import { withMotionStyle } from '@/lib/animation/motion-style';
import { useMotion } from '@/lib/animation/runtime';

/**
 * Instrument input: a recessed well with a `--control-edge` boundary (3:1 on every page surface).
 * Focus draws the theme's outline at once; an error turns the edge destructive. Addons sit inside
 * the same well, so a search field, a prefixed URL, and a copyable token are one component.
 */
const inputVariants = cva(
  [
    'relative w-full min-w-0 rounded-lg text-sm text-foreground outline-hidden',
    'transition-[background-color,box-shadow,border-color,opacity] duration-(--motion-duration-fast) ease-(--motion-ease-out) motion-reduce:transition-none',
    'data-disabled:pointer-events-none data-disabled:cursor-not-allowed data-disabled:opacity-(--disabled-opacity)',
  ].join(' '),
  {
    variants: {
      variant: {
        default:
          'border border-control-edge bg-well shadow-(--well-shadow) hover:border-[color-mix(in_oklab,var(--control-edge),var(--foreground)_12%)]',
        outline:
          'border border-control-edge bg-transparent hover:border-[color-mix(in_oklab,var(--control-edge),var(--foreground)_12%)]',
        // Ghost fields are for inline editing inside a bordered context; they show an edge on hover.
        ghost:
          'border border-transparent bg-transparent hover:border-control-edge hover:bg-foreground/5',
      },
      size: {
        sm: 'min-h-(--control-height-sm) text-[13px]/5',
        default: 'min-h-(--control-height)',
        lg: 'min-h-(--control-height-lg) text-[15px]',
      },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  },
);

const invalidClass = 'border-destructive hover:border-destructive';

// The well draws its own clear action (`onClear`), so the browser's search decorations stay hidden.
const controlClass =
  'bg-transparent aria-invalid:border-destructive placeholder:text-muted-foreground selection:bg-signal/30 file:me-3 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground [font-variant-numeric:tabular-nums] [&::-webkit-search-cancel-button]:hidden [&::-webkit-search-decoration]:hidden';

// On the 4 px grid at density 1: 8, 12 and 16 px.
const PADDING = {
  sm: 'px-[calc(var(--control-padding-x)-0.25rem)]',
  default: 'px-(--control-padding-x)',
  lg: 'px-[calc(var(--control-padding-x)+0.25rem)]',
} as const;

/** A small machined action inside the well: clear, copy, or a caller's trailing button. It is
 * nearly as tall as the well, so its ring draws inside it, clear of the well's own edge. */
const inputActionClass =
  'inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground outline-hidden transition-[translate,scale,color,background-color] duration-(--motion-spring-duration) ease-(--motion-spring) hover:bg-foreground/7 hover:text-foreground focus-visible:outline-(length:--focus-ring-width) focus-visible:outline-solid focus-visible:-outline-offset-(--focus-ring-width) focus-visible:outline-focus-ring motion-safe:active:translate-y-(--interaction-press-translate) motion-safe:active:scale-(--interaction-press-scale) active:duration-(--motion-press-duration) active:ease-(--motion-ease-out) disabled:pointer-events-none disabled:opacity-(--disabled-opacity) motion-reduce:transform-none motion-reduce:translate-none motion-reduce:scale-none motion-reduce:transition-none [&_svg]:size-3.5';

type CopyState = 'idle' | 'copied' | 'error';

export type InputProps = Omit<
  React.ComponentProps<typeof InputPrimitive>,
  'size' | 'value' | 'defaultValue'
> &
  VariantProps<typeof inputVariants> & {
    /** Content at the start of the well: an icon, a prefix such as `https://`, or a unit. */
    value?: React.ComponentProps<'input'>['value'];
    defaultValue?: React.ComponentProps<'input'>['defaultValue'];
    onSelect?: React.ReactEventHandler<HTMLInputElement>;
    leading?: React.ReactNode;
    /** Content at the end of the well: a unit, a shortcut, or an action button. */
    trailing?: React.ReactNode;
    /** Adds a copy button that copies the current value and confirms with the signal light. */
    copy?: boolean;
    copyLabel?: string;
    copiedLabel?: string;
    onCopy?: (value: string) => void;
    onCopyError?: (error: unknown) => void;
    /** Shows a clear button while the value is not empty. The owner clears `value` here. */
    onClear?: () => void;
    clearLabel?: string;
    /** Work is in progress, such as a search. The input stays editable. */
    loading?: boolean;
    loadingLabel?: React.ReactNode;
    /** A message under the well that marks the input invalid. Inside a Field, use FieldError. */
    error?: React.ReactNode;
    /** Classes for the well when addons turn it into a wrapper. `className` stays on the input. */
    containerClassName?: string;
    animationEngine?: AnimationEngine;
    /** This instance's motion: a preset name, a partial config, or `false` for none. */
    motion?: MotionPreference;
  };

function Input({
  className,
  containerClassName,
  variant = 'default',
  size = 'default',
  type,
  leading,
  trailing,
  copy = false,
  copyLabel = 'Copy',
  copiedLabel = 'Copied',
  onCopy,
  onCopyError,
  onClear,
  clearLabel = 'Clear',
  loading = false,
  loadingLabel = 'Loading…',
  error,
  animationEngine,
  motion,
  ref,
  value,
  defaultValue,
  onSelect,
  onChange,
  onInputCapture,
  render,
  'aria-describedby': ariaDescribedBy,
  'aria-invalid': ariaInvalid,
  ...props
}: InputProps) {
  const { motionStyle } = useMotion(motion);
  const field = useFieldControl();
  const fieldAttrs = useFieldInteractionAttributes();
  const fieldInvalid = !!(field?.props({}) as React.AriaAttributes | undefined)?.['aria-invalid'];
  const disabled = props.disabled || field?.disabled;
  const lastChange = React.useRef<Event | null>(null);
  const change = (event: React.FormEvent<HTMLInputElement>) => {
    if (lastChange.current === event.nativeEvent) return;
    lastChange.current = event.nativeEvent;
    onChange?.(event as React.ChangeEvent<HTMLInputElement>);
  };
  const messageId = React.useId();
  const inputRef = React.useRef<HTMLInputElement | null>(null);
  const [copyState, setCopyState] = React.useState<CopyState>('idle');
  const resetRef = React.useRef<number | null>(null);
  const setRefs = React.useCallback(
    (element: HTMLInputElement | null) => {
      inputRef.current = element;
      if (typeof ref === 'function') return ref(element);
      if (ref) ref.current = element;
    },
    [ref],
  );

  React.useEffect(
    () => () => {
      if (resetRef.current !== null) window.clearTimeout(resetRef.current);
    },
    [],
  );

  const resolvedSize = size ?? 'default';
  const message = loading ? loadingLabel : error;
  const invalid = Boolean(error) || ariaInvalid === true || ariaInvalid === 'true' || fieldInvalid;
  const describedBy =
    [ariaDescribedBy, message ? messageId : null].filter(Boolean).join(' ') || undefined;
  const controlledValue = value ?? defaultValue;
  const hasValue = controlledValue == null || String(controlledValue).length > 0;
  const showClear = onClear != null && value != null && hasValue && !props.readOnly;
  const hasTrailing = trailing != null || copy || showClear || loading;
  const wrapped = leading != null || hasTrailing || onClear != null || error != null;

  const copyValue = async () => {
    const text = inputRef.current?.value ?? String(value ?? '');
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopyState('copied');
      onCopy?.(text);
    } catch (copyError) {
      setCopyState('error');
      onCopyError?.(copyError);
    }
    if (resetRef.current !== null) window.clearTimeout(resetRef.current);
    resetRef.current = window.setTimeout(() => setCopyState('idle'), 1600);
  };

  const control = (
    <InputPrimitive
      {...fieldAttrs}
      ref={setRefs}
      type={type}
      aria-describedby={describedBy}
      aria-invalid={invalid ? true : ariaInvalid}
      aria-busy={loading || undefined}
      data-name={wrapped ? 'input-control' : undefined}
      value={value == null ? undefined : String(value)}
      defaultValue={defaultValue == null ? undefined : String(defaultValue)}
      render={
        onSelect
          ? (partProps, state) =>
              typeof render === 'function' ? (
                render({ ...partProps, onSelect }, state)
              ) : React.isValidElement<React.ComponentProps<'input'>>(render) ? (
                React.cloneElement(render, { ...partProps, onSelect })
              ) : (
                <input {...partProps} onSelect={onSelect} />
              )
          : render
      }
      data-variant={wrapped ? undefined : variant}
      data-size={wrapped ? undefined : resolvedSize}
      className={cn(
        controlClass,
        wrapped
          ? 'min-w-0 flex-1 self-stretch outline-hidden'
          : [
              inputVariants({ variant, size }),
              PADDING[resolvedSize],
              'focus-visible:outline-(length:--focus-ring-width) focus-visible:outline-offset-(--focus-ring-offset) focus-visible:outline-focus-ring focus-visible:outline-solid',
              invalid && invalidClass,
            ],
        className,
      )}
      {...props}
      name={field?.name ?? props.name}
      onInputCapture={(event) => {
        onInputCapture?.(event);
        change(event);
      }}
      onChange={change}
    />
  );

  if (!wrapped) return control;

  return (
    <>
      <div
        data-slot="input-well"
        data-variant={variant}
        data-size={resolvedSize}
        data-state={loading ? 'loading' : error ? 'error' : undefined}
        data-disabled={disabled || undefined}
        dir={props.dir}
        className={cn(
          inputVariants({ variant, size }),
          'flex items-center gap-2',
          PADDING[resolvedSize],
          hasTrailing && 'pe-2',
          'has-[[data-name=input-control]:focus-visible]:outline-(length:--focus-ring-width) has-[[data-name=input-control]:focus-visible]:outline-offset-(--focus-ring-offset) has-[[data-name=input-control]:focus-visible]:outline-focus-ring has-[[data-name=input-control]:focus-visible]:outline-solid',
          invalid && invalidClass,
          containerClassName,
        )}
        onPointerDown={(event) => {
          // A press on the well itself, not on a part inside it, focuses the field.
          if (event.target === event.currentTarget) {
            event.preventDefault();
            inputRef.current?.focus();
          }
        }}
        style={withMotionStyle(motionStyle, undefined)}
      >
        {leading != null && (
          <span
            data-slot="input-leading"
            className="flex shrink-0 items-center gap-2 text-muted-foreground [&_svg]:size-4"
          >
            {leading}
          </span>
        )}
        {control}
        {hasTrailing && (
          <span data-slot="input-trailing" className="flex shrink-0 items-center gap-1">
            {loading && (
              <SelectionFeedback
                active
                animationEngine={animationEngine}
                motion={motion}
                className="me-2 block size-[5px] rounded-full bg-signal shadow-[0_0_9px_var(--signal-glow)]"
              />
            )}
            {trailing}
            {showClear && (
              <button
                type="button"
                data-slot="input-clear"
                aria-label={clearLabel}
                disabled={disabled}
                className={inputActionClass}
                onClick={() => {
                  onClear?.();
                  inputRef.current?.focus();
                }}
              >
                <AppIcon name="x" />
              </button>
            )}
            {copy && (
              <button
                type="button"
                data-slot="input-copy"
                data-state={copyState}
                aria-label={copyState === 'copied' ? copiedLabel : copyLabel}
                disabled={disabled || !hasValue}
                className={cn(
                  inputActionClass,
                  'relative',
                  copyState === 'copied' && 'text-signal hover:text-signal',
                  copyState === 'error' && 'text-destructive-text',
                )}
                onClick={copyValue}
              >
                <span className="absolute inset-0 grid place-items-center">
                  <SelectionFeedback
                    active={copyState !== 'copied'}
                    animationEngine={animationEngine}
                    motion={motion}
                    className="grid place-items-center"
                  >
                    <AppIcon name="copy" />
                  </SelectionFeedback>
                </span>
                <span className="absolute inset-0 grid place-items-center">
                  <SelectionFeedback
                    active={copyState === 'copied'}
                    animationEngine={animationEngine}
                    motion={motion}
                    className="grid place-items-center"
                  >
                    <AppIcon name="check" />
                  </SelectionFeedback>
                </span>
                <span className="sr-only" aria-live="polite">
                  {copyState === 'copied' ? copiedLabel : ''}
                </span>
              </button>
            )}
          </span>
        )}
      </div>
      {message ? (
        <p
          id={messageId}
          dir={props.dir}
          data-slot="input-message"
          role={loading ? 'status' : 'alert'}
          className={cn(
            'mt-2 px-0.5',
            loading ? 'text-xs font-medium text-signal-text' : 'text-xs text-destructive-text',
          )}
        >
          {message}
        </p>
      ) : null}
    </>
  );
}

export { Input, inputActionClass, inputVariants };
