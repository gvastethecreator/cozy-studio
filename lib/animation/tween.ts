import * as React from 'react';

import {
  commitBeforePaint,
  dispatchAnimation,
  duringFrame,
  killEngineTweens,
  useEngineRuntimes,
  type EngineRuntimes,
} from './hooks';
import { useAnimationEngine } from './runtime';
import type { MotionPreference } from './motion';
import type { AnimationEngine } from './types';

/** Animated properties, as `dispatchAnimation` takes them. */
export type TweenProps = Record<string, unknown>;

export interface TweenOptions {
  duration?: number;
  ease?: string;
  delay?: number;
}

const pending = new WeakMap<Element, number>();

function writeFrame(
  engine: AnimationEngine,
  runtimes: EngineRuntimes,
  element: Element,
  frame: TweenProps,
) {
  const gsap = engine === 'gsap' ? runtimes.gsap.current : null;
  if (gsap?.set) {
    gsap.set(element, { ...frame });
    // Like the other routes: a transition left by a CSS-route tween (one that ran before the
    // runtime loaded) would otherwise drag every GSAP frame behind it.
    (element as HTMLElement).style.transition = 'none';
  } else dispatchAnimation('css', runtimes, [{ element, props: { ...frame, transition: 'none' } }]);
}

/**
 * Writes a frame at once through the engine that will animate from it. A stopped Motion tween can
 * still render its last value on the next frame, so the frame is written again then, unless an
 * animation has started from it.
 */
export function setFrame(
  engine: AnimationEngine,
  runtimes: EngineRuntimes,
  element: Element,
  frame: TweenProps,
) {
  killEngineTweens(runtimes, element);
  writeFrame(engine, runtimes, element, frame);
  const token = (pending.get(element) ?? 0) + 1;
  pending.set(element, token);
  if (typeof requestAnimationFrame === 'undefined') return;
  requestAnimationFrame(() => {
    if (pending.get(element) === token) writeFrame(engine, runtimes, element, frame);
  });
}

/**
 * Plays `from` to `to` through the selected engine. `dispatchAnimation` starts from the current
 * frame, so this writes `from` first; Motion and Anime.js keep their own transform values, and
 * WAAPI would read `from` back as a matrix (which loses a full turn), so those three also get each
 * property as a `[from, to]` keyframe pair. The tween starts before the next paint.
 */
export function animateFromTo(
  engine: AnimationEngine,
  runtimes: EngineRuntimes,
  element: Element,
  from: TweenProps,
  to: TweenProps,
  options: TweenOptions = {},
) {
  setFrame(engine, runtimes, element, from);
  // The animation takes over from here, so the pending rewrite of `from` is dropped.
  pending.set(element, (pending.get(element) ?? 0) + 1);
  // The CSS route transitions from the computed frame, so `from` is committed before `to` lands.
  // A JS engine whose chunk has not landed yet also takes this route (see dispatchAnimation).
  const cssRoute =
    engine === 'css' ||
    (engine === 'gsap' && !runtimes.gsap.current) ||
    (engine === 'motion' && !runtimes.motion?.current) ||
    (engine === 'animejs' && !runtimes.anime.current);
  if (cssRoute) {
    commitBeforePaint(element, () =>
      dispatchAnimation(engine, runtimes, [{ element, props: to }], options),
    );
    return;
  }
  // Other engines take explicit `[from, to]` keyframes or set state directly, with no reflow.
  const paired = engine === 'motion' || engine === 'animejs' || engine === 'waapi';
  const props = paired
    ? Object.fromEntries(Object.entries(to).map(([key, value]) => [key, [from[key], value]]))
    : to;
  dispatchAnimation(engine, runtimes, [{ element, props }], options);
}

/** The frame an element shows now, mid-tween included, read from its computed style. */
export function readFrame(element: Element) {
  const style = getComputedStyle(element);
  // Test DOMs without DOMMatrix read as untransformed.
  const matrix =
    style.transform && style.transform !== 'none' && typeof DOMMatrixReadOnly !== 'undefined'
      ? new DOMMatrixReadOnly(style.transform)
      : { a: 1, b: 0, c: 0, d: 1, m41: 0, m42: 0 };
  return {
    x: matrix.m41,
    y: matrix.m42,
    scaleX: Math.hypot(matrix.a, matrix.b),
    scaleY: Math.hypot(matrix.c, matrix.d),
    rotateZ: (Math.atan2(matrix.b, matrix.a) * 180) / Math.PI,
    opacity: Number(style.opacity),
  };
}

/**
 * Runs callbacks at their offsets (ms) on animation frames, then `onDone`. Returns a cancel
 * function. Effects use it to start one tween per character or child at its own time. A tween a
 * step starts takes the step's frame as its start on every engine (`duringFrame`).
 */
export function runTimeline(steps: Array<[number, () => void]>, onDone?: () => void): () => void {
  const ordered = [...steps].sort((a, b) => a[0] - b[0]);
  let index = 0;
  let frame = 0;
  let start: number | null = null;
  const tick = (now: number) => {
    const origin = (start ??= now);
    duringFrame(now, () => {
      while (index < ordered.length && ordered[index]![0] <= now - origin) ordered[index++]![1]();
    });
    if (index < ordered.length) frame = requestAnimationFrame(tick);
    else onDone?.();
  };
  frame = requestAnimationFrame(tick);
  return () => cancelAnimationFrame(frame);
}

/**
 * The tween functions above, bound to the selected engine, its runtimes and the motion config: `play` is
 * `animateFromTo` (snappy ease by default), `set` is `setFrame`, and `stop` ends running tweens
 * where they stand.
 */
export function useEnginePlayer(animationEngine?: AnimationEngine, motion?: MotionPreference) {
  const {
    effectiveAnimationEngine: engine,
    reduceMotion,
    motion: timing,
    motionStyle,
  } = useAnimationEngine(animationEngine, { motion });
  const runtimes = useEngineRuntimes(engine, timing);

  const set = React.useCallback(
    (element: Element, props: TweenProps) => setFrame(engine, runtimes, element, props),
    [engine, runtimes],
  );

  const play = React.useCallback(
    (element: Element, from: TweenProps, to: TweenProps, options: TweenOptions = {}) =>
      animateFromTo(engine, runtimes, element, from, to, {
        ...options,
        ease: options.ease ?? 'snappy',
      }),
    [engine, runtimes],
  );

  const stop = React.useCallback(
    (...elements: (Element | null | undefined)[]) => killEngineTweens(runtimes, ...elements),
    [runtimes],
  );

  return { engine, reduceMotion, motion: timing, motionStyle, play, set, stop };
}
