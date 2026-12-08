'use client';

import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import {
  Toggle as TogglePrimitive,
  ToggleGroup as ToggleGroupPrimitive,
} from '@ui-sdk/react/toggle';

import {
  dispatchAnimation,
  killEngineTweens,
  useAnimationEngine,
  useEngineRuntimes,
  type AnimationEngine,
} from '@/lib/animation';
import { SelectionFeedback } from '@/lib/animation/selection-feedback';
import { cn } from '@/lib/utils';
import type { MotionPreference } from '@/lib/animation/motion';
import { withMotionStyle } from '@/lib/animation/motion-style';
import { useMotion } from '@/lib/animation/runtime';

/**
 * Instrument toggle: a latching key. Released, it is a machined surface; pressed, it sinks into
 * the panel. One signal says "on" (Instrument §2): by default the fill, as the theme's State light
 * sets it; `indicator="led"` lights a signal LED instead, for keys whose state is a light (mute,
 * solo, arm, record, power), and `"both"` sinks and lights. In a `ToggleGroup` the keys sit in one
 * well; with single choice a raised puck springs to the pressed key. `attached={false}` sets the
 * keys apart instead, spaced by `--toggle-group-gap`.
 */
const toggleVariants = cva(
  [
    'group/toggle relative inline-flex shrink-0 touch-manipulation items-center justify-center gap-2 rounded-lg text-[13px]/5 font-normal whitespace-nowrap text-muted-foreground outline-hidden select-none',
    'transition-[translate,scale,box-shadow,filter,background-color,color] duration-(--motion-spring-duration) ease-(--motion-spring)',
    'motion-safe:active:translate-y-(--interaction-press-translate) motion-safe:active:scale-(--interaction-press-scale) active:duration-(--motion-press-duration) active:ease-(--motion-ease-out)',
    'hover:text-foreground focus-visible:outline-(length:--focus-ring-width) focus-visible:outline-solid focus-visible:outline-offset-(--focus-ring-offset) focus-visible:outline-focus-ring',
    'data-pressed:text-foreground disabled:pointer-events-none disabled:opacity-(--disabled-opacity)',
    'motion-reduce:transform-none motion-reduce:translate-none motion-reduce:scale-none motion-reduce:transition-none',
    "[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  ].join(' '),
  {
    variants: {
      variant: {
        default:
          'bg-[linear-gradient(var(--control-top),var(--control-bottom))] shadow-(--control-shadow) hover:brightness-[1.12] data-pressed:bg-well data-pressed:bg-none data-pressed:shadow-(--control-shadow-press) data-pressed:hover:brightness-100',
        outline:
          'bg-transparent shadow-[inset_0_0_0_var(--border-size)_color-mix(in_oklab,var(--foreground)_calc(15%*var(--border-strength)),transparent)] hover:bg-foreground/5 data-pressed:bg-well data-pressed:shadow-(--control-shadow-press)',
        ghost:
          'bg-transparent hover:bg-foreground/7 data-pressed:bg-well data-pressed:shadow-(--control-shadow-press)',
      },
      size: {
        sm: 'h-(--control-height-sm) min-w-(--control-height-sm) px-2',
        default: 'h-(--control-height) min-w-(--control-height) px-3',
        lg: 'h-(--control-height-lg) min-w-(--control-height-lg) px-4 text-sm',
      },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  },
);

type ToggleStyle = VariantProps<typeof toggleVariants>;

/**
 * What says "on" while a key is pressed. `fill`: the key sinks into the well and draws the
 * `--control-edge` ring (a 3:1 cue on any surface). `led`: the key keeps its released surface and
 * its signal LED lights. `both`: it sinks and lights. `none` is the earlier name of `fill`.
 * Unset, a key follows the nearest theme's State light (`--state-led`: fill, or fill and LED).
 */
export type ToggleIndicator = 'fill' | 'led' | 'both' | 'none';

type GroupContextValue = ToggleStyle & {
  /** Keys share one well (true) or stand apart as separate keys (false). */
  attached: boolean;
  puck: boolean;
  indicator: ToggleIndicator | undefined;
};

const ToggleGroupContext = React.createContext<GroupContextValue | null>(null);

/**
 * A pressed key's surface while its LED alone says "on": the released look of its variant, so the
 * fill does not double the signal.
 */
const LED_ONLY_PRESSED = {
  default:
    'data-pressed:bg-[linear-gradient(var(--control-top),var(--control-bottom))] data-pressed:shadow-(--control-shadow) data-pressed:hover:brightness-[1.12]',
  outline:
    'data-pressed:bg-transparent data-pressed:shadow-[inset_0_0_0_var(--border-size)_color-mix(in_oklab,var(--foreground)_calc(15%*var(--border-strength)),transparent)] data-pressed:hover:bg-foreground/5',
  ghost: 'data-pressed:bg-transparent data-pressed:shadow-none data-pressed:hover:bg-foreground/7',
  attached: 'data-pressed:bg-none data-pressed:shadow-none',
} as const;

type ToggleProps = React.ComponentProps<typeof TogglePrimitive> &
  ToggleStyle & {
    /**
     * What says "on": the fill, the signal LED, or both. Unset, the theme's State light decides
     * (the fill by default). A group with a puck lets the puck say it.
     */
    indicator?: ToggleIndicator;
    leading?: React.ReactNode;
    /** Replaces `leading` while pressed, such as a check icon after "Follow". */
    pressedLeading?: React.ReactNode;
    trailing?: React.ReactNode;
    /** Replaces `children` while pressed, such as "Following" after "Follow". */
    pressedChildren?: React.ReactNode;
    animationEngine?: AnimationEngine;
    /** This instance's motion: a preset name, a partial config, or `false` for none. */
    motion?: MotionPreference;
  };

function Toggle({
  className,
  variant,
  size,
  indicator,
  leading,
  pressedLeading,
  trailing,
  pressedChildren,
  animationEngine,
  motion,
  children,
  render,
  ...props
}: ToggleProps) {
  const group = React.useContext(ToggleGroupContext);
  const resolvedVariant = variant ?? group?.variant ?? 'default';
  const resolvedSize = size ?? group?.size ?? 'default';
  const chosen = indicator ?? group?.indicator;
  // `theme`: the nearest theme's State light, read in CSS so a stage keeps its own choice.
  const mode = chosen === undefined ? 'theme' : chosen === 'none' ? 'fill' : chosen;
  const puck = Boolean(group?.puck);
  const showLed = !puck && mode !== 'fill';
  const ledOnly = !puck && mode === 'led';

  const { motionStyle } = useMotion(motion);
  return (
    <TogglePrimitive
      data-variant={group?.attached ? 'group' : resolvedVariant}
      data-size={resolvedSize}
      data-indicator={puck ? 'puck' : mode}
      className={(state) =>
        cn(
          toggleVariants({ variant: resolvedVariant, size: resolvedSize }),
          group?.attached &&
            'z-(--layer-raised) min-w-0 rounded-md bg-none shadow-none hover:bg-foreground/5 data-pressed:bg-transparent',
          group?.attached &&
            !puck &&
            'data-pressed:bg-[linear-gradient(var(--control-top),var(--control-bottom))] data-pressed:shadow-(--control-shadow)',
          puck && 'active:translate-y-0 active:scale-100',
          ledOnly && LED_ONLY_PRESSED[group?.attached ? 'attached' : resolvedVariant],
          // When the fill says "on", a pressed key's tone sits close to a released one, so it draws
          // the `--control-edge` ring: a 3:1 state cue on any page surface (1.4.11).
          !puck &&
            !ledOnly &&
            'data-pressed:inset-ring-(length:--border-size) data-pressed:inset-ring-control-edge',
          typeof className === 'function' ? className(state) : className,
        )
      }
      {...props}
      style={withMotionStyle(motionStyle, props.style)}
      render={(elementProps, state) => {
        const content = (
          <>
            {state.pressed && pressedLeading !== undefined ? pressedLeading : leading}
            {state.pressed && pressedChildren !== undefined ? pressedChildren : children}
            {trailing}
            {showLed && (
              // No dim LED at rest: a released key shows nothing there.
              <span
                data-slot="toggle-led"
                className={cn(
                  'pointer-events-none absolute end-2 top-2 size-1',
                  mode === 'theme' && 'opacity-(--state-led,0)',
                )}
                aria-hidden="true"
              >
                <SelectionFeedback
                  active={state.pressed}
                  animationEngine={animationEngine}
                  motion={motion}
                  className="absolute inset-0 block size-1 rounded-full bg-signal shadow-[0_0_7px_var(--signal-glow)]"
                />
              </span>
            )}
          </>
        );
        const merged = { ...elementProps, children: content };
        // A caller's `render` keeps working: it receives the key's props and content.
        if (typeof render === 'function') return render(merged, state);
        if (React.isValidElement(render)) return React.cloneElement(render, merged);
        return <button {...merged} />;
      }}
    />
  );
}

/**
 * The puck is a raised surface, close to the well in tone, so the label inks carry the state
 * (1.4.11). Inside the group the muted ink is 55% foreground over the well: released keys keep
 * 4.5:1 or more on the well and 3:1 or more against the pressed key's foreground, light and dark.
 * The theme states it (`--puck-ink`): under Glass the well is a tint over whatever shows through,
 * so no mix with it holds 4.5:1 in both appearances, and the released keys take the muted ink.
 * The inks then sit under 3:1 apart, so Glass rings the puck in the muted ink too (`--puck-edge`,
 * transparent elsewhere).
 */
const PUCK_INK = { '--muted-foreground': 'var(--puck-ink)' } as React.CSSProperties;

type ToggleGroupProps = Omit<React.ComponentProps<typeof ToggleGroupPrimitive>, 'children'> & {
  children?: React.ReactNode;
} & ToggleStyle & {
    /** Keeps one key pressed: pressing the only pressed key does nothing. Use it for modes. */
    required?: boolean;
    /**
     * What says "on" on every key (see `Toggle`). Unset, the theme's State light decides. A
     * single-choice attached group shows the puck instead.
     */
    indicator?: ToggleIndicator;
    /**
     * `true` (default) joins the keys in one recessed well, with a puck for single choice.
     * `false` sets them apart as separate keys, each sinking and lighting its own LED.
     */
    attached?: boolean;
    animationEngine?: AnimationEngine;
    /** This instance's motion: a preset name, a partial config, or `false` for none. */
    motion?: MotionPreference;
  };

/** Reads a group's pressed key and returns the puck's writes, or null when nothing moves. */
type PuckMeasure = () => (() => void) | null;

/**
 * Puck updates queued in one task run together after it, before the frame paints: every group's
 * reads first, then every write. Read and written one group at a time, each read laid out the
 * whole page again (a Customize list has a group per row; L13 traced 405 ms of forced layout in
 * one commit on the phone profile).
 */
const puckQueue = new Set<PuckMeasure>();

function flushPucks() {
  const measures = [...puckQueue];
  puckQueue.clear();
  const writes = measures.map((measure) => measure());
  for (const write of writes) write?.();
}

function schedulePuck(measure: PuckMeasure) {
  if (puckQueue.size === 0) queueMicrotask(flushPucks);
  puckQueue.add(measure);
}

/**
 * Keys in one recessed well. Single choice (the default) gives each key an equal share and a
 * raised puck that springs to the pressed key; `multiple` latches each key on its own, with LEDs.
 * `attached={false}` drops the well: the keys stand apart and wrap, spaced by `--toggle-group-gap`.
 */
function ToggleGroup({
  className,
  variant = 'default',
  size = 'default',
  multiple = false,
  required = false,
  indicator,
  attached = true,
  orientation,
  loop = true,
  animationEngine,
  motion,
  onValueChange,
  children,
  ...props
}: ToggleGroupProps) {
  const puck = !multiple && attached;
  const groupRef = React.useRef<HTMLDivElement | null>(null);
  const puckRef = React.useRef<HTMLSpanElement | null>(null);
  const placedRef = React.useRef(false);
  const {
    effectiveAnimationEngine,
    reduceMotion,
    motion: timing,
  } = useAnimationEngine(animationEngine, { motion });
  const runtimes = useEngineRuntimes(effectiveAnimationEngine, timing);
  const contextValue = React.useMemo(
    () => ({ variant, size, attached, puck, indicator }),
    [attached, indicator, puck, size, variant],
  );

  React.useLayoutEffect(() => {
    const groupElement = groupRef.current;
    const puckElement = puckRef.current;
    if (!puck || !groupElement || !puckElement) return;
    placedRef.current = false;
    let active = true;
    let target = '';

    const measure: PuckMeasure = () => {
      if (!active) return null;
      const pressed = groupElement.querySelector<HTMLElement>(
        ':scope > [data-slot="toggle"][data-pressed]',
      );
      if (!pressed) {
        return () => {
          puckElement.style.opacity = '0';
          placedRef.current = false;
          target = '';
        };
      }
      const width = pressed.offsetWidth;
      const height = pressed.offsetHeight;
      const x = pressed.offsetLeft - puckElement.offsetLeft;
      const y = pressed.offsetTop - puckElement.offsetTop;
      // The observer's first report and a resize that keeps the key's box ask for no move.
      const next = `${x} ${y} ${width} ${height}`;
      if (next === target) return null;
      return () => {
        target = next;
        puckElement.style.width = `${width}px`;
        puckElement.style.height = `${height}px`;
        const instant = !placedRef.current || reduceMotion;
        if (effectiveAnimationEngine !== 'css') puckElement.style.transition = 'none';
        dispatchAnimation(
          instant ? 'css' : effectiveAnimationEngine,
          runtimes,
          [{ element: puckElement, props: { x, y, opacity: 1 } }],
          instant ? { duration: 0 } : { ease: 'spring' },
        );
        placedRef.current = true;
      };
    };
    const update = () => schedulePuck(measure);

    update();
    const mutations = new MutationObserver(update);
    mutations.observe(groupElement, {
      subtree: true,
      attributes: true,
      attributeFilter: ['data-pressed'],
    });
    const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update);
    resize?.observe(groupElement);
    return () => {
      active = false;
      puckQueue.delete(measure);
      mutations.disconnect();
      resize?.disconnect();
      killEngineTweens(runtimes, puckElement);
    };
  }, [effectiveAnimationEngine, puck, reduceMotion, runtimes]);

  return (
    <ToggleGroupPrimitive
      ref={groupRef}
      data-variant={variant}
      data-size={size}
      data-required={required || undefined}
      data-attached={attached ? undefined : 'false'}
      multiple={multiple}
      orientation={orientation}
      loop={loop}
      onValueChange={(value, eventDetails) => {
        if (required && value.length === 0) {
          eventDetails.cancel();
          return;
        }
        onValueChange?.(value, eventDetails);
      }}
      className={(state) =>
        cn(
          !attached
            ? 'flex w-fit flex-wrap items-center gap-(--toggle-group-gap,0.375rem) data-[orientation=vertical]:flex-col data-[orientation=vertical]:items-stretch'
            : [
                // `--puck-inset`: the named 2 px optical inset of a segmented well (Instrument §1).
                'relative isolate w-fit gap-(--puck-inset) rounded-lg p-(--puck-inset)',
                puck
                  ? 'grid auto-cols-fr grid-flow-col data-[orientation=vertical]:grid-flow-row'
                  : 'flex data-[orientation=vertical]:flex-col',
                variant === 'ghost' ? 'bg-transparent' : 'bg-well shadow-(--well-shadow)',
              ],
          typeof className === 'function' ? className(state) : className,
        )
      }
      {...props}
      // Under the caller's style, like a motion style.
      style={withMotionStyle(puck ? PUCK_INK : undefined, props.style)}
    >
      {puck && (
        <span
          ref={puckRef}
          aria-hidden="true"
          data-slot="toggle-group-puck"
          data-animation-engine={effectiveAnimationEngine}
          className="pointer-events-none absolute start-(--puck-inset) top-(--puck-inset) rounded-md bg-[linear-gradient(var(--control-top),var(--control-bottom))] opacity-0 shadow-(--control-shadow) inset-ring-(length:--border-size) inset-ring-(color:--puck-edge)"
        />
      )}
      <ToggleGroupContext.Provider value={contextValue}>{children}</ToggleGroupContext.Provider>
    </ToggleGroupPrimitive>
  );
}

export { Toggle, ToggleGroup, toggleVariants };
