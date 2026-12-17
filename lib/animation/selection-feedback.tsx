import * as React from 'react';
import { commitBeforePaint, dispatchAnimation, killEngineTweens, useEngineRuntimes } from './hooks';
import type { MotionPreference } from './motion';
import { useAnimationEngine } from './runtime';
import type { AnimationEngine } from './types';

export type SelectionMotionProps = {
  animationEngine?: AnimationEngine;
  /** The owning component's `motion` prop. */
  motion?: MotionPreference;
  /** How the mark appears: it grows in (`scale`), rises in (`slide`), or just shows (`none`). */
  mark?: 'scale' | 'slide' | 'none';
};

/** Where the mark rests: shown, or hidden by its `mark` (shrunk, lowered, or only faded). */
function restFrame(active: boolean, mark: SelectionMotionProps['mark']) {
  return {
    opacity: active ? 1 : 0,
    scale: !active && mark === 'scale' ? 0.72 : 1,
    y: !active && mark === 'slide' ? 4 : 0,
  };
}

/** Only the decorative mark moves. The primitive owns state, forms and focus. */
export function SelectionFeedback({
  active,
  mark = 'scale',
  motion,
  animationEngine,
  children,
  className,
}: React.PropsWithChildren<SelectionMotionProps & { active: boolean; className?: string }>) {
  const ref = React.useRef<HTMLSpanElement>(null);
  const previous = React.useRef(active);
  // The first frame, written by the render itself (a constant object, so React never rewrites it
  // over a running animation).
  const [initialStyle] = React.useState<React.CSSProperties>(() => {
    const rest = restFrame(active, mark);
    return { opacity: rest.opacity, transform: `translateY(${rest.y}px) scale(${rest.scale})` };
  });
  const {
    effectiveAnimationEngine,
    reduceMotion,
    motion: timing,
  } = useAnimationEngine(animationEngine, { motion });
  const runtimes = useEngineRuntimes(effectiveAnimationEngine, timing);

  const mounted = React.useRef(false);

  React.useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const changed = previous.current !== active;
    previous.current = active;
    const first = !mounted.current;
    mounted.current = true;
    const target = restFrame(active, mark);
    if (!changed || reduceMotion || mark === 'none') {
      // At rest the frame is the target, so nothing is read. The first render wrote it already:
      // a page mounts many marks, and a read or a write in each one's effect laid the page out
      // again between the primitive's own reads (the Customize list's commit).
      if (first) return;
      killEngineTweens(runtimes, element);
      element.style.transition = 'none';
      element.style.opacity = String(target.opacity);
      element.style.transform = `translateY(${target.y}px) scale(${target.scale})`;
      return;
    }
    const computed = getComputedStyle(element);
    const currentTransform = computed.transform;
    const currentOpacity = computed.opacity;
    killEngineTweens(runtimes, element);
    const matrix = /^matrix\(([^)]+)\)/.exec(currentTransform)?.[1].split(',').map(Number);
    // Written after every mark has read its own frame, so one mark's write does not make the next
    // one's read restyle the page.
    commitBeforePaint(element, () => {
      element.style.transition = 'none';
      // Hold the frame as translateY + scale, the functions every engine animates; Anime.js and
      // Motion cannot continue from a computed matrix() and would stick or jump.
      element.style.transform = `translateY(${matrix?.[5] ?? 0}px) scale(${matrix?.[0] ?? 1})`;
      element.style.opacity = currentOpacity;
      // Authored at Instrument's 180 ms; the runtime scales it to the motion config.
      dispatchAnimation(effectiveAnimationEngine, runtimes, [{ element, props: target }], {
        duration: 180,
        ease: 'power2.out',
      });
    });
  }, [active, mark, reduceMotion, effectiveAnimationEngine, runtimes]);
  React.useEffect(() => {
    const element = ref.current;
    return () => killEngineTweens(runtimes, element);
  }, [runtimes]);

  return (
    <span
      ref={ref}
      aria-hidden="true"
      data-slot="selection-feedback"
      data-animation-engine={effectiveAnimationEngine}
      className={className}
      style={initialStyle}
    >
      {children}
    </span>
  );
}
