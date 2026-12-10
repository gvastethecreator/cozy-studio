'use client';

import * as React from 'react';
import {
  Field as SDKField,
  FieldLabel as SDKFieldLabel,
  FieldDescription as SDKFieldDescription,
  FieldError as SDKFieldError,
  FieldSet as SDKFieldSet,
  FieldLegend as SDKFieldLegend,
  FieldGroup as SDKFieldGroup,
  type FieldState as SDKFieldState,
  type ValidityKey,
} from '@ui-sdk/react/field';
import { cva, type VariantProps } from 'class-variance-authority';

import { cn } from '@/lib/utils';
import { Separator } from '@/components/ui/separator';

const fieldVariants = cva(
  'group/field flex w-full gap-(--field-gap) data-disabled:opacity-(--disabled-opacity)',
  {
    variants: {
      orientation: {
        vertical: 'flex-col [&>*:not([popover])]:w-full [&>.sr-only]:w-auto',
        horizontal: [
          'flex-row items-center gap-3',
          '[&>[data-slot=field-label]]:flex-auto',
          'has-[>[data-slot=field-content]]:items-start has-[>[data-slot=field-content]]:[&>[role=checkbox],[role=radio],[role=switch]]:mt-0.5',
        ],
        responsive: [
          'flex-col @md/field-group:flex-row @md/field-group:items-center @md/field-group:gap-4 [&>*:not([popover])]:w-full @md/field-group:[&>*]:w-auto [&>.sr-only]:w-auto',
          '@md/field-group:[&>[data-slot=field-label]]:flex-auto',
          '@md/field-group:has-[>[data-slot=field-content]]:items-start',
        ],
      },
    },
    defaultVariants: { orientation: 'vertical' },
  },
);

type ValidationMode = 'onSubmit' | 'onBlur' | 'onChange';
type ValidationResult = string | string[] | null | void;
type FieldValidationProps = {
  validate?: (
    value: unknown,
    formValues: Record<string, unknown>,
  ) => ValidationResult | Promise<ValidationResult>;
  validationMode?: ValidationMode;
  validationDebounceTime?: number;
  dirty?: boolean;
  touched?: boolean;
  actionsRef?: React.RefObject<{ validate: () => void } | null>;
};

type NativeControl = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
function fieldControls(root: HTMLElement | null): NativeControl[] {
  return Array.from(
    root?.querySelectorAll<NativeControl>('input:not([type=hidden]),textarea,select') ?? [],
  ).filter((control) => control.closest('[data-slot="field"]') === root);
}

function fieldValue(controls: NativeControl[]): unknown {
  const named = controls.filter((control) => control.name);
  const input = named[0] ?? controls[0];
  if (!input) return undefined;
  if (input instanceof HTMLInputElement) {
    if (input.type === 'checkbox') return input.checked;
    if (input.type === 'radio')
      return (
        controls.find((control) => control instanceof HTMLInputElement && control.checked)?.value ??
        null
      );
    if (input.type === 'number') return input.value === '' ? null : input.valueAsNumber;
    const number = input.closest('[data-slot="number-input"]');
    if (number) {
      const canonical = number.querySelector<HTMLInputElement>(
        'input[data-slot="number-input-hidden-input"]',
      );
      const value = canonical?.value ?? input.value;
      return value === '' ? null : Number(value);
    }
  }
  if (input instanceof HTMLSelectElement && input.multiple)
    return Array.from(input.selectedOptions, (option) => option.value);
  return input.value;
}

function formValues(form: HTMLFormElement | null): Record<string, unknown> {
  const values: Record<string, unknown> = {};
  if (!form) return values;
  for (const [name, value] of new FormData(form)) {
    const previous = values[name];
    values[name] =
      previous === undefined
        ? value
        : Array.isArray(previous)
          ? [...previous, value]
          : [previous, value];
  }
  return values;
}

type FieldInteraction = {
  dirty: boolean;
  touched: boolean;
  filled: boolean;
  messages: string[];
  validity: ValidityState | null;
  revealed: boolean;
  invalid: boolean;
};
type FieldState = Omit<SDKFieldState, 'valid'> & {
  dirty: boolean;
  touched: boolean;
  filled: boolean;
  valid: boolean | null;
};
type FieldPartProps<T extends { className?: unknown; style?: unknown; render?: unknown }> = Omit<
  T,
  'className' | 'style' | 'render'
> & {
  className?: string | ((state: FieldState) => string | undefined);
  style?: React.CSSProperties | ((state: FieldState) => React.CSSProperties | undefined);
  render?:
    | React.ReactElement
    | ((props: Record<string, unknown>, state: FieldState) => React.ReactElement);
};
const FieldInteractionContext = React.createContext<FieldInteraction | null>(null);
function interactionAttributes(state: FieldInteraction | null) {
  return {
    'data-dirty': state?.dirty || undefined,
    'data-touched': state?.touched || undefined,
    'data-filled': state?.filled || undefined,
    'data-valid': (state?.revealed && state.validity?.valid && !state.invalid) || undefined,
  };
}

function fieldState(
  state: Partial<SDKFieldState>,
  interaction: FieldInteraction | null,
): FieldState {
  return {
    disabled: state.disabled ?? false,
    required: state.required ?? false,
    focused: state.focused ?? false,
    invalid: state.invalid ?? false,
    dirty: interaction?.dirty ?? false,
    touched: interaction?.touched ?? false,
    filled: interaction?.filled ?? false,
    valid: state.invalid
      ? false
      : state.disabled
        ? null
        : state.valid
          ? true
          : interaction?.revealed && interaction.validity
            ? interaction.validity.valid
            : null,
  };
}

function fieldPartProps(
  state: FieldInteraction | null,
  style: React.CSSProperties | ((state: FieldState) => React.CSSProperties | undefined) | undefined,
  render:
    | React.ReactElement
    | ((props: Record<string, unknown>, state: FieldState) => React.ReactElement)
    | undefined,
) {
  return {
    style:
      typeof style === 'function'
        ? (value: Partial<SDKFieldState>) => style(fieldState(value, state))
        : style,
    render:
      typeof render === 'function'
        ? (props: Record<string, unknown>, value: Partial<SDKFieldState>) =>
            render(props, fieldState(value, state))
        : render,
  };
}

export function useFieldInteractionAttributes() {
  return interactionAttributes(React.useContext(FieldInteractionContext));
}

function Field({
  className,
  style,
  render,
  orientation = 'vertical',
  children,
  validate,
  validationMode = 'onSubmit',
  validationDebounceTime = 0,
  dirty: controlledDirty,
  touched: controlledTouched,
  actionsRef,
  invalid,
  disabled,
  ref,
  ...props
}: FieldPartProps<React.ComponentProps<typeof SDKField>> &
  FieldValidationProps &
  VariantProps<typeof fieldVariants>) {
  const root = React.useRef<HTMLDivElement>(null);
  const initial = React.useRef<unknown>(undefined);
  const timer = React.useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const generation = React.useRef(0);
  const submitted = React.useRef(false);
  const customControl = React.useRef<NativeControl | null>(null);
  const [dirty, setDirty] = React.useState(false);
  const [touched, setTouched] = React.useState(false);
  const [filled, setFilled] = React.useState(false);
  const [messages, setMessages] = React.useState<string[]>([]);
  const [revealed, setRevealed] = React.useState(false);
  const [validity, setValidity] = React.useState<ValidityState | null>(null);
  const validControl = React.useCallback(
    () => fieldControls(root.current).find((control) => control.willValidate),
    [],
  );
  const snapshot = React.useCallback(() => {
    const control = validControl();
    setValidity(
      control
        ? {
            valid: control.validity.valid,
            badInput: control.validity.badInput,
            customError: control.validity.customError,
            patternMismatch: control.validity.patternMismatch,
            rangeOverflow: control.validity.rangeOverflow,
            rangeUnderflow: control.validity.rangeUnderflow,
            stepMismatch: control.validity.stepMismatch,
            tooLong: control.validity.tooLong,
            tooShort: control.validity.tooShort,
            typeMismatch: control.validity.typeMismatch,
            valueMissing: control.validity.valueMissing,
          }
        : null,
    );
  }, [validControl]);
  const getForm = React.useCallback(
    () =>
      fieldControls(root.current).find((input) => input.form)?.form ??
      root.current?.closest('form') ??
      null,
    [],
  );
  const read = React.useCallback(() => fieldValue(fieldControls(root.current)), []);
  const sync = React.useCallback(() => {
    const value = read();
    setDirty(JSON.stringify(value) !== JSON.stringify(initial.current));
    setFilled(
      value !== undefined &&
        value !== null &&
        value !== '' &&
        value !== false &&
        (!Array.isArray(value) || value.length > 0),
    );
  }, [read]);
  const cancel = React.useCallback(() => {
    clearTimeout(timer.current);
    generation.current++;
  }, []);
  const apply = React.useCallback(
    (result: ValidationResult) => {
      const next = (Array.isArray(result) ? result : result ? [result] : []).filter(Boolean);
      const control = validControl();
      if (customControl.current && customControl.current !== control)
        customControl.current.setCustomValidity('');
      if (control && (next.length || customControl.current === control))
        control.setCustomValidity(next.join('\n'));
      customControl.current = next.length ? (control ?? null) : null;
      setMessages(next);
      snapshot();
      return next.length > 0;
    },
    [snapshot, validControl],
  );
  const run = React.useCallback(
    (debounce = false): boolean => {
      cancel();
      if (disabled) return false;
      setRevealed(true);
      if (!validate) {
        snapshot();
        return false;
      }
      const token = generation.current;
      const execute = () => {
        const result = validate(read(), formValues(getForm()));
        if (result instanceof Promise) {
          void result.then(
            (resolved) => {
              if (token === generation.current) apply(resolved);
            },
            () => {},
          );
          return false;
        }
        return token === generation.current && apply(result);
      };
      if (debounce && validationDebounceTime > 0) {
        timer.current = setTimeout(execute, validationDebounceTime);
        return false;
      }
      return execute();
    },
    [apply, cancel, disabled, getForm, read, snapshot, validate, validationDebounceTime],
  );

  React.useImperativeHandle(
    actionsRef,
    () => ({
      validate: () => {
        run();
      },
    }),
    [run],
  );
  React.useLayoutEffect(() => {
    initial.current = read();
    sync();
  }, [read, sync]);
  React.useEffect(() => {
    if (disabled) {
      cancel();
      apply(null);
    }
    return cancel;
  }, [apply, cancel, disabled]);
  const onFieldChange = React.useEffectEvent(() => {
    sync();
    if (revealed) snapshot();
    if (validationMode === 'onChange' || (validationMode === 'onSubmit' && submitted.current))
      run(true);
  });
  const onFieldBlur = React.useEffectEvent((event: FocusEvent) => {
    const node = root.current;
    if (node && event.relatedTarget instanceof Node && node.contains(event.relatedTarget)) return;
    setTouched(true);
    if (validationMode === 'onBlur') run();
  });
  const onFieldSubmit = React.useEffectEvent((event: Event) => {
    submitted.current = true;
    if (run()) {
      event.preventDefault();
      validControl()?.reportValidity();
    }
  });
  const onFieldInvalid = React.useEffectEvent((event: Event, first: boolean) => {
    const node = root.current;
    if (node && event.target instanceof Node && node.contains(event.target)) {
      setRevealed(true);
      snapshot();
    }
    if (first && validationMode === 'onSubmit') run();
  });
  const onFieldReset = React.useEffectEvent(() => {
    cancel();
    apply(null);
    submitted.current = false;
    setRevealed(false);
    setTouched(false);
    queueMicrotask(() => {
      initial.current = read();
      sync();
    });
  });
  React.useEffect(() => {
    const node = root.current;
    const form = getForm();
    if (!node) return () => {};
    let submitAttempt = false;
    const markAttempt = () => {
      if (submitAttempt) return false;
      submitAttempt = true;
      queueMicrotask(() => {
        submitAttempt = false;
      });
      submitted.current = true;
      return true;
    };
    const change = () => onFieldChange();
    const blur = (event: FocusEvent) => onFieldBlur(event);
    const submit = (event: Event) => {
      markAttempt();
      onFieldSubmit(event);
    };
    const invalidEvent = (event: Event) => {
      const first = markAttempt();
      onFieldInvalid(event, first);
    };
    const reset = () => onFieldReset();
    const invalidTarget = form ?? node;
    node.addEventListener('input', change);
    node.addEventListener('change', change);
    node.addEventListener('focusout', blur);
    invalidTarget.addEventListener('invalid', invalidEvent, true);
    if (form) {
      form.addEventListener('submit', submit, true);
      form.addEventListener('reset', reset);
    }
    return () => {
      node.removeEventListener('input', change);
      node.removeEventListener('change', change);
      node.removeEventListener('focusout', blur);
      invalidTarget.removeEventListener('invalid', invalidEvent, true);
      if (form) {
        form.removeEventListener('submit', submit, true);
        form.removeEventListener('reset', reset);
      }
    };
  }, [getForm]);
  const interaction = React.useMemo(
    () => ({
      dirty: controlledDirty ?? dirty,
      touched: controlledTouched ?? touched,
      filled,
      messages,
      validity,
      revealed,
      invalid:
        invalid === true ||
        (!disabled && revealed && validity?.valid === false) ||
        (messages.length > 0 && !disabled),
    }),
    [
      controlledDirty,
      dirty,
      controlledTouched,
      touched,
      filled,
      messages,
      validity,
      revealed,
      invalid,
      disabled,
    ],
  );
  return (
    <FieldInteractionContext.Provider value={interaction}>
      <SDKField
        {...props}
        ref={(element) => {
          root.current = element;
          if (typeof ref === 'function') return ref(element);
          if (ref) ref.current = element;
        }}
        disabled={disabled}
        invalid={
          invalid === true ||
          (!disabled && revealed && validity?.valid === false) ||
          (messages.length > 0 && !disabled)
            ? true
            : undefined
        }
        data-orientation={orientation}
        {...interactionAttributes(interaction)}
        {...fieldPartProps(interaction, style, render)}
        className={(state) =>
          cn(
            fieldVariants({ orientation }),
            typeof className === 'function' ? className(fieldState(state, interaction)) : className,
          )
        }
      >
        {children}
      </SDKField>
    </FieldInteractionContext.Provider>
  );
}

const fieldLabelVariants = cva(
  'flex w-fit items-center gap-2 leading-snug select-none peer-disabled:cursor-not-allowed data-disabled:cursor-not-allowed',
  {
    variants: {
      variant: {
        default: 'text-[13px]/5 font-normal text-foreground',
        muted: 'text-xs text-muted-foreground',
        /** A medium-weight caption, for instrument panels and dense settings. */
        readout: 'text-xs font-normal text-muted-foreground',
      },
    },
    defaultVariants: { variant: 'default' },
  },
);

function FieldLabel({
  className,
  style,
  render,
  variant = 'default',
  ...props
}: FieldPartProps<React.ComponentProps<typeof SDKFieldLabel>> &
  VariantProps<typeof fieldLabelVariants>) {
  const interaction = React.useContext(FieldInteractionContext);
  return (
    <SDKFieldLabel
      {...interactionAttributes(interaction)}
      data-variant={variant}
      {...fieldPartProps(interaction, style, render)}
      className={(state) =>
        cn(
          fieldLabelVariants({ variant }),
          typeof className === 'function' ? className(fieldState(state, interaction)) : className,
        )
      }
      {...props}
    />
  );
}

function FieldDescription({
  className,
  style,
  render,
  ...props
}: FieldPartProps<React.ComponentProps<typeof SDKFieldDescription>>) {
  const interaction = React.useContext(FieldInteractionContext);
  return (
    <SDKFieldDescription
      {...interactionAttributes(interaction)}
      {...fieldPartProps(interaction, style, render)}
      className={(state) =>
        cn(
          'text-xs leading-normal text-pretty text-muted-foreground',
          '[&>a]:underline [&>a]:underline-offset-4 [&>a:hover]:text-foreground',
          typeof className === 'function' ? className(fieldState(state, interaction)) : className,
        )
      }
      {...props}
    />
  );
}

type FieldErrorProps = Omit<FieldPartProps<React.ComponentProps<typeof SDKFieldError>>, 'match'> & {
  match?: boolean | ValidityKey | 'valid';
  errors?: Array<{ message?: string } | undefined>;
};

function FieldError({
  className,
  style,
  render,
  children,
  errors,
  match,
  ...props
}: FieldErrorProps) {
  const interaction = React.useContext(FieldInteractionContext);
  const messages = [...new Set((errors ?? []).map((error) => error?.message).filter(Boolean))];
  const custom = messages.length ? messages : (interaction?.messages ?? []);
  const content =
    children ??
    (custom.length === 1 ? (
      custom[0]
    ) : custom.length > 1 ? (
      <ul className="ms-4 flex list-disc flex-col gap-1">
        {custom.map((message) => (
          <li key={message}>{message}</li>
        ))}
      </ul>
    ) : undefined);
  const nativeMatch =
    typeof match === 'string' && interaction?.revealed
      ? Boolean(interaction.validity?.[match])
      : match === 'valid'
        ? false
        : match;
  if (errors && !messages.length && children == null && match === undefined) return null;
  return (
    <SDKFieldError
      {...interactionAttributes(interaction)}
      match={nativeMatch ?? (children != null || messages.length ? true : undefined)}
      {...fieldPartProps(interaction, style, render)}
      className={(state) =>
        cn(
          'text-xs font-medium text-destructive-text',
          typeof className === 'function' ? className(fieldState(state, interaction)) : className,
        )
      }
      {...props}
    >
      {content}
    </SDKFieldError>
  );
}

function FieldContent({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="field-content"
      className={cn('flex flex-1 flex-col gap-1 leading-snug', className)}
      {...props}
    />
  );
}

function FieldSet({ className, ...props }: React.ComponentProps<typeof SDKFieldSet>) {
  return (
    <SDKFieldSet
      className={cn(
        'flex min-w-0 flex-col gap-(--field-group-gap) has-[>[data-slot=checkbox-group]]:gap-3 has-[>[data-slot=radio-group]]:gap-3',
        className,
      )}
      {...props}
    />
  );
}

function FieldLegend({
  className,
  variant = 'legend',
  ...props
}: React.ComponentProps<typeof SDKFieldLegend> & { variant?: 'legend' | 'label' }) {
  return (
    <SDKFieldLegend
      data-variant={variant}
      className={cn(
        variant === 'legend'
          ? 'text-[15px] font-medium tracking-(--title-tracking) text-balance'
          : 'text-xs font-normal text-muted-foreground',
        className,
      )}
      {...props}
    />
  );
}

function FieldGroup({ className, ...props }: React.ComponentProps<typeof SDKFieldGroup>) {
  return (
    <SDKFieldGroup
      className={cn(
        '@container/field-group flex w-full flex-col gap-(--field-group-gap) [&>[data-slot=field-group]]:gap-[calc(var(--field-group-gap)*0.8)]',
        className,
      )}
      {...props}
    />
  );
}

function FieldSeparator({ children, className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="field-separator"
      data-content={!!children}
      className={cn('relative -my-1 h-5', className)}
      {...props}
    >
      <Separator className="absolute inset-0 top-1/2 opacity-60" />
      {children && (
        <span
          data-slot="field-separator-content"
          className="relative mx-auto block w-fit bg-card px-2 text-xs font-normal text-muted-foreground"
        >
          {children}
        </span>
      )}
    </div>
  );
}

export {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSeparator,
  FieldSet,
  fieldLabelVariants,
};
