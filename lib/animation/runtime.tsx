import * as React from 'react';
import {
  DEFAULT_MOTION_CONFIG,
  createMotion,
  resolveMotionConfig,
  type Motion,
  type MotionConfig,
  type MotionOverride,
  type MotionPreference,
  type MotionPresetName,
} from './motion';
import {
  loadAnimationEnginePackage,
  registerAnimationEngines,
  warnMissingAnimationEngineDependency,
  type AnimationEngineModule,
} from './optional';
import {
  DEFAULT_ANIMATION_ENGINE,
  FALLBACK_ANIMATION_ENGINE,
  getAnimationEngineCapabilities,
  isOptionalAnimationEngine,
  type AnimationEngine,
} from './types';

interface AnimationContextValue {
  engine: AnimationEngine;
  fallbackEngine: AnimationEngine;
  warnOnMissingDependency: boolean;
  motion: MotionConfig;
}

export interface AnimationProviderProps {
  children: React.ReactNode;
  engine?: AnimationEngine;
  fallbackEngine?: AnimationEngine;
  warnOnMissingDependency?: boolean;
  /**
   * The app's motion: a preset name or a partial config on top of a preset. Every engine reads it.
   * The CSS route reads the matching `--motion-*` tokens from the theme stylesheet.
   */
  motion?: MotionPresetName | MotionOverride;
  /** Engines the app opted into, such as `[gsapEngine]`. CSS and WAAPI need none. */
  engines?: readonly AnimationEngineModule[];
}

const defaultContextValue: AnimationContextValue = {
  engine: DEFAULT_ANIMATION_ENGINE,
  fallbackEngine: FALLBACK_ANIMATION_ENGINE,
  warnOnMissingDependency: true,
  motion: DEFAULT_MOTION_CONFIG,
};

const AnimationContext = React.createContext<AnimationContextValue>(defaultContextValue);

/** A stable key for a motion preference, so an inline object does not re-resolve every render. */
function preferenceKey(preference: MotionPreference | undefined) {
  return typeof preference === 'object' ? JSON.stringify(preference) : String(preference);
}

export function AnimationProvider({
  children,
  engine = DEFAULT_ANIMATION_ENGINE,
  fallbackEngine = FALLBACK_ANIMATION_ENGINE,
  warnOnMissingDependency = true,
  motion,
  engines,
}: AnimationProviderProps) {
  // Registration is idempotent and must land before children start loading their engine.
  if (engines) registerAnimationEngines(engines);
  const motionKey = preferenceKey(motion);
  const motionConfig = React.useMemo(
    () => resolveMotionConfig(DEFAULT_MOTION_CONFIG, motion),
    // oxlint-disable-next-line react/exhaustive-deps -- `motionKey` compares `motion` by value
    [motionKey],
  );
  const value = React.useMemo<AnimationContextValue>(
    () => ({
      engine,
      fallbackEngine,
      warnOnMissingDependency,
      motion: motionConfig,
    }),
    [engine, fallbackEngine, warnOnMissingDependency, motionConfig],
  );

  return <AnimationContext.Provider value={value}>{children}</AnimationContext.Provider>;
}

/**
 * Gives a subtree its own motion and keeps the parent's engine settings, such as a stage that
 * previews a theme before the site applies it.
 */
export function MotionScope({
  motion,
  children,
}: {
  motion: MotionPresetName | MotionOverride;
  children: React.ReactNode;
}) {
  const parent = React.useContext(AnimationContext);
  const motionKey = preferenceKey(motion);
  const motionConfig = React.useMemo(
    () => resolveMotionConfig(DEFAULT_MOTION_CONFIG, motion),
    // oxlint-disable-next-line react/exhaustive-deps -- `motionKey` compares `motion` by value
    [motionKey],
  );
  const value = React.useMemo(() => ({ ...parent, motion: motionConfig }), [parent, motionConfig]);
  return <AnimationContext.Provider value={value}>{children}</AnimationContext.Provider>;
}

export const useIsomorphicLayoutEffect =
  typeof window === 'undefined' ? React.useEffect : React.useLayoutEffect;

const mediaQueries = new Map<string, MediaQueryList | null>();
let mediaQuerySource: Window['matchMedia'] | undefined;
/**
 * One list per query for the page: many components read the same two queries every render. A new
 * `matchMedia` (a test that replaces it) starts a new set.
 */
function mediaQueryList(query: string) {
  if (mediaQuerySource !== window.matchMedia) {
    mediaQueries.clear();
    mediaQuerySource = window.matchMedia;
  }
  let list = mediaQueries.get(query);
  if (list === undefined) {
    list = typeof window.matchMedia === 'function' ? window.matchMedia(query) : null;
    mediaQueries.set(query, list);
  }
  return list;
}
const noMatch = () => false;

/**
 * A media query's match. It reads false on the server and while React hydrates pre-rendered HTML
 * (which the server rendered without it), and the browser's answer from the next render on.
 */
function useMediaQuery(query: string) {
  const subscribe = React.useCallback(
    (onChange: () => void) => {
      const list = mediaQueryList(query);
      list?.addEventListener('change', onChange);
      return () => list?.removeEventListener('change', onChange);
    },
    [query],
  );
  const getSnapshot = React.useCallback(() => mediaQueryList(query)?.matches ?? false, [query]);
  return React.useSyncExternalStore(subscribe, getSnapshot, noMatch);
}

export function useReducedMotionPreference() {
  return useMediaQuery('(prefers-reduced-motion: reduce)');
}

export function useFinePointerCapability() {
  return useMediaQuery('(pointer: fine)');
}

export interface MotionResult {
  /** The resolved config and everything an engine derives from it. */
  motion: Motion;
  /**
   * The `--motion-*` custom properties of a per-instance `motion` prop, for the component root,
   * so its CSS transitions follow the same config. Undefined when the instance inherits the theme.
   */
  motionStyle: React.CSSProperties | undefined;
}

/**
 * Resolves a component's `motion` prop on top of the app's motion. A preset name replaces it, a
 * partial config merges into it, and `false` turns travel off as reduced motion does.
 */
export function useMotion(preference?: MotionPreference): MotionResult {
  const context = React.useContext(AnimationContext);
  const key = preferenceKey(preference);
  return React.useMemo(() => {
    const motion = createMotion(resolveMotionConfig(context.motion, preference));
    return {
      motion,
      motionStyle: preference === undefined ? undefined : (motion.cssVars as React.CSSProperties),
    };
    // oxlint-disable-next-line react/exhaustive-deps -- `key` compares `preference` by value
  }, [context.motion, key]);
}

export interface ResolvedAnimationEngineResult extends MotionResult {
  animationEngine: AnimationEngine;
  effectiveAnimationEngine: AnimationEngine;
  fallbackAnimationEngine: AnimationEngine;
  /** The user asked for reduced motion, the motion config is still, or the prop is `false`. */
  reduceMotion: boolean;
  capabilities: ReturnType<typeof getAnimationEngineCapabilities>;
  optionalEngineAvailable: boolean | null;
}

export interface ResolveAnimationEngineOptions {
  loadOptionalRuntime?: boolean;
  /** The component's `motion` prop. */
  motion?: MotionPreference;
}

export function useResolvedAnimationEngine(
  animationEngine?: AnimationEngine,
  { loadOptionalRuntime = true, motion: motionPreference }: ResolveAnimationEngineOptions = {},
): ResolvedAnimationEngineResult {
  const context = React.useContext(AnimationContext);
  const prefersReducedMotion = useReducedMotionPreference();
  const { motion, motionStyle } = useMotion(motionPreference);
  const reduceMotion = prefersReducedMotion || motion.config.reducedMotion;
  const resolvedAnimationEngine = animationEngine ?? context.engine;
  const [optionalEngineAvailable, setOptionalEngineAvailable] = React.useState<boolean | null>(
    isOptionalAnimationEngine(resolvedAnimationEngine) ? null : true,
  );

  React.useEffect(() => {
    if (!isOptionalAnimationEngine(resolvedAnimationEngine)) {
      setOptionalEngineAvailable(true);
      return;
    }

    if (!loadOptionalRuntime) {
      setOptionalEngineAvailable(null);
      return;
    }

    let mounted = true;

    void loadAnimationEnginePackage(resolvedAnimationEngine).then((module) => {
      if (!mounted) {
        return;
      }

      const isAvailable = Boolean(module);
      setOptionalEngineAvailable(isAvailable);

      if (!isAvailable && context.warnOnMissingDependency) {
        warnMissingAnimationEngineDependency(resolvedAnimationEngine, context.fallbackEngine);
      }
    });

    return () => {
      mounted = false;
    };
  }, [
    context.fallbackEngine,
    context.warnOnMissingDependency,
    loadOptionalRuntime,
    resolvedAnimationEngine,
  ]);

  const effectiveAnimationEngine =
    isOptionalAnimationEngine(resolvedAnimationEngine) && optionalEngineAvailable === false
      ? context.fallbackEngine
      : resolvedAnimationEngine;

  return React.useMemo(
    () => ({
      animationEngine: resolvedAnimationEngine,
      effectiveAnimationEngine,
      fallbackAnimationEngine: context.fallbackEngine,
      reduceMotion,
      capabilities: getAnimationEngineCapabilities(effectiveAnimationEngine),
      optionalEngineAvailable,
      motion,
      motionStyle,
    }),
    [
      context.fallbackEngine,
      effectiveAnimationEngine,
      optionalEngineAvailable,
      reduceMotion,
      resolvedAnimationEngine,
      motion,
      motionStyle,
    ],
  );
}

export const useAnimationEngine = useResolvedAnimationEngine;
