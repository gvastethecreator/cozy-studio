import { useAnimationEngine } from './animation';
import {
  MOTION_EASE,
  REDUCED_MOTION_EASE,
  motionDuration,
  prefersReducedMotion,
} from '../lib/motionPreference';
import React, {
  createContext,
  use,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useCallback,
  useState,
  useEffectEvent,
  type ComponentPropsWithoutRef,
  type PropsWithChildren,
  type Ref,
} from 'react';

type MotionValue = number | string;

type MotionState = {
  opacity?: number;
  scale?: number;
  x?: MotionValue;
  y?: MotionValue;
  width?: MotionValue;
  height?: MotionValue;
  filter?: string;
  rotate?: MotionValue;
  zIndex?: number;
  transformOrigin?: string;
  transition?: MotionTransition;
};

type VariantResolver = MotionState | ((custom: never) => MotionState);

type MotionTransitionValue = {
  duration?: number;
  delay?: number;
  ease?: string | number[];
  type?: 'spring' | 'tween';
  stiffness?: number;
  damping?: number;
};

type MotionTransition = MotionTransitionValue | Record<string, MotionTransitionValue>;

type MotionProps = {
  initial?: false | string | MotionState;
  animate?: string | MotionState;
  exit?: string | MotionState;
  variants?: Variants;
  custom?: unknown;
  transition?: MotionTransition;
  layout?: boolean;
  onAnimationComplete?: () => void;
};

type PresenceConfig = {
  initial: boolean;
  custom?: unknown;
  present?: boolean;
};

type MotionRenderableState = false | string | MotionState | undefined;

type MotionTag = 'div' | 'button';
type GsapTween = { kill?: () => void };
type GsapContext = { kill: (revert: boolean) => void };
type GsapLike = {
  set: (target: Element, vars: Record<string, unknown>) => void;
  to: (target: Element, vars: Record<string, unknown>) => GsapTween;
  context?: (callback: () => void, scope?: Element | null) => GsapContext;
};

let gsapLoader: Promise<GsapLike> | null = null;

const useIsomorphicLayoutEffect = typeof document === 'undefined' ? useEffect : useLayoutEffect;

const defaultPresenceConfig: PresenceConfig = {
  initial: true,
  custom: undefined,
};

const PresenceConfigContext = createContext<PresenceConfig>(defaultPresenceConfig);

function loadGsap() {
  gsapLoader ??= import('./motionRuntime').then((module) => {
    return module.default as GsapLike;
  });

  return gsapLoader;
}

/**
 * Mirror a forwarded ref into both callback refs and mutable ref objects.
 */
function assignRef<T>(ref: Ref<T | null> | undefined, value: T | null) {
  if (!ref) return;

  if (typeof ref === 'function') {
    ref(value);
    return;
  }

  ref.current = value;
}

/**
 * Narrow a Motion transition object away from the per-property transition map.
 */
function isTransitionValue(transition?: MotionTransition): transition is MotionTransitionValue {
  if (!transition) return false;

  return ['duration', 'delay', 'ease', 'type', 'stiffness', 'damping'].some(
    (key) => key in transition,
  );
}

/**
 * Normalize Framer-style ease values into GSAP eases.
 */
function normalizeEase(ease?: MotionTransitionValue['ease']) {
  if (Array.isArray(ease) || !ease) return MOTION_EASE;

  if (ease === 'easeOut') return 'power2.out';
  if (ease === 'easeIn') return 'power2.in';
  if (ease === 'easeInOut') return 'power2.inOut';

  return ease;
}

/**
 * Collapse either a single transition or a property transition map into the
 * subset of values the GSAP adapter currently applies.
 */
function normalizeTransition(transition?: MotionTransition) {
  if (!transition) {
    return { duration: 0.28, delay: 0, ease: MOTION_EASE };
  }

  if (isTransitionValue(transition)) {
    return {
      duration: transition.duration ?? (transition.type === 'spring' ? 0.42 : 0.28),
      delay: transition.delay ?? 0,
      ease: transition.type === 'spring' ? MOTION_EASE : normalizeEase(transition.ease),
    };
  }

  const values = Object.values(transition);
  const first = values[0];
  const longestDuration = values.reduce((duration, entry) => {
    return Math.max(duration, entry.duration ?? 0);
  }, 0);
  const longestDelay = values.reduce((delay, entry) => {
    return Math.max(delay, entry.delay ?? 0);
  }, 0);

  return {
    duration: longestDuration || (first?.type === 'spring' ? 0.42 : 0.28),
    delay: longestDelay,
    ease: first?.type === 'spring' ? MOTION_EASE : normalizeEase(first?.ease),
  };
}

/**
 * Resolve a named variant or inline state into a concrete animation payload.
 */
function resolveState(
  state: MotionRenderableState,
  variants: Variants | undefined,
  custom: unknown,
) {
  if (state == null || state === false) return null;

  if (typeof state === 'string') {
    const variant = variants?.[state];
    if (!variant) return null;
    return typeof variant === 'function' ? variant(custom as never) : variant;
  }

  return state;
}

function stripTransition(state: MotionState | null | undefined) {
  if (!state) return null;

  const { transition, ...values } = state;
  return {
    values,
    transition,
  };
}

function splitOpacity(values: Record<string, unknown>) {
  const fade: Record<string, unknown> = {};
  const rest: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(values)) {
    (key === 'opacity' || key === 'autoAlpha' ? fade : rest)[key] = value;
  }
  return { fade, rest };
}

/**
 * Create a tiny `motion.*` compatible primitive backed by GSAP.
 */
function createMotionComponent<Tag extends MotionTag>(tagName: Tag) {
  type ElementType = Tag extends 'button' ? HTMLButtonElement : HTMLDivElement;
  type Props = ComponentPropsWithoutRef<Tag> & MotionProps & { ref?: Ref<ElementType> };

  return function GsapMotionComponent({
    initial,
    animate,
    exit,
    variants,
    custom,
    transition,
    layout: _layout,
    onAnimationComplete,
    style,
    ref: forwardedRef,
    ...rest
  }: Props) {
    const elementRef = useRef<ElementType | null>(null);
    const hasAnimatedRef = useRef(false);
    const presenceConfig = use(PresenceConfigContext);
    const resolvedCustom = custom ?? presenceConfig.custom;

    const initialState = useMemo(
      () => stripTransition(resolveState(initial, variants, resolvedCustom)),
      [initial, variants, resolvedCustom],
    );
    const animateState = useMemo(
      () =>
        stripTransition(
          resolveState(presenceConfig.present === false ? exit : animate, variants, resolvedCustom),
        ),
      [animate, exit, variants, resolvedCustom, presenceConfig.present],
    );
    const mergedTransition = useMemo(
      () => normalizeTransition(animateState?.transition ?? transition),
      [animateState?.transition, transition],
    );
    const setRefs = useCallback(
      (value: ElementType | null) => {
        elementRef.current = value;
        assignRef(forwardedRef, value);
      },
      [forwardedRef],
    );
    const initialStateKey = JSON.stringify(initialState);
    const animateStateKey = JSON.stringify(animateState);
    const mergedTransitionKey = JSON.stringify(mergedTransition);

    useIsomorphicLayoutEffect(() => {
      let isCancelled = false;
      let tween: GsapTween | undefined;
      let context: GsapContext | undefined;

      void loadGsap().then((gsap) => {
        const element = elementRef.current;
        if (isCancelled || !element || !animateState) return;

        const runAnimation = () => {
          const reduce = prefersReducedMotion();
          const exiting = presenceConfig.present === false;
          const shouldSkipInitial = !hasAnimatedRef.current && presenceConfig.initial === false;
          const target = animateState.values as Record<string, unknown>;
          // Reduced motion fades opacity only; travel, scale and blur jump to the target.
          const { fade, rest: still } = splitOpacity(target);
          const startValues = shouldSkipInitial
            ? target
            : !hasAnimatedRef.current
              ? (initialState?.values as Record<string, unknown> | undefined)
              : null;

          if (startValues) {
            gsap.set(element, reduce ? { ...startValues, ...still } : startValues);
          }

          if (!shouldSkipInitial || hasAnimatedRef.current) {
            if (reduce) gsap.set(element, still);
            const values = reduce ? fade : target;
            tween = gsap.to(element, {
              ...values,
              duration: reduce
                ? Object.keys(fade).length
                  ? motionDuration('--dur-fast')
                  : 0
                : exiting
                  ? motionDuration('--dur-fast')
                  : Math.min(mergedTransition.duration, motionDuration('--dur-base')),
              delay: reduce || exiting ? 0 : mergedTransition.delay,
              ease: reduce ? REDUCED_MOTION_EASE : mergedTransition.ease,
              overwrite: 'auto',
              onComplete: onAnimationComplete,
            });
          }

          if (shouldSkipInitial) {
            onAnimationComplete?.();
          }

          hasAnimatedRef.current = true;
        };

        context = gsap.context ? gsap.context(runAnimation, element) : undefined;
        if (!context) runAnimation();
      });

      return () => {
        isCancelled = true;
        // Reversals continue from the visible frame instead of restoring pre-entry styles.
        context?.kill(false);
        tween?.kill?.();
      };
    }, [
      initialStateKey,
      animateStateKey,
      mergedTransitionKey,
      presenceConfig.initial,
      presenceConfig.present,
      onAnimationComplete,
    ]);

    if (tagName === 'button') {
      return (
        <button
          type="button"
          {...(rest as ComponentPropsWithoutRef<'button'>)}
          ref={setRefs as Ref<HTMLButtonElement>}
          style={style}
          data-motion-surface
        />
      );
    }

    return (
      <div
        {...(rest as ComponentPropsWithoutRef<'div'>)}
        ref={setRefs as Ref<HTMLDivElement>}
        style={style}
        data-motion-surface
      />
    );
  };
}

function PresenceItem({
  children,
  present,
  onExit,
  initial,
  custom,
}: PropsWithChildren<PresenceConfig & { present: boolean; onExit: () => void }>) {
  const parent = use(PresenceConfigContext);
  const { reduceMotion, animationEngine } = useAnimationEngine();
  const finish = useEffectEvent(onExit);
  useEffect(() => {
    if (present) return;
    const timer = window.setTimeout(finish, reduceMotion ? 0 : 220);
    return () => window.clearTimeout(timer);
  }, [present, reduceMotion]);
  const active = present && parent.present !== false;
  const value = useMemo(() => ({ initial, custom, present: active }), [initial, custom, active]);
  return (
    <PresenceConfigContext.Provider value={value}>
      <div
        className="studio-presence"
        data-state={present ? 'open' : 'closed'}
        data-animation-engine={animationEngine}
        data-reduced-motion={reduceMotion}
        inert={!present}
        aria-hidden={!present || undefined}
      >
        {children}
      </div>
    </PresenceConfigContext.Provider>
  );
}

/** Retain removed keyed surfaces for their exit; hidden surfaces cannot receive input. */
export function AnimatePresence({
  children,
  initial = true,
  custom,
  mode = 'sync',
}: PropsWithChildren<{
  initial?: boolean;
  mode?: 'wait' | 'sync' | 'popLayout';
  custom?: unknown;
}>) {
  const [previous, setPrevious] = useState(children);
  const [retained, setRetained] = useState(() =>
    React.Children.toArray(children).filter(React.isValidElement),
  );
  const current = React.Children.toArray(children).filter(React.isValidElement);
  const waiting =
    mode === 'wait' && retained.some((child) => !current.some((item) => item.key === child.key));
  if (previous !== children) {
    setPrevious(children);
    setRetained([
      ...current,
      ...retained.filter((child) => !current.some((next) => next.key === child.key)),
    ]);
  }
  return (
    <>
      {retained
        .filter((child) => !waiting || !current.some((item) => item.key === child.key))
        .map((child) => {
          const next = current.find((item) => item.key === child.key);
          return (
            <PresenceItem
              key={child.key}
              initial={initial}
              custom={custom}
              present={Boolean(next)}
              onExit={() => setRetained((items) => items.filter((item) => item.key !== child.key))}
            >
              {next ?? child}
            </PresenceItem>
          );
        })}
    </>
  );
}

// react-doctor-disable-next-line react-doctor/only-export-components -- factory-created React components
export const MotionDiv = createMotionComponent('div');

export type Variants = Record<string, VariantResolver>;
