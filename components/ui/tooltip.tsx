import * as React from 'react';
import { flushSync } from 'react-dom';
import type { Anchor } from '@ui-sdk/core';
import * as TooltipPrimitive from '@ui-sdk/react/tooltip';

import {
  floatingAnimatedPanelClass,
  floatingSurfaceClass,
  nativePopoverResetClass,
} from '@/components/ui/floating-styles';
import {
  customCollisionClass,
  PopupAnchorContext,
  useCustomCollisionPlacement,
  type CollisionAvoidance,
} from '@/components/ui/popup-placement';
import type { AnimationEngine } from '@/lib/animation';
import { anchoredEntryPose, useMergedRef, usePopupEntry } from '@/lib/animation/popup-entry';
import { usePortalContainer } from '@/lib/portal-container';
import { cn } from '@/lib/utils';
import type { MotionPreference } from '@/lib/animation/motion';
import { withMotionStyle } from '@/lib/animation/motion-style';

type TooltipGroup = {
  delay: number;
  closeDelay?: number;
  timeout: number;
  history: { opened: Set<symbol>; closedAt: number };
};
const TooltipDelayContext = React.createContext<TooltipGroup | null>(null);

function TooltipProvider({
  delay = 400,
  closeDelay,
  timeout = 400,
  children,
}: {
  delay?: number;
  closeDelay?: number;
  timeout?: number;
  children?: React.ReactNode;
}) {
  const history = React.useRef({ opened: new Set<symbol>(), closedAt: -Infinity });
  const group = React.useMemo(
    () => ({ delay, closeDelay, timeout, history: history.current }),
    [delay, closeDelay, timeout],
  );
  return <TooltipDelayContext.Provider value={group}>{children}</TooltipDelayContext.Provider>;
}

type TrackCursorAxis = 'none' | 'x' | 'y' | 'both';
type TooltipRootProps = React.ComponentProps<typeof TooltipPrimitive.Tooltip> & {
  disableHoverablePopup?: boolean;
  trackCursorAxis?: TrackCursorAxis;
};
type TriggerOptions = {
  delay?: number;
  closeDelay?: number;
  closeOnClick?: boolean;
  disabled?: boolean;
};
type TooltipContextValue = {
  activate: (trigger: HTMLElement, options: TriggerOptions) => void;
  enter: (event: React.PointerEvent<HTMLElement>, payload: unknown) => void;
  leave: (event?: React.PointerEvent<HTMLElement>) => void;
  contentEnter: () => void;
  cancel: (event: Event) => void;
  resume: () => void;
  pointer: React.RefObject<{ x: number; y: number } | null>;
  cursorAnchor: Anchor | undefined;
  disableHoverable: boolean;
  instant: React.RefObject<boolean>;
  content: React.RefObject<HTMLElement | null>;
};
const TooltipContext = React.createContext<TooltipContextValue | null>(null);

function Tooltip({
  container,
  delay,
  closeDelay,
  controller,
  disabled,
  open,
  defaultOpen,
  onOpenChange,
  disableHoverablePopup = false,
  trackCursorAxis = 'none',
  closeOnPress,
  ...props
}: TooltipRootProps) {
  const group = React.useContext(TooltipDelayContext);
  const scopedContainer = usePortalContainer();
  const anchor = React.useRef<Anchor | null>(null);
  const pointer = React.useRef<{ x: number; y: number } | null>(null);
  const content = React.useRef<HTMLElement | null>(null);
  const instant = React.useRef(false);
  const [owner] = React.useState(() => Symbol());
  const localController = React.useMemo(() => TooltipPrimitive.createTooltipController(), []);
  const api = controller ?? localController;
  const timer = React.useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const hoverDue = React.useRef<number | null>(null);
  const closeTimer = React.useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const manualHover = React.useRef(false);
  const canceledIntent = React.useRef(false);
  const cancel = React.useCallback(
    (event: Event) => {
      canceledIntent.current = true;
      clearTimeout(timer.current);
      hoverDue.current = null;
      if (api.isOpen())
        api.close(event instanceof KeyboardEvent ? { reason: 'escape-key', event } : undefined);
    },
    [api],
  );
  const resume = React.useCallback(() => {
    canceledIntent.current = false;
  }, []);
  // Close before the SDK document-layer handler sees Escape. The tooltip is help,
  // not a focus-owning overlay; its dismissal must not consume the app key.
  React.useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.isComposing) {
        // A controlled owner must commit its close before the native layer listener.
        if (api.isOpen()) flushSync(() => cancel(event));
        else cancel(event);
      }
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [api, cancel]);
  const [triggerOptions, setTriggerOptions] = React.useState<TriggerOptions>({});
  const activeOptions = React.useRef<TriggerOptions>({});
  const activate = React.useCallback((trigger: HTMLElement, options: TriggerOptions) => {
    anchor.current = trigger;
    activeOptions.current = options;
    setTriggerOptions((previous) =>
      previous.delay === options.delay &&
      previous.closeDelay === options.closeDelay &&
      previous.closeOnClick === options.closeOnClick &&
      previous.disabled === options.disabled
        ? previous
        : options,
    );
  }, []);
  const effectiveDelay = delay ?? group?.delay;
  const history = group?.history;
  const customTimeout = group != null && group.timeout !== 400;

  const setInstant = React.useCallback((value: boolean) => {
    instant.current = value;
    content.current?.toggleAttribute('data-group-instant', value);
  }, []);

  const markOpen = React.useCallback(
    (next: boolean) => {
      if (!history) return;
      if (next) history.opened.add(owner);
      else if (history.opened.delete(owner)) history.closedAt = performance.now();
    },
    [history, owner],
  );

  React.useEffect(() => {
    if (open ?? defaultOpen) markOpen(true);
    if (open === false) markOpen(false);
  }, [open, defaultOpen, markOpen]);
  React.useEffect(
    () => () => {
      clearTimeout(timer.current);
      clearTimeout(closeTimer.current);
      markOpen(false);
    },
    [markOpen],
  );
  const contentEnter = React.useCallback(() => clearTimeout(closeTimer.current), []);
  const leave = React.useCallback(
    (event?: React.PointerEvent<HTMLElement>) => {
      clearTimeout(timer.current);
      hoverDue.current = null;
      if (!event || !manualHover.current) return;
      const target = event.relatedTarget;
      const trigger = anchor.current;
      if (
        target instanceof Node &&
        ((trigger instanceof HTMLElement && trigger.contains(target)) ||
          (!disableHoverablePopup && content.current?.contains(target)))
      )
        return;
      clearTimeout(closeTimer.current);
      const nativeEvent = event.nativeEvent;
      // Give a manually opened hover popup the same opportunity to receive the pointer across its gap.
      const grace = disableHoverablePopup ? 0 : 80;
      closeTimer.current = setTimeout(
        () => {
          if (manualHover.current) api.close({ reason: 'trigger-hover', event: nativeEvent });
        },
        Math.max(activeOptions.current.closeDelay ?? closeDelay ?? group?.closeDelay ?? 0, grace),
      );
    },
    [api, closeDelay, group?.closeDelay, disableHoverablePopup],
  );
  const enter = React.useCallback(
    (event: React.PointerEvent<HTMLElement>, payload: unknown) => {
      resume();
      anchor.current = event.currentTarget;
      pointer.current = { x: event.clientX, y: event.clientY };
      if (
        (!customTimeout && activeOptions.current.delay === undefined) ||
        disabled ||
        activeOptions.current.disabled ||
        event.pointerType === 'touch'
      )
        return;
      leave();
      contentEnter();
      const warm =
        group != null &&
        (group.history.opened.size > 0 ||
          performance.now() - group.history.closedAt < group.timeout);
      const wait = warm ? 0 : Math.max(0, activeOptions.current.delay ?? effectiveDelay ?? 600);
      hoverDue.current = performance.now() + wait;
      const trigger = event.currentTarget;
      const nativeEvent = event.nativeEvent;
      timer.current = setTimeout(
        () => {
          if (hoverDue.current == null || api.isOpen() || !trigger.isConnected) return;
          setInstant(warm);
          manualHover.current = true;
          hoverDue.current = performance.now();
          void api.open({ reason: 'trigger-hover', event: nativeEvent, anchor: trigger, payload });
        },
        warm ? 0 : wait + 20,
      );
    },
    [customTimeout, disabled, leave, contentEnter, group, effectiveDelay, api, setInstant, resume],
  );

  const cursorAnchor = React.useMemo<Anchor | undefined>(() => {
    if (trackCursorAxis === 'none') return undefined;
    return {
      getBoundingClientRect: () => {
        const trigger = anchor.current;
        const rect =
          trigger && 'getBoundingClientRect' in trigger
            ? trigger.getBoundingClientRect()
            : new DOMRect();
        const at = pointer.current;
        const x = at && (trackCursorAxis === 'x' || trackCursorAxis === 'both');
        const y = at && (trackCursorAxis === 'y' || trackCursorAxis === 'both');
        return {
          x: x ? at.x : rect.x,
          y: y ? at.y : rect.y,
          width: x ? 0 : rect.width,
          height: y ? 0 : rect.height,
        };
      },
    };
  }, [trackCursorAxis]);

  const context = React.useMemo(
    () => ({
      activate,
      enter,
      leave,
      contentEnter,
      cancel,
      resume,
      pointer,
      cursorAnchor,
      disableHoverable: disableHoverablePopup,
      instant,
      content,
    }),
    [activate, enter, leave, contentEnter, cancel, resume, cursorAnchor, disableHoverablePopup],
  );
  return (
    <PopupAnchorContext.Provider value={anchor}>
      <TooltipContext.Provider value={context}>
        <TooltipPrimitive.Tooltip
          container={container ?? scopedContainer}
          delay={triggerOptions.delay ?? effectiveDelay}
          closeDelay={triggerOptions.closeDelay ?? closeDelay ?? group?.closeDelay}
          closeOnPress={triggerOptions.closeOnClick ?? closeOnPress}
          disabled={disabled}
          open={open}
          defaultOpen={defaultOpen}
          controller={api}
          onOpenChange={(next, details) => {
            if (
              next &&
              (details.reason === 'trigger-hover' || details.reason === 'trigger-focus') &&
              canceledIntent.current
            ) {
              details.cancel();
              return;
            }
            if (next && details.reason.startsWith('trigger-') && activeOptions.current.disabled) {
              details.cancel();
              return;
            }
            if (
              !next &&
              details.reason === 'trigger-press' &&
              activeOptions.current.closeOnClick === false
            ) {
              details.cancel();
              return;
            }
            if (
              (customTimeout || activeOptions.current.delay !== undefined) &&
              next &&
              details.reason === 'trigger-hover' &&
              (hoverDue.current == null || performance.now() < hoverDue.current - 1)
            ) {
              details.cancel();
              return;
            }
            if (next && details.reason !== 'trigger-hover') setInstant(false);
            if (next) clearTimeout(timer.current);
            else {
              setInstant(false);
              manualHover.current = false;
              clearTimeout(closeTimer.current);
            }
            onOpenChange?.(next, details);
            if (!details.canceled && open === undefined) markOpen(next);
          }}
          {...props}
        />
      </TooltipContext.Provider>
    </PopupAnchorContext.Provider>
  );
}

function TooltipTrigger({
  ref,
  onPointerEnter,
  onPointerLeave,
  onPointerMove,
  onPointerOverCapture,
  onPointerDownCapture,
  onFocusCapture,
  onContextMenuCapture,
  onFocus,
  delay,
  closeDelay,
  closeOnClick,
  disabled,
  ...props
}: Omit<React.ComponentProps<typeof TooltipPrimitive.TooltipTrigger>, 'disabled'> &
  TriggerOptions) {
  const anchor = React.useContext(PopupAnchorContext);
  const tooltip = React.useContext(TooltipContext);
  const options = { delay, closeDelay, closeOnClick, disabled };
  const setAnchor = React.useCallback(
    (node: HTMLElement | null) => {
      if (anchor) anchor.current = node;
      return () => {
        if (anchor?.current === node) anchor.current = null;
      };
    },
    [anchor],
  );
  return (
    <TooltipPrimitive.TooltipTrigger
      ref={useMergedRef(setAnchor, ref)}
      onPointerOverCapture={(event) => {
        tooltip?.activate(event.currentTarget, options);
        onPointerOverCapture?.(event);
      }}
      onPointerDownCapture={(event) => {
        tooltip?.activate(event.currentTarget, options);
        if (event.button === 2) tooltip?.cancel(event.nativeEvent);
        onPointerDownCapture?.(event);
      }}
      onContextMenuCapture={(event) => {
        tooltip?.cancel(event.nativeEvent);
        onContextMenuCapture?.(event);
      }}
      onFocusCapture={(event) => {
        tooltip?.resume();
        tooltip?.activate(event.currentTarget, options);
        onFocusCapture?.(event);
      }}
      onPointerEnter={(event) => {
        tooltip?.activate(event.currentTarget, options);
        tooltip?.enter(event, props.payload);
        onPointerEnter?.(event);
      }}
      onPointerLeave={(event) => {
        tooltip?.leave(event);
        onPointerLeave?.(event);
      }}
      onPointerMove={(event) => {
        if (tooltip) tooltip.pointer.current = { x: event.clientX, y: event.clientY };
        onPointerMove?.(event);
      }}
      onFocus={(event) => {
        if (anchor) anchor.current = event.currentTarget;
        if (tooltip) tooltip.pointer.current = null;
        onFocus?.(event);
      }}
      {...props}
    />
  );
}

type TooltipContentProps = Omit<
  React.ComponentProps<typeof TooltipPrimitive.TooltipContent>,
  'children'
> & {
  children?: React.ReactNode;
  collisionAvoidance?: CollisionAvoidance;
  /** A key hint shown after the label, in mono, for example "⌘ K". */
  shortcut?: React.ReactNode;
  /** Runs the entry through this engine. Uses the active global engine when omitted. */
  animationEngine?: AnimationEngine;
  /** This instance's motion: a preset name, a partial config, or `false` for none. */
  motion?: MotionPreference;
};

function TooltipContent({
  className,
  side = 'top',
  align = 'center',
  sideOffset = 8,
  collisionAvoidance,
  shortcut,
  animationEngine,
  motion,
  onPointerEnter,
  onPointerLeave,
  children,
  ref,
  ...props
}: TooltipContentProps) {
  const entry = usePopupEntry({
    from: anchoredEntryPose,
    animationEngine,
    motion,
  });
  const tooltip = React.useContext(TooltipContext);
  const anchor = props.anchor ?? tooltip?.cursorAnchor;
  const placementRef = useCustomCollisionPlacement({
    side,
    align,
    sideOffset,
    alignOffset: props.alignOffset,
    collisionPadding: props.collisionPadding,
    anchor,
    collisionAvoidance,
  });
  const groupContent = tooltip?.content;
  const groupInstant = tooltip?.instant;
  const ownRef = React.useCallback(
    (node: HTMLElement | null) => {
      if (groupContent) groupContent.current = node;
      node?.toggleAttribute('data-group-instant', groupInstant?.current ?? false);
      const stopPlacement = placementRef(node);
      const stopEntry = entry.ref(node);
      return () => {
        stopEntry?.();
        stopPlacement?.();
        if (groupContent?.current === node) groupContent.current = null;
      };
    },
    [placementRef, entry.ref, groupContent, groupInstant],
  );
  const setRef = useMergedRef(ownRef, ref);

  return (
    <TooltipPrimitive.TooltipContent
      side={side}
      align={align}
      sideOffset={sideOffset}
      ref={setRef}
      data-animation-engine={entry.engine}
      data-entry={entry.mode}
      className={cn(
        nativePopoverResetClass,
        'flex w-fit max-w-64 transform-gpu items-center gap-2 rounded-md px-2 py-1 text-xs text-balance shadow-(--shadow-overlay) [contain:paint] backface-hidden',
        floatingSurfaceClass,
        floatingAnimatedPanelClass,
        collisionAvoidance && customCollisionClass,
        tooltip?.disableHoverable && 'pointer-events-none',
        // Moving between triggers inside a provider swaps the label without travel.
        'data-group-instant:transition-none data-instant:transition-none data-group-instant:data-starting-style:translate-none data-group-instant:data-starting-style:scale-100 data-group-instant:data-starting-style:opacity-100 data-instant:data-starting-style:translate-none data-instant:data-starting-style:scale-100 data-instant:data-starting-style:opacity-100',
        className,
      )}
      {...props}
      onPointerEnter={(event) => {
        tooltip?.contentEnter();
        onPointerEnter?.(event);
      }}
      onPointerLeave={(event) => {
        tooltip?.leave(event);
        onPointerLeave?.(event);
      }}
      anchor={anchor}
      style={withMotionStyle(entry.motionStyle, props.style)}
    >
      {children}
      {shortcut ? (
        <span
          data-slot="tooltip-shortcut"
          className="font-mono text-2xs text-muted-foreground tabular-nums"
        >
          {shortcut}
        </span>
      ) : null}
    </TooltipPrimitive.TooltipContent>
  );
}

export { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger };
