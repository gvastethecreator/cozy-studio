import * as React from 'react';
import * as PopoverPrimitive from '@ui-sdk/react/popover';

import {
  floatingAnimatedPanelClass,
  floatingPanelClass,
  floatingScrollClass,
  nativePopoverResetClass,
} from '@/components/ui/floating-styles';
import {
  StaticButton,
  StaticPopupAnchor,
  StaticPopupFrame,
  useInStaticPopup,
  useStaticTrigger,
  useStaticFrame,
} from '@/components/ui/static-popup';
import type { AnimationEngine } from '@/lib/animation';
import { anchoredEntryPose, useMergedRef, usePopupEntry } from '@/lib/animation/popup-entry';
import { usePortalContainer } from '@/lib/portal-container';
import { cn } from '@/lib/utils';
import type { MotionPreference } from '@/lib/animation/motion';
import { withMotionStyle } from '@/lib/animation/motion-style';

function Popover({
  staticFrame = false,
  container,
  ...props
}: React.ComponentProps<typeof PopoverPrimitive.Popover> & {
  /**
   * Shows the open popup as an inert static first frame in the pre-rendered page, under its
   * trigger, while the root itself stays closed (`static-popup.tsx`). Set it while the page
   * hydrates, then open the root with the content's `motion={false}`: the live popup replaces the
   * frame with no entry.
   */
  staticFrame?: boolean;
}) {
  const scopedContainer = usePortalContainer();
  return (
    <StaticPopupAnchor active={staticFrame}>
      <PopoverPrimitive.Popover container={container ?? scopedContainer} {...props} />
    </StaticPopupAnchor>
  );
}

/**
 * Opens the popover on press. With `openOnHover` it also opens while the pointer rests on the
 * trigger (after `delay`, default 300 ms) and closes `closeDelay` ms after the pointer leaves both
 * trigger and popup; keyboard and touch users still open it with a press.
 */
function PopoverTrigger({
  style,
  ...props
}: React.ComponentProps<typeof PopoverPrimitive.PopoverTrigger>) {
  return <PopoverPrimitive.PopoverTrigger {...useStaticTrigger(style)} {...props} />;
}

const POPOVER_PANEL_CLASS =
  // The theme's edge in the floating tone, and its own compositing layer. A panel taller than the
  // room scrolls inside.
  `flex w-[min(92vw,20rem)] transform-gpu flex-col gap-3 border border-(--floating-border) p-[calc(var(--surface-space)*2/3)] ${floatingScrollClass} [contain:paint] backface-hidden`;

type PopoverContentProps = React.ComponentProps<typeof PopoverPrimitive.PopoverContent> & {
  /** Runs the entry through this engine. Uses the active global engine when omitted. */
  animationEngine?: AnimationEngine;
  /** This instance's motion: a preset name, a partial config, or `false` for none. */
  motion?: MotionPreference;
};

function PopoverContent({
  className,
  side = 'bottom',
  align = 'center',
  sideOffset = 8,
  anchor,
  container,
  animationEngine,
  motion,
  ref,
  ...props
}: PopoverContentProps) {
  const entry = usePopupEntry({
    from: anchoredEntryPose,
    animationEngine,
    motion,
  });
  const setRef = useMergedRef(entry.ref, ref);

  if (useStaticFrame()) {
    return (
      <StaticPopupFrame
        side={side === 'start' ? 'left' : side === 'end' ? 'right' : side}
        align={align}
        sideOffset={sideOffset}
      >
        <div
          data-slot="popover-content"
          data-name={(props as { 'data-name'?: string })['data-name']}
          data-animation-engine={
            (props as { 'data-animation-engine'?: string })['data-animation-engine'] ?? entry.engine
          }
          style={typeof props.style === 'object' ? props.style : undefined}
          data-side={side}
          data-align={align}
          data-open=""
          data-entry="instant"
          className={cn(
            floatingPanelClass,
            floatingAnimatedPanelClass,
            POPOVER_PANEL_CLASS,
            typeof className === 'string' ? className : undefined,
          )}
        >
          {props.children as React.ReactNode}
        </div>
      </StaticPopupFrame>
    );
  }

  return (
    <PopoverPrimitive.PopoverContent
      ref={setRef}
      side={side}
      align={align}
      sideOffset={sideOffset}
      anchor={anchor}
      container={container}
      data-animation-engine={entry.engine}
      data-entry={entry.mode}
      className={
        typeof className === 'function'
          ? (state) =>
              cn(
                nativePopoverResetClass,
                floatingPanelClass,
                floatingAnimatedPanelClass,
                POPOVER_PANEL_CLASS,
                className(state),
              )
          : cn(
              nativePopoverResetClass,
              floatingPanelClass,
              floatingAnimatedPanelClass,
              POPOVER_PANEL_CLASS,
              className,
            )
      }
      {...props}
      style={withMotionStyle(entry.motionStyle, props.style)}
    />
  );
}

function PopoverHeader({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div data-slot="popover-header" className={cn('flex flex-col gap-1', className)} {...props} />
  );
}

const POPOVER_TITLE_CLASS =
  'text-sm leading-(--title-leading) font-semibold tracking-(--title-tracking) text-balance';
const POPOVER_DESCRIPTION_CLASS = 'text-[13px]/5 text-pretty text-muted-foreground';

function PopoverTitle({
  className,
  ...props
}: React.ComponentProps<typeof PopoverPrimitive.PopoverTitle>) {
  if (useInStaticPopup()) {
    return (
      <h2
        data-slot="popover-title"
        className={cn(POPOVER_TITLE_CLASS, typeof className === 'string' ? className : undefined)}
      >
        {props.children as React.ReactNode}
      </h2>
    );
  }
  return (
    <PopoverPrimitive.PopoverTitle
      className={
        typeof className === 'function'
          ? (state) => cn(POPOVER_TITLE_CLASS, className(state))
          : cn(POPOVER_TITLE_CLASS, className)
      }
      {...props}
    />
  );
}

function PopoverDescription({
  className,
  ...props
}: React.ComponentProps<typeof PopoverPrimitive.PopoverDescription>) {
  if (useInStaticPopup()) {
    return (
      <p
        data-slot="popover-description"
        className={cn(
          POPOVER_DESCRIPTION_CLASS,
          typeof className === 'string' ? className : undefined,
        )}
      >
        {props.children as React.ReactNode}
      </p>
    );
  }
  return (
    <PopoverPrimitive.PopoverDescription
      className={
        typeof className === 'function'
          ? (state) => cn(POPOVER_DESCRIPTION_CLASS, className(state))
          : cn(POPOVER_DESCRIPTION_CLASS, className)
      }
      {...props}
    />
  );
}

function PopoverClose({ ...props }: React.ComponentProps<typeof PopoverPrimitive.PopoverClose>) {
  if (useInStaticPopup()) return <StaticButton {...props} />;
  return <PopoverPrimitive.PopoverClose {...props} />;
}

export {
  Popover,
  PopoverClose,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
};
