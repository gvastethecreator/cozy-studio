import * as React from 'react';
import {
  Switch as SwitchPrimitive,
  SwitchThumb as SwitchThumbPrimitive,
  type SwitchState,
} from '@ui-sdk/react/switch';
import { useComposedRefs } from '@/lib/compose-refs';
import { useFieldControl } from '@ui-sdk/react/field';
import { cva, type VariantProps } from 'class-variance-authority';

import { cn } from '@/lib/utils';
import {
  dispatchAnimation,
  killEngineTweens,
  useAnimationEngine,
  useEngineRuntimes,
  type AnimationEngine,
} from '@/lib/animation';
import type { MotionPreference } from '@/lib/animation/motion';
import { withMotionStyle } from '@/lib/animation/motion-style';
import { useMotion } from '@/lib/animation/runtime';

/**
 * Instrument switch: a recessed well with a machined thumb. Turning it on slides the thumb on the
 * shared spring and lights the track with the signal, so the state reads from light at 3:1 or more
 * against off (WCAG 1.4.11), not from position alone. The edge is `--control-edge` (3:1 on every
 * page surface) at the theme's border width, never under 1 px.
 *
 * One signal says "on" (Instrument §2): the fill. The LED joins it where the theme's State
 * light is "Fill and LED" (`--state-led`), or where `indicator` asks for it.
 */
const switchVariants = cva(
  // The visible SDK button and its form input share the disabled state.
  // The thumb's side inset equals its top and bottom gap at every border width: each size's track
  // is 4 px taller than its thumb, so the gap is 2 px less the border (at a 2 px border the
  // thumb touched the top and bottom and stopped 2 px short of the end).
  'peer group/switch relative inline-flex shrink-0 touch-manipulation items-center rounded-md border border-control-edge px-[max(0px,calc(2px-var(--border-size)))] outline-hidden transition-[background-color,box-shadow,border-color] duration-(--motion-duration) ease-(--motion-ease-out) focus-visible:outline-(length:--focus-ring-width) focus-visible:outline-offset-(--focus-ring-offset) focus-visible:outline-focus-ring focus-visible:outline-solid disabled:cursor-not-allowed disabled:opacity-(--disabled-opacity) aria-disabled:cursor-not-allowed aria-disabled:opacity-(--disabled-opacity) data-disabled:cursor-not-allowed data-disabled:opacity-(--disabled-opacity) motion-reduce:transition-none',
  {
    variants: {
      variant: {
        // On: the track fills with the signal.
        default:
          'bg-(--track) shadow-(--well-shadow) data-checked:border-signal data-checked:bg-signal data-checked:shadow-[inset_0_1px_2px_color-mix(in_oklab,var(--shadow-color)_30%,transparent),0_0_12px_-4px_var(--signal-glow)]',
        // On: the edge takes the signal and the LED lights; the track stays clear.
        outline:
          'bg-transparent data-checked:border-signal data-checked:shadow-[0_0_12px_-4px_var(--signal-glow)]',
        // On: a signal tint over the well (`--signal-soft`: 52 % or more, so it keeps 3:1, or
        // 4.5:1 at high contrast, on every page surface in every theme), no LED.
        soft: 'bg-(--track) shadow-(--well-shadow) data-checked:border-(--signal-soft) data-checked:bg-(--signal-soft)',
      },
      size: {
        sm: 'h-5 w-9 [--switch-led-inset:0.4375rem] [--switch-thumb-size:1rem]',
        default: 'h-6 w-[2.875rem] [--switch-led-inset:0.5rem] [--switch-thumb-size:1.25rem]',
        lg: 'h-8 w-15 [--switch-led-inset:0.6875rem] [--switch-thumb-size:1.75rem]',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);

function SwitchThumb({
  checked,
  animationEngine,
  motion,
  ref,
  ...props
}: React.ComponentProps<'span'> & {
  checked: boolean;
  animationEngine?: AnimationEngine;
  /** This instance's motion: a preset name, a partial config, or `false` for none. */
  motion?: MotionPreference;
}) {
  const elementRef = React.useRef<HTMLSpanElement>(null);
  const initializedRef = React.useRef(false);
  const {
    effectiveAnimationEngine,
    reduceMotion,
    motion: timing,
  } = useAnimationEngine(animationEngine, { motion });
  const runtimes = useEngineRuntimes(effectiveAnimationEngine, timing);
  const setRef = React.useCallback(
    (element: HTMLSpanElement | null) => {
      elementRef.current = element;
      if (typeof ref === 'function') return ref(element);
      if (ref) ref.current = element;
    },
    [ref],
  );

  React.useLayoutEffect(() => {
    const element = elementRef.current;
    const track = element?.parentElement;
    if (!element || !track) return;
    // A new observer reports the current size once, in the same frame as the toggle. The same
    // target dispatched again restarts GSAP, Anime.js and WAAPI (CSS ignores it), so those engines
    // started a frame after CSS; only a real change of travel moves the thumb again.
    let target: number | null = null;
    // An unchecked thumb rests at 0, so only a checked one reads the track's layout.
    const travelX = () => {
      const style = getComputedStyle(track);
      const travel = Math.max(
        0,
        track.clientWidth -
          element.offsetWidth -
          parseFloat(style.paddingLeft) -
          parseFloat(style.paddingRight),
      );
      return travel * (style.direction === 'rtl' ? -1 : 1);
    };
    const update = () => {
      const x = checked ? travelX() : 0;
      if (x === target) return;
      target = x;
      const instant = !initializedRef.current || reduceMotion;
      if (effectiveAnimationEngine !== 'css') element.style.transition = 'none';
      dispatchAnimation(
        instant ? 'css' : effectiveAnimationEngine,
        runtimes,
        [{ element, props: { x } }],
        instant ? { duration: 0 } : { ease: 'spring' },
      );
      initializedRef.current = true;
    };
    update();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update);
    observer?.observe(track);
    observer?.observe(element);
    return () => {
      observer?.disconnect();
      killEngineTweens(runtimes, element);
    };
  }, [checked, effectiveAnimationEngine, reduceMotion, runtimes]);

  return <span {...props} ref={setRef} data-animation-engine={effectiveAnimationEngine} />;
}

/**
 * What says "on". `fill`: the track fills (the outline variant: its edge takes the signal).
 * `led`: the signal LED lights and the track keeps its well. `both`: the fill and the LED.
 * Unset, the default and soft variants follow the nearest theme's State light (`--state-led`: the
 * fill, or the fill and the LED), and the outline variant, which has no fill, lights its LED.
 * The soft variant draws no LED: its tint says "on".
 */
export type SwitchIndicator = 'fill' | 'led' | 'both';

/** The ids that name the `Switch` inside a `SwitchLabel`, so it names itself in the first markup. */
const SwitchLabelContext = React.createContext<string | undefined>(undefined);

/**
 * A `<label>` that names the `Switch` inside it, including before hydration. The label's own text, each run of children beside a direct
 * `Switch` child, goes in a `<span id>` (`display: contents`, so the layout does not change), and
 * the switch points `aria-labelledby` at those spans in the server markup too: its name is the
 * label's words without the switch's own track text. A switch nested deeper is named by the whole
 * label. Clicking the label toggles the switch.
 */
function SwitchLabel({ id, children, ...props }: React.ComponentProps<'label'>) {
  const generatedId = React.useId();
  const labelId = id ?? generatedId;
  const nodes = React.Children.toArray(children);
  const hasDirectSwitch = nodes.some((node) => React.isValidElement(node) && node.type === Switch);
  if (!hasDirectSwitch) {
    return (
      <SwitchLabelContext.Provider value={labelId}>
        <label data-slot="switch-label" id={labelId} {...props}>
          {children}
        </label>
      </SwitchLabelContext.Provider>
    );
  }
  const textIds: string[] = [];
  const content: React.ReactNode[] = [];
  let run: React.ReactNode[] = [];
  const closeRun = () => {
    if (run.length === 0) return;
    const textId = `${labelId}-text-${textIds.length}`;
    textIds.push(textId);
    content.push(
      <span key={textId} id={textId} data-slot="switch-label-text" className="contents">
        {run}
      </span>,
    );
    run = [];
  };
  for (const node of nodes) {
    if (React.isValidElement(node) && node.type === Switch) {
      closeRun();
      content.push(node);
    } else {
      run.push(node);
    }
  }
  closeRun();
  return (
    <SwitchLabelContext.Provider value={textIds.length > 0 ? textIds.join(' ') : labelId}>
      <label data-slot="switch-label" id={labelId} {...props}>
        {content}
      </label>
    </SwitchLabelContext.Provider>
  );
}

function Switch({
  className,
  size = 'default',
  variant = 'default',
  indicator,
  animationEngine,
  motion,
  thumbClassName,
  thumbStyle,
  thumbContent,
  trackContent,
  uncheckedValue,
  inputRef,
  ref,
  ...props
}: React.ComponentProps<typeof SwitchPrimitive> & {
  size?: 'sm' | 'default' | 'lg';
  uncheckedValue?: string;
  inputRef?: React.Ref<HTMLInputElement>;
  /** What says "on": the fill, the LED, or both. Unset, the theme's State light decides. */
  indicator?: SwitchIndicator;
  animationEngine?: AnimationEngine;
  /** This instance's motion: a preset name, a partial config, or `false` for none. */
  motion?: MotionPreference;
  thumbClassName?: string;
  thumbStyle?: React.CSSProperties;
  thumbContent?: React.ReactNode | ((state: SwitchState) => React.ReactNode);
  /** Decorative track content. Supply the accessible label on the root. */
  trackContent?: React.ReactNode;
} & VariantProps<typeof switchVariants>) {
  const { motionStyle } = useMotion(motion);
  const field = useFieldControl();
  const formName = props.name ?? field?.name;
  const rootRef = React.useRef<HTMLButtonElement>(null);
  const composedRef = useComposedRefs(ref, rootRef);
  React.useImperativeHandle(
    inputRef,
    () => rootRef.current?.nextElementSibling as HTMLInputElement,
    [],
  );
  const labelId = React.useContext(SwitchLabelContext);
  const resolvedVariant = variant ?? 'default';
  // `theme`: the nearest theme's State light, read in CSS so a stage keeps its own choice.
  const mode =
    indicator ??
    (resolvedVariant === 'outline' ? 'led' : resolvedVariant === 'soft' ? 'fill' : 'theme');
  const showLed = resolvedVariant !== 'soft' && mode !== 'fill';
  // The LED prints in the signal's foreground on a filled track, and glows in the signal on a well.
  const ledOnFill = resolvedVariant === 'default' && mode !== 'led';
  return (
    <SwitchPrimitive
      ref={composedRef}
      data-size={size}
      data-variant={resolvedVariant}
      data-indicator={mode}
      aria-labelledby={props['aria-label'] ? undefined : labelId}
      className={cn(
        switchVariants({ variant: resolvedVariant, size }),
        // The LED alone says "on": the default track keeps its well and its edge.
        resolvedVariant === 'default' &&
          mode === 'led' &&
          'data-checked:border-control-edge data-checked:bg-(--track) data-checked:shadow-(--well-shadow)',
        className,
      )}
      {...props}
      style={withMotionStyle(motionStyle, props.style)}
    >
      {(state) => (
        <>
          {uncheckedValue !== undefined && formName && !state.checked && (
            <input
              type="hidden"
              name={formName}
              form={props.form}
              value={uncheckedValue}
              disabled={state.disabled}
            />
          )}
          {showLed && (
            // No dim LED at rest on a filled variant: off, the clear track says it. The outline
            // variant keeps a faint LED, its only light.
            <span
              aria-hidden="true"
              data-slot="switch-led"
              className={cn(
                'pointer-events-none absolute start-(--switch-led-inset) top-1/2 size-1 -translate-y-1/2 rounded-full bg-signal transition-[opacity,box-shadow] duration-(--motion-duration) ease-(--motion-ease-out) motion-reduce:transition-none',
                resolvedVariant === 'outline' ? 'opacity-15' : 'opacity-0',
                mode === 'theme'
                  ? 'group-data-checked/switch:opacity-(--state-led,0)'
                  : 'group-data-checked/switch:opacity-100',
                ledOnFill
                  ? 'group-data-checked/switch:bg-signal-foreground'
                  : 'group-data-checked/switch:shadow-[0_0_8px_var(--signal-glow)]',
              )}
            />
          )}
          {trackContent != null && (
            <span
              aria-hidden="true"
              data-slot="switch-track-content"
              className="pointer-events-none absolute inset-0 flex items-center justify-between px-2 text-xs/4 font-semibold"
            >
              {trackContent}
            </span>
          )}
          <SwitchThumbPrimitive
            render={(thumbProps, state) => (
              <SwitchThumb
                {...thumbProps}
                checked={state.checked}
                animationEngine={animationEngine}
                motion={motion}
              >
                <span
                  aria-hidden="true"
                  data-slot="switch-thumb-content"
                  className="flex size-full items-center justify-center [&_svg]:size-3.5"
                >
                  {thumbContent == null ? (
                    <span
                      data-slot="switch-thumb-grip"
                      className="h-[38%] w-[3px] border-x-1 border-s-foreground/18 border-e-(color:--shadow-color)/35"
                    />
                  ) : typeof thumbContent === 'function' ? (
                    thumbContent(state)
                  ) : (
                    thumbContent
                  )}
                </span>
              </SwitchThumb>
            )}
            className={cn(
              'pointer-events-none relative z-(--layer-raised) block size-(--switch-thumb-size) shrink-0 rounded-[calc(var(--radius)*0.6)] bg-[linear-gradient(var(--control-top),var(--control-bottom))] text-foreground shadow-(--control-shadow) group-[:hover:not([data-disabled])]/switch:brightness-[1.15] motion-reduce:transition-none',
              // Forced colours drop its fill and shadow: a system-colour edge keeps the thumb in view.
              'forced-colors:border forced-colors:border-solid',
              thumbClassName,
            )}
            style={thumbStyle}
          />
        </>
      )}
    </SwitchPrimitive>
  );
}

export { Switch, SwitchLabel, switchVariants };
