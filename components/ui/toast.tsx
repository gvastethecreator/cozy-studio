import * as React from 'react';
import {
  Toast,
  ToastAction,
  ToastClose,
  ToastRegion,
  ToastTitle,
  type ToastData as SDKToastData,
  type Toaster as SDKToaster,
  type ToastRegionProps,
  type ToastType,
} from '@ui-sdk/react/toast';
import {
  IconAlertCircleFilled,
  IconAlertTriangleFilled,
  IconCircleCheckFilled,
  IconInfoCircleFilled,
  IconX,
} from '@tabler/icons-react';

import { Button } from '@/components/ui/button';
import { floatingSurfaceClass } from '@/components/ui/floating-styles';
import { usePopupEntry } from '@/lib/animation/popup-entry';
import type { Motion } from '@/lib/animation/motion';
import { useMotion } from '@/lib/animation/runtime';
import { cn } from '@/lib/utils';

/**
 * Toast entry: the panel rises and grows by the motion preset; the surface and the content fade.
 * The surface fades on its own element: opacity on an ancestor would switch its blur off.
 */
const toastEntryFrom = (element: HTMLElement, timing: Motion) =>
  element.dataset.slot === 'toast-panel'
    ? { y: timing.config.enter.distance, scale: timing.config.enter.scale }
    : { opacity: 0 };

/** The root carries the SDK's state; the entry plays on the parts inside it. */
const toastLifecycle = (element: HTMLElement) =>
  element.closest<HTMLElement>('[data-slot=toast]') ?? element;

/**
 * The entry and the exit of a part inside the toast (`group`), in CSS. `!` on the exit: an engine's
 * inline styles are still there when the SDK samples the exit's transitions.
 */
const partMotion =
  'transition-[opacity,translate,scale] duration-(--motion-spring-duration) ease-(--motion-spring) group-data-ending-style:transition-[opacity,translate,scale]! group-data-ending-style:duration-(--motion-duration-fast) group-data-ending-style:ease-(--motion-ease-out) motion-reduce:transition-none!';
const fadeExit = 'group-data-ending-style:opacity-0!';
const fadeEntry = 'group-data-starting-style:opacity-0';

/** The same filled icons and state colours as the rest of Studio's notices. */
const TYPE_ICON: Partial<Record<ToastType, React.ReactNode>> = {
  error: <IconAlertCircleFilled aria-hidden="true" className="size-5 text-(--wb-danger)" />,
  success: <IconCircleCheckFilled aria-hidden="true" className="size-5 text-(--wb-success)" />,
  info: <IconInfoCircleFilled aria-hidden="true" className="size-5 text-(--wb-info)" />,
  warning: <IconAlertTriangleFilled aria-hidden="true" className="size-5 text-(--wb-warning)" />,
};

function ToastItem({
  item,
  entry,
  closeLabel,
}: {
  item: SDKToastData<React.ReactNode>;
  entry: ReturnType<typeof usePopupEntry>;
  closeLabel: string;
}) {
  const css = entry.mode === 'css';
  const instant = entry.mode === 'instant' && 'transition-none!';
  const fade = cn(partMotion, fadeExit, css && fadeEntry, instant);

  return (
    <Toast
      data-entry={entry.mode}
      data-animation-engine={entry.engine}
      // Position, stack and swipe. The entry and the exit play on the parts inside, so neither
      // holds this transform while the stack or a finger moves it.
      className={cn(
        '[--gap:0.5rem] [--height:var(--toast-front-height,var(--toast-height))] [--offset-y:calc(var(--toast-offset)*-1+calc(var(--toast-index)*var(--gap)*-1)+var(--toast-swipe-y,0px))] [--peek:0.5rem] [--scale:calc(max(0,1-(var(--toast-index)*0.06)))] [--shrink:calc(1-var(--scale))]',
        // Inside the native region's stacking context, the newest toast sits on top.
        'group absolute start-0 bottom-0 z-[calc(var(--layer-popup)-var(--toast-index))] h-(--height) w-full origin-bottom rounded-xl text-popover-foreground outline-none select-none data-expanded:h-(--toast-height) focus-visible:outline-(length:--focus-ring-width) focus-visible:outline-offset-2 focus-visible:outline-focus-ring focus-visible:outline-solid',
        '[transform:translateX(var(--toast-swipe-x,0px))_translateY(calc(var(--toast-swipe-y,0px)-(var(--toast-index)*var(--peek))-(var(--shrink)*var(--height))))_scale(var(--scale))] data-expanded:[transform:translateX(var(--toast-swipe-x,0px))_translateY(calc(var(--offset-y)))]',
        "after:absolute after:inset-x-0 after:top-full after:h-[calc(var(--gap)+1px)] after:content-['']",
        // The stack reflows on the shared spring. A toast that arrives takes its place at once.
        'transition-[transform,translate,scale] duration-(--motion-spring-duration) ease-(--motion-spring) data-starting-style:transition-none!',
        'data-ending-style:duration-(--motion-duration-fast) data-ending-style:ease-(--motion-ease-out)',
        // A swipe keeps its slide out of the side it was thrown to.
        'data-ending-style:data-[swipe-direction=down]:[transform:translateY(calc(var(--toast-swipe-y,0px)+150%))] data-ending-style:data-[swipe-direction=right]:[transform:translateX(calc(var(--toast-swipe-x,0px)+150%))_translateY(var(--offset-y))]',
        'data-swiping:duration-0 data-[entry=instant]:transition-none! motion-reduce:transition-none!',
      )}
    >
      <div
        ref={entry.ref}
        data-slot="toast-panel"
        className={cn(
          partMotion,
          css &&
            'group-data-starting-style:translate-y-(--motion-enter-distance) group-data-starting-style:scale-(--motion-enter-scale)',
          // Exit, the same for every engine: fade and settle two thirds back to rest where it
          // stands, in the fast duration.
          'relative origin-bottom group-data-ending-style:scale-[calc(1-(1-var(--motion-enter-scale))*2/3)]!',
          instant,
        )}
      >
        <div
          data-slot="toast-height"
          className="absolute inset-x-0 top-0 h-(--height) origin-bottom group-data-expanded:h-(--toast-height)"
        >
          <div
            ref={entry.ref}
            data-slot="toast-surface"
            className={cn(
              'h-full rounded-xl border border-(--floating-border) shadow-(--shadow-overlay)',
              floatingSurfaceClass,
              fade,
            )}
          />
        </div>
        <div data-slot="toast-content" className="relative">
          <div ref={entry.ref} data-slot="toast-fade" className={fade}>
            <div className="flex items-start gap-3 p-3 transition-opacity duration-(--motion-duration) ease-(--motion-ease-out) group-not-data-[front]:group-not-data-expanded:pointer-events-none group-not-data-[front]:group-not-data-expanded:opacity-0 group-data-[entry=instant]:transition-none motion-reduce:transition-none">
              {TYPE_ICON[item.type] ? (
                <span className="flex h-(--control-height) shrink-0 items-center">
                  {TYPE_ICON[item.type]}
                </span>
              ) : null}
              <ToastTitle className="flex min-h-(--control-height) min-w-0 flex-1 items-center text-sm leading-snug text-pretty wrap-break-word text-(--wb-ink)" />
              {item.action ? (
                <ToastAction render={<Button variant="secondary" />} className="shrink-0" />
              ) : null}
              {item.dismissible !== false && (
                <ToastClose
                  aria-label={closeLabel}
                  // The key draws at 30 px, the small control height.
                  className="-me-1 flex size-(--control-height-sm) shrink-0 items-center justify-center rounded-md text-(--wb-muted) outline-none transition-[color,background-color] duration-(--motion-duration-fast) ease-(--motion-ease-out) hover:bg-foreground/8 hover:text-(--wb-ink) focus-visible:outline-(length:--focus-ring-width) focus-visible:-outline-offset-(--focus-ring-width) focus-visible:outline-focus-ring focus-visible:outline-solid motion-reduce:transition-none [&_svg]:size-4"
                >
                  <IconX aria-hidden="true" />
                </ToastClose>
              )}
            </div>
          </div>
        </div>
      </div>
    </Toast>
  );
}

type ToasterProps = Omit<
  ToastRegionProps,
  'children' | 'toaster' | 'className' | 'side' | 'align' | 'aria-label'
> & {
  /** The queue this stack renders. */
  manager: SDKToaster<React.ReactNode>;
  /** The region's accessible name, in the page's language. */
  label: string;
  /** The close key's accessible name, in the page's language. */
  closeLabel: string;
  className?: string;
};

/**
 * Studio's message stack: UI SDK's toast region in the top layer, so a message shows above Settings
 * and other dialogs. Timers pause while the pointer or keyboard focus is in the stack, and F6 moves
 * focus into it and back. Escape on a message closes that message only.
 */
function Toaster({ manager, label, closeLabel, className, style, ...props }: ToasterProps) {
  const { motionStyle } = useMotion();
  const entry = usePopupEntry({ from: toastEntryFrom, lifecycle: toastLifecycle });
  return (
    <ToastRegion
      {...props}
      toaster={manager}
      aria-label={label}
      data-name="toaster"
      className={cn(
        'fixed end-4 m-0 h-(--toast-front-height,0px) w-[calc(100vw-2rem)] overflow-visible border-0 bg-transparent p-0 text-inherit data-expanded:h-[calc(var(--toast-stack-height,0px)+(max(0,var(--toast-count,1)-1)*0.5rem))] sm:w-[26rem]',
        className,
      )}
      style={(state) => ({
        ...motionStyle,
        ...(typeof style === 'function' ? style(state) : style),
      })}
    >
      {(item) => <ToastItem item={item} entry={entry} closeLabel={closeLabel} />}
    </ToastRegion>
  );
}

export { Toaster };
