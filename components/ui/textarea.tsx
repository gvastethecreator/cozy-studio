'use client';

import * as React from 'react';
import { Textarea as SDKTextarea } from '@ui-sdk/react/textarea';
import { useFieldControl } from '@ui-sdk/react/field';
import { useFieldInteractionAttributes } from '@/components/ui/field';

import { inputVariants } from '@/components/ui/input';
import { cn } from '@/lib/utils';

/**
 * Instrument textarea: the Input well for longer text. It grows with its content
 * (`field-sizing-content`). With `maxLength`, a mono readout counts characters inside the well and
 * turns to the signal color near the limit. It is a UI SDK control, so inside a `Field` the
 * label, description, and error link with no extra wiring.
 */
const TEXTAREA_SIZE = {
  sm: 'min-h-[calc(5rem*var(--density))] px-[calc(var(--control-padding-x)-0.125rem)] py-[calc(var(--control-padding-y)-0.125rem)]',
  default: 'min-h-[calc(6rem*var(--density))] px-(--control-padding-x) py-(--control-padding-y)',
  lg: 'min-h-[calc(8rem*var(--density))] px-[calc(var(--control-padding-x)+0.125rem)] py-[calc(var(--control-padding-y)+0.125rem)]',
} as const;

const invalidClass = 'border-destructive hover:border-destructive';

const controlClass =
  'block field-sizing-content resize-none bg-transparent placeholder:text-muted-foreground selection:bg-signal/30 disabled:cursor-not-allowed';

/** The readout turns to the signal color from this share of `maxLength`. */
const NEAR_LIMIT = 0.9;

export type TextareaProps = Omit<React.ComponentProps<'textarea'>, 'size'> & {
  variant?: 'default' | 'outline' | 'ghost';
  size?: keyof typeof TEXTAREA_SIZE;
  /** Classes for the well when `maxLength` adds the readout. `className` stays on the textarea. */
  containerClassName?: string;
};

function Textarea({
  className,
  containerClassName,
  variant = 'default',
  size = 'default',
  maxLength,
  onChange,
  onInputCapture,
  onSelect,
  onSubmit,
  ref,
  'aria-invalid': ariaInvalid,
  ...props
}: TextareaProps) {
  const field = useFieldControl();
  const fieldAttrs = useFieldInteractionAttributes();
  const [typed, setTyped] = React.useState(() => String(props.defaultValue ?? '').length);
  const textareaRef = React.useRef<HTMLTextAreaElement | null>(null);
  const count = props.value != null ? String(props.value).length : typed;
  const invalid =
    ariaInvalid === true ||
    ariaInvalid === 'true' ||
    !!(field?.props({}) as React.AriaAttributes | undefined)?.['aria-invalid'];
  const counted = maxLength != null;
  const lastChange = React.useRef<Event | null>(null);
  const change = (event: React.FormEvent<HTMLTextAreaElement>) => {
    if (lastChange.current === event.nativeEvent) return;
    lastChange.current = event.nativeEvent;
    setTyped(event.currentTarget.value.length);
    onChange?.(event as React.ChangeEvent<HTMLTextAreaElement>);
  };

  const control = (
    <SDKTextarea
      {...fieldAttrs}
      ref={(element) => {
        textareaRef.current = element;
        if (typeof ref === 'function') return ref(element);
        if (ref) ref.current = element;
      }}
      render={<textarea onSelect={onSelect} onSubmit={onSubmit} />}
      data-name={counted ? 'textarea-control' : undefined}
      data-variant={counted ? undefined : variant}
      data-size={counted ? undefined : size}
      aria-invalid={invalid ? true : ariaInvalid}
      maxLength={maxLength}
      className={cn(
        controlClass,
        counted
          ? 'w-full min-w-0 flex-1 px-0 py-0 outline-hidden'
          : [
              inputVariants({ variant, size }),
              TEXTAREA_SIZE[size],
              'disabled:opacity-(--disabled-opacity)',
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
      value={props.value == null ? undefined : String(props.value)}
      defaultValue={props.defaultValue == null ? undefined : String(props.defaultValue)}
    />
  );

  if (!counted) return control;

  const near = count >= maxLength * NEAR_LIMIT;

  return (
    <div
      data-slot="textarea-well"
      data-variant={variant}
      data-size={size}
      data-disabled={props.disabled || field?.disabled || undefined}
      className={cn(
        inputVariants({ variant, size }),
        TEXTAREA_SIZE[size],
        'flex flex-col gap-2',
        'has-[[data-name=textarea-control]:focus-visible]:outline-(length:--focus-ring-width) has-[[data-name=textarea-control]:focus-visible]:outline-offset-(--focus-ring-offset) has-[[data-name=textarea-control]:focus-visible]:outline-focus-ring has-[[data-name=textarea-control]:focus-visible]:outline-solid',
        invalid && invalidClass,
        containerClassName,
      )}
      onPointerDown={(event) => {
        // A press on the well itself, not on the text, focuses the field.
        if (event.target === event.currentTarget) {
          event.preventDefault();
          textareaRef.current?.focus();
        }
      }}
    >
      {control}
      <span
        data-slot="textarea-count"
        data-state={near ? 'near-limit' : undefined}
        className={cn(
          'self-end font-mono text-xs tabular-nums transition-colors duration-(--motion-duration-fast) ease-(--motion-ease-out) motion-reduce:transition-none',
          near ? 'text-signal-text' : 'text-muted-foreground',
        )}
      >
        {count} / {maxLength}
      </span>
    </div>
  );
}

export { Textarea };
