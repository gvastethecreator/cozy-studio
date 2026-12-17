'use client';

import * as React from 'react';
import * as SheetPrimitive from '@ui-sdk/react/dialog';
import { bindDrag, dispatch, type ChangeDetails } from '@ui-sdk/core';
import { createVelocityTracker, projectDistance } from '@ui-sdk/react/gesture';
import type { SnapPoint } from '@ui-sdk/core/drawer';

import { IconX as Xmark } from '@tabler/icons-react';
import type { AnimationEngine } from '@/lib/animation';
import { useMergedRef, usePopupEntry } from '@/lib/animation/popup-entry';
import { usePortalContainer } from '@/lib/portal-container';
import { t } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { modalSurfaceClass } from '@/components/ui/floating-styles';
import type { MotionPreference } from '@/lib/animation/motion';
import { withMotionStyle } from '@/lib/animation/motion-style';

export type SheetSide = 'top' | 'right' | 'bottom' | 'left';

type SnapReason = 'swipe' | 'handle-press' | 'handle-key' | 'imperative';

type SheetProps = Omit<React.ComponentProps<typeof SheetPrimitive.Dialog>, 'presentation'> & {
  side?: SheetSide;
  snapPoints?: SnapPoint[];
  snapPoint?: SnapPoint | null;
  defaultSnapPoint?: SnapPoint | null;
  onSnapPointChange?: (point: SnapPoint, details: ChangeDetails<SnapReason>) => void;
  snapToSequentialPoints?: boolean;
};

function useSheetState({
  open,
  side = 'right',
  snapPoints,
  snapPoint,
  defaultSnapPoint = snapPoints?.[0],
  onSnapPointChange,
  snapToSequentialPoints = false,
  controller,
  dismissible = true,
  onDismissAttempt,
}: SheetProps) {
  const [ownController] = React.useState(() => SheetPrimitive.createDialogController());
  const [ownSnap, setOwnSnap] = React.useState(defaultSnapPoint);
  const [wasOpen, setWasOpen] = React.useState(Boolean(open));
  if (Boolean(open) !== wasOpen) {
    setWasOpen(Boolean(open));
    if (open) setOwnSnap(defaultSnapPoint);
  }
  const active = snapPoint === undefined ? ownSnap : snapPoint;
  return {
    side,
    points: side === 'bottom' ? snapPoints : undefined,
    active,
    resetSnap: () => setOwnSnap(defaultSnapPoint),
    sequential: snapToSequentialPoints,
    controller: controller ?? ownController,
    dismissible,
    onDismissAttempt,
    changeSnap(point: SnapPoint, reason: SnapReason, event: Event) {
      if (point === active) return;
      const canceled = dispatch(
        { options: () => ({ onSnapPointChange }) },
        'onSnapPointChange',
        point,
        { reason, event },
      );
      if (snapPoint === undefined && !canceled) setOwnSnap(point);
    },
  };
}

const SheetContext = React.createContext<ReturnType<typeof useSheetState> | null>(null);

function Sheet({
  side,
  snapPoints,
  snapPoint,
  defaultSnapPoint,
  onSnapPointChange,
  snapToSequentialPoints,
  controller,
  dismissible,
  onDismissAttempt,
  onOpenChange,
  container,
  ...props
}: SheetProps) {
  const sheet = useSheetState({
    open: props.open,
    side,
    snapPoints,
    snapPoint,
    defaultSnapPoint,
    onSnapPointChange,
    snapToSequentialPoints,
    controller,
    dismissible,
    onDismissAttempt,
  });
  const scopedContainer = usePortalContainer();
  return (
    <SheetContext.Provider value={sheet}>
      <SheetPrimitive.Dialog
        {...props}
        controller={sheet.controller}
        container={container ?? scopedContainer}
        dismissible={dismissible}
        onDismissAttempt={onDismissAttempt}
        onOpenChange={(open, details) => {
          onOpenChange?.(open, details);
          if (open && !details.canceled) sheet.resetSnap();
        }}
      />
    </SheetContext.Provider>
  );
}

function SheetTrigger(props: React.ComponentProps<typeof SheetPrimitive.DialogTrigger>) {
  return <SheetPrimitive.DialogTrigger data-name="sheet-trigger" {...props} />;
}

function SheetClose(props: React.ComponentProps<typeof SheetPrimitive.DialogClose>) {
  return <SheetPrimitive.DialogClose data-name="sheet-close" {...props} />;
}

const popupBySide: Record<SheetSide, string> = {
  right:
    'inset-y-0 right-0 left-auto h-full w-[min(92vw,26rem)] rounded-l-xl [translate:var(--sheet-drag,0px)_0] data-[entry=css]:data-starting-style:[transform:translateX(calc(100%+8px))] data-ending-style:[transform:translateX(calc(100%+8px))]!',
  left: 'inset-y-0 left-0 right-auto h-full w-[min(92vw,26rem)] rounded-r-xl [translate:var(--sheet-drag,0px)_0] data-[entry=css]:data-starting-style:[transform:translateX(calc(-100%-8px))] data-ending-style:[transform:translateX(calc(-100%-8px))]!',
  bottom:
    'inset-x-0 bottom-0 top-auto max-h-[85svh] w-full rounded-t-xl [translate:0_calc(var(--sheet-offset,0px)+var(--sheet-drag,0px))] data-[entry=css]:data-starting-style:[transform:translateY(calc(100%+8px))] data-ending-style:[transform:translateY(calc(100%+8px))]!',
  top: 'inset-x-0 top-0 bottom-auto max-h-[85svh] w-full rounded-b-xl [translate:0_var(--sheet-drag,0px)] data-[entry=css]:data-starting-style:[transform:translateY(calc(-100%-8px))] data-ending-style:[transform:translateY(calc(-100%-8px))]!',
};

function extent(point: SnapPoint, viewport: number, size: number, font: number) {
  const value =
    typeof point === 'number'
      ? point <= 1
        ? point * viewport
        : point
      : point === 'content'
        ? size
        : point.endsWith('%')
          ? (parseFloat(point) / 100) * viewport
          : point.endsWith('rem')
            ? parseFloat(point) * font
            : parseFloat(point);
  return Math.max(0, Math.min(size, value));
}

function useSheetGesture(sheet: NonNullable<React.ContextType<typeof SheetContext>>) {
  const [element, setElement] = React.useState<HTMLDivElement | null>(null);
  const [size, setSize] = React.useState({ panel: 0, viewport: 0, font: 16 });
  const vertical = sheet.side === 'top' || sheet.side === 'bottom';
  const sign = sheet.side === 'left' || sheet.side === 'top' ? -1 : 1;
  React.useLayoutEffect(() => {
    if (!element) return;
    const measure = () => {
      const panel = vertical ? element.offsetHeight : element.offsetWidth;
      if (panel)
        setSize({
          panel,
          viewport: vertical ? window.innerHeight : window.innerWidth,
          font: parseFloat(getComputedStyle(document.documentElement).fontSize),
        });
    };
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    window.addEventListener('resize', measure);
    measure();
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [element, vertical]);
  const points = (sheet.points ?? [])
    .map((value) => ({
      value,
      extent: extent(value, size.viewport, size.panel, size.font),
    }))
    .sort((a, b) => a.extent - b.extent);
  const active = points.find((point) => point.value === sheet.active) ?? points[0];
  const rest = active?.extent ?? size.panel;
  const offset = size.panel - rest;
  const cleanup = React.useRef<(() => void) | undefined>(undefined);
  React.useEffect(() => () => cleanup.current?.(), [element, sheet.side]);
  React.useEffect(() => {
    if (!element) return;
    const clear = () => {
      if (element.hasAttribute('data-closed')) {
        cleanup.current?.();
        element.removeAttribute('data-swiping');
        element.style.removeProperty('--sheet-drag');
      }
    };
    const observer = new MutationObserver(clear);
    observer.observe(element, { attributes: true, attributeFilter: ['data-closed'] });
    return () => observer.disconnect();
  }, [element]);

  const pointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    const panel = event.currentTarget;
    const target = event.target as HTMLElement;
    // A popup opened from the sheet is a layer of its own, inside the panel or, with its own
    // container, outside it: React brings its presses here either way.
    const layer = target.closest('[popover]');
    if (
      event.defaultPrevented ||
      !event.isPrimary ||
      event.button !== 0 ||
      !panel.contains(target) ||
      (layer !== panel && panel.contains(layer)) ||
      target.closest(
        'input, textarea, select, a, [contenteditable], [role=slider], [role=combobox], button:not([data-slot=sheet-handle])',
      )
    )
      return;
    // Touch on the scrollable body belongs to the browser; the handle and header remain drag targets.
    if (
      vertical &&
      event.pointerType !== 'mouse' &&
      target.closest('[data-slot="sheet-body"]') &&
      !target.closest('[data-slot="sheet-header"]')
    )
      return;
    cleanup.current?.();
    const coordinate = (e: PointerEvent) => sign * (vertical ? e.clientY : e.clientX);
    const start = coordinate(event.nativeEvent);
    const velocity = createVelocityTracker();
    velocity.add(event.timeStamp, start);
    let movement = 0;
    const reset = () => {
      panel.removeAttribute('data-swiping');
      panel.style.removeProperty('--sheet-drag');
    };
    cleanup.current = bindDrag(panel, event.nativeEvent, {
      threshold: event.pointerType === 'mouse' ? 4 : 8,
      cancelOnEscape: true,
      onStart: (move) => {
        const along = Math.abs(coordinate(move) - start);
        const cross = vertical
          ? Math.abs(move.clientX - event.clientX)
          : Math.abs(move.clientY - event.clientY);
        if (cross > along) return false;
        panel.setAttribute('data-swiping', '');
        return true;
      },
      onMove: ({ event: move }) => {
        const position = coordinate(move);
        velocity.add(move.timeStamp, position);
        movement = Math.min(rest, Math.max(-(size.panel - rest), position - start));
        panel.style.setProperty('--sheet-drag', `${sign * movement}px`);
      },
      onEnd: (up, canceled) => {
        if (!panel.hasAttribute('data-swiping')) return;
        if (!canceled) {
          const speed = velocity.velocity(up.timeStamp);
          const projected =
            rest - movement - (Math.abs(speed) >= 0.5 ? projectDistance(speed, 0.99) : 0);
          const candidates = [
            { extent: 0, value: null },
            ...(points.length ? points : [{ extent: rest, value: null }]),
          ];
          const index = active ? candidates.findIndex((point) => point.value === active.value) : 1;
          const eligible = sheet.sequential
            ? candidates.slice(Math.max(0, index - 1), index + 2)
            : candidates;
          const next = eligible.reduce((best, point) =>
            Math.abs(point.extent - projected) < Math.abs(best.extent - projected) ? point : best,
          );
          if (next.extent === 0) {
            if (!sheet.dismissible) sheet.onDismissAttempt?.({ reason: 'swipe', event: up });
            else if (sheet.controller.close({ reason: 'swipe', event: up })) {
              panel.removeAttribute('data-swiping');
              // A controlled sheet may stay open: once React has answered, bring it back.
              requestAnimationFrame(() => {
                if (!panel.hasAttribute('data-closed')) reset();
              });
              return;
            }
          } else if (next.value !== null) sheet.changeSnap(next.value, 'swipe', up);
        }
        reset();
      },
    });
  };
  function step(key: string, event: Event) {
    if (!points.length) return;
    const index = active ? points.indexOf(active) : 0;
    const next =
      key === 'Home'
        ? 0
        : key === 'End'
          ? points.length - 1
          : key === 'ArrowDown'
            ? index - 1
            : key === 'ArrowUp'
              ? index + 1
              : (index + 1) % points.length;
    const point = points[Math.max(0, Math.min(points.length - 1, next))];
    if (point)
      sheet.changeSnap(point.value, key === 'click' ? 'handle-press' : 'handle-key', event);
  }
  return { setElement, pointerDown, offset, step };
}

type SheetContentProps = Omit<
  React.ComponentProps<typeof SheetPrimitive.DialogContent<unknown>>,
  'inline'
> & {
  /** Shows the corner close button. Default: true. */
  showCloseButton?: boolean;
  /** Shows the grab handle on top and bottom sheets. Default: true. */
  showHandle?: boolean;
  /**
   * Dims the page behind the sheet. `false` leaves the page undimmed and lets pointer input
   * reach it outside the sheet, for a sheet that edits what stays in view; pair it with
   * `modal={false}` on `Sheet`. Default: true.
   */
  backdrop?: boolean;
  /** Blurs the page behind the scrim. Set false on wide heavy drawers for smooth GPU slides. */
  backdropBlur?: boolean;
  /** Keeps the sheet mounted while it is closed. */
  keepMounted?: boolean;
  /** Runs the entry through this engine. Uses the active global engine when omitted. */
  animationEngine?: AnimationEngine;
  /** This instance's motion: a preset name, a partial config, or `false` for none. */
  motion?: MotionPreference;
};

function SheetContent({
  className,
  children,
  showCloseButton = true,
  showHandle = true,
  backdrop = true,
  backdropBlur = true,
  keepMounted = false,
  container,
  animationEngine,
  motion,
  ref,
  ...props
}: SheetContentProps) {
  const sheet = React.useContext(SheetContext)!;
  const { side } = sheet;
  const gesture = useSheetGesture(sheet);
  const entry = usePopupEntry({
    from: (element) => {
      const distance =
        (side === 'top' || side === 'bottom' ? element.offsetHeight : element.offsetWidth) + 8;
      return side === 'left'
        ? { x: -distance }
        : side === 'right'
          ? { x: distance }
          : side === 'top'
            ? { y: -distance }
            : { y: distance };
    },
    animationEngine,
    motion,
  });
  const refWithEntry = useMergedRef(entry.ref, ref);
  const setRef = useMergedRef<HTMLDivElement>(refWithEntry, gesture.setElement);
  const vertical = side === 'top' || side === 'bottom';
  const panelClass = cn(
    modalSurfaceClass,
    'pointer-events-auto fixed m-0 flex flex-col overflow-hidden border border-(--floating-border) p-(--surface-space) shadow-(--shadow-overlay) outline-hidden select-text',
    'transition-[transform,translate] duration-(--motion-spring-duration) ease-(--motion-spring) data-ending-style:transition-[transform,translate]! data-ending-style:duration-(--motion-duration-fast) data-ending-style:ease-(--motion-ease-out) data-swiping:transition-none data-swiping:select-none',
    'data-[entry=instant]:transition-none! data-[entry=instant]:data-ending-style:[transform:none]! motion-reduce:transition-none!',
    !vertical && 'touch-pan-y',
    sheet.points?.length && 'h-[85svh]',
    popupBySide[side],
  );
  const { onPointerDown, style, ...rest } = props;
  return (
    <>
      {backdrop ? (
        <SheetPrimitive.DialogBackdrop
          data-name="sheet-overlay"
          className={cn(
            'fixed inset-0 bg-(--overlay-color) transition-opacity duration-(--motion-duration-fast) ease-(--motion-ease-out) data-ending-style:opacity-0 data-starting-style:opacity-0 motion-reduce:transition-none',
            backdropBlur && 'backdrop-blur-(--overlay-blur)',
          )}
          style={entry.mode === 'instant' ? { transition: 'none' } : undefined}
        />
      ) : null}
      <SheetPrimitive.DialogContent
        {...rest}
        ref={setRef}
        keepMounted={keepMounted}
        container={container}
        data-name="sheet-content"
        data-side={side}
        data-animation-engine={entry.engine}
        data-entry={entry.mode}
        data-snap-point={sheet.points?.length ? (sheet.active ?? sheet.points[0]) : undefined}
        className={
          typeof className === 'function'
            ? (state) => cn(panelClass, className(state))
            : cn(panelClass, className)
        }
        onPointerDown={(event) => {
          onPointerDown?.(event);
          gesture.pointerDown(event);
        }}
        style={withMotionStyle(
          entry.motionStyle,
          (state: SheetPrimitive.DialogContentState<unknown>) =>
            ({
              ...(typeof style === 'function' ? style(state) : style),
              '--sheet-offset': `${gesture.offset}px`,
            }) as React.CSSProperties,
        )}
      >
        {(state) => (
          <div
            className="flex min-h-0 flex-1 flex-col"
            style={{ maxHeight: 'calc(100% - var(--sheet-offset, 0px))' }}
          >
            {showHandle && vertical ? (
              sheet.points?.length ? (
                <button
                  type="button"
                  aria-label={t('ui.sheet.resize')}
                  data-slot="sheet-handle"
                  onClick={(event) => gesture.step('click', event.nativeEvent)}
                  onKeyDown={(event) => {
                    if (['Home', 'End', 'ArrowUp', 'ArrowDown'].includes(event.key)) {
                      event.preventDefault();
                      gesture.step(event.key, event.nativeEvent);
                    }
                  }}
                  className="mx-auto -mt-3 mb-1 flex h-6 w-12 shrink-0 touch-none items-center justify-center rounded-full before:h-1.5 before:w-10 before:rounded-full before:bg-well before:shadow-(--well-shadow) focus-visible:outline focus-visible:outline-focus-ring"
                />
              ) : (
                <div
                  aria-hidden="true"
                  data-slot="sheet-handle"
                  className={cn(
                    'mx-auto h-1.5 w-10 shrink-0 touch-none rounded-full bg-well shadow-(--well-shadow)',
                    side === 'bottom' ? '-mt-3 mb-3' : 'order-last mt-3 -mb-3',
                  )}
                />
              )
            ) : null}
            <div
              data-slot="sheet-body"
              className="flex min-h-0 flex-1 touch-pan-y flex-col gap-4 overflow-y-auto overscroll-contain"
            >
              {typeof children === 'function' ? children(state) : children}
            </div>
            {showCloseButton ? (
              <SheetClose className="absolute top-3 right-3 flex size-11 touch-manipulation items-center justify-center rounded-md text-muted-foreground outline-hidden transition-[color,background-color] duration-(--motion-duration-fast) ease-(--motion-ease-out) hover:bg-foreground/8 hover:text-foreground focus-visible:outline-(length:--focus-ring-width) focus-visible:outline-offset-(--focus-ring-offset) focus-visible:outline-focus-ring focus-visible:outline-solid active:bg-foreground/12 [&_svg]:size-4">
                <Xmark aria-hidden="true" />
                <span className="sr-only">{t('settings.chrome.close')}</span>
              </SheetClose>
            ) : null}
          </div>
        )}
      </SheetPrimitive.DialogContent>
    </>
  );
}

function SheetHeader({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="sheet-header"
      className={cn('flex touch-none flex-col gap-2 pr-8', className)}
      {...props}
    />
  );
}

function SheetFooter({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="sheet-footer"
      className={cn(
        'mt-auto flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end',
        className,
      )}
      {...props}
    />
  );
}

function SheetTitle({
  className,
  ...props
}: React.ComponentProps<typeof SheetPrimitive.DialogTitle>) {
  return (
    <SheetPrimitive.DialogTitle
      data-name="sheet-title"
      className={
        typeof className === 'function'
          ? (state) =>
              cn(
                'text-lg leading-(--title-leading) font-semibold tracking-(--title-tracking) text-balance',
                className(state),
              )
          : cn(
              'text-lg leading-(--title-leading) font-semibold tracking-(--title-tracking) text-balance',
              className,
            )
      }
      {...props}
    />
  );
}

function SheetDescription({
  className,
  ...props
}: React.ComponentProps<typeof SheetPrimitive.DialogDescription>) {
  return (
    <SheetPrimitive.DialogDescription
      data-name="sheet-description"
      className={
        typeof className === 'function'
          ? (state) => cn('text-sm text-pretty text-muted-foreground', className(state))
          : cn('text-sm text-pretty text-muted-foreground', className)
      }
      {...props}
    />
  );
}

export {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
};
