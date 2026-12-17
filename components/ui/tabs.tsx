import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import {
  Tabs as TabsPrimitiveRoot,
  TabsIndicator as TabsPrimitiveIndicator,
  TabsList as TabsPrimitiveList,
  TabsPanel as TabsPrimitivePanel,
  TabsTab as TabsPrimitiveTab,
  type TabsIndicatorState,
} from '@ui-sdk/react/tabs';

import {
  animateFromTo,
  killEngineTweens,
  setFrame,
  useAnimationEngine,
  useEngineRuntimes,
  type AnimationEngine,
  type EngineRuntimes,
} from '@/lib/animation';
import { withMotionStyle } from '@/lib/animation/motion-style';
import { useMotion } from '@/lib/animation/runtime';
import { cn } from '@/lib/utils';

/**
 * Tabs: a recessed well with an accent-tint plate that travels to the active tab on the shared
 * motion. Arrow keys, Home and End move between tabs; the row is one Tab stop. Studio keeps only
 * this look: the selection is a tint, never a coloured border.
 */
function Tabs({
  className,
  activation = 'automatic',
  ...props
}: React.ComponentProps<typeof TabsPrimitiveRoot>) {
  return (
    <TabsPrimitiveRoot
      activation={activation}
      className={cn('group/tabs relative flex min-w-0 flex-col', className)}
      {...props}
    />
  );
}

const tabsListVariants = cva(
  'group/tabs-list relative isolate inline-flex max-w-full shrink-0 items-stretch gap-(--puck-inset) rounded-control bg-well p-(--puck-inset) text-muted-foreground shadow-(--well-shadow)',
  {
    variants: {
      fit: {
        content: 'w-fit',
        fill: 'w-full [&>[data-slot=tabs-tab]]:flex-1',
      },
      size: {
        // Each tab is a control of its own: 30 px small, 32 px by default.
        sm: '[&>[data-slot=tabs-tab]]:min-h-(--control-height-sm) [&>[data-slot=tabs-tab]]:px-2 [&>[data-slot=tabs-tab]]:text-xs',
        default: '[&>[data-slot=tabs-tab]]:min-h-(--control-height)',
      },
    },
    defaultVariants: { fit: 'content', size: 'default' },
  },
);

type Box = { x: number; y: number; scaleX: number; scaleY: number };

/** Where the plate is now, as a box relative to its list, or null when it has no box yet. */
function currentBox(element: HTMLElement, target: { width: number; height: number }): Box | null {
  const list = element.parentElement;
  if (!list) return null;
  const from = element.getBoundingClientRect();
  if (from.width === 0) return null;
  const origin = list.getBoundingClientRect();
  return {
    x: from.left - origin.left - list.clientLeft,
    y: from.top - origin.top - list.clientTop,
    scaleX: from.width / target.width,
    scaleY: from.height / target.height,
  };
}

/**
 * Moves the plate from where it is now to the active tab. The size changes at once and the travel
 * starts from the old box as a scale, so every engine animates transforms only and an interrupted
 * travel continues from its current frame. An instant placement (the first one, or reduced motion)
 * reads no layout: it only writes the target.
 */
function travel(
  engine: AnimationEngine,
  runtimes: EngineRuntimes,
  element: HTMLElement,
  target: { x: number; y: number; width: number; height: number },
  instant: boolean,
) {
  const start = instant ? null : currentBox(element, target);
  const end: Box = { x: target.x, y: target.y, scaleX: 1, scaleY: 1 };
  element.style.width = `${target.width}px`;
  element.style.height = `${target.height}px`;
  const still =
    !start ||
    (Math.abs(start.x - end.x) < 0.5 &&
      Math.abs(start.y - end.y) < 0.5 &&
      Math.abs(start.scaleX - 1) < 0.01 &&
      Math.abs(start.scaleY - 1) < 0.01);
  if (still) setFrame(engine, runtimes, element, end);
  else animateFromTo(engine, runtimes, element, start, end, { duration: 220, ease: 'ease-out' });
}

function TabsIndicator({
  state,
  ref,
  ...props
}: React.ComponentProps<'span'> & { state: TabsIndicatorState }) {
  const elementRef = React.useRef<HTMLSpanElement>(null);
  const placedRef = React.useRef(false);
  const { effectiveAnimationEngine, reduceMotion, motion: timing } = useAnimationEngine();
  const runtimes = useEngineRuntimes(effectiveAnimationEngine, timing);
  const outer = React.useRef<HTMLSpanElement>(null);
  const setRef = React.useCallback(
    (element: HTMLSpanElement | null) => {
      outer.current = element;
      if (typeof ref === 'function') return ref(element);
      if (ref) ref.current = element;
    },
    [ref],
  );

  React.useLayoutEffect(() => {
    const host = outer.current;
    const element = elementRef.current;
    if (!host || !element) return;
    // UI SDK writes the active tab's box as variables on the host. Only a change of that box
    // moves the plate, so a count that changes inside a tab of fixed width does not.
    const update = () => {
      const style = getComputedStyle(host);
      const read = (name: string) =>
        Number.parseFloat(style.getPropertyValue('--active-tab-' + name)) || 0;
      const width = read('width');
      const height = read('height');
      if (!host.hasAttribute('data-visible') || width <= 0 || height <= 0) return;
      travel(
        effectiveAnimationEngine,
        runtimes,
        element,
        { x: read('left'), y: read('top'), width, height },
        !placedRef.current || reduceMotion,
      );
      placedRef.current = true;
    };
    update();
    const observer = new MutationObserver(update);
    observer.observe(host, { attributes: true, attributeFilter: ['style', 'data-visible'] });
    return () => observer.disconnect();
  }, [effectiveAnimationEngine, reduceMotion, runtimes, state.orientation]);

  React.useLayoutEffect(
    () => () => {
      killEngineTweens(runtimes, elementRef.current);
    },
    [runtimes],
  );

  return (
    <span
      {...props}
      ref={setRef}
      data-animation-engine={effectiveAnimationEngine}
      className="pointer-events-none absolute inset-0 z-(--layer-below) not-data-visible:invisible"
    >
      <span
        ref={elementRef}
        data-name="tabs-plate"
        className={props.className}
        data-animation-engine={effectiveAnimationEngine}
      />
    </span>
  );
}

function TabsList({
  className,
  fit = 'content',
  size = 'default',
  children,
  ...props
}: Omit<React.ComponentProps<typeof TabsPrimitiveList>, 'children'> & {
  children?: React.ReactNode;
} & VariantProps<typeof tabsListVariants>) {
  const { motionStyle } = useMotion();
  return (
    <TabsPrimitiveList
      data-fit={fit}
      data-size={size}
      className={cn(tabsListVariants({ fit, size }), className)}
      {...props}
      style={withMotionStyle(motionStyle, props.style)}
    >
      <TabsPrimitiveIndicator
        render={(indicatorProps, state) => <TabsIndicator {...indicatorProps} state={state} />}
        className="pointer-events-none absolute top-0 left-0 origin-top-left rounded-[calc(var(--radius-control)-var(--puck-inset))] bg-accent-tint"
      />
      {children}
    </TabsPrimitiveList>
  );
}

export type TabsTriggerProps = Omit<React.ComponentProps<typeof TabsPrimitiveTab>, 'children'> & {
  children?: React.ReactNode;
  /** A count or short readout after the label, set in mono. */
  trailing?: React.ReactNode;
};

function TabsTrigger({ className, trailing, children, ...props }: TabsTriggerProps) {
  return (
    <TabsPrimitiveTab
      className={cn(
        'group/tab relative inline-flex min-w-0 shrink-0 items-center justify-center rounded-[calc(var(--radius-control)-var(--puck-inset))] px-3 py-1 text-sm font-medium text-muted-foreground outline-none select-none',
        'transition-[color] duration-(--motion-duration) ease-(--motion-ease-out) hover:text-foreground data-selected:text-foreground',
        'focus-visible:outline-(length:--focus-ring-width) focus-visible:-outline-offset-(--focus-ring-width) focus-visible:outline-focus-ring focus-visible:outline-solid',
        'data-disabled:pointer-events-none data-disabled:opacity-(--disabled-opacity)',
        "motion-reduce:transition-none [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        className,
      )}
      {...props}
    >
      <span data-slot="tabs-trigger-content" className="inline-flex min-w-0 items-center gap-1.5">
        <span data-slot="tabs-trigger-label" className="min-w-0 truncate">
          {children}
        </span>
        {trailing != null && (
          <span
            data-slot="tabs-trigger-trailing"
            className="shrink-0 font-mono tabular-nums text-muted-foreground transition-colors duration-(--motion-duration) ease-(--motion-ease-out) group-data-selected/tab:text-foreground motion-reduce:transition-none"
          >
            {trailing}
          </span>
        )}
      </span>
    </TabsPrimitiveTab>
  );
}

/**
 * The selected panel. UI SDK keeps the outgoing panel mounted while it ends; it is hidden in that
 * same commit, so the incoming panel takes its place with no frame where both stack.
 */
function TabsContent({ className, ...props }: React.ComponentProps<typeof TabsPrimitivePanel>) {
  return (
    <TabsPrimitivePanel
      className={cn(
        'min-w-0 flex-1 rounded-sm focus-visible:outline-(length:--focus-ring-width) focus-visible:outline-offset-(--focus-ring-offset) focus-visible:outline-focus-ring focus-visible:outline-solid data-ending-style:hidden',
        className,
      )}
      {...props}
    />
  );
}

export { Tabs, TabsList, TabsTrigger, TabsContent };
