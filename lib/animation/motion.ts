/**
 * The motion definition for customUI. One `MotionConfig` holds the spring, the ease, the durations,
 * the stagger and the hover and press physics. CSS, WAAPI, GSAP, Motion and Anime.js all read it at
 * runtime: the theme sets it through `AnimationProvider`, a component can tune it with its `motion`
 * prop, and the CSS route reads the same values as `--motion-*` custom properties. `motion.test.ts`
 * keeps `styles/globals.css` and `styles/tokens.css` equal to the Instrument preset generated here.
 */

/** A damped spring. Stiffness and damping are per unit mass. */
export interface MotionSpring {
  stiffness: number;
  damping: number;
  mass: number;
  /**
   * Launch speed toward rest, in travels per second. 0 (the default) releases the part from rest;
   * a launched, overdamped spring covers most of its travel at once and seats without overshoot.
   */
  velocity?: number;
}

export interface MotionConfig {
  /** Travel that may settle with overshoot: a press releasing, a toggle, a popup entering. */
  spring: MotionSpring;
  /** Cubic-bezier points for what must not overshoot: fades, colours, exits. */
  ease: readonly [number, number, number, number];
  /** Eased state transitions, in ms (180–260 for presets with travel). */
  duration: number;
  /** Hover, highlight and exit transitions, in ms. */
  fastDuration: number;
  /** Press: how fast it sinks (ms), how far (px), and how much it shrinks. */
  press: { duration: number; depth: number; scale: number };
  /** Hover: lift (px, upward) and scale. Instrument does not lift on hover. */
  hover: { lift: number; scale: number };
  /** Entry of popups and mounted parts: travel toward the anchor (px) and start scale. */
  enter: { distance: number; scale: number };
  /** Delay between children of a sequence, in ms. */
  stagger: number;
  /** Treat every user as if they asked for reduced motion: no travel, short fades. */
  reducedMotion: boolean;
  /**
   * Sequence tempo against Instrument: the factor that sequences, staggers, reveals, text effects
   * and meters follow (`scaleDuration` past 300 ms, delays, `stagger`). `resolveMotionConfig` sets
   * it to the preset's pace (`duration` over Instrument's) times Tempo; when absent it is the pace.
   * Interactions and state transitions follow the preset alone, so Tempo never moves them.
   */
  tempo?: number;
}

/**
 * The motion limits (AGENTS.md, Instrument §3). Tempo does not move a state transition or an
 * interaction, so they hold at every Tempo the theme allows: state transitions stay inside
 * 180–260 ms and interactions under 300 ms. A preset that starts outside a range keeps its own value.
 */
export const MOTION_LIMITS = {
  /**
   * State transitions, in ms: the eased `duration`, and the visible span of the travel spring (from
   * 2% of the way to the last moment it sits more than 1% from rest, as a frame recorder sees it).
   */
  transition: { min: 180, max: 260 },
  /**
   * The travel spring's visible span for every preset with travel: the transition range less one
   * 60 Hz frame at each end, since a frame recorder reads a span up to a frame long or short. The
   * floor keeps 25 ms: a frame, and the up to 10 ms that Motion and Anime.js read short of the CSS
   * route (round 1).
   */
  springSpan: { min: 205, max: 245 },
  /** Hover, colour and exit transitions (`fastDuration`): exits stay faster than entries. */
  fastMax: 200,
  /** Press-in time. */
  pressMax: 120,
  /** Durations a component authors for an interaction never grow past this (`scaleDuration`). */
  interactionMax: 260,
} as const;

export const motionPresetNames = ['instrument', 'gentle', 'snappy', 'lively', 'still'] as const;
export type MotionPresetName = (typeof motionPresetNames)[number];

/**
 * The five theme presets. Every preset with travel keeps its spring's visible span and its eased
 * state transitions between 180 and 260 ms, and interactions under 300 ms. Inside that window each
 * keeps its own shape: Snappy reaches half its travel first and settles first,
 * Gentle has the slowest attack and no overshoot, Instrument and Lively keep their overshoot.
 * `motion.test.ts` asserts that order on these curves.
 */
export const MOTION_PRESETS: Record<MotionPresetName, MotionConfig> = {
  /**
   * Machined and exact: about 4% overshoot, half its travel near 54 ms, a span near 233 ms. The
   * default.
   */
  instrument: {
    spring: { stiffness: 716, damping: 38.5, mass: 1 },
    ease: [0.16, 1, 0.3, 1],
    duration: 200,
    fastDuration: 150,
    press: { duration: 60, depth: 1.5, scale: 0.985 },
    hover: { lift: 0, scale: 1 },
    enter: { distance: 6, scale: 0.97 },
    stagger: 40,
    reducedMotion: false,
  },
  /**
   * Soft and calm: a soft critically damped spring (no overshoot, half its travel near 65 ms, the
   * slowest attack, a span of 240 ms, 5 ms under the top of the span band), a longer ease, the
   * slowest press, a shallow press and a short entry.
   */
  gentle: {
    spring: { stiffness: 660, damping: 51.39, mass: 1 },
    ease: [0.25, 1, 0.5, 1],
    duration: 260,
    fastDuration: 190,
    press: { duration: 90, depth: 1, scale: 0.99 },
    hover: { lift: 0, scale: 1 },
    enter: { distance: 4, scale: 0.985 },
    stagger: 60,
    reducedMotion: false,
  },
  /**
   * Short and firm: a launched, overdamped spring that covers half its travel in about 11 ms and
   * nine tenths by 41 ms, then seats with no overshoot (the shortest span, near 206 ms, so it
   * settles first while a state transition still spans more than 180 ms), and a quick press that
   * bottoms out. A cubic-bezier ease-out cannot attack before Lively inside that span.
   */
  snappy: {
    spring: { stiffness: 585, damping: 79.6, mass: 1, velocity: 67 },
    ease: [0.2, 1, 0.2, 1],
    duration: 180,
    fastDuration: 110,
    press: { duration: 40, depth: 1.5, scale: 0.975 },
    hover: { lift: 0, scale: 1 },
    enter: { distance: 4, scale: 0.98 },
    stagger: 25,
    reducedMotion: false,
  },
  /**
   * Playful: about 12% overshoot that still comes to rest inside 260 ms, and a deep press. Like
   * every preset it does not lift on hover; a lift comes only from an opt-in Buttons profile.
   */
  lively: {
    spring: { stiffness: 1279, damping: 39.3, mass: 1 },
    ease: [0.16, 1, 0.3, 1],
    duration: 220,
    fastDuration: 150,
    press: { duration: 60, depth: 2, scale: 0.965 },
    hover: { lift: 0, scale: 1 },
    enter: { distance: 10, scale: 0.92 },
    stagger: 50,
    reducedMotion: false,
  },
  /** Reduced motion for everyone: nothing travels; colours and fades still ease in 120 ms. */
  still: {
    spring: { stiffness: 716, damping: 38.5, mass: 1 },
    ease: [0.16, 1, 0.3, 1],
    duration: 120,
    fastDuration: 120,
    press: { duration: 0, depth: 0, scale: 1 },
    hover: { lift: 0, scale: 1 },
    enter: { distance: 0, scale: 1 },
    stagger: 0,
    reducedMotion: true,
  },
};

export const DEFAULT_MOTION_PRESET: MotionPresetName = 'instrument';
export const DEFAULT_MOTION_CONFIG = MOTION_PRESETS[DEFAULT_MOTION_PRESET];

/**
 * A partial change on top of a preset. `preset` picks the base (the inherited config when absent);
 * `tempo` is the sequence tempo (2 = twice as long): staggers, delays, reveals, text effects,
 * meters and sequences over 300 ms take the whole factor, while interactions and state
 * transitions keep the preset's timing, so the preset keeps its shape at every Tempo.
 */
export interface MotionOverride {
  preset?: MotionPresetName;
  tempo?: number;
  spring?: Partial<MotionSpring>;
  ease?: readonly [number, number, number, number];
  duration?: number;
  fastDuration?: number;
  press?: Partial<MotionConfig['press']>;
  hover?: Partial<MotionConfig['hover']>;
  enter?: Partial<MotionConfig['enter']>;
  stagger?: number;
  reducedMotion?: boolean;
}

/** What a theme or a component asks for: a preset name, a partial config, or `false` (no motion). */
export type MotionPreference = MotionPresetName | MotionOverride | false;

export function isMotionPresetName(value: unknown): value is MotionPresetName {
  return typeof value === 'string' && (motionPresetNames as readonly string[]).includes(value);
}

const positive = (value: number | undefined, fallback: number) =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback;
const nonNegative = (value: number | undefined, fallback: number) =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : fallback;

/**
 * Visible span of a released spring as every engine plays it (`playedSpring`), in ms: from 2% of
 * the way to the last moment it sits more than 1% from rest. This is the length a frame recorder
 * reports for a toggle or an entry.
 */
export function springSpan(spring: MotionSpring) {
  const { at } = playedSpring(spring);
  let start: number | null = null;
  let end = 0;
  for (let ms = 0; ms <= 2000; ms += 1) {
    const value = at(ms);
    if (start === null && value >= 0.02) start = ms;
    if (Math.abs(1 - value) > 0.01) end = ms + 1;
  }
  return end - (start ?? 0);
}

/**
 * Resolves a preference on top of an inherited config. A preset name replaces it; an override
 * merges into its `preset` (or the inherited config); `false` keeps the timing and turns travel off.
 */
export function resolveMotionConfig(
  inherited: MotionConfig,
  preference?: MotionPreference,
): MotionConfig {
  if (preference === undefined) return inherited;
  if (preference === false) return { ...inherited, reducedMotion: true };
  if (typeof preference === 'string') {
    return isMotionPresetName(preference) ? MOTION_PRESETS[preference] : inherited;
  }
  const base = preference.preset ? MOTION_PRESETS[preference.preset] : inherited;
  const tempo = Math.min(4, Math.max(0.25, positive(preference.tempo, 1)));
  const spring: MotionSpring = {
    stiffness: positive(preference.spring?.stiffness, base.spring.stiffness),
    damping: positive(preference.spring?.damping, base.spring.damping),
    mass: positive(preference.spring?.mass, base.spring.mass),
  };
  const velocity = nonNegative(preference.spring?.velocity, base.spring.velocity ?? 0);
  if (velocity > 0) spring.velocity = velocity;
  const baseTempo = base.tempo ?? base.duration / DEFAULT_MOTION_CONFIG.duration;
  return {
    spring,
    ease: preference.ease ?? base.ease,
    duration: nonNegative(preference.duration, base.duration),
    fastDuration: nonNegative(preference.fastDuration, base.fastDuration),
    press: { ...base.press, ...preference.press },
    hover: { ...base.hover, ...preference.hover },
    enter: { ...base.enter, ...preference.enter },
    // Sequences take the whole Tempo; interactions and state transitions keep the preset's.
    stagger: nonNegative(preference.stagger, base.stagger) * tempo,
    reducedMotion: preference.reducedMotion ?? base.reducedMotion,
    tempo: baseTempo * tempo,
  };
}

/**
 * Position of the spring released from 0 toward 1 after `t` seconds, for any damping ratio, with
 * its launch `velocity` (travels per second) toward 1.
 */
function springPosition({ stiffness, damping, mass, velocity = 0 }: MotionSpring) {
  const omega = Math.sqrt(stiffness / mass);
  const zeta = damping / (2 * Math.sqrt(stiffness * mass));
  // The offset from rest starts at -1 with speed `velocity`.
  if (Math.abs(zeta - 1) < 1e-6) {
    const slope = velocity - omega;
    return (t: number) => 1 + (-1 + slope * t) * Math.exp(-omega * t);
  }
  if (zeta < 1) {
    const omegaDamped = omega * Math.sqrt(1 - zeta * zeta);
    const sine = (velocity - zeta * omega) / omegaDamped;
    return (t: number) =>
      1 +
      Math.exp(-zeta * omega * t) * (-Math.cos(omegaDamped * t) + sine * Math.sin(omegaDamped * t));
  }
  const root = Math.sqrt(zeta * zeta - 1);
  const r1 = -omega * (zeta - root);
  const r2 = -omega * (zeta + root);
  const fast = (velocity + r1) / (r2 - r1);
  const slow = -1 - fast;
  return (t: number) => 1 + slow * Math.exp(r1 * t) + fast * Math.exp(r2 * t);
}

/** Tail left out of the sampled spring curve: under 0.3% of the travel. */
const SPRING_TAIL = 0.003;

/**
 * The spring as the engines play it: cut where it stays within `SPRING_TAIL` of rest (on a 10 ms
 * grid) and scaled to end exactly at 1. `at` takes ms and is 1 from `durationMs` on.
 */
function playedSpring(spring: MotionSpring) {
  const position = springPosition(spring);
  let durationMs = 2000;
  for (let ms = 2000; ms >= 0; ms -= 10) {
    if (Math.abs(1 - position(ms / 1000)) > SPRING_TAIL) break;
    durationMs = ms;
  }
  durationMs = Math.max(10, durationMs);
  const end = position(durationMs / 1000);
  const at = (ms: number) => (ms <= 0 ? 0 : ms >= durationMs ? 1 : position(ms / 1000) / end);
  return { durationMs, at };
}

/** Largest gap between the spring and a `linear()` segment before the segment is split. */
const LINEAR_TOLERANCE = 0.01;

const round = (value: number) => Number(value.toFixed(4));

/**
 * The curve as a CSS `linear()` easing: 33 even stops, and a split at the midpoint of any segment
 * that strays more than `LINEAR_TOLERANCE` from the curve (a launched spring's first frames), so
 * CSS and WAAPI play the same attack as the engines that call the function.
 */
function linearEasing(ease: (progress: number) => number, segments = 32) {
  const stops: number[] = [];
  const split = (from: number, to: number, depth: number) => {
    const mid = (from + to) / 2;
    if (depth < 5 && Math.abs(ease(mid) - (ease(from) + ease(to)) / 2) > LINEAR_TOLERANCE) {
      split(from, mid, depth + 1);
      stops.push(mid);
      split(mid, to, depth + 1);
    }
  };
  for (let index = 0; index < segments; index += 1) {
    stops.push(index / segments);
    split(index / segments, (index + 1) / segments, 0);
  }
  stops.push(1);
  // Even stops need no position; once a split adds one, every stop carries its own.
  const even = stops.length === segments + 1;
  return `linear(${stops
    .map((at) => (even ? `${round(ease(at))}` : `${round(ease(at))} ${round(at * 100)}%`))
    .join(', ')})`;
}

/** Everything an engine needs from one config, derived once. */
export interface Motion {
  config: MotionConfig;
  /** Time covered by the sampled spring curve for keyframe engines (CSS, WAAPI, GSAP, Anime.js). */
  springDurationMs: number;
  /** Spring progress over the normalized interval 0..1 of `springDurationMs`; ends exactly at 1. */
  springEase: (progress: number) => number;
  /** The cubic-bezier ease as a JavaScript function. */
  easeFunction: (progress: number) => number;
  /** The spring as a CSS `linear()` easing, for CSS transitions and WAAPI. */
  springLinear: string;
  /** The ease as a CSS `cubic-bezier()`. */
  easeCss: string;
  /**
   * Sequence tempo against Instrument (1 = Instrument, 1.3 = 30% slower): the preset's pace times
   * Tempo. Delays, staggers, reveals, text effects and meters follow it.
   */
  tempo: number;
  /** Largest distance past the target, as a fraction of the travel. */
  springOvershoot: number;
  /** First time (ms) after which the spring stays within 2% of its target. */
  springSettleMs: number;
  /**
   * Scales a duration written for Instrument to this config. A duration of 300 ms or less (an
   * interaction) follows the preset's pace, never Tempo, and never grows past 260 ms, or its own
   * length when longer; longer ones (sequences, reveals) take the whole sequence tempo.
   */
  scaleDuration: (ms: number) => number;
  /** The `--motion-*` and `--interaction-*` custom properties for the CSS route. */
  cssVars: Record<string, string>;
}

const motionCache = new WeakMap<MotionConfig, Motion>();

export function createMotion(config: MotionConfig): Motion {
  const cached = motionCache.get(config);
  if (cached) return cached;

  const { durationMs: springDurationMs, at } = playedSpring(config.spring);
  const springEase = (progress: number) => at(progress * springDurationMs);

  let springOvershoot = 0;
  let springSettleMs = 0;
  for (let ms = 0; ms <= springDurationMs; ms += 1) {
    const value = springEase(ms / springDurationMs);
    springOvershoot = Math.max(springOvershoot, value - 1);
    if (Math.abs(1 - value) > 0.02) springSettleMs = ms + 1;
  }

  const springLinear = linearEasing(springEase);
  const easeCss = `cubic-bezier(${config.ease.join(', ')})`;
  const pace = config.duration / DEFAULT_MOTION_CONFIG.duration;
  const tempo = config.tempo ?? pace;
  // Sequences and reveals (over 300 ms) take the whole sequence tempo. An interaction follows the
  // preset's pace alone, never Tempo, and never grows past `MOTION_LIMITS.interactionMax`, or its
  // own authored length when that is longer.
  const scaleDuration = (ms: number) =>
    ms <= 300
      ? Math.min(Math.round(ms * pace), Math.max(ms, MOTION_LIMITS.interactionMax))
      : Math.round(ms * tempo);
  const ms = (value: number) => `${Math.round(value)}ms`;
  const still = config.reducedMotion;

  const motion: Motion = {
    config,
    springDurationMs,
    springEase,
    easeFunction: cubicBezier(...config.ease),
    springLinear,
    easeCss,
    tempo,
    springOvershoot,
    springSettleMs,
    scaleDuration,
    cssVars: {
      '--motion-ease-out': easeCss,
      '--motion-spring': springLinear,
      '--motion-spring-duration': still ? '0ms' : ms(springDurationMs),
      '--motion-duration': ms(config.duration),
      '--motion-duration-fast': ms(config.fastDuration),
      '--motion-press-duration': ms(config.press.duration),
      '--motion-stagger': ms(config.stagger),
      '--motion-enter-distance': `${still ? 0 : config.enter.distance}px`,
      '--motion-enter-scale': String(still ? 1 : config.enter.scale),
      '--interaction-press-translate': `${still ? 0 : config.press.depth}px`,
      '--interaction-press-scale': String(still ? 1 : config.press.scale),
      '--interaction-hover-translate': `${still ? 0 : -config.hover.lift}px`,
      '--interaction-hover-scale': String(still ? 1 : config.hover.scale),
    },
  };
  motionCache.set(config, motion);
  return motion;
}

export const DEFAULT_MOTION = createMotion(DEFAULT_MOTION_CONFIG);

/** A cubic-bezier timing function for engines that take a JavaScript easing function. */
export function cubicBezier(x1: number, y1: number, x2: number, y2: number) {
  const sample = (a: number, b: number, t: number) =>
    3 * a * t * (1 - t) * (1 - t) + 3 * b * t * t * (1 - t) + t * t * t;
  const slope = (a: number, b: number, t: number) =>
    3 * a * (1 - t) * (1 - t) + 6 * (b - a) * t * (1 - t) + 3 * (1 - b) * t * t;

  return (progress: number) => {
    if (progress <= 0) return 0;
    if (progress >= 1) return 1;
    let t = progress;
    for (let index = 0; index < 8; index += 1) {
      const error = sample(x1, x2, t) - progress;
      const derivative = slope(x1, x2, t);
      if (Math.abs(error) < 1e-6 || derivative === 0) break;
      t -= error / derivative;
    }
    return sample(y1, y2, Math.min(1, Math.max(0, t)));
  };
}
