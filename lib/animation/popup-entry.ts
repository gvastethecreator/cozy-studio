import * as React from 'react';

import {
  dispatchAnimation,
  killEngineTweens,
  onNextFrame,
  useEngineRuntimes,
  type EngineRuntimes,
} from './hooks';
import { DEFAULT_MOTION, type Motion, type MotionPreference } from './motion';
import { useAnimationEngine } from './runtime';
import type { AnimationEngine } from './types';

/** Start values of a popup entry. Omitted keys do not animate. */
export interface PopupEntryPose {
  opacity?: number;
  x?: number;
  y?: number;
  scale?: number;
}

/** How a popup enters: Primitive starting styles (`css`), an engine tween, or no travel. */
export type PopupEntryMode = 'css' | 'engine' | 'instant';

const REST: Required<PopupEntryPose> = { opacity: 1, x: 0, y: 0, scale: 1 };

/** The inline styles an engine entry may leave, removed when it settles or the exit starts. */
const RELEASED_PROPERTIES = ['opacity', 'transform', 'transition', 'translate', 'rotate', 'scale'];

/**
 * Offset of an anchored popup toward its anchor, read from the popup's `data-side`. The distance and
 * start scale come from the motion config (`enter`).
 */
export function anchoredEntryPose(
  element: HTMLElement,
  timing: Motion = DEFAULT_MOTION,
): PopupEntryPose {
  const distance = timing.config.enter.distance;
  const side = element.getAttribute('data-custom-side') ?? element.getAttribute('data-side');
  const offset =
    side === 'top'
      ? { y: distance }
      : side === 'left' || side === 'inline-start'
        ? { x: distance }
        : side === 'right' || side === 'inline-end'
          ? { x: -distance }
          : { y: -distance };
  return { opacity: 0, scale: timing.config.enter.scale, ...offset };
}

/**
 * Entry on the shared spring through the selected engine, for an element that mounts: a popup, a
 * chip, a token. It starts at `from` (a pose, or a function of the element) and springs to rest.
 *
 * - `startingStyle` (default): the CSS engine keeps the primitive's `data-starting-style` transition
 *   (gate those classes with `not-data-[entry=engine]:` or `data-[animation-engine=css]:`); the
 *   other engines tween. Without it, every engine tweens, CSS included.
 * - `enabled: false` leaves the entry to CSS with `startingStyle`, and to no travel without it.
 * - Reduced motion and `motion: false` open with no travel.
 *
 * Every engine exits through `data-ending-style`: inline styles are released when the primitive marks
 * the exit, because it waits for the element's own animations before it unmounts.
 *
 * A popup that the primitive mounts closed (`data-closed`, kept for the next open) waits: its entry plays
 * when it opens (`data-open`), on that open and on every later one, never on a closed element.
 */
export function usePopupEntry({
  from,
  startingStyle = true,
  enabled = true,
  animationEngine,
  motion,
  lifecycle,
}: {
  from: PopupEntryPose | ((element: HTMLElement, timing: Motion) => PopupEntryPose);
  startingStyle?: boolean;
  enabled?: boolean;
  animationEngine?: AnimationEngine;
  motion?: MotionPreference;
  /** A containing SDK part can own the popup lifecycle while the tween targets its surface. */
  lifecycle?: (element: HTMLElement) => HTMLElement;
}) {
  const {
    effectiveAnimationEngine,
    reduceMotion,
    motion: timing,
    motionStyle,
  } = useAnimationEngine(animationEngine, { motion });
  const runtimes = useEngineRuntimes(effectiveAnimationEngine, timing);
  const mode: PopupEntryMode = reduceMotion
    ? 'instant'
    : !enabled
      ? startingStyle
        ? 'css'
        : 'instant'
      : startingStyle && effectiveAnimationEngine === 'css'
        ? 'css'
        : 'engine';
  // The ref reads the latest values when an entry plays, so it keeps one identity. A new ref
  // would make React attach it again to every popup on screen, and each would replay its entry:
  // a stack whose `motion` changes as a toast arrives would play the entry on the toast leaving.
  const values = { from, engine: effectiveAnimationEngine, mode, runtimes, timing, lifecycle };
  const latest = React.useRef(values);
  React.useInsertionEffect(() => {
    latest.current = values;
  });

  // A callback ref with a cleanup (React 19), so one hook can serve many popups, such as a
  // stack of toasts.
  const ref = React.useCallback(
    (element: HTMLElement | null) => {
      if (!element) return;

      const stateElement = latest.current.lifecycle?.(element) ?? element;
      let frame = 0;
      let timer = 0;
      // The runtimes of the entry in flight, or null when this element holds no inline entry.
      let playing: EngineRuntimes | null = null;
      // GSAP takes over the transform with the individual properties too (`translate`, `rotate`,
      // `scale`), so they leave with it: an inline `scale: none` would beat the exit's 0.98.
      const release = () => {
        if (!playing) return;
        window.cancelAnimationFrame(frame);
        window.clearTimeout(timer);
        killEngineTweens(playing, element);
        for (const property of RELEASED_PROPERTIES) element.style.removeProperty(property);
        playing = null;
      };
      const play = () => {
        release();
        const { from: pose, engine, mode: current, runtimes: active, timing } = latest.current;
        if (
          current !== 'engine' ||
          stateElement.hasAttribute('data-instant') ||
          stateElement.hasAttribute('data-group-instant')
        )
          return;
        playing = active;
        const start = typeof pose === 'function' ? pose(element, timing) : pose;
        const rest = Object.fromEntries(
          Object.keys({ opacity: 1, ...start }).map((key) => [
            key,
            REST[key as keyof PopupEntryPose],
          ]),
        );
        dispatchAnimation('css', active, [
          { element, props: { opacity: 1, ...start, transition: 'none' } },
        ]);
        // Commit the start style now; otherwise a CSS transition has no "from" on a fresh element.
        void element.getBoundingClientRect();
        frame = onNextFrame(() => {
          dispatchAnimation(engine, active, [{ element, props: rest }], { ease: 'spring' });
        });
        timer = window.setTimeout(release, timing.springDurationMs + 60);
      };

      // Mounted closed: the primitive keeps it for the next open, so the entry waits for that open. An
      // element already leaving (`data-ending-style`) never plays an entry.
      let open =
        !stateElement.hasAttribute('data-closed') &&
        !stateElement.hasAttribute('data-ending-style');
      if (open) play();
      const observer = new MutationObserver(() => {
        if (
          stateElement.hasAttribute('data-ending-style') ||
          stateElement.hasAttribute('data-closed')
        ) {
          open = false;
          release();
          return;
        }
        const nowOpen = stateElement.hasAttribute('data-open');
        if (nowOpen && !open) play();
        if (nowOpen) open = true;
      });
      observer.observe(stateElement, {
        attributes: true,
        attributeFilter: ['data-ending-style', 'data-open', 'data-closed'],
      });
      return () => {
        observer.disconnect();
        release();
      };
    },
    [latest],
  );

  return { ref, engine: effectiveAnimationEngine, mode, motion: timing, motionStyle };
}

/** Popup entry start shared by Select and Combobox: fade in and grow from the `enter` scale. */
export const popupEntryFrom = (_element: HTMLElement, timing: Motion): PopupEntryPose => ({
  opacity: 0,
  scale: timing.config.enter.scale,
});

/**
 * Popup transitions for Select and Combobox. The CSS engine enters from `data-starting-style` on
 * the shared spring; every engine exits through CSS in `--motion-duration-fast`, because the primitive
 * waits for the element's own animations before it unmounts the popup.
 */
export const POPUP_ENTRY_CLASS = [
  'transition-[opacity,scale] duration-(--motion-duration-fast) ease-(--motion-ease-out) motion-reduce:transition-none',
  'data-[animation-engine=css]:not-data-ending-style:duration-(--motion-spring-duration) data-[animation-engine=css]:not-data-ending-style:ease-(--motion-spring)',
  'data-[animation-engine=css]:data-starting-style:scale-(--motion-enter-scale) data-[animation-engine=css]:data-starting-style:opacity-0',
  'data-ending-style:scale-[0.98] data-ending-style:opacity-0',
  'data-[entry=engine]:data-ending-style:transition-[opacity,scale]! data-[entry=engine]:data-ending-style:scale-[calc(1-(1-var(--motion-enter-scale))*2/3)]! data-[entry=engine]:data-ending-style:opacity-0!',
  'data-[entry=instant]:transition-none data-[entry=instant]:data-starting-style:scale-100 data-[entry=instant]:data-starting-style:opacity-100',
].join(' ');

/** Merges a cleanup-returning callback ref with a forwarded ref. */
export function useMergedRef<T>(
  own: (element: T | null) => (() => void) | void,
  forwarded?: React.Ref<T>,
) {
  return React.useCallback(
    (element: T | null) => {
      const cleanup = own(element);
      if (typeof forwarded === 'function') forwarded(element);
      else if (forwarded) (forwarded as React.RefObject<T | null>).current = element;
      return () => {
        cleanup?.();
        if (typeof forwarded === 'function') forwarded(null);
        else if (forwarded) (forwarded as React.RefObject<T | null>).current = null;
      };
    },
    [own, forwarded],
  );
}
