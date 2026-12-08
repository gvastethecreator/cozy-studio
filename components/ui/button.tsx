import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { AppIcon } from '@/components/theme/icon-library';
import { Slot } from '@/components/ui/slot';

import { useEnginePlayer, useMotion, withMotionStyle, type AnimationEngine } from '@/lib/animation';
import { cn } from '@/lib/utils';
import { useLatest } from '@/hooks/use-latest';
import type { MotionPreference } from '@/lib/animation/motion';

/**
 * Instrument button: a machined surface lit from above. Pressing sinks it in
 * `--motion-press-duration` (60 ms); releasing springs back on the shared `--motion-spring`.
 * The press is CSS feedback, so it works the same under every animation engine.
 *
 * `feedback` adds one designed response on top of the press: `ripple` (the press lands where you
 * touch), `sheen` (light crosses the face on hover or keyboard focus), `depth` (the key sinks into
 * a plinth), or `glow` (the edge lights and decays after the action runs). Ripple, sheen and glow
 * run through the selected animation engine; depth is press feedback, so it is CSS everywhere.
 *
 * `status` reports the work the button started: `pending` (a spinner, the press locked), `success`
 * (a check and a ring that flashes and decays) or `error` (an alert and an edge that stays lit, with
 * no shake). The labels swap in one stacked cell, so the button keeps its width; the change runs
 * through the selected engine and is announced in a polite (or, for errors, assertive) live region.
 */
// Surface style finish: a layer over the face and under the label (`--layer-below` in the button stacking
// context) that paints the theme gradient and an inset bevel per rest, hover and press. It leaves
// the variant shadows, press physics and focus outline alone. Ghost and link take no finish.
// Filled and outlined buttons also carry the theme's edge (width and style; the color is the base
// `--border`), so an installed button matches the stage. Ghost and link stay edgeless.
const finishLayerClass =
  'border isolate after:pointer-events-none after:absolute after:inset-0 after:z-(--layer-below) after:rounded-[inherit] after:bg-(image:--surface-button-gradient) after:shadow-(--surface-button-shadow) hover:after:shadow-(--surface-button-shadow-hover) active:after:shadow-(--surface-button-shadow-press) aria-disabled:hover:after:shadow-(--surface-button-shadow) aria-disabled:active:after:shadow-(--surface-button-shadow)';

const buttonVariants = cva(
  [
    'relative inline-flex shrink-0 touch-manipulation items-center justify-center gap-2 rounded-lg align-middle text-sm font-semibold whitespace-nowrap [font-variant-numeric:tabular-nums] outline-hidden select-none',
    // Feedback colors. Variants override them; only the `feedback` layers read them.
    '[--button-glow:var(--signal)] [--button-ink:var(--signal-glow)] [--button-plinth:var(--well)]',
    // Status tone: the ring, the edge and, on quiet surfaces, the status icon.
    '[--button-status-tone:var(--signal)] [--button-status-ink:var(--button-status-tone)] data-[status=success]:[--button-status-tone:var(--success)] data-[status=error]:[--button-status-tone:var(--destructive)]',
    // `aria-disabled` keeps focus and looks like `disabled`: dim, no hover, no press. Pending work
    // sets it too (to tell assistive tech) and keeps its full face with a progress cursor.
    'aria-disabled:cursor-not-allowed aria-disabled:hover:brightness-100 aria-disabled:active:translate-y-0 aria-disabled:active:scale-100 aria-disabled:not-data-[status=pending]:opacity-(--disabled-opacity) aria-disabled:not-data-[status=pending]:shadow-none data-[status=pending]:cursor-progress',
    // Opacity would dim the focus ring too (2.66:1 in light): with the keyboard on it, the key
    // keeps its full opacity, so the ring holds its contrast, and dims its label instead.
    'aria-disabled:not-data-[status=pending]:focus-visible:text-muted-foreground aria-disabled:not-data-[status=pending]:focus-visible:opacity-100',
    // Release springs back; press sinks fast.
    'origin-(--interaction-transform-origin) transition-[translate,scale,box-shadow,filter,background-color,color] duration-(--motion-spring-duration) ease-(--motion-spring)',
    // Under reduced motion the press keeps its shadow and brightness and does not travel.
    'motion-safe:active:translate-y-(--interaction-press-translate) motion-safe:active:scale-(--interaction-press-scale) active:duration-(--motion-press-duration) active:ease-(--motion-ease-out)',
    // Hover raises brightness. A lift and a grow come only from an opt-in Buttons profile (the
    // tokens are 0 px and 1 otherwise); a button inside an effect leaves its transform to the effect.
    'hover:brightness-[1.12] active:brightness-100 motion-safe:not-data-effect:not-aria-disabled:hover:not-active:translate-y-(--interaction-hover-translate) motion-safe:not-data-effect:not-aria-disabled:hover:not-active:scale-(--interaction-hover-scale)',
    'focus-visible:outline-(length:--focus-ring-width) focus-visible:outline-offset-(--focus-ring-offset) focus-visible:outline-solid focus-visible:outline-focus-ring',
    'disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-(--disabled-opacity) disabled:shadow-none',
    'aria-invalid:outline-2 aria-invalid:outline-offset-2 aria-invalid:outline-destructive',
    'motion-reduce:transform-none motion-reduce:translate-none motion-reduce:scale-none motion-reduce:transition-none',
    // Icons sit on whole pixels: a 16 px glyph in a centred flex row needs no optical nudge.
    "[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  ].join(' '),
  {
    variants: {
      variant: {
        default: `${finishLayerClass} bg-primary bg-[linear-gradient(color-mix(in_oklab,var(--primary),var(--highlight-color)_22%),var(--primary))] text-primary-foreground shadow-[inset_0_1px_0_color-mix(in_oklab,var(--highlight-color)_45%,transparent),var(--edge-shade),0_calc(8px*var(--drop-y))_calc(20px*var(--drop-blur))_calc(-8px*var(--shadow-blur-scale))_oklch(from_var(--primary-drop)_l_c_h/calc(alpha*var(--drop-alpha)))] [--button-ink:color-mix(in_oklab,var(--highlight-color)_55%,transparent)] [--button-plinth:color-mix(in_oklab,var(--primary),var(--shadow-color)_50%)] [--button-status-ink:currentColor] active:shadow-[inset_0_1px_3px_color-mix(in_oklab,var(--shadow-color)_35%,transparent),0_2px_8px_-4px_oklch(from_var(--primary-drop)_l_c_h/calc(alpha*0.82*var(--drop-alpha)))]`,
        destructive: `${finishLayerClass} bg-destructive bg-[linear-gradient(color-mix(in_oklab,var(--destructive),var(--highlight-color)_16%),var(--destructive))] text-destructive-foreground shadow-[inset_0_1px_0_color-mix(in_oklab,var(--highlight-color)_32%,transparent),var(--edge-shade),0_calc(8px*var(--drop-y))_calc(20px*var(--drop-blur))_calc(-10px*var(--shadow-blur-scale))_oklch(from_var(--destructive-drop)_l_c_h/calc(alpha*var(--drop-alpha)))] [--button-glow:var(--destructive)] [--button-ink:color-mix(in_oklab,var(--highlight-color)_45%,transparent)] [--button-plinth:color-mix(in_oklab,var(--destructive),var(--shadow-color)_50%)] [--button-status-ink:currentColor] active:shadow-[inset_0_1px_3px_color-mix(in_oklab,var(--shadow-color)_35%,transparent)]`,
        outline: `${finishLayerClass} bg-transparent text-foreground shadow-[inset_0_0_0_var(--border-size)_color-mix(in_oklab,var(--foreground)_calc(16%*var(--border-strength)),transparent)] hover:bg-foreground/5 active:shadow-(--control-shadow-press) aria-disabled:hover:bg-transparent`,
        secondary: `${finishLayerClass} bg-[linear-gradient(var(--control-top),var(--control-bottom))] text-foreground shadow-(--control-shadow) active:shadow-(--control-shadow-press)`,
        ghost:
          'text-foreground hover:bg-foreground/7 active:bg-foreground/10 aria-disabled:hover:bg-transparent aria-disabled:active:bg-transparent',
        link: 'text-primary underline-offset-4 hover:underline active:translate-y-0 active:scale-100 aria-disabled:hover:no-underline',
      },
      size: {
        default: 'min-h-(--control-height) px-4 py-2 has-[>svg]:px-3',
        xs: "min-h-[calc(var(--control-height-sm)-4px)] gap-1 rounded-md px-2 text-xs [&_svg:not([class*='size-'])]:size-3",
        sm: 'min-h-(--control-height-sm) gap-2 rounded-md px-3 has-[>svg]:px-2',
        lg: 'min-h-(--control-height-lg) px-5 text-[0.9375rem] has-[>svg]:px-4',
        icon: 'size-(--control-height)',
        'icon-xs':
          "size-[calc(var(--control-height-sm)-4px)] rounded-md [&_svg:not([class*='size-'])]:size-3",
        'icon-sm': 'size-(--control-height-sm) rounded-md',
        'icon-lg': 'size-(--control-height-lg)',
      },
      feedback: {
        none: '',
        // `isolate` makes the button the stacking context of its feedback layers (`--layer-below`), so
        // they paint above the face and below the label.
        ripple: 'isolate',
        sheen: 'isolate',
        glow: 'isolate',
        // The key sits on a 4 px plinth and sinks 3 px into it; the plinth shadow shrinks by the
        // same distance, so its bottom edge stays still.
        depth:
          'shadow-[var(--edge-highlight),0_4px_0_var(--button-plinth),0_10px_18px_-8px_color-mix(in_oklab,var(--shadow-color)_60%,transparent)] active:scale-100 active:shadow-[var(--edge-highlight),0_1px_0_var(--button-plinth),0_3px_6px_-3px_color-mix(in_oklab,var(--shadow-color)_60%,transparent)] motion-safe:active:translate-y-0.75',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
      feedback: 'none',
    },
  },
);

export type ButtonFeedback = NonNullable<VariantProps<typeof buttonVariants>['feedback']>;
export type ButtonStatus = 'idle' | 'pending' | 'success' | 'error';

const RIPPLE_MS = 300;
/** The disc fades on release, like an exit. */
const RIPPLE_FADE_MS = 200;
const SHEEN_MS = 280;
const GLOW_MS = 260;

/**
 * Decorative feedback layers. They listen on the parent button, so the button keeps its own
 * handlers and DOM. Reduced motion and `motion={false}` leave them at rest, which is invisible.
 */
function ButtonFeedbackLayers({
  feedback,
  animationEngine,
  motion,
}: {
  feedback: 'ripple' | 'sheen' | 'glow';
  animationEngine?: AnimationEngine;
  /** This instance's motion: a preset name, a partial config, or `false` for none. */
  motion?: MotionPreference;
}) {
  const clipRef = React.useRef<HTMLSpanElement>(null);
  const partRef = React.useRef<HTMLSpanElement>(null);
  const inkRef = React.useRef<HTMLSpanElement>(null);
  const glowRef = React.useRef<HTMLSpanElement>(null);
  const { play, stop, engine, reduceMotion } = useEnginePlayer(animationEngine, motion);

  React.useEffect(() => {
    const clip = clipRef.current;
    const part = partRef.current;
    const ink = inkRef.current;
    const glow = glowRef.current;
    const button = clip?.parentElement;
    if (!clip || !button || reduceMotion) return;

    // The outer disc expands; the inner ink holds while pressed and fades on release, so a quick
    // click still shows the full spread.
    const ripple = (x: number, y: number, held: boolean) => {
      if (!part || !ink) return;
      const { width, height } = clip.getBoundingClientRect();
      const radius = Math.hypot(Math.max(x, width - x), Math.max(y, height - y));
      Object.assign(part.style, {
        left: `${x - radius}px`,
        top: `${y - radius}px`,
        width: `${radius * 2}px`,
        height: `${radius * 2}px`,
      });
      play(part, { scale: 0.08 }, { scale: 1 }, { duration: RIPPLE_MS });
      if (held) play(ink, { opacity: 1 }, { opacity: 0.7 }, { duration: RIPPLE_MS });
      else play(ink, { opacity: 1 }, { opacity: 0 }, { duration: RIPPLE_MS });
    };
    let pressed = false;
    const releaseRipple = () => {
      if (!pressed || !ink) return;
      pressed = false;
      // From the held level, so every engine fades the same distance.
      play(ink, { opacity: 0.7 }, { opacity: 0 }, { duration: RIPPLE_FADE_MS });
    };
    const sheen = () => {
      if (!part) return;
      const width = clip.clientWidth;
      part.style.width = `${Math.round(width * 0.6)}px`;
      play(part, { x: -width * 0.6, opacity: 1 }, { x: width, opacity: 1 }, { duration: SHEEN_MS });
    };

    // A locked press (`aria-disabled`, pending work included) leaves the feedback at rest too.
    const busy = () => button.getAttribute('aria-disabled') === 'true';
    const onPointerDown = (event: PointerEvent) => {
      if (feedback !== 'ripple' || event.button !== 0 || busy()) return;
      const rect = clip.getBoundingClientRect();
      pressed = true;
      ripple(event.clientX - rect.left, event.clientY - rect.top, true);
    };
    const onClick = (event: MouseEvent) => {
      if (busy()) return;
      // Keyboard activation (detail 0) ripples from the center.
      if (feedback === 'ripple' && event.detail === 0) {
        ripple(clip.clientWidth / 2, clip.clientHeight / 2, false);
      }
      if (feedback === 'glow' && glow) {
        play(glow, { opacity: 1, scale: 0.97 }, { opacity: 0, scale: 1.05 }, { duration: GLOW_MS });
      }
    };
    const onPointerEnter = (event: PointerEvent) => {
      if (feedback === 'sheen' && event.pointerType === 'mouse' && !busy()) sheen();
    };
    const onFocus = () => {
      if (feedback === 'sheen' && button.matches(':focus-visible') && !busy()) sheen();
    };

    button.addEventListener('pointerdown', onPointerDown);
    button.addEventListener('click', onClick);
    button.addEventListener('pointerenter', onPointerEnter);
    button.addEventListener('focus', onFocus);
    button.addEventListener('pointerup', releaseRipple);
    button.addEventListener('pointerleave', releaseRipple);
    button.addEventListener('pointercancel', releaseRipple);
    return () => {
      button.removeEventListener('pointerup', releaseRipple);
      button.removeEventListener('pointerleave', releaseRipple);
      button.removeEventListener('pointercancel', releaseRipple);
      button.removeEventListener('pointerdown', onPointerDown);
      button.removeEventListener('click', onClick);
      button.removeEventListener('pointerenter', onPointerEnter);
      button.removeEventListener('focus', onFocus);
      stop(part, ink, glow);
    };
  }, [feedback, play, reduceMotion, stop]);

  return (
    <>
      <span
        ref={clipRef}
        aria-hidden="true"
        data-slot="button-feedback"
        data-animation-engine={engine}
        className="pointer-events-none absolute inset-0 z-(--layer-below) overflow-hidden rounded-[inherit]"
      >
        {feedback === 'ripple' ? (
          <span ref={partRef} data-slot="button-ripple" className="absolute">
            <span
              ref={inkRef}
              data-slot="button-ripple-ink"
              className="absolute inset-0 rounded-full bg-(--button-ink) opacity-0"
            />
          </span>
        ) : null}
        {feedback === 'sheen' ? (
          <span
            ref={partRef}
            data-slot="button-sheen"
            className="absolute inset-y-0 left-0 bg-[linear-gradient(105deg,transparent_20%,color-mix(in_oklab,var(--highlight-color)_30%,transparent)_50%,transparent_80%)] opacity-0"
          />
        ) : null}
      </span>
      {feedback === 'glow' ? (
        <span
          ref={glowRef}
          aria-hidden="true"
          data-slot="button-glow"
          className="pointer-events-none absolute inset-0 z-(--layer-below) rounded-[inherit] opacity-0 shadow-[0_0_0_1.5px_var(--button-glow),0_0_18px_2px_var(--button-glow)]"
        />
      ) : null}
    </>
  );
}

const STATUS_OUT_MS = 150;
/** The success ring flashes and decays, like the glow feedback. */
const STATUS_RING_MS = 260;
const STATUS_EDGE_IN_MS = 180;
const SPIN_MS = 640;
const SPIN_CYCLE_MS = 700;
const STATUS_WORDS: Record<Exclude<ButtonStatus, 'idle'>, string> = {
  pending: 'in progress',
  success: 'done',
  error: 'failed',
};

/**
 * One polite and one assertive live region in the body, shared by every button. A button's own
 * content is presentational to assistive tech, so a live region inside it would not be announced.
 */
const announcers: Partial<Record<'polite' | 'assertive', HTMLElement>> = {};
function announcer(politeness: 'polite' | 'assertive') {
  let region = announcers[politeness];
  // An app mounts both at boot (`mountAnnouncers` in src/lib/announce.ts): some screen readers
  // miss a message written into a region created a moment before. Without that, the first
  // status creates them.
  if (!region?.isConnected) {
    region =
      document.querySelector<HTMLElement>(
        `[data-slot="button-announcer"][aria-live="${politeness}"]`,
      ) ?? undefined;
  }
  if (!region) {
    region = document.createElement('div');
    region.setAttribute('role', politeness === 'assertive' ? 'alert' : 'status');
    region.setAttribute('aria-live', politeness);
    region.setAttribute('aria-atomic', 'true');
    region.dataset.slot = 'button-announcer';
    Object.assign(region.style, {
      position: 'absolute',
      width: '1px',
      height: '1px',
      overflow: 'hidden',
      clipPath: 'inset(50%)',
      whiteSpace: 'nowrap',
    });
    document.body.append(region);
  }
  announcers[politeness] = region;
  return region;
}

function announce(text: string, politeness: 'polite' | 'assertive') {
  if (typeof document === 'undefined' || !text) return;
  const region = announcer(politeness);
  // Clear first, so the same message twice in a row is announced twice.
  region.textContent = '';
  const target = region;
  window.setTimeout(() => {
    target.textContent = text;
  }, 40);
}

type EnginePlayer = ReturnType<typeof useEnginePlayer>;

/** A ratcheting arc: each turn runs on the motion ease, through the selected engine. */
function ButtonSpinner({
  spinning,
  play,
  stop,
}: {
  spinning: boolean;
  play: EnginePlayer['play'];
  stop: EnginePlayer['stop'];
}) {
  const ref = React.useRef<SVGSVGElement>(null);
  React.useEffect(() => {
    const element = ref.current;
    if (!element || !spinning) return;
    const turn = () => play(element, { rotateZ: 0 }, { rotateZ: 360 }, { duration: SPIN_MS });
    turn();
    const interval = window.setInterval(turn, SPIN_CYCLE_MS);
    return () => {
      window.clearInterval(interval);
      stop(element);
      element.style.removeProperty('transform');
      element.style.removeProperty('transition');
    };
  }, [play, spinning, stop]);
  return (
    <svg
      ref={ref}
      aria-hidden="true"
      viewBox="0 0 16 16"
      fill="none"
      data-slot="button-spinner"
      className="size-4 text-(--button-status-ink)"
    >
      <circle cx="8" cy="8" r="6" stroke="currentColor" strokeOpacity="0.22" strokeWidth="1.75" />
      <path d="M8 2a6 6 0 0 1 6 6" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
    </svg>
  );
}

type ButtonStatusContentProps = {
  status: ButtonStatus;
  labelId: string;
  /** The button's own name, for icon-only keys whose label has no text. */
  ariaLabel?: string;
  pendingLabel?: React.ReactNode;
  successLabel?: React.ReactNode;
  errorLabel?: React.ReactNode;
  animationEngine?: AnimationEngine;
  motion?: MotionPreference;
  children?: React.ReactNode;
};

/**
 * The stacked label cell of a button with `status`. Every layer sits in the same grid cell, so the
 * widest label sets the width and nothing jumps. The leaving layer fades up and out; the entering
 * one rises in on the spring. Reduced motion swaps them in place.
 */
function ButtonStatusContent({
  status,
  labelId,
  ariaLabel,
  pendingLabel,
  successLabel,
  errorLabel,
  animationEngine,
  motion,
  children,
}: ButtonStatusContentProps) {
  const layers = React.useRef<Partial<Record<ButtonStatus, HTMLSpanElement | null>>>({});
  const ringRef = React.useRef<HTMLSpanElement>(null);
  const checkRef = React.useRef<HTMLSpanElement>(null);
  const previous = React.useRef(status);
  const exits = React.useRef(new Map<HTMLSpanElement, number>());
  const {
    play,
    set,
    stop,
    engine,
    reduceMotion,
    motion: timing,
  } = useEnginePlayer(animationEngine, motion);
  const labelsRef = useLatest({ pending: pendingLabel, success: successLabel, error: errorLabel });

  React.useLayoutEffect(() => {
    const from = previous.current;
    previous.current = status;
    if (from === status) return;
    const leaving = layers.current[from];
    const entering = layers.current[status];
    const ring = ringRef.current;

    // A layer that is not on show is `invisible` (out of find, copy and the visible text); the
    // leaving one stays visible until its fade ends.
    for (const node of [leaving, entering]) {
      if (!node) continue;
      window.clearTimeout(exits.current.get(node));
      exits.current.delete(node);
      node.style.removeProperty('visibility');
    }
    if (leaving && !reduceMotion) {
      leaving.style.visibility = 'visible';
      exits.current.set(
        leaving,
        window.setTimeout(
          () => {
            exits.current.delete(leaving);
            leaving.style.removeProperty('visibility');
          },
          timing.scaleDuration(STATUS_OUT_MS) + 20,
        ),
      );
    }

    if (status !== 'idle') {
      const own = labelsRef.current[status] != null ? entering?.textContent?.trim() : '';
      const idle = layers.current.idle?.textContent?.trim() || ariaLabel;
      announce(
        own || [idle, STATUS_WORDS[status]].filter(Boolean).join(', '),
        status === 'error' ? 'assertive' : 'polite',
      );
    }

    if (reduceMotion) {
      if (leaving) set(leaving, { opacity: 0, y: 0, scale: 1 });
      if (entering) set(entering, { opacity: 1, y: 0, scale: 1 });
      if (ring) set(ring, { opacity: status === 'error' ? 1 : 0, scale: 1 });
      return;
    }
    if (leaving) {
      play(
        leaving,
        { opacity: 1, y: 0, scale: 1 },
        { opacity: 0, y: -4, scale: 1 },
        { duration: STATUS_OUT_MS },
      );
    }
    if (entering) {
      play(
        entering,
        { opacity: 0, y: 5, scale: 0.96 },
        { opacity: 1, y: 0, scale: 1 },
        { ease: 'spring' },
      );
    }
    if (status === 'success' && checkRef.current) {
      play(
        checkRef.current,
        { opacity: 0, scale: 0.5 },
        { opacity: 1, scale: 1 },
        { ease: 'spring', delay: 40 },
      );
    }
    if (!ring) return;
    if (status === 'success') {
      play(
        ring,
        { opacity: 1, scale: 0.97 },
        { opacity: 0, scale: 1.06 },
        { duration: STATUS_RING_MS },
      );
    } else if (status === 'error') {
      play(
        ring,
        { opacity: 0, scale: 1 },
        { opacity: 1, scale: 1 },
        { duration: STATUS_EDGE_IN_MS },
      );
    } else if (from === 'error') {
      play(ring, { opacity: 1, scale: 1 }, { opacity: 0, scale: 1 }, { duration: STATUS_OUT_MS });
    }
  }, [ariaLabel, labelsRef, play, reduceMotion, set, status, timing]);

  React.useEffect(() => {
    const current = layers.current;
    const timers = exits.current;
    const ring = ringRef.current;
    const check = checkRef.current;
    return () => {
      for (const timer of timers.values()) window.clearTimeout(timer);
      timers.clear();
      stop(ring, check, ...Object.values(current));
    };
  }, [stop]);

  // Only the layer on show is in the accessibility tree: it names the button from its content.
  // A status with no label of its own is named by the idle label (`aria-labelledby` on the button).
  const layer = (key: ButtonStatus, content: React.ReactNode) => (
    <span
      ref={(node) => {
        layers.current[key] = node;
      }}
      id={key === 'idle' ? labelId : undefined}
      aria-hidden={status === key ? undefined : 'true'}
      data-slot={key === 'idle' ? 'button-label' : 'button-status-label'}
      data-status={key === 'idle' ? undefined : key}
      data-active={status === key || undefined}
      className={cn(
        'col-start-1 row-start-1 inline-flex items-center justify-center gap-[inherit] opacity-0 data-active:opacity-100',
        status !== key && 'invisible',
      )}
    >
      {content}
    </span>
  );

  return (
    <>
      <span
        ref={ringRef}
        aria-hidden="true"
        data-slot="button-status-ring"
        data-animation-engine={engine}
        className="pointer-events-none absolute inset-0 z-(--layer-below) rounded-[inherit] opacity-0 shadow-[0_0_0_1.5px_var(--button-status-tone),0_0_16px_1px_color-mix(in_oklab,var(--button-status-tone)_calc(var(--glow)*140%),transparent)] in-data-[status=error]:opacity-100"
      />
      <span
        data-slot="button-status"
        className="inline-grid place-items-center gap-[inherit] [&_[data-slot=button-status-icon]]:text-(--button-status-ink)"
      >
        {layer('idle', children)}
        {layer(
          'pending',
          <>
            <ButtonSpinner
              spinning={status === 'pending' && !reduceMotion}
              play={play}
              stop={stop}
            />
            {pendingLabel}
          </>,
        )}
        {layer(
          'success',
          <>
            <span ref={checkRef} data-slot="button-status-icon" className="inline-flex">
              <AppIcon name="check" className="size-4" />
            </span>
            {successLabel}
          </>,
        )}
        {layer(
          'error',
          <>
            <span data-slot="button-status-icon" className="inline-flex">
              <AppIcon name="alert-circle" className="size-4" />
            </span>
            {errorLabel}
          </>,
        )}
      </span>
    </>
  );
}

type ButtonProps = React.ComponentProps<'button'> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean;
    /** Engine for the `ripple`, `sheen` and `glow` feedback. Defaults to the app selection. */
    animationEngine?: AnimationEngine;
    /** This instance's motion: a preset name, a partial config, or `false` for none. */
    motion?: MotionPreference;
    /**
     * The work this button started. Leave it unset for a plain button; set `"idle"` up front so the
     * first change animates. `pending` locks the press (aria-disabled, aria-busy) but keeps focus.
     */
    status?: ButtonStatus;
    /** Shown beside the spinner while pending, and announced. Without it only the spinner shows. */
    pendingLabel?: React.ReactNode;
    /** Shown beside the check after success, and announced. */
    successLabel?: React.ReactNode;
    /** Shown beside the alert after an error, and announced assertively. */
    errorLabel?: React.ReactNode;
  };

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    className,
    variant = 'default',
    size = 'default',
    feedback = 'none',
    asChild = false,
    animationEngine,
    motion,
    status,
    pendingLabel,
    successLabel,
    errorLabel,
    children,
    ...props
  },
  ref,
) {
  const { motionStyle } = useMotion(motion);
  const labelId = React.useId();
  const shared = {
    ref,
    'data-slot': 'button',
    'data-variant': variant,
    'data-size': size,
    'data-feedback': feedback === 'none' ? undefined : feedback,
    className: cn(buttonVariants({ variant, size, feedback, className })),
    ...props,
    style: withMotionStyle(motionStyle, props.style),
  };

  // A Slot child receives the styles only; it has no room for feedback or status layers.
  if (asChild) return <Slot {...shared}>{children}</Slot>;

  const pending = status === 'pending';
  const named = props['aria-label'] != null || props['aria-labelledby'] != null;
  // The name is the label on show (2.5.3): the layer on show names the button from its content;
  // a status shown without a label (a spinner, an icon) keeps the idle label as the name.
  const shownLabel = {
    idle: children,
    pending: pendingLabel,
    success: successLabel,
    error: errorLabel,
  }[status ?? 'idle'];
  const unlabelled = shownLabel == null || shownLabel === false || shownLabel === '';
  const statusProps =
    status === undefined
      ? null
      : {
          'data-status': status,
          'aria-labelledby': named
            ? props['aria-labelledby']
            : status !== 'idle' && unlabelled
              ? labelId
              : undefined,
          'aria-busy': pending || undefined,
          'aria-disabled': pending || props['aria-disabled'] || undefined,
          className: cn(shared.className, 'isolate'),
          onClick: pending
            ? (event: React.MouseEvent<HTMLButtonElement>) => event.preventDefault()
            : props.onClick,
        };

  return (
    <button {...shared} {...statusProps}>
      {feedback === 'ripple' || feedback === 'sheen' || feedback === 'glow' ? (
        <ButtonFeedbackLayers
          feedback={feedback}
          animationEngine={animationEngine}
          motion={motion}
        />
      ) : null}
      {status === undefined ? (
        children
      ) : (
        <ButtonStatusContent
          status={status}
          labelId={labelId}
          ariaLabel={props['aria-label']}
          pendingLabel={pendingLabel}
          successLabel={successLabel}
          errorLabel={errorLabel}
          animationEngine={animationEngine}
          motion={motion}
        >
          {children}
        </ButtonStatusContent>
      )}
    </button>
  );
});

Button.displayName = 'Button';

export { Button, buttonVariants };
export type { ButtonProps };
