'use client';

import * as React from 'react';
import * as SelectPrimitive from '@ui-sdk/react/select';
import { cva, type VariantProps } from 'class-variance-authority';

import { AppIcon } from '@/components/theme/icon-library';
import {
  floatingLabelClass,
  nativePopoverResetClass,
  popupExitScaleClass,
} from '@/components/ui/floating-styles';
import type { AnimationEngine } from '@/lib/animation';
import {
  POPUP_ENTRY_CLASS,
  popupEntryFrom,
  useMergedRef,
  usePopupEntry,
} from '@/lib/animation/popup-entry';
import {
  StaticPopupAnchor,
  StaticPopupFrame,
  staticClass,
  useInStaticPopup,
  useStaticTrigger,
  useStaticFrame,
} from '@/components/ui/static-popup';
import { usePortalContainer } from '@/lib/portal-container';
import { cn } from '@/lib/utils';
import type { MotionPreference } from '@/lib/animation/motion';
import { withMotionStyle } from '@/lib/animation/motion-style';

/**
 * Instrument select: a machined trigger over a UI SDK listbox. The trigger presses like a button
 * and its chevron turns on the shared spring; the list rises on the spring through the selected
 * engine and the chosen row reads from a signal light, not from a check mark.
 */
const selectTriggerVariants = cva(
  [
    // The default and outline triggers carry a `--control-edge` boundary (3:1 on every page
    // surface); depth comes from the shadow.
    'group/select-trigger relative flex min-w-36 touch-manipulation items-center gap-2 rounded-lg border border-transparent text-sm whitespace-nowrap text-foreground outline-hidden select-none',
    // Release springs back; press sinks fast (same feel as Button).
    'origin-(--interaction-transform-origin) transition-[translate,scale,box-shadow,filter,background-color,border-color,color] duration-(--motion-spring-duration) ease-(--motion-spring)',
    'hover:brightness-[1.12] motion-safe:active:translate-y-(--interaction-press-translate) motion-safe:active:scale-(--interaction-press-scale) active:brightness-100 active:duration-(--motion-press-duration) active:ease-(--motion-ease-out)',
    'focus-visible:outline-(length:--focus-ring-width) focus-visible:outline-solid focus-visible:outline-offset-(--focus-ring-offset) focus-visible:outline-focus-ring',
    'aria-invalid:border-destructive',
    'data-disabled:pointer-events-none data-disabled:cursor-not-allowed data-disabled:opacity-(--disabled-opacity)',
    'data-placeholder:text-muted-foreground',
    'motion-reduce:transform-none motion-reduce:translate-none motion-reduce:scale-none motion-reduce:transition-none',
    "[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 [&_svg:not([class*='text-'])]:text-muted-foreground",
  ].join(' '),
  {
    variants: {
      variant: {
        default:
          'border-control-edge bg-[linear-gradient(var(--control-top),var(--control-bottom))] shadow-(--control-shadow) active:shadow-(--control-shadow-press)',
        outline:
          'border-control-edge bg-transparent hover:bg-foreground/5 active:shadow-(--control-shadow-press)',
        // Ghost is for toolbars inside a bordered bar; it has no edge of its own.
        ghost: 'bg-transparent hover:bg-foreground/7 active:bg-foreground/10',
      },
      size: {
        sm: 'min-h-(--control-height-sm) rounded-md px-2 text-[13px]/5',
        default: 'min-h-(--control-height) px-3',
        lg: 'min-h-(--control-height-lg) px-4 text-[15px]',
      },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  },
);

/** The root's value, for the rows of a static first frame (the chosen row is lit and highlighted). */
const StaticSelectValueContext = React.createContext<unknown>(undefined);
type SelectInteraction = 'mouse' | 'touch' | 'pen' | 'keyboard' | '';
type SelectFinalFocus =
  | boolean
  | HTMLElement
  | React.RefObject<HTMLElement | null>
  | ((closeType: SelectInteraction) => void | boolean | HTMLElement | null);
const SelectContext = React.createContext<{
  trigger: React.RefObject<HTMLButtonElement | null>;
  finalFocus: React.RefObject<SelectFinalFocus | undefined>;
  id?: string;
  highlightItemOnHover: boolean;
} | null>(null);

function Select<T = string, Multiple extends boolean | undefined = false>({
  staticFrame = false,
  container,
  items,
  modal = true,
  inputRef,
  id,
  highlightItemOnHover = true,
  onOpenChange,
  onOpenChangeComplete,
  ...props
}: Omit<SelectPrimitive.SelectProps<T, Multiple>, 'items'> & {
  items?: Readonly<NonNullable<SelectPrimitive.SelectProps<T, Multiple>['items']>>;
  inputRef?: React.Ref<HTMLTextAreaElement>;
  id?: string;
  highlightItemOnHover?: boolean;
  /**
   * Shows the open list as an inert static first frame in the pre-rendered page, under its trigger,
   * while the root itself stays closed (`static-popup.tsx`). Set it while the page hydrates, then
   * open the root with the content's `motion={false}`: the live list replaces the frame with no
   * entry.
   */
  staticFrame?: boolean;
}) {
  const scopedContainer = usePortalContainer();
  const trigger = React.useRef<HTMLButtonElement>(null);
  const finalFocus = React.useRef<SelectFinalFocus | undefined>(undefined);
  const closeType = React.useRef<SelectInteraction>('');
  React.useImperativeHandle(
    inputRef,
    () => trigger.current?.nextElementSibling as HTMLTextAreaElement,
    [],
  );
  const context = React.useMemo(
    () => ({ trigger, finalFocus, id, highlightItemOnHover }),
    [id, highlightItemOnHover],
  );
  return (
    <SelectContext.Provider value={context}>
      <StaticSelectValueContext.Provider value={props.value ?? props.defaultValue}>
        <StaticPopupAnchor active={staticFrame}>
          <SelectPrimitive.Select<T, Multiple>
            {...({
              ...props,
              items: items && [...items],
              modal,
              container: container ?? scopedContainer,
              onOpenChange: (next, details) => {
                if (!next) {
                  const event = details.event;
                  closeType.current =
                    event instanceof KeyboardEvent
                      ? 'keyboard'
                      : event instanceof PointerEvent
                        ? ['mouse', 'pen', 'touch'].includes(event.pointerType)
                          ? (event.pointerType as SelectInteraction)
                          : ''
                        : event instanceof MouseEvent
                          ? 'mouse'
                          : '';
                }
                onOpenChange?.(next, details);
              },
              onOpenChangeComplete: (next) => {
                if (!next && trigger.current) {
                  const requested = finalFocus.current;
                  const target =
                    typeof requested === 'function'
                      ? requested(closeType.current)
                      : typeof requested === 'object' && 'current' in requested
                        ? requested.current
                        : requested;
                  const doc = trigger.current.ownerDocument;
                  if (doc.activeElement === trigger.current || doc.activeElement === doc.body) {
                    if (target instanceof HTMLElement) target.focus({ preventScroll: true });
                    else if (
                      target === false ||
                      (typeof requested === 'function' && target === undefined)
                    )
                      trigger.current.blur();
                  }
                }
                onOpenChangeComplete?.(next);
              },
            } as SelectPrimitive.SelectProps<T, Multiple>)}
          />
        </StaticPopupAnchor>
      </StaticSelectValueContext.Provider>
    </SelectContext.Provider>
  );
}

function SelectGroup({ ...props }: React.ComponentProps<typeof SelectPrimitive.SelectGroup>) {
  if (useInStaticPopup()) {
    return (
      <div role="group" data-slot="select-group" className={staticClass(props.className)}>
        {props.children as React.ReactNode}
      </div>
    );
  }
  return <SelectPrimitive.SelectGroup {...props} />;
}

function SelectValue({
  className,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.SelectValue>) {
  return (
    <SelectPrimitive.SelectValue
      className={cn('min-w-0 flex-1 truncate text-start', className)}
      {...props}
    />
  );
}

function SelectTrigger({
  className,
  size = 'default',
  variant = 'default',
  readout,
  children,
  style,
  ref,
  id,
  ...props
}: Omit<React.ComponentProps<typeof SelectPrimitive.SelectTrigger>, 'children'> & {
  children?: React.ReactNode;
} & VariantProps<typeof selectTriggerVariants> & {
    /** A short mono value before the chevron, such as a unit or a count. */
    readout?: React.ReactNode;
  }) {
  const context = React.useContext(SelectContext);
  const ownRef = React.useCallback(
    (node: HTMLButtonElement | null) => {
      if (context) context.trigger.current = node;
      return () => {
        if (context?.trigger.current === node) context.trigger.current = null;
      };
    },
    [context?.trigger],
  );
  return (
    <SelectPrimitive.SelectTrigger
      ref={useMergedRef(ownRef, ref)}
      id={id ?? context?.id}
      {...useStaticTrigger(style)}
      data-size={size}
      data-variant={variant}
      className={cn(selectTriggerVariants({ variant, size }), className)}
      {...props}
    >
      {children}
      {readout != null && (
        <span
          data-slot="select-readout"
          className="shrink-0 font-mono text-2xs text-muted-foreground tabular-nums"
        >
          {readout}
        </span>
      )}
      <span className="flex shrink-0">
        <AppIcon
          name="chevron-down"
          className="transition-transform duration-(--motion-spring-duration) ease-(--motion-spring) group-data-open/select-trigger:rotate-180 motion-reduce:transition-none"
        />
      </span>
    </SelectPrimitive.SelectTrigger>
  );
}

// The popup holds the available height and the list scrolls inside it, so UI SDK's scroll arrows
// stay at the popup's ends instead of moving with the rows.
const SELECT_POPUP_CLASS =
  'relative flex max-h-[var(--select-available-height,var(--available-height))] flex-col max-w-(--available-width) min-w-[max(9rem,var(--anchor-width))] origin-(--transform-origin) transform-gpu overflow-hidden rounded-xl border-transparent bg-floating bg-(image:--surface-card-gradient) text-popover-foreground shadow-(--shadow-overlay) outline-hidden backdrop-blur-(--floating-blur) [contain:paint] backface-hidden in-data-[theme-material=glass]:backdrop-blur-(--surface-blur)';
const SELECT_LIST_CLASS =
  'max-h-[var(--select-available-height,var(--available-height))] min-h-0 shrink overflow-x-hidden overflow-y-auto scroll-py-6 p-1';

function SelectContent({
  className,
  children,
  align = 'center',
  side = 'bottom',
  sideOffset = 6,
  alignItemWithTrigger = false,
  finalFocus,
  onPointerMoveCapture,
  onPointerOverCapture,
  onKeyDown,
  animationEngine,
  motion,
  ref,
  ...props
}: Omit<React.ComponentProps<typeof SelectPrimitive.SelectContent>, 'children'> & {
  children?: React.ReactNode;
  finalFocus?: SelectFinalFocus;
  animationEngine?: AnimationEngine;
  /** This instance's motion: a preset name, a partial config, or `false` for none. */
  motion?: MotionPreference;
}) {
  const context = React.useContext(SelectContext);
  React.useLayoutEffect(() => {
    if (context) context.finalFocus.current = finalFocus;
  }, [context?.finalFocus, finalFocus]);
  const entry = usePopupEntry({
    from: popupEntryFrom,
    animationEngine,
    motion,
  });
  const popupRef = useMergedRef<HTMLDivElement>(entry.ref, ref);

  if (useStaticFrame()) {
    return (
      <StaticPopupFrame
        side={side === 'start' ? 'left' : side === 'end' ? 'right' : side}
        align={align}
        sideOffset={sideOffset}
        matchAnchorWidth
        className="isolate"
      >
        <div
          data-slot="select-content"
          data-side={side}
          data-align={align}
          data-open=""
          data-entry="instant"
          className={cn(
            SELECT_POPUP_CLASS,
            POPUP_ENTRY_CLASS,
            popupExitScaleClass,
            staticClass(className),
          )}
        >
          <div role="listbox" className={SELECT_LIST_CLASS}>
            {children}
          </div>
        </div>
      </StaticPopupFrame>
    );
  }

  return (
    <SelectPrimitive.SelectContent
      align={align}
      side={side}
      sideOffset={sideOffset}
      alignItemWithTrigger={alignItemWithTrigger}
      ref={popupRef}
      data-animation-engine={entry.engine}
      data-entry={entry.mode}
      className={cn(
        nativePopoverResetClass,
        SELECT_POPUP_CLASS,
        '[--select-available-height:var(--available-height)]',
        POPUP_ENTRY_CLASS,
        popupExitScaleClass,
        className,
      )}
      {...props}
      onPointerMoveCapture={(event) => {
        onPointerMoveCapture?.(event);
        if (context?.highlightItemOnHover === false) event.stopPropagation();
      }}
      onPointerOverCapture={(event) => {
        onPointerOverCapture?.(event);
        if (context?.highlightItemOnHover === false) event.stopPropagation();
      }}
      onKeyDown={(event) => {
        onKeyDown?.(event);
        // With `items`, UI SDK moves the highlight but leaves the list where it was. The list's
        // scroll padding keeps the row clear of the arrows.
        const popup = event.currentTarget;
        requestAnimationFrame(() =>
          popup
            .querySelector('[role=option][data-highlighted]')
            ?.scrollIntoView({ block: 'nearest' }),
        );
      }}
      style={withMotionStyle(entry.motionStyle, props.style)}
    >
      <SelectScrollUpButton />
      <SelectPrimitive.SelectList className={SELECT_LIST_CLASS}>
        {children}
      </SelectPrimitive.SelectList>
      <SelectScrollDownButton />
    </SelectPrimitive.SelectContent>
  );
}

function SelectLabel({
  className,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.SelectGroupLabel>) {
  if (useInStaticPopup()) {
    return (
      <div
        data-slot="select-group-label"
        className={cn(floatingLabelClass, staticClass(className))}
      >
        {props.children as React.ReactNode}
      </div>
    );
  }
  return (
    <SelectPrimitive.SelectGroupLabel className={cn(floatingLabelClass, className)} {...props} />
  );
}

function SelectItem({
  className,
  children,
  value = null,
  ...props
}: Omit<React.ComponentProps<typeof SelectPrimitive.SelectItem>, 'children' | 'value'> & {
  children?: React.ReactNode;
  value?: unknown;
}) {
  const rootValue = React.useContext(StaticSelectValueContext);
  const light = (
    <span aria-hidden="true" data-slot="select-item-light" className={SELECT_ITEM_LIGHT_CLASS} />
  );
  if (useInStaticPopup()) {
    // The list opens with its chosen row highlighted (UI SDK highlights the selected item).
    const chosen = rootValue !== undefined && rootValue === value;
    return (
      <div
        data-slot="select-item"
        data-selected={chosen ? '' : undefined}
        data-highlighted={chosen ? '' : undefined}
        data-disabled={props.disabled ? '' : undefined}
        className={cn(SELECT_ITEM_CLASS, staticClass(className))}
      >
        {light}
        <div className="min-w-0 flex-1 truncate">{children as React.ReactNode}</div>
      </div>
    );
  }
  return (
    <SelectPrimitive.SelectItem
      value={value}
      className={cn(SELECT_ITEM_CLASS, className)}
      {...props}
    >
      {light}
      <SelectPrimitive.SelectItemText className="min-w-0 flex-1 truncate">
        {children}
      </SelectPrimitive.SelectItemText>
    </SelectPrimitive.SelectItem>
  );
}

const SELECT_ITEM_CLASS =
  "group/item relative flex w-full cursor-default items-center gap-2 rounded-md px-2 py-2 text-[13px]/5 outline-hidden select-none data-disabled:pointer-events-none data-disabled:opacity-[calc(var(--disabled-opacity)*0.9)] data-highlighted:bg-foreground/7 data-selected:bg-accent-tint data-selected:font-semibold [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 [&_svg:not([class*='text-'])]:text-muted-foreground";
const SELECT_ITEM_LIGHT_CLASS =
  'size-[5px] shrink-0 rounded-full bg-signal opacity-15 transition-[opacity,box-shadow] duration-(--motion-duration-fast) ease-(--motion-ease-out) group-data-selected/item:opacity-100 group-data-selected/item:shadow-[0_0_9px_var(--signal-glow)] motion-reduce:transition-none';

function SelectSeparator({
  className,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.SelectSeparator>) {
  if (useInStaticPopup()) {
    return (
      <div
        data-slot="select-separator"
        className={cn(SELECT_SEPARATOR_CLASS, staticClass(className))}
      />
    );
  }
  return (
    <SelectPrimitive.SelectSeparator className={cn(SELECT_SEPARATOR_CLASS, className)} {...props} />
  );
}

const SELECT_SEPARATOR_CLASS = 'pointer-events-none -mx-1 my-1 h-(--border-size) bg-border/50';
// UI SDK shows an arrow only while there is more to scroll. It floats over the end of the list: in
// the flow it would resize the list and clip the option just scrolled to.
const SELECT_ARROW_CLASS =
  'absolute inset-x-0 z-10 flex cursor-default items-center justify-center bg-floating py-1 text-muted-foreground';

function SelectScrollUpButton({
  className,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.SelectScrollUpArrow>) {
  return (
    <SelectPrimitive.SelectScrollUpArrow
      className={cn(SELECT_ARROW_CLASS, 'top-0', className)}
      {...props}
    >
      <AppIcon name="chevron-up" className="size-4" />
    </SelectPrimitive.SelectScrollUpArrow>
  );
}

function SelectScrollDownButton({
  className,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.SelectScrollDownArrow>) {
  return (
    <SelectPrimitive.SelectScrollDownArrow
      className={cn(SELECT_ARROW_CLASS, 'bottom-0', className)}
      {...props}
    >
      <AppIcon name="chevron-down" className="size-4" />
    </SelectPrimitive.SelectScrollDownArrow>
  );
}

export {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectScrollDownButton,
  SelectScrollUpButton,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
  selectTriggerVariants,
};
