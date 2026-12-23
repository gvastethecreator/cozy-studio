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
 * A flat switch in two solid tones: no outline, light or shadow. Off, a gray knob rests at the start
 * of a quiet track. On, the track takes `--control-fill` and the knob, in the tone of the panel,
 * slides to the end, so the state reads from the position as well as from the tone. Both knobs keep
 * 3:1 against what lies under them (WCAG 1.4.11).
 */
const switchVariants = cva(
  // `before` makes the area to press at least 24 px high.
  "peer group/switch relative inline-flex shrink-0 touch-manipulation items-center rounded-full bg-(--control-rail) px-[3px] outline-hidden before:absolute before:-inset-1 before:content-[''] focus-visible:outline-(length:--focus-ring-width) focus-visible:outline-offset-(--focus-ring-offset) focus-visible:outline-focus-ring focus-visible:outline-solid disabled:cursor-not-allowed disabled:opacity-(--disabled-opacity) aria-disabled:cursor-not-allowed aria-disabled:opacity-(--disabled-opacity) data-checked:bg-(--control-fill) data-disabled:cursor-not-allowed data-disabled:opacity-(--disabled-opacity) motion-reduce:transition-none forced-colors:bg-[ButtonText] forced-colors:forced-color-adjust-none forced-colors:data-checked:bg-[Highlight]",
  {
    variants: {
      size: {
        sm: 'h-4 w-7 [--switch-thumb-size:0.625rem]',
        default: 'h-5 w-9 [--switch-thumb-size:0.875rem]',
        lg: 'h-6 w-11 [--switch-thumb-size:1.125rem]',
      },
    },
    defaultVariants: {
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
  return (
    <SwitchPrimitive
      ref={composedRef}
      data-size={size}
      aria-labelledby={props['aria-label'] ? undefined : labelId}
      className={cn(switchVariants({ size }), className)}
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
          {trackContent != null && (
            <span
              aria-hidden="true"
              data-slot="switch-track-content"
              className="pointer-events-none absolute inset-0 flex items-center justify-between px-2 text-xs/4 font-normal"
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
                {thumbContent != null && (
                  <span
                    aria-hidden="true"
                    data-slot="switch-thumb-content"
                    className="flex size-full items-center justify-center [&_svg]:size-3"
                  >
                    {typeof thumbContent === 'function' ? thumbContent(state) : thumbContent}
                  </span>
                )}
              </SwitchThumb>
            )}
            className={cn(
              'pointer-events-none relative z-(--layer-raised) block size-(--switch-thumb-size) shrink-0 rounded-full bg-muted-foreground transition-[background-color] duration-(--state-time) ease-out group-data-checked/switch:bg-(--surface-panel) motion-reduce:transition-none forced-colors:bg-[Canvas] forced-colors:group-data-checked/switch:bg-[HighlightText]',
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
