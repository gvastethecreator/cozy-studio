import { useId, useLayoutEffect, useMemo, useRef, type HTMLAttributes } from 'react';
import { gsap } from 'gsap';
import fullSvg from '../assets/brand/cozy.svg?raw';
import compactSvg from '../assets/brand/cozy-compact.svg?raw';
import {
  createCozyRig,
  emptyCozyCup,
  playCozyClip,
  setCozyProgress,
  stillCozyClip,
  type CozyClip,
  type CozyRig,
} from '../lib/cozyMotion';
import { MOTION_CHANGE_EVENT, prefersReducedMotion } from '../lib/motionPreference';
import type { StudioStatusTone } from '../lib/studioDiagnostics';

/**
 * The status bar cup. Its mouth tells the runtime tone; a change of tone plays one short reaction:
 * a hop with happy eyes when it turns ready, a shake when it turns to attention, a wobble while it checks.
 */
export function CozyStatusCup({ tone }: { tone: StudioStatusTone }) {
  const root = useRef<SVGSVGElement>(null);
  const previous = useRef(tone);
  useLayoutEffect(() => {
    const svg = root.current;
    const from = previous.current;
    previous.current = tone;
    if (!svg || from === tone || prefersReducedMotion()) return;
    const context = gsap.context(() => {
      const cup = svg.querySelector('[data-part="cup"]');
      const eyes = svg.querySelectorAll('[data-part="eye"]');
      const happy = svg.querySelectorAll('[data-part="eye-happy"]');
      const mark = svg.querySelector(`[data-part="mark-${tone}"]`);
      const tl = gsap.timeline();
      if (tone === 'success')
        tl.to(cup, { y: -2.5, duration: 0.16, ease: 'power2.out' })
          .to(cup, { y: 0, duration: 0.22, ease: 'power2.in' })
          .to(cup, {
            scaleY: 0.9,
            transformOrigin: '50% 100%',
            duration: 0.06,
            yoyo: true,
            repeat: 1,
          })
          .to(eyes, { opacity: 0, duration: 0.12 }, 0)
          .to(happy, { opacity: 1, duration: 0.12 }, 0)
          .to(eyes, { opacity: 1, duration: 0.2 }, 1.2)
          .to(happy, { opacity: 0, duration: 0.2 }, 1.2);
      else if (tone === 'danger')
        tl.to(cup, {
          keyframes: { x: [-1.4, 1.2, -0.8, 0.5, 0] },
          duration: 0.42,
          ease: 'sine.inOut',
        }).fromTo(
          mark,
          { opacity: 1, y: -1 },
          { opacity: 0, y: 3, duration: 0.9, ease: 'power1.in' },
          0.1,
        );
      else
        tl.to(cup, {
          keyframes: { rotation: [-7, 5, -3, 0] },
          transformOrigin: '50% 100%',
          duration: 0.6,
          ease: 'sine.inOut',
        }).fromTo(
          mark,
          { opacity: 0, scale: 0.4, transformOrigin: '50% 100%' },
          {
            opacity: 1,
            scale: 1,
            duration: 0.24,
            ease: 'back.out(2)',
            yoyo: true,
            repeat: 1,
            repeatDelay: 0.6,
          },
          0,
        );
    }, svg);
    return () => context.revert();
  }, [tone]);
  const mouth =
    tone === 'success'
      ? 'M8 15Q11.5 19 15 15'
      : tone === 'warning'
        ? 'M8.5 16.2Q11.5 15.6 14.5 16.2'
        : 'M8 17Q11.5 13 15 17';
  return (
    <svg
      ref={root}
      width="24"
      height="20"
      viewBox="0 0 28 23"
      fill="none"
      aria-hidden="true"
      overflow="visible"
    >
      <g data-part="cup">
        <path d="M21 5h2a4 4 0 0 1 0 8h-2" stroke="currentColor" strokeWidth="2" />
        <path
          d="M2 4h19v9a8 8 0 0 1-8 8h-3a8 8 0 0 1-8-8Z"
          fill="currentColor"
          fillOpacity=".18"
          stroke="currentColor"
          strokeWidth="1.7"
        />
        <ellipse cx="11.5" cy="4" rx="9.5" ry="2" stroke="currentColor" strokeWidth="1.7" />
        <circle data-part="eye" cx="7.5" cy="11" r="1.2" fill="currentColor" />
        <circle data-part="eye" cx="15.5" cy="11" r="1.2" fill="currentColor" />
        <path
          data-part="eye-happy"
          d="M6.2 11.6Q7.5 9.6 8.8 11.6M14.2 11.6Q15.5 9.6 16.8 11.6"
          stroke="currentColor"
          strokeWidth="1.3"
          strokeLinecap="round"
          opacity="0"
        />
        <path d={mouth} stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      </g>
      <path
        data-part="mark-danger"
        d="M22.6 15.6c.9 1.3 1.1 2 .6 2.5-.4.4-1.1.2-1.1-.5 0-.6.2-1.1.5-2Z"
        fill="currentColor"
        opacity="0"
      />
      <path
        data-part="mark-warning"
        d="M25.5 1.5v3.6M25.5 7.4v.1"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        opacity="0"
      />
    </svg>
  );
}

export type CozyMascotState =
  | 'waiting'
  | 'working'
  | 'welcome'
  | 'success'
  | 'hello'
  | 'offline'
  | 'fill'
  | 'watching'
  | 'bracing';

const clipFor = (state: CozyMascotState, compact: boolean): CozyClip => {
  switch (state) {
    case 'waiting':
      return 'idle';
    case 'working':
      return compact ? 'rock' : 'steam';
    case 'welcome':
      return 'sketch';
    case 'watching':
      return 'watch';
    case 'bracing':
      return 'brace';
    default:
      return state;
  }
};

/** A drawing with ids of its own, so two mascots on a page do not share gradients. */
function withOwnIds(source: string, id: string) {
  let own = source;
  for (const [, name] of source.matchAll(/ id="([^"]+)"/g))
    own = own
      .replaceAll(` id="${name}"`, ` id="${id}-${name}"`)
      .replaceAll(`url(#${name})`, `url(#${id}-${name})`);
  return own;
}

function useCozySvg(compact: boolean) {
  const id = useId().replaceAll(':', '');
  return useMemo(() => withOwnIds(compact ? compactSvg : fullSvg, id), [compact, id]);
}

/** The last pose fades out over the new clip, so a change of state never jumps. */
function fadePose(element: HTMLElement, pose: string) {
  const last = document.createElement('span');
  last.className = 'cozy-mascot-last';
  last.innerHTML = withOwnIds(pose, 'last');
  element.append(last);
  return gsap.to(last, {
    opacity: 0,
    duration: 0.12,
    ease: 'power1.out',
    onComplete: () => last.remove(),
  });
}

/** The mascot as print: the compact drawing, without motion. Its size comes from the class. */
export function CozyEmblem({ className = '' }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`cozy-mascot ${className}`}
      dangerouslySetInnerHTML={{ __html: useCozySvg(true) }}
    />
  );
}

/**
 * The layered mascot. `state` picks a clip; `progress` (0..100) turns the cup into the heat-reveal
 * progress fill instead. Motion pauses off screen and in hidden tabs; reduced motion shows the
 * clip's still pose.
 */
export function CozyMascot({
  size = 160,
  compact = false,
  state = 'welcome',
  progress,
  className = '',
}: {
  size?: number | string;
  compact?: boolean;
  state?: CozyMascotState;
  /** Known progress, 0..100. */
  progress?: number;
  className?: string;
}) {
  const root = useRef<HTMLSpanElement>(null);
  const rigRef = useRef<{ rig: CozyRig; context: gsap.Context; shown: number | null } | null>(null);
  const lastPose = useRef('');
  const progressRef = useRef(progress);
  progressRef.current = progress;
  const hasProgress = progress !== undefined;
  const svg = useCozySvg(compact);
  useLayoutEffect(() => {
    const element = root.current;
    const svgElement = element?.querySelector('svg');
    if (!element || !svgElement) return;
    let visible = true;
    let context: gsap.Context | undefined;
    let timeline: gsap.core.Timeline | undefined;
    const pause = () => {
      timeline?.paused(!visible || document.hidden || prefersReducedMotion());
    };
    const animate = () => {
      context?.revert();
      timeline = undefined;
      const reduced = prefersReducedMotion();
      const clip = clipFor(state, compact);
      let progressRig: CozyRig | null = null;
      const shown = progressRef.current ?? 0;
      context = gsap.context(() => {
        const rig = createCozyRig(svgElement);
        if (hasProgress) {
          // The first paint places the level without a pour; later values animate.
          setCozyProgress(rig, shown, null, true);
          progressRig = rig;
        } else if (reduced) stillCozyClip(rig, clip);
        else timeline = playCozyClip(rig, clip);
      }, element);
      rigRef.current = progressRig ? { rig: progressRig, context, shown } : null;
      pause();
    };
    const observer =
      typeof IntersectionObserver === 'undefined'
        ? null
        : new IntersectionObserver(([entry]) => {
            visible = entry.isIntersecting;
            pause();
          });
    observer?.observe(element);
    document.addEventListener('visibilitychange', pause);
    window.addEventListener(MOTION_CHANGE_EVENT, animate);
    const media = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    media?.addEventListener('change', animate);
    animate();
    const fade =
      lastPose.current && !prefersReducedMotion() ? fadePose(element, lastPose.current) : null;
    return () => {
      lastPose.current = svgElement.outerHTML;
      fade?.progress(1);
      observer?.disconnect();
      context?.revert();
      if (rigRef.current) emptyCozyCup(rigRef.current.rig);
      rigRef.current = null;
      document.removeEventListener('visibilitychange', pause);
      window.removeEventListener(MOTION_CHANGE_EVENT, animate);
      media?.removeEventListener('change', animate);
    };
  }, [compact, state, svg, hasProgress]);
  useLayoutEffect(() => {
    const current = rigRef.current;
    if (!current || progress === undefined || current.shown === progress) return;
    const from = current.shown;
    current.shown = progress;
    current.context.add(() => setCozyProgress(current.rig, progress, from, prefersReducedMotion()));
  }, [progress]);
  return (
    <span
      ref={root}
      aria-hidden="true"
      className={`cozy-mascot ${compact ? 'is-compact' : ''} ${className}`}
      style={{ width: size, height: size }}
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}

/**
 * The inline busy mascot. `rock` is the small default for buttons and rows; `fill` is the
 * heat-reveal fill cycle for long work before a percent is known. With `value` it shows that
 * known progress instead.
 */
export function CozyLoader({
  size = 20,
  className = '',
  strokeWidth: _strokeWidth,
  variant = 'rock',
  value,
  ...props
}: HTMLAttributes<HTMLSpanElement> & {
  size?: number | string;
  strokeWidth?: number | string;
  variant?: 'rock' | 'fill';
  value?: number;
}) {
  return (
    <span
      {...props}
      aria-hidden="true"
      className={`cozy-loader ${className.replace(/(?:[\w-]+:)*animate-spin/g, '')}`}
    >
      <CozyMascot
        size={size}
        compact
        state={variant === 'fill' ? 'fill' : 'working'}
        progress={value}
      />
    </span>
  );
}
