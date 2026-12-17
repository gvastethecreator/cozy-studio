import * as React from 'react';
import {
  loadAnimeRuntime,
  loadGsapRuntime,
  loadMotionRuntime,
  type AnimationHandle,
  type AnimeRuntime,
  type GsapRuntime,
  type MotionRuntime,
} from './optional';
import { cubicBezier, DEFAULT_MOTION, type Motion } from './motion';
import type { AnimationEngine } from './types';

export interface EngineRuntimes {
  gsap: React.RefObject<GsapRuntime | null>;
  motion?: React.RefObject<MotionRuntime | null>;
  anime: React.RefObject<AnimeRuntime | null>;
  motionHandles?: React.RefObject<Map<Element, AnimationHandle>>;
  animeHandles: React.RefObject<Map<Element, AnimationHandle>>;
  waapiHandles?: React.RefObject<Map<Element, AnimationHandle>>;
  /** The motion config every route reads: spring, ease and the tempo of authored durations. */
  timing?: Motion;
  /** Changes after an optional runtime resolves so dependent effects can retry its route. */
  version?: number;
}

function cancelAnimationHandle(handle: AnimationHandle | null | undefined) {
  let released = false;
  try {
    if (handle?.kill) {
      handle.kill();
      released = true;
    }
  } catch {
    // A runtime can reject cleanup after it has already completed.
  }

  if (!released) {
    try {
      if (handle?.cancel) {
        handle.cancel();
        released = true;
      }
    } catch {
      // The Web Animations API can throw when an animation is already idle.
    }
  }

  if (!released) {
    try {
      if (handle?.stop) {
        handle.stop();
        released = true;
      }
    } catch {
      // Motion controls can already be stopped when cleanup runs.
    }
  }

  if (!released) {
    try {
      handle?.pause?.();
    } catch {
      // Optional runtimes expose different lifecycle states.
    }
  }
}

/**
 * GSAP and Anime.js play on the frame clock, as CSS and WAAPI do. A transition or a Web Animation
 * started during an event takes the next frame's time as its start and is sampled at each frame's
 * time. GSAP and Anime.js tick on their own clocks (the moment their callback runs, from a start
 * taken at the last tick), so their frames fell up to a frame off the CSS curve: on a lively
 * spring GSAP read 8% overshoot and Anime.js 11%, against 12.8% on CSS. Their tweens are made
 * paused and rendered here at each frame's elapsed time, from the first frame after the dispatch.
 * Motion keeps its own frames and starts on that first frame's time.
 */
interface FrameJob {
  start: number | null;
  delay: number;
  duration: number;
  /** Called with the elapsed time after the delay and the frame's own time. */
  render: (ms: number, time: number) => void;
  end: () => void;
}

const frameJobs = new Map<Element, FrameJob>();
let frameRequest: number | null = null;
/** The frame whose callbacks are running, while `duringFrame` runs. */
let callbackFrame: number | null = null;

/**
 * Runs `run` as part of the frame at `time` (a `requestAnimationFrame` timestamp). A CSS transition
 * set there starts on that frame, so a tween started inside `run` takes that frame as its start on
 * every engine; one started from an event or an effect starts on the next frame.
 */
export function duringFrame<T>(time: number, run: () => T): T {
  const previous = callbackFrame;
  callbackFrame = time;
  try {
    return run();
  } finally {
    callbackFrame = previous;
  }
}

/** `requestAnimationFrame` whose callback runs as part of its frame (`duringFrame`). */
export function onNextFrame(run: () => void): number {
  return requestAnimationFrame((time) => duringFrame(time, run));
}

function runFrameJobs(time: number) {
  frameRequest = null;
  for (const [element, job] of frameJobs) {
    job.start ??= time;
    const elapsed = time - job.start - job.delay;
    if (elapsed < 0) continue;
    const ms = Math.min(elapsed, job.duration);
    job.render(ms, time);
    if (ms < job.duration) continue;
    if (frameJobs.get(element) === job) frameJobs.delete(element);
    job.end();
  }
  if (frameJobs.size) frameRequest = requestAnimationFrame(runFrameJobs);
}

function playOnFrameClock(element: Element, job: Omit<FrameJob, 'start'>) {
  frameJobs.set(element, { ...job, start: callbackFrame });
  frameRequest ??= requestAnimationFrame(runFrameJobs);
}

function stopFrameJob(element: Element) {
  const job = frameJobs.get(element);
  if (!job) return;
  frameJobs.delete(element);
  job.end();
}

const hasFrameClock = () => typeof requestAnimationFrame === 'function';

/** The `to` writes of the CSS tweens started in this task, by element. */
const commits = new Map<Element, () => void>();

function runCommits() {
  const entries = [...commits];
  commits.clear();
  // One style flush per document commits every `from`, so the transitions start there.
  for (const doc of new Set(entries.map(([element]) => element.ownerDocument))) {
    doc.body?.getBoundingClientRect();
  }
  for (const [, write] of entries) write();
}

/**
 * Runs `write` in a microtask, before the next paint and after one reflow shared by every element
 * waiting. A forced reflow per element made each of many instances restyle what the one before it
 * had written. A newer frame for the element, or a stop, drops its waiting write.
 */
export function commitBeforePaint(element: Element, write: () => void) {
  if (!commits.size) queueMicrotask(runCommits);
  commits.set(element, write);
}

/**
 * Ends a Motion animation where it stands. Motion's `cancel()` returns the element to where the
 * animation began, so a retarget or a kill mid-flight would jump back; `stop()` holds the value.
 */
function stopMotionHandle(handle: AnimationHandle | null | undefined) {
  try {
    if (handle?.stop) {
      handle.stop();
      return;
    }
  } catch {
    // A finished Motion animation can reject stop.
  }
  cancelAnimationHandle(handle);
}

/**
 * An optional engine's chunk waits until something wants it: the first animation
 * dispatched on that engine, the reader's first press, key or wheel, or the page's first idle
 * moment after `load`. Loaded from the effect that mounts each animated part, a stored engine came
 * in the phone's load window on every page, animated or not. Until it lands, a route takes CSS, as
 * it did while the chunk was in flight, and the runtime's `version` retries it.
 */
let engineWanted = typeof window === 'undefined';
let engineWantListening = false;
const engineWaiters = new Set<() => void>();
const ENGINE_WANT_EVENTS = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const;

function wantEngines() {
  if (engineWanted) return;
  engineWanted = true;
  for (const type of ENGINE_WANT_EVENTS) window.removeEventListener(type, wantEngines, true);
  for (const run of engineWaiters) run();
  engineWaiters.clear();
}

function whenEngineWanted(run: () => void): () => void {
  if (engineWanted) {
    run();
    return () => {};
  }
  engineWaiters.add(run);
  if (!engineWantListening) {
    engineWantListening = true;
    for (const type of ENGINE_WANT_EVENTS) {
      window.addEventListener(type, wantEngines, { capture: true, passive: true });
    }
    const whenIdle = () => {
      if (typeof window.requestIdleCallback === 'function') {
        window.requestIdleCallback(wantEngines, { timeout: 3000 });
      } else window.setTimeout(wantEngines, 1000);
    };
    if (document.readyState === 'complete') whenIdle();
    else window.addEventListener('load', whenIdle, { once: true });
  }
  return () => engineWaiters.delete(run);
}

export function useEngineRuntimes(
  effectiveEngine: AnimationEngine,
  timing: Motion = DEFAULT_MOTION,
): EngineRuntimes {
  const gsap = React.useRef<GsapRuntime | null>(null);
  const motion = React.useRef<MotionRuntime | null>(null);
  const anime = React.useRef<AnimeRuntime | null>(null);
  const motionHandles = React.useRef(new Map<Element, AnimationHandle>());
  const animeHandles = React.useRef(new Map<Element, AnimationHandle>());
  const waapiHandles = React.useRef(new Map<Element, AnimationHandle>());
  const [version, setVersion] = React.useState(0);

  React.useEffect(() => {
    let mounted = true;
    const currentMotionHandles = motionHandles.current;
    const currentAnimeHandles = animeHandles.current;
    const currentWaapiHandles = waapiHandles.current;
    if (effectiveEngine !== 'gsap') gsap.current = null;
    if (effectiveEngine !== 'motion') motion.current = null;
    if (effectiveEngine !== 'animejs') anime.current = null;
    const stopWaiting = whenEngineWanted(() => {
      if (effectiveEngine === 'gsap') {
        void loadGsapRuntime().then((r) => {
          if (mounted) {
            gsap.current = r;
            setVersion((current) => current + 1);
          }
        });
      }
      if (effectiveEngine === 'motion') {
        void loadMotionRuntime().then((r) => {
          if (mounted) {
            motion.current = r;
            setVersion((current) => current + 1);
          }
        });
      }
      if (effectiveEngine === 'animejs') {
        void loadAnimeRuntime().then((r) => {
          if (mounted) {
            anime.current = r;
            setVersion((current) => current + 1);
          }
        });
      }
    });
    return () => {
      mounted = false;
      stopWaiting();
      for (const handle of currentMotionHandles.values()) {
        cancelAnimationHandle(handle);
      }
      currentMotionHandles.clear();
      for (const handle of currentAnimeHandles.values()) {
        cancelAnimationHandle(handle);
      }
      currentAnimeHandles.clear();
      for (const handle of currentWaapiHandles.values()) {
        cancelAnimationHandle(handle);
      }
      currentWaapiHandles.clear();
    };
  }, [effectiveEngine]);

  return React.useMemo(
    // Keyed on the engine too, so effects that clean up on `[runtimes]` also run on a switch to
    // an engine with nothing to load.
    () => ({ gsap, motion, anime, motionHandles, animeHandles, waapiHandles, version, timing }),
    [version, effectiveEngine, timing],
  );
}

export function resolveAnimateFunction(
  runtime: AnimeRuntime,
): ((target: Element, options: Record<string, unknown>) => unknown) | null {
  if (typeof runtime === 'function') return runtime;
  if (
    typeof runtime === 'object' &&
    runtime &&
    'animate' in runtime &&
    typeof runtime.animate === 'function'
  )
    return runtime.animate;
  return null;
}

export interface PointerTrackingOptions {
  enabled?: boolean;
  coordinateMode?: 'percent' | 'pixel';
  mapPosition: (el: HTMLElement, x: number, y: number, rect: DOMRect) => void;
}

export function usePointerTracking(
  ref: React.RefObject<HTMLElement | null>,
  options: PointerTrackingOptions,
) {
  const { enabled = true, coordinateMode = 'percent', mapPosition } = options;
  const frameRef = React.useRef<number | null>(null);
  const pendingRef = React.useRef<{ clientX: number; clientY: number } | null>(null);
  const enabledRef = React.useRef(enabled);
  const mapRef = React.useRef(mapPosition);

  React.useEffect(() => {
    enabledRef.current = enabled;
    mapRef.current = mapPosition;
  }, [enabled, mapPosition]);

  const flush = React.useCallback(() => {
    frameRef.current = null;
    const el = ref.current;
    const pos = pendingRef.current;
    if (!enabledRef.current || !el || !pos) return;
    const rect = el.getBoundingClientRect();
    const raw = { x: pos.clientX - rect.left, y: pos.clientY - rect.top };
    const mapped =
      coordinateMode === 'percent'
        ? {
            x: rect.width > 0 ? (raw.x / rect.width) * 100 : 0,
            y: rect.height > 0 ? (raw.y / rect.height) * 100 : 0,
          }
        : raw;
    mapRef.current(el, mapped.x, mapped.y, rect);
  }, [coordinateMode, ref]);

  const handleMouseMove = React.useCallback(
    (e: React.MouseEvent) => {
      if (!enabledRef.current || !ref.current) return;
      pendingRef.current = { clientX: e.clientX, clientY: e.clientY };
      if (frameRef.current === null) {
        frameRef.current = requestAnimationFrame(flush);
      }
    },
    [ref, flush],
  );

  React.useEffect(
    () => () => {
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    },
    [],
  );

  return { handleMouseMove, frameRef };
}

export interface AnimationTarget {
  element: Element;
  props: Record<string, unknown>;
}

function hasTransformProps(props: Record<string, unknown>) {
  return (
    'transformPerspective' in props ||
    'perspective' in props ||
    'rotateX' in props ||
    'rotateY' in props ||
    'rotateZ' in props ||
    'skewX' in props ||
    'skewY' in props ||
    'x' in props ||
    'y' in props ||
    'scale' in props ||
    'scaleX' in props ||
    'scaleY' in props ||
    'translateX' in props ||
    'translateY' in props
  );
}

function createTransformValue(props: Record<string, unknown>) {
  const transformParts: string[] = [];
  const perspective = (props.transformPerspective ?? props.perspective) as number | undefined;

  if (perspective != null) transformParts.push(`perspective(${perspective}px)`);
  if ('rotateX' in props) transformParts.push(`rotateX(${props.rotateX as number}deg)`);
  if ('rotateY' in props) transformParts.push(`rotateY(${props.rotateY as number}deg)`);
  if ('rotateZ' in props) transformParts.push(`rotateZ(${props.rotateZ as number}deg)`);

  const x = (props.x ?? props.translateX ?? 0) as number;
  const y = (props.y ?? props.translateY ?? 0) as number;
  const scale = (props.scale ?? 1) as number;

  if (x !== 0 || y !== 0) transformParts.push(`translate3d(${x}px, ${y}px, 0)`);
  if (scale !== 1) transformParts.push(`scale(${scale})`);
  if ('scaleX' in props) transformParts.push(`scaleX(${props.scaleX as number})`);
  if ('scaleY' in props) transformParts.push(`scaleY(${props.scaleY as number})`);
  if ('skewX' in props) transformParts.push(`skewX(${props.skewX as number}deg)`);
  if ('skewY' in props) transformParts.push(`skewY(${props.skewY as number}deg)`);

  return transformParts.join(' ') || 'none';
}

function getComputedStyleValue(element: Element, property: string, fallback: string) {
  if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
    const value = window.getComputedStyle(element).getPropertyValue(property);
    if (value) return value;
  }

  const htmlElement = element as HTMLElement;
  return htmlElement.style?.getPropertyValue(property) || fallback;
}

/** One WAAPI keyframe from engine props, with transforms written as functions, not a matrix. */
function waapiFrame(props: Record<string, unknown>) {
  const frame: Keyframe = {};
  if (hasTransformProps(props)) frame.transform = createTransformValue(props);
  if ('opacity' in props) frame.opacity = props.opacity as number;
  if ('boxShadow' in props) frame.boxShadow = String(props.boxShadow);
  if ('filter' in props) frame.filter = String(props.filter);
  return frame;
}

/** Splits `[from, to]` pairs, when every value is one with a defined start. */
function splitPairs(props: Record<string, unknown>) {
  const entries = Object.entries(props);
  if (
    entries.length === 0 ||
    !entries.every(([, value]) => Array.isArray(value) && value.length === 2 && value[0] != null)
  ) {
    return null;
  }
  return {
    from: Object.fromEntries(entries.map(([key, value]) => [key, (value as unknown[])[0]])),
    to: Object.fromEntries(entries.map(([key, value]) => [key, (value as unknown[])[1]])),
  };
}

/** The target of each `[from, to]` pair, for routes that start from the current frame. */
function pairTargets(props: Record<string, unknown>) {
  return Object.fromEntries(
    Object.entries(props).map(([key, value]) => [key, Array.isArray(value) ? value[1] : value]),
  );
}

function createWaapiKeyframes(element: Element, props: Record<string, unknown>) {
  // Explicit pairs keep the function form, so 0deg to 360deg is a full turn, not a still matrix.
  const pairs = splitPairs(props);
  if (pairs) return [waapiFrame(pairs.from), waapiFrame(pairs.to)] satisfies Keyframe[];
  props = pairTargets(props);
  const target: Keyframe = {};
  const current: Keyframe = {};

  if (hasTransformProps(props)) {
    target.transform = createTransformValue(props);
    current.transform = getComputedStyleValue(element, 'transform', 'none');
  }
  if ('opacity' in props) {
    target.opacity = props.opacity as number;
    current.opacity = getComputedStyleValue(element, 'opacity', '1');
  }
  if ('boxShadow' in props) {
    target.boxShadow = String(props.boxShadow);
    current.boxShadow = getComputedStyleValue(element, 'box-shadow', 'none');
  }
  if ('filter' in props) {
    target.filter = String(props.filter);
    current.filter = getComputedStyleValue(element, 'filter', 'none');
  }

  return [current, target] satisfies Keyframe[];
}

const SPRING_EASES = new Set(['spring', 'bouncy']);
const EASE_OUT_NAMES = new Set(['snappy', 'spring-soft', 'ease-out']);
const EASE_IN = [0.7, 0, 1, 0.3] as const;
const EASE_IN_OUT = [0.65, 0, 0.35, 1] as const;

/**
 * Resolves an ease name against the motion config. Every engine reads the same curve: CSS and
 * WAAPI as a string, GSAP and Anime.js as a function, Motion as a bezier or spring. The ease-out
 * names follow the config's ease; `spring` follows its spring.
 */
function resolveEase(timing: Motion, ease?: string) {
  if (ease && SPRING_EASES.has(ease)) return { kind: 'spring' } as const;
  if (!ease || EASE_OUT_NAMES.has(ease)) {
    return { kind: 'bezier', points: timing.config.ease } as const;
  }
  if (ease === 'power2.in' || ease === 'power3.in' || ease === 'ease-in') {
    return { kind: 'bezier', points: EASE_IN } as const;
  }
  if (ease === 'power2.inOut' || ease === 'power3.inOut' || ease === 'ease-in-out') {
    return { kind: 'bezier', points: EASE_IN_OUT } as const;
  }
  const match = /^cubic-bezier\(([^)]+)\)$/.exec(ease);
  if (match) {
    const points = match[1]!.split(',').map(Number);
    if (points.length === 4 && points.every(Number.isFinite)) {
      return {
        kind: 'bezier',
        points: points as unknown as readonly [number, number, number, number],
      } as const;
    }
  }
  if (ease === 'linear') return { kind: 'bezier', points: [0, 0, 1, 1] as const } as const;
  return { kind: 'bezier', points: timing.config.ease } as const;
}

/** Spring routes take the spring's own time; eased routes scale the authored duration. */
function resolveDuration(timing: Motion, ease: string | undefined, duration: number) {
  return resolveEase(timing, ease).kind === 'spring'
    ? timing.springDurationMs
    : timing.scaleDuration(duration);
}

function normalizeWaapiEasing(timing: Motion, ease?: string) {
  const resolved = resolveEase(timing, ease);
  return resolved.kind === 'spring'
    ? timing.springLinear
    : `cubic-bezier(${resolved.points.join(', ')})`;
}

/**
 * Motion plays the same sampled spring over the same window as GSAP and Anime.js. Its physical
 * spring ends on its own rest rule: it snapped early on lively springs, or outlived the entry's
 * release and left a committed residue (opacity 0.999, a sub-pixel offset).
 */
function motionTiming(timing: Motion, ease: string | undefined, duration: number) {
  const resolved = resolveEase(timing, ease);
  return resolved.kind === 'spring'
    ? { duration: timing.springDurationMs / 1000, ease: timing.springEase }
    : { duration: duration / 1000, ease: [...resolved.points] };
}

function normalizeFunctionEasing(timing: Motion, ease?: string) {
  const resolved = resolveEase(timing, ease);
  if (resolved.kind === 'spring') return timing.springEase;
  return resolved.points === timing.config.ease
    ? timing.easeFunction
    : cubicBezier(...resolved.points);
}

function withCssTransition(
  timing: Motion,
  props: Record<string, unknown>,
  duration: number,
  ease?: string,
  delay = 0,
) {
  if ('transition' in props) return props;

  const easing = normalizeWaapiEasing(timing, ease);
  const delaySuffix = delay > 0 ? ` ${delay}ms` : '';
  return {
    ...props,
    transition: `transform ${duration}ms ${easing}${delaySuffix}, opacity ${duration}ms ${easing}${delaySuffix}, filter ${duration}ms ${easing}${delaySuffix}, box-shadow ${duration}ms ${easing}${delaySuffix}`,
  };
}

/**
 * Starts a native Web Animations API animation and tracks it for cleanup.
 */
export function animateWithWaapi(
  runtimes: EngineRuntimes,
  element: Element,
  keyframes: Keyframe[] | PropertyIndexedKeyframes,
  options?: KeyframeAnimationOptions,
): AnimationHandle | null {
  if (typeof element.animate !== 'function') return null;

  const waapiHandles = runtimes.waapiHandles?.current;
  cancelAnimationHandle(waapiHandles?.get(element));
  waapiHandles?.delete(element);

  try {
    const animation = element.animate(keyframes, options);
    waapiHandles?.set(element, animation);
    const finished = (animation as Animation & { finished?: Promise<Animation> }).finished;
    if (waapiHandles && finished && typeof finished.then === 'function') {
      const removeCancelledAnimation = () => {
        if (waapiHandles.get(element) === animation) {
          waapiHandles.delete(element);
        }
      };
      void finished.then(() => {
        if (waapiHandles.get(element) !== animation) return;

        const commitStyles = (animation as Animation & { commitStyles?: () => void }).commitStyles;
        if (typeof commitStyles !== 'function') return;

        try {
          commitStyles.call(animation);
          animation.cancel();
          waapiHandles.delete(element);
        } catch {
          // Keep the handle when the browser cannot persist the resolved style.
          // A later route or unmount can still cancel its fill state.
        }
      }, removeCancelledAnimation);
    }
    return animation;
  } catch {
    return null;
  }
}

export function dispatchAnimation(
  engine: AnimationEngine,
  runtimes: EngineRuntimes,
  targets: AnimationTarget[],
  defaults?: { duration?: number; ease?: string; delay?: number },
): void {
  for (const { element } of targets) commits.delete(element);
  const timing = runtimes.timing ?? DEFAULT_MOTION;
  const ease = defaults?.ease;
  const duration = resolveDuration(timing, ease, defaults?.duration ?? 260);
  // Delays and staggers are written for Instrument too, so they keep the same rhythm.
  const delay = Math.round(Math.max(0, defaults?.delay ?? 0) * timing.tempo);

  // A zero-length tween renders at once on its own engine; only travel goes on the frame clock.
  const onFrameClock = duration > 0 && hasFrameClock();

  // The first animation on an engine whose chunk has not loaded asks for it; this one takes CSS.
  if (
    (engine === 'gsap' && !runtimes.gsap.current) ||
    (engine === 'motion' && !runtimes.motion?.current) ||
    (engine === 'animejs' && !runtimes.anime.current)
  ) {
    wantEngines();
  }

  if (engine === 'gsap' && runtimes.gsap.current) {
    const gsap = runtimes.gsap.current;
    for (const { element, props } of targets) {
      gsap.killTweensOf?.(element);
      stopFrameJob(element);
      const tween = gsap.to?.(element, {
        ...props,
        duration: duration / 1000,
        ease: normalizeFunctionEasing(timing, ease),
        ...(delay > 0 ? { delay: delay / 1000 } : {}),
        overwrite: 'auto',
      });
      if (onFrameClock && tween?.time && tween.pause) {
        tween.pause();
        playOnFrameClock(element, {
          delay,
          duration,
          render: (ms) => tween.time?.(ms / 1000),
          // A paused tween stays on GSAP's root timeline until it is killed; its values stay.
          end: () => tween.kill?.(),
        });
      }
    }
    return;
  }

  if (engine === 'motion' && runtimes.motion?.current?.animate) {
    const animate = runtimes.motion.current.animate;
    const motionHandles = runtimes.motionHandles?.current;
    for (const { element, props } of targets) {
      stopFrameJob(element);
      stopMotionHandle(motionHandles?.get(element));
      motionHandles?.delete(element);
      const start = (startTime?: number) => {
        const handle = animate(element, props, {
          ...motionTiming(timing, ease, duration),
          ...(delay > 0 ? { delay: delay / 1000 } : {}),
          ...(startTime === undefined ? {} : { startTime }),
        });
        // Motion reads the start values on its next frame, so its first render came a frame after
        // its clock started: the Dialog skipped its first 9% and read 174 ms at Tempo 0.5 against
        // 192 on CSS. Reading the duration resolves every pending animation now, in this frame.
        if (handle) Reflect.get(handle, 'duration');
        if (handle) motionHandles?.set(element, handle);
      };
      // Motion runs its own frames but starts from the moment `animate` is called, up to a frame
      // before the frame CSS starts on; started from the next frame with that frame's time, it
      // reads the same curve as CSS (its Dialog at Tempo 0.5 read 175 ms against 192). Inside a
      // frame's callbacks it starts at once, on that frame, as CSS does.
      if (onFrameClock && callbackFrame !== null) start(callbackFrame);
      else if (onFrameClock) {
        playOnFrameClock(element, {
          delay: 0,
          duration: 0,
          render: (_ms, time) => start(time),
          end: () => {},
        });
      } else start();
    }
    return;
  }

  if (engine === 'animejs' && runtimes.anime.current) {
    const animate = resolveAnimateFunction(runtimes.anime.current);
    if (animate) {
      for (const { element, props } of targets) {
        stopFrameJob(element);
        cancelAnimationHandle(runtimes.animeHandles.current.get(element));
        const handle = animate(element, {
          ...props,
          duration,
          ease: normalizeFunctionEasing(timing, ease),
          ...(delay > 0 ? { delay } : {}),
        }) as AnimationHandle | null | undefined;
        if (handle) runtimes.animeHandles.current.set(element, handle);
        if (onFrameClock && handle?.seek && handle.pause) {
          handle.pause();
          playOnFrameClock(element, {
            delay,
            duration,
            render: (ms) => handle.seek?.(ms),
            end: () => {},
          });
        }
      }
      return;
    }
  }

  if (engine === 'waapi') {
    for (const { element, props } of targets) {
      stopFrameJob(element);
      const keyframes = createWaapiKeyframes(element, props);
      const animation = animateWithWaapi(runtimes, element, keyframes, {
        duration,
        easing: normalizeWaapiEasing(timing, ease),
        ...(delay > 0 ? { delay } : {}),
        fill: 'forwards',
      });

      if (!animation) {
        applyCssAnimation(
          runtimes,
          element,
          withCssTransition(timing, pairTargets(props), duration, ease, delay),
        );
      }
    }
    return;
  }

  for (const { element, props } of targets) {
    applyCssAnimation(runtimes, element, withCssTransition(timing, props, duration, ease, delay));
  }
}

function applyCssAnimation(
  runtimes: EngineRuntimes,
  element: Element,
  props: Record<string, unknown>,
) {
  stopFrameJob(element);
  const motionHandles = runtimes.motionHandles?.current;
  stopMotionHandle(motionHandles?.get(element));
  motionHandles?.delete(element);
  cancelAnimationHandle(runtimes.animeHandles.current.get(element));
  runtimes.animeHandles.current.delete(element);
  const waapiHandles = runtimes.waapiHandles?.current;
  cancelAnimationHandle(waapiHandles?.get(element));
  waapiHandles?.delete(element);
  const el = element as HTMLElement;
  if (hasTransformProps(props)) {
    const transform = createTransformValue(props);
    el.style.transform = transform === 'none' ? '' : transform;
  }
  if ('opacity' in props) el.style.opacity = String(props.opacity);
  if ('filter' in props) el.style.filter = String(props.filter);
  if ('boxShadow' in props) el.style.boxShadow = String(props.boxShadow);
  if ('transition' in props) el.style.transition = String(props.transition);
}

export function killEngineTweens(
  runtimes: EngineRuntimes,
  ...elements: (Element | null | undefined)[]
) {
  const gsap = runtimes.gsap.current;
  for (const el of elements) {
    if (!el) continue;
    commits.delete(el);
    gsap?.killTweensOf?.(el);
    stopFrameJob(el);
    const motionHandles = runtimes.motionHandles?.current;
    stopMotionHandle(motionHandles?.get(el));
    motionHandles?.delete(el);
    cancelAnimationHandle(runtimes.animeHandles.current.get(el));
    runtimes.animeHandles.current.delete(el);
    const waapiHandles = runtimes.waapiHandles?.current;
    cancelAnimationHandle(waapiHandles?.get(el));
    waapiHandles?.delete(el);
  }
}
