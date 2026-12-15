'use client';

import * as React from 'react';
import * as ComboboxPrimitive from '@ui-sdk/react/combobox';
import { cva, type VariantProps } from 'class-variance-authority';

import { AppIcon } from '@/components/theme/icon-library';
import { Button } from '@/components/ui/button';
import { nativePopoverResetClass, popupExitScaleClass } from '@/components/ui/floating-styles';
import { inputActionClass } from '@/components/ui/input';
import { useControllableState } from '@/hooks/use-controllable-state';
import type { AnimationEngine } from '@/lib/animation';
import { POPUP_ENTRY_CLASS, popupEntryFrom, usePopupEntry } from '@/lib/animation/popup-entry';
import { usePortalContainer } from '@/lib/portal-container';
import { cn } from '@/lib/utils';
import type { MotionPreference } from '@/lib/animation/motion';
import { withMotionStyle } from '@/lib/animation/motion-style';
import { useMotion } from '@/lib/animation/runtime';
import { t } from '../../lib/i18n';

export interface ComboboxOption {
  value: string;
  label: string;
  description?: string;
  /** Extra words the filter matches, such as aliases. */
  keywords?: string[];
  disabled?: boolean;
}

type ViewOption = ComboboxOption & { create?: boolean };

/**
 * Instrument combobox: a well with a typed query over a list, on UI SDK Combobox. One component
 * covers single choice, several choices as chips (`multiple`), and free values (`creatable`), so
 * an autocomplete, a multi-select, and a tag input are modes of it. Selection reads from a signal
 * light on each row; chips land on the shared spring through the selected engine.
 */
const comboboxWellVariants = cva(
  [
    'relative flex w-full min-w-0 cursor-text flex-wrap items-center gap-2 rounded-lg text-sm text-foreground',
    'transition-[background-color,box-shadow,opacity] duration-(--motion-duration-fast) ease-(--motion-ease-out) motion-reduce:transition-none',
    'has-[input:focus-visible]:outline-(length:--focus-ring-width) has-[input:focus-visible]:outline-solid has-[input:focus-visible]:outline-offset-(--focus-ring-offset) has-[input:focus-visible]:outline-focus-ring',
    'has-[input:disabled]:pointer-events-none has-[input:disabled]:opacity-(--disabled-opacity)',
  ].join(' '),
  {
    variants: {
      variant: {
        default:
          'bg-well shadow-(--well-shadow) hover:shadow-[var(--well-shadow),inset_0_0_0_var(--border-size)_color-mix(in_oklab,var(--foreground)_calc(9%*var(--border-strength)),transparent)]',
        outline:
          'bg-transparent shadow-[inset_0_0_0_var(--border-size)_color-mix(in_oklab,var(--foreground)_calc(15%*var(--border-strength)),transparent)] hover:shadow-[inset_0_0_0_var(--border-size)_color-mix(in_oklab,var(--foreground)_calc(24%*var(--border-strength)),transparent)]',
      },
      size: {
        sm: 'min-h-(--control-height-sm) px-2 py-1 text-[13px]/5',
        default: 'min-h-(--control-height) px-2 py-1',
        lg: 'min-h-(--control-height-lg) px-3 py-2 text-[15px]',
      },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  },
);

const invalidClass =
  'shadow-[var(--well-shadow),inset_0_0_0_var(--border-size)_color-mix(in_oklab,var(--destructive)_65%,transparent)]';

type ComboboxBaseProps = VariantProps<typeof comboboxWellVariants> & {
  options: ComboboxOption[];
  placeholder?: string;
  /** Content at the start of the well, such as a search icon. */
  leading?: React.ReactNode;
  /** Typed text that matches no option can be added as a new value. */
  creatable?: boolean;
  /** Row text for the new value. Defaults to `Add “query”`. */
  createLabel?: (query: string) => React.ReactNode;
  /** The options are on their way, such as an async search. */
  loading?: boolean;
  loadingLabel?: React.ReactNode;
  /** The options could not load. Shows in the list with a retry when `onRetry` is set. */
  error?: React.ReactNode;
  onRetry?: () => void;
  retryLabel?: string;
  emptyLabel?: React.ReactNode;
  /** Replaces the row content. The selection light stays. */
  renderOption?: (option: ComboboxOption) => React.ReactNode;
  /** A line at the bottom of the list, such as a count or a hint. */
  footer?: React.ReactNode;
  /** `null` turns off the built-in filter, for options that a server already filtered. */
  filter?: ((option: ComboboxOption, query: string) => boolean) | null;
  inputValue?: string;
  defaultInputValue?: string;
  onInputValueChange?: (query: string) => void;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  disabled?: boolean;
  readOnly?: boolean;
  required?: boolean;
  name?: string;
  id?: string;
  clearLabel?: string;
  triggerLabel?: string;
  className?: string;
  popupClassName?: string;
  'aria-label'?: string;
  'aria-labelledby'?: string;
  'aria-describedby'?: string;
  'aria-invalid'?: boolean | 'true' | 'false';
  animationEngine?: AnimationEngine;
  /** This instance's motion: a preset name, a partial config, or `false` for none. */
  motion?: MotionPreference;
};

type ComboboxSingleProps = ComboboxBaseProps & {
  multiple?: false;
  value?: string | null;
  defaultValue?: string | null;
  onValueChange?: (value: string | null) => void;
};

type ComboboxMultipleProps = ComboboxBaseProps & {
  multiple: true;
  value?: string[];
  defaultValue?: string[];
  onValueChange?: (value: string[]) => void;
  /** Most values the field accepts. The input stops adding at this count. */
  maxValues?: number;
};

export type ComboboxProps = ComboboxSingleProps | ComboboxMultipleProps;

function matches(option: ComboboxOption, query: string) {
  const haystack = [option.label, option.value, option.description, ...(option.keywords ?? [])]
    .join(' ')
    .toLocaleLowerCase();
  return query
    .toLocaleLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((term) => haystack.includes(term));
}

function ComboboxChip({
  option,
  animationEngine,
  motion,
}: {
  option: ComboboxOption;
  animationEngine?: AnimationEngine;
  /** This instance's motion: a preset name, a partial config, or `false` for none. */
  motion?: MotionPreference;
}) {
  const entry = usePopupEntry({
    from: { opacity: 0, scale: 0.9 },
    startingStyle: false,
    animationEngine,
    motion,
  });
  return (
    <ComboboxPrimitive.ComboboxChip
      ref={entry.ref}
      value={option}
      data-animation-engine={entry.engine}
      aria-label={option.label}
      className="flex h-6 max-w-full cursor-default items-center gap-1 rounded-md bg-[linear-gradient(var(--control-top),var(--control-bottom))] ps-2 pe-0.5 text-xs font-medium text-foreground shadow-(--control-shadow) outline-hidden data-highlighted:outline-(length:--focus-ring-width) data-highlighted:outline-offset-1 data-highlighted:outline-focus-ring data-highlighted:outline-solid"
    >
      <span className="truncate">{option.label}</span>
      <ComboboxPrimitive.ComboboxChipRemove
        aria-label={t('ui.combobox.removeOption', { label: option.label })}
        className="inline-flex size-5 items-center justify-center rounded-sm text-muted-foreground transition-colors duration-(--motion-duration-fast) ease-(--motion-ease-out) hover:bg-foreground/10 hover:text-foreground [&_svg]:size-3"
      >
        <AppIcon name="x" />
      </ComboboxPrimitive.ComboboxChipRemove>
    </ComboboxPrimitive.ComboboxChip>
  );
}

function Combobox(props: ComboboxProps) {
  const {
    options,
    placeholder,
    leading,
    creatable = false,
    createLabel = (query) => <>{t('ui.combobox.add', { query })}</>,
    loading = false,
    loadingLabel = t('ui.combobox.loading'),
    error,
    onRetry,
    retryLabel = t('library.retry'),
    emptyLabel = t('ui.combobox.empty'),
    renderOption,
    footer,
    filter,
    inputValue,
    defaultInputValue = '',
    onInputValueChange,
    open,
    defaultOpen,
    onOpenChange,
    disabled,
    readOnly,
    required,
    name,
    id,
    clearLabel = t('workspaces.clear'),
    triggerLabel = t('ui.combobox.showOptions'),
    variant = 'default',
    size = 'default',
    className,
    popupClassName,
    'aria-label': ariaLabel,
    'aria-labelledby': ariaLabelledBy,
    'aria-describedby': ariaDescribedBy,
    'aria-invalid': ariaInvalid,
    animationEngine,
    motion,
  } = props;
  const multiple = props.multiple === true;
  const maxValues = props.multiple === true ? props.maxValues : undefined;

  const [query, setQuery] = useControllableState({
    prop: inputValue,
    defaultProp: defaultInputValue,
    onChange: onInputValueChange,
    caller: 'Combobox(inputValue)',
  });
  const [single, setSingle] = useControllableState<string | null>({
    prop: multiple ? undefined : (props.value as string | null | undefined),
    defaultProp: multiple ? null : ((props.defaultValue as string | null | undefined) ?? null),
    onChange: multiple
      ? undefined
      : (props.onValueChange as ((value: string | null) => void) | undefined),
    caller: 'Combobox(value)',
  });
  const [many, setMany] = useControllableState<string[]>({
    prop: multiple ? (props.value as string[] | undefined) : undefined,
    defaultProp: multiple ? ((props.defaultValue as string[] | undefined) ?? []) : [],
    onChange: multiple
      ? (props.onValueChange as ((value: string[]) => void) | undefined)
      : undefined,
    caller: 'Combobox(values)',
  });
  const [created, setCreated] = React.useState<ComboboxOption[]>([]);

  // Known options plus values the field holds that no option lists, such as created tags.
  const known = React.useMemo(() => {
    const map = new Map<string, ComboboxOption>();
    for (const option of [...options, ...created]) map.set(option.value, option);
    for (const value of multiple ? many : single ? [single] : []) {
      if (!map.has(value)) map.set(value, { value, label: value });
    }
    return map;
  }, [created, many, multiple, options, single]);

  const selected = multiple
    ? many.map((value) => known.get(value)!)
    : single
      ? (known.get(single) ?? null)
      : null;
  const atLimit = maxValues !== undefined && many.length >= maxValues;

  const trimmed = query.trim();
  const showsSelection =
    !multiple && selected && !Array.isArray(selected) && trimmed === selected.label;
  const viewItems = React.useMemo<ViewOption[]>(() => {
    if (loading || error) return [];
    const pool = [...known.values()];
    const filtered =
      filter === null || showsSelection || !trimmed
        ? pool
        : pool.filter((option) => (filter ? filter(option, trimmed) : matches(option, trimmed)));
    const exact = pool.some(
      (option) => option.label.toLocaleLowerCase() === trimmed.toLocaleLowerCase(),
    );
    if (creatable && trimmed && !exact && !atLimit) {
      return [...filtered, { value: trimmed, label: trimmed, create: true }];
    }
    return filtered;
  }, [atLimit, creatable, error, filter, known, loading, showsSelection, trimmed]);

  const commitCreated = (option: ViewOption) => {
    if (!option.create) return option.value;
    setCreated((current) =>
      current.some((item) => item.value === option.value)
        ? current
        : [...current, { value: option.value, label: option.label }],
    );
    return option.value;
  };

  const invalid = Boolean(error) || ariaInvalid === true || ariaInvalid === 'true';
  const popupEntry = usePopupEntry({
    from: popupEntryFrom,
    animationEngine,
    motion,
  });

  const rootProps = {
    items: viewItems.map((option) => ({
      value: option,
      label: option.label,
      disabled: option.disabled,
    })),
    filter: false as const,
    autoHighlight: true as const,
    status: (loading ? 'loading' : error ? 'error' : 'idle') as 'loading' | 'error' | 'idle',
    query,
    onQueryChange: (next: string) => setQuery(next),
    open,
    defaultOpen,
    onOpenChange: onOpenChange ? (next: boolean) => onOpenChange(next) : undefined,
    disabled,
    readOnly,
    required,
    name,
    itemToLabel: (option: ViewOption) => option.label,
    itemToValue: (option: ViewOption) => option.value,
    isItemEqualToValue: (a: ViewOption, b: ViewOption) => a.value === b.value,
  };

  const input = (
    <ComboboxPrimitive.ComboboxInput
      id={id}
      placeholder={multiple && many.length > 0 ? undefined : placeholder}
      aria-label={ariaLabel}
      aria-labelledby={ariaLabelledBy}
      aria-describedby={ariaDescribedBy}
      aria-invalid={invalid || undefined}
      aria-busy={loading || undefined}
      className="h-7 min-w-16 flex-1 bg-transparent px-1 outline-hidden placeholder:text-muted-foreground"
    />
  );

  const { motionStyle } = useMotion(motion);
  const portalContainer = usePortalContainer();
  const wellRef = React.useRef<HTMLDivElement>(null);
  const wellAnchor = React.useMemo(
    () => ({
      getBoundingClientRect: () => wellRef.current?.getBoundingClientRect() ?? new DOMRect(),
    }),
    [],
  );
  const well = (
    <div
      ref={wellRef}
      data-slot="combobox"
      data-variant={variant}
      data-size={size}
      data-state={loading ? 'loading' : error ? 'error' : undefined}
      className={cn(comboboxWellVariants({ variant, size }), invalid && invalidClass, className)}
      style={withMotionStyle(motionStyle, undefined)}
    >
      {leading != null && (
        <span
          data-slot="combobox-leading"
          className="ms-0.5 flex shrink-0 items-center text-muted-foreground [&_svg]:size-4"
        >
          {leading}
        </span>
      )}
      {multiple ? (
        <ComboboxPrimitive.ComboboxChips
          aria-label={many.length > 0 ? t('ui.combobox.selectedValues') : undefined}
          className="flex min-w-0 flex-1 flex-wrap items-center gap-1"
        >
          {(selected as ComboboxOption[]).map((option) => (
            <ComboboxChip
              key={option.value}
              option={option}
              animationEngine={animationEngine}
              motion={motion}
            />
          ))}
          {input}
        </ComboboxPrimitive.ComboboxChips>
      ) : (
        input
      )}
      <span className="flex shrink-0 items-center gap-0.5 self-center">
        {loading && (
          <span
            aria-hidden="true"
            className="me-2 block size-[5px] rounded-full bg-signal shadow-[0_0_9px_var(--signal-glow)]"
          />
        )}
        {!multiple && (
          <ComboboxPrimitive.ComboboxClear aria-label={clearLabel} className={inputActionClass}>
            <AppIcon name="x" />
          </ComboboxPrimitive.ComboboxClear>
        )}
        <ComboboxPrimitive.ComboboxTrigger
          aria-label={triggerLabel}
          className={cn(inputActionClass, 'group/trigger')}
        >
          <AppIcon
            name="chevron-down"
            className="transition-transform duration-(--motion-spring-duration) ease-(--motion-spring) group-data-open/trigger:rotate-180 motion-reduce:transition-none"
          />
        </ComboboxPrimitive.ComboboxTrigger>
      </span>
    </div>
  );

  const popup = (
    <ComboboxPrimitive.ComboboxContent
      sideOffset={6}
      anchor={wellAnchor}
      container={portalContainer}
      ref={popupEntry.ref}
      data-name="combobox-popup"
      data-entry={popupEntry.mode}
      style={withMotionStyle(popupEntry.motionStyle, undefined)}
      data-animation-engine={popupEntry.engine}
      className={cn(
        nativePopoverResetClass,
        '[--combobox-available-height:var(--available-height)]',
        'w-(--anchor-width) max-w-(--available-width) min-w-48 origin-(--transform-origin) overflow-hidden rounded-xl bg-floating bg-(image:--surface-card-gradient) text-popover-foreground shadow-(--shadow-overlay) outline-hidden backdrop-blur-(--floating-blur) in-data-[theme-material=glass]:backdrop-blur-(--surface-blur)',
        POPUP_ENTRY_CLASS,
        popupExitScaleClass,
        popupClassName,
      )}
    >
      {loading || error ? (
        <ComboboxPrimitive.ComboboxStatus className="flex items-center justify-between gap-3 px-3 py-3">
          {loading ? (
            <span className="flex items-center gap-2 text-xs font-medium text-signal-text">
              <span
                aria-hidden="true"
                className="size-[5px] rounded-full bg-signal shadow-[0_0_9px_var(--signal-glow)]"
              />
              {loadingLabel}
            </span>
          ) : (
            <>
              <span className="text-xs text-destructive-text">{error}</span>
              {onRetry && (
                <Button size="xs" variant="secondary" onClick={onRetry}>
                  {retryLabel}
                </Button>
              )}
            </>
          )}
        </ComboboxPrimitive.ComboboxStatus>
      ) : (
        <>
          <ComboboxPrimitive.ComboboxEmpty className="px-3 py-3 text-xs text-muted-foreground empty:hidden empty:p-0">
            {emptyLabel}
          </ComboboxPrimitive.ComboboxEmpty>
          <ComboboxPrimitive.ComboboxList className="max-h-[min(18rem,var(--combobox-available-height))] scroll-py-1 overflow-y-auto overscroll-contain p-1 data-empty:p-0">
            {viewItems.map((option) => (
              <ComboboxPrimitive.ComboboxItem
                key={option.create ? `create:${option.value}` : option.value}
                value={option}
                disabled={option.disabled}
                data-create={option.create || undefined}
                className="group/item relative flex cursor-default items-start gap-2 rounded-md px-2 py-2 text-[13px]/5 outline-hidden select-none data-disabled:opacity-[calc(var(--disabled-opacity)*0.9)] data-highlighted:bg-foreground/7 data-selected:bg-accent-tint data-selected:font-semibold"
              >
                {option.create ? (
                  <span
                    aria-hidden="true"
                    className="mt-0.5 flex size-[5px] shrink-0 translate-y-1 rounded-full bg-foreground/30"
                  />
                ) : (
                  <span
                    aria-hidden="true"
                    data-slot="combobox-item-light"
                    className="mt-0.5 size-[5px] shrink-0 translate-y-1 rounded-full bg-signal opacity-15 transition-[opacity,box-shadow] duration-(--motion-duration-fast) ease-(--motion-ease-out) group-data-selected/item:opacity-100 group-data-selected/item:shadow-[0_0_9px_var(--signal-glow)] motion-reduce:transition-none"
                  />
                )}
                <span className="min-w-0 flex-1">
                  {option.create ? (
                    <span className="text-muted-foreground">{createLabel(option.label)}</span>
                  ) : renderOption ? (
                    renderOption(option)
                  ) : (
                    <>
                      <span className="block truncate font-medium">{option.label}</span>
                      {option.description && (
                        <span className="mt-0.5 block text-xs text-muted-foreground">
                          {option.description}
                        </span>
                      )}
                    </>
                  )}
                </span>
              </ComboboxPrimitive.ComboboxItem>
            ))}
          </ComboboxPrimitive.ComboboxList>
        </>
      )}
      {footer != null && (
        <div
          data-slot="combobox-footer"
          className="border-t border-border/50 px-3 py-2 text-xs font-medium text-muted-foreground"
        >
          {footer}
        </div>
      )}
    </ComboboxPrimitive.ComboboxContent>
  );

  if (multiple) {
    return (
      <ComboboxPrimitive.Combobox<ViewOption, true>
        {...rootProps}
        multiple
        value={selected as ViewOption[]}
        onValueChange={(next: ViewOption[]) => {
          const values = next.map(commitCreated);
          setMany(maxValues !== undefined ? values.slice(0, maxValues) : values);
          setQuery('');
        }}
      >
        {well}
        {popup}
      </ComboboxPrimitive.Combobox>
    );
  }

  return (
    <ComboboxPrimitive.Combobox
      {...rootProps}
      value={selected as ViewOption | null}
      onValueChange={(next: ViewOption | null) => {
        setSingle(next ? commitCreated(next) : null);
      }}
    >
      {well}
      {popup}
    </ComboboxPrimitive.Combobox>
  );
}

export { Combobox, comboboxWellVariants };
