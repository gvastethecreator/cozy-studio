import { gsap } from 'gsap';

/**
 * Cozy mascot motion: named clips over the layered mascot SVG (`data-part` layers).
 * Every clip has a still pose for reduced motion. Layers a rig does not have are skipped,
 * so one clip serves the full and the compact mascot.
 */

type Names = string | readonly string[];
type Timeline = gsap.core.Timeline;

const EASE = {
  calm: 'sine.inOut',
  soft: 'power2.out',
  settle: 'power2.inOut',
  pop: 'back.out(1.7)',
  snap: 'back.out(2.2)',
};
const LID = 72;
const STEAM = ['steam-a', 'steam-b'] as const;
const NS = 'http://www.w3.org/2000/svg';

export interface CozyRig {
  svg: SVGSVGElement;
  state: { lidY: number };
  p(name: string): Element | null;
  ps(names: Names): Element[];
  has(name: string): boolean;
}

/** Maps the SVG's `data-part` layers and sets the body pivots once, at rest. */
export function createCozyRig(svg: SVGSVGElement): CozyRig {
  const map = new Map<string, Element>();
  svg.querySelectorAll('[data-part]').forEach((element) => {
    map.set(element.getAttribute('data-part') ?? '', element);
  });
  const pivots: Record<string, string> = {
    torso: '640 980',
    'limb-left': '362 773',
    'limb-right': '915 796',
  };
  for (const [name, origin] of Object.entries(pivots)) {
    const element = map.get(name);
    if (element) gsap.set(element, { svgOrigin: origin });
  }
  return {
    svg,
    state: { lidY: 0 },
    p: (name) => map.get(name) ?? null,
    ps: (names) =>
      (typeof names === 'string' ? [names] : names)
        .map((name) => map.get(name))
        .filter((element): element is Element => Boolean(element)),
    has: (name) => map.has(name),
  };
}

/** A timeline bound to a rig that skips layers the rig does not have. */
function track(r: CozyRig, vars?: gsap.TimelineVars) {
  const tl = gsap.timeline(vars);
  const api = {
    tl,
    to(names: Names, v: gsap.TweenVars, at?: gsap.Position) {
      const targets = r.ps(names);
      if (targets.length) tl.to(targets, v, at);
      return api;
    },
    fromTo(names: Names, from: gsap.TweenVars, to: gsap.TweenVars, at?: gsap.Position) {
      const targets = r.ps(names);
      if (targets.length) tl.fromTo(targets, from, to, at);
      return api;
    },
    set(names: Names, v: gsap.TweenVars, at?: gsap.Position) {
      const targets = r.ps(names);
      if (targets.length) tl.set(targets, v, at);
      return api;
    },
    add(child: Timeline | null | undefined, at?: gsap.Position) {
      if (child) tl.add(child, at);
      return api;
    },
    call(callback: () => void, at?: gsap.Position) {
      tl.call(callback, undefined, at);
      return api;
    },
    pad(total: number) {
      tl.to({}, { duration: total }, 0);
      return api;
    },
  };
  return api;
}

const TF = (x: number, y: number, rot = 0, s = 1) =>
  `translate(${x} ${y}) rotate(${rot}) scale(${s})`;

// ---------- face ----------
const MOUTHS = ['smile', 'laugh', 'mouth-o', 'mouth-flat', 'mouth-frown', 'mouth-wavy'];
const BROWS = {
  up: { l: [-20, 0], r: [-20, 0] },
  worried: { l: [-8, -16], r: [-8, 16] },
} as const;
type Face = {
  eyes: 'open' | 'happy' | 'closed';
  lid?: number;
  eyeScale?: number;
  mouth: string;
  mouthScale?: number;
  brows?: keyof typeof BROWS;
  blush?: number;
};
const FACES = {
  neutral: { eyes: 'open', mouth: 'smile' },
  calm: { eyes: 'open', lid: 0.26, mouth: 'smile', mouthScale: 0.86 },
  happy: { eyes: 'happy', mouth: 'smile' },
  joy: { eyes: 'happy', mouth: 'laugh', blush: 1 },
  surprised: { eyes: 'open', eyeScale: 1.28, mouth: 'mouth-o', brows: 'up' },
  curious: { eyes: 'open', mouth: 'mouth-o', mouthScale: 0.7 },
  sad: { eyes: 'open', lid: 0.38, mouth: 'mouth-frown', brows: 'worried' },
  content: { eyes: 'closed', mouth: 'smile' },
} satisfies Record<string, Face>;
type FaceName = keyof typeof FACES;

function face(r: CozyRig, name: FaceName, d = 0.18) {
  const f: Face = FACES[name];
  const t = track(r);
  const lidY = (f.eyes === 'open' ? (f.lid ?? 0) : 0) * LID;
  t.call(() => {
    r.state.lidY = lidY;
  }, 0);
  for (const mouth of MOUTHS)
    t.to(
      mouth,
      {
        opacity: mouth === f.mouth ? 1 : 0,
        scale: mouth === f.mouth ? (f.mouthScale ?? 1) : 1,
        transformOrigin: '50% 50%',
        duration: d,
        ease: EASE.soft,
      },
      0,
    );
  for (const side of ['left', 'right'] as const) {
    t.to(
      `eye-${side}-open`,
      {
        opacity: f.eyes === 'open' ? 1 : 0,
        scale: f.eyes === 'open' ? (f.eyeScale ?? 1) : 1,
        transformOrigin: '50% 50%',
        duration: d,
        ease: EASE.soft,
      },
      0,
    )
      .to(`eye-${side}-happy`, { opacity: f.eyes === 'happy' ? 1 : 0, duration: d }, 0)
      .to(`eye-${side}-closed`, { opacity: f.eyes === 'closed' ? 1 : 0, duration: d }, 0)
      .to(`lid-${side}`, { y: lidY, duration: d, ease: EASE.soft }, 0)
      .to(`blush-${side}`, { opacity: f.blush ?? 0, duration: d * 1.5 }, 0);
  }
  const brows = f.brows ? BROWS[f.brows] : null;
  t.to(
    'brow-left',
    {
      opacity: brows ? 1 : 0,
      y: brows ? brows.l[0] : 0,
      rotation: brows ? brows.l[1] : 0,
      transformOrigin: '50% 50%',
      duration: d,
    },
    0,
  ).to(
    'brow-right',
    {
      opacity: brows ? 1 : 0,
      y: brows ? brows.r[0] : 0,
      rotation: brows ? brows.r[1] : 0,
      transformOrigin: '50% 50%',
      duration: d,
    },
    0,
  );
  return t.tl;
}

/** Lids close and the eye squashes a little, so a blink reads even at icon size. */
function blink(r: CozyRig, d = 0.07) {
  return track(r)
    .to(['lid-left', 'lid-right'], { y: LID, duration: d, ease: 'power1.in' }, 0)
    .to(
      ['eye-left-open', 'eye-right-open'],
      { scaleY: 0.86, transformOrigin: '50% 50%', duration: d, ease: 'power1.in' },
      0,
    )
    .to(
      ['lid-left', 'lid-right'],
      { y: () => r.state.lidY, duration: d * 1.6, ease: 'power1.out' },
      d + 0.03,
    )
    .to(
      ['eye-left-open', 'eye-right-open'],
      { scaleY: 1, duration: d * 1.6, ease: 'power1.out' },
      d + 0.03,
    ).tl;
}

/** Gaze in -1..1: the eyes lead and the face follows a beat later. */
function look(r: CozyRig, dx = 0, dy = 0, d = 0.32) {
  return track(r)
    .to(
      ['eye-left', 'eye-right'],
      { x: dx * 18, y: dy * 13, duration: d * 0.55, ease: 'power3.out' },
      0,
    )
    .to('face', { x: dx * 18, y: dy * 10, duration: d, ease: EASE.settle }, d * 0.12).tl;
}

function eyes(r: CozyRig, dx = 0, dy = 0, d = 0.2, ease = EASE.soft) {
  return track(r).to(['eye-left', 'eye-right'], { x: dx * 18, y: dy * 13, duration: d, ease }, 0)
    .tl;
}

// ---------- body ----------
const LEG = {
  left: (dy: number, bend: number) => `M553 ${927 + dy}Q${540 - bend} ${1000 + dy / 2} 508 1092`,
  right: (dy: number, bend: number) => `M719 ${930 + dy}Q${740 + bend} ${1000 + dy / 2} 768 1093`,
};

function legsTo(r: CozyRig, dy = 0, bend = 0, d = 0.12, ease = EASE.soft) {
  return track(r)
    .to('shin-left', { attr: { d: LEG.left(dy, bend) }, duration: d, ease }, 0)
    .to('shin-right', { attr: { d: LEG.right(dy, bend) }, duration: d, ease }, 0).tl;
}

const mover = (r: CozyRig) => (r.has('world') ? 'world' : 'torso');

/** k > 0 squashes (crouch), k < 0 stretches; the torso scales around its base and the legs follow. */
function body(r: CozyRig, k = 0, d = 0.12, ease = EASE.soft) {
  const drop = 26 * k;
  const vars: gsap.TweenVars = { scaleY: 1 - 0.075 * k, scaleX: 1 + 0.045 * k, duration: d, ease };
  if (r.has('world')) vars.y = drop;
  return track(r)
    .to('torso', vars, 0)
    .add(legsTo(r, drop, k > 0 ? 28 * k : 6 * k, d, ease), 0).tl;
}

function settle(r: CozyRig, d = 0.3) {
  return track(r)
    .add(body(r, -0.25, d * 0.4, EASE.soft), 0)
    .add(body(r, 0, d * 0.6, EASE.calm), d * 0.4).tl;
}

function squash(r: CozyRig, k = 0.6, d = 0.09) {
  return track(r)
    .add(body(r, k, d, EASE.soft), 0)
    .add(settle(r, d * 3.2), d).tl;
}

function steamLag(r: CozyRig, dir: 'up' | 'down' | 'rest', d = 0.2) {
  const v =
    dir === 'up'
      ? { scaleY: 0.78, y: 22 }
      : dir === 'down'
        ? { scaleY: 1.2, y: -16 }
        : { scaleY: 1, y: 0 };
  return track(r).to(STEAM, {
    ...v,
    transformOrigin: '50% 100%',
    duration: d,
    ease: EASE.soft,
    stagger: 0.03,
  }).tl;
}

function ring(r: CozyRig) {
  return track(r).fromTo(
    'impact-ring',
    { opacity: 0.9, scale: 0.6, transformOrigin: '50% 50%' },
    { opacity: 0, scale: 1.35, duration: 0.55, ease: EASE.soft },
  ).tl;
}

function dust(r: CozyRig) {
  const tl = gsap.timeline();
  const group = r.p('dust');
  if (!group) return tl;
  [...group.children].forEach((puff, i) =>
    tl.fromTo(
      puff,
      { opacity: 0.6, scale: 0.4, x: 0, y: 0, transformOrigin: '50% 50%' },
      { opacity: 0, scale: 1.4, x: i < 2 ? -60 : 60, y: -18, duration: 0.5, ease: EASE.soft },
      0,
    ),
  );
  return tl;
}

/** Anticipation crouch, launch, steam lag, squash landing and settle. */
function hop(r: CozyRig, h = 90, { antic = 0.14, up = 0.24, down = 0.22 } = {}) {
  const m = mover(r);
  const t = track(r);
  t.add(body(r, 0.9, antic, EASE.soft), 0).add(steamLag(r, 'down', antic), 0);
  const at = antic;
  t.add(body(r, -0.7, 0.1, EASE.soft), at)
    .to(m, { y: -h, duration: up, ease: 'power2.out' }, at)
    .add(steamLag(r, 'up', up * 0.7), at)
    .add(body(r, 0, up * 0.6, EASE.calm), at + 0.1)
    .to(m, { y: 0, duration: down, ease: 'power2.in' }, at + up)
    .add(body(r, -0.45, down * 0.5, 'sine.in'), at + up + down * 0.5)
    .add(steamLag(r, 'down', down), at + up)
    .to(
      'floor-shadow',
      { scaleX: 0.72, opacity: 0.55, transformOrigin: '50% 50%', duration: up },
      at,
    )
    .to('floor-shadow', { scaleX: 1, opacity: 1, duration: down, ease: 'power2.in' }, at + up);
  const landAt = at + up + down;
  return t
    .add(body(r, 1, 0.08, EASE.soft), landAt)
    .add(settle(r, 0.34), landAt + 0.08)
    .add(steamLag(r, 'rest', 0.4), landAt + 0.05)
    .add(dust(r), landAt).tl;
}

function lean(r: CozyRig, deg = 0, d = 0.3) {
  return track(r).to('torso', { rotation: deg, duration: d, ease: EASE.settle }).tl;
}

function breathe(r: CozyRig, cycle = 3.2, k = 0.55) {
  return track(r)
    .add(body(r, -k, cycle / 2, EASE.calm), 0)
    .add(body(r, 0, cycle / 2, EASE.calm), cycle / 2)
    .to(
      'floor-shadow',
      { scaleX: 0.94, transformOrigin: '50% 50%', duration: cycle / 2, ease: EASE.calm },
      0,
    )
    .to('floor-shadow', { scaleX: 1, duration: cycle / 2, ease: EASE.calm }, cycle / 2).tl;
}

// ---------- left arm (pencil hand) ----------
const ARM_LEFT = {
  rest: ['M362 773C252 792 204 740 244 673', [244, 673, -12]],
  dip: ['M362 773C270 820 220 800 236 730', [236, 730, -24]],
  up: ['M362 773C290 720 230 560 236 430', [236, 430, -4]],
  cheer: ['M362 773C280 700 210 560 200 440', [200, 440, -26]],
} as const;

function pose(r: CozyRig, name: keyof typeof ARM_LEFT, d = 0.32, ease = EASE.settle, follow = 0) {
  const [path, [x, y, rot]] = ARM_LEFT[name];
  const t = track(r)
    .to('arm-left', { attr: { d: path }, duration: d, ease }, 0)
    .to('pencil-carrier', { attr: { transform: TF(x, y, rot) }, duration: d, ease }, 0);
  if (follow)
    t.to(
      'pencil',
      { rotation: follow, transformOrigin: '50% 72%', duration: d * 0.6, ease: EASE.soft },
      d * 0.55,
    ).to('pencil', { rotation: 0, duration: 0.4, ease: 'back.out(2.4)' }, d * 1.15);
  return t.tl;
}

/** Dip, rise, wag with the pencil trailing, counter-sway, settle. */
function wave(r: CozyRig, n = 3, leanDeg = -3) {
  const t = track(r)
    .add(pose(r, 'dip', 0.12, EASE.soft), 0)
    .add(pose(r, 'up', 0.26, 'back.out(1.4)'), 0.12)
    .add(lean(r, leanDeg, 0.3), 0.1);
  const [, [x, y, rot]] = ARM_LEFT.up;
  let at = 0.38;
  for (let i = 0; i < n; i++) {
    t.to(
      'pencil-carrier',
      { attr: { transform: TF(x - 10, y + 6, rot - 34) }, duration: 0.16, ease: EASE.calm },
      at,
    )
      .to('limb-left', { rotation: 8, duration: 0.16, ease: EASE.calm }, at)
      .to(
        'pencil',
        { rotation: 12, transformOrigin: '50% 72%', duration: 0.16, ease: EASE.calm },
        at + 0.05,
      )
      .to('torso', { rotation: leanDeg + 1.2, duration: 0.16, ease: EASE.calm }, at)
      .to(
        'pencil-carrier',
        { attr: { transform: TF(x, y, rot) }, duration: 0.16, ease: EASE.calm },
        at + 0.16,
      )
      .to('limb-left', { rotation: 0, duration: 0.16, ease: EASE.calm }, at + 0.16)
      .to('pencil', { rotation: -8, duration: 0.16, ease: EASE.calm }, at + 0.21)
      .to('torso', { rotation: leanDeg, duration: 0.16, ease: EASE.calm }, at + 0.16);
    at += 0.32;
  }
  return t.add(pose(r, 'rest', 0.36, EASE.settle, 10), at + 0.04).add(lean(r, 0, 0.4), at + 0.04)
    .tl;
}

// ---------- steam ----------
/** Both plumes start and end at rest, so the loop never pops. */
function steamLoop(r: CozyRig, cycle = 2.4, rise = 52) {
  const t = track(r);
  (
    [
      ['steam-a', 0],
      ['steam-b', 0.22],
    ] as const
  ).forEach(([name, phase]) => {
    const start = phase * cycle;
    const out = 0.42 * cycle;
    const back = cycle - start - out;
    t.to(
      name,
      {
        y: -rise,
        opacity: 0,
        scaleX: 0.8,
        skewX: phase ? -8 : 8,
        transformOrigin: '50% 100%',
        duration: out,
        ease: 'sine.in',
      },
      start,
    )
      .set(name, { y: 26, skewX: 0, scaleX: 1 }, start + out)
      .to(name, { y: 0, opacity: 1, duration: back, ease: 'sine.out' }, start + out);
  });
  return t.pad(cycle).tl;
}

function steamSway(r: CozyRig, cycle = 3.2, amount = 7) {
  const t = track(r);
  (
    [
      ['steam-a', 1],
      ['steam-b', -1],
    ] as const
  ).forEach(([name, sign]) =>
    t
      .to(
        name,
        {
          skewX: amount * sign,
          scaleY: 1.04,
          transformOrigin: '50% 100%',
          duration: cycle / 4,
          ease: 'sine.out',
        },
        0,
      )
      .to(
        name,
        { skewX: -amount * sign, scaleY: 0.97, duration: cycle / 2, ease: EASE.calm },
        cycle / 4,
      )
      .to(name, { skewX: 0, scaleY: 1, duration: cycle / 4, ease: 'sine.in' }, (3 * cycle) / 4),
  );
  return t.tl;
}

function pop(r: CozyRig, name: string, d = 0.32, ease = EASE.pop) {
  return track(r).fromTo(
    name,
    { opacity: 0, scale: 0.4, rotation: -8, transformOrigin: '50% 50%' },
    { opacity: 1, scale: 1, rotation: 0, duration: d, ease },
  ).tl;
}

function out(r: CozyRig, name: string, d = 0.22) {
  return track(r).to(name, {
    opacity: 0,
    scale: 0.7,
    transformOrigin: '50% 50%',
    duration: d,
    ease: 'power2.in',
  }).tl;
}

// ---------- heat-reveal cup ----------
// The cup gets its ceramic material on first use: side light, base shadow, specular, inner wall and lip.
// A warm glaze rises up the body with the level while the coffee surface rises in the mouth.
const CUP_BODY =
  'M332 484C332 369 953 366 954 484C955 677 934 840 865 920C811 981 712 980 640 979C554 978 463 960 411 905C350 840 334 657 332 484Z';
const ACCENT = 'var(--wb-accent)';
const cupMouth = (level: number) => ({
  cy: 578 - 70 * level,
  rx: 210 + 35 * level,
  ry: 40 + 7 * level,
});
const glazeY = (level: number) => 990 - 520 * level;

interface CozyCup {
  st: { level: number; tilt: number; head: number; tail: number };
  render: () => void;
  sheen: SVGElement;
  ripples: SVGElement[];
  drops: SVGElement[];
  impactY: () => number;
}

const cups = new WeakMap<SVGSVGElement, CozyCup>();
let cupCount = 0;

function cup(r: CozyRig): CozyCup | null {
  const existing = cups.get(r.svg);
  if (existing) return existing;
  const torso = r.p('torso');
  const bodyLayer = r.p('body');
  const rim = r.p('rim');
  const coffee = r.p('coffee');
  const surface = coffee?.querySelector('ellipse');
  if (!torso || !bodyLayer || !rim || !coffee || !surface) return null;
  const el = (
    tag: string,
    attrs: Record<string, string | number>,
    parent: Element,
    before?: Node | null,
  ) => {
    const node = document.createElementNS(NS, tag);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
    parent.insertBefore(node, before ?? null);
    return node;
  };
  const prefix = `cozy-cup${++cupCount}`;
  const id = (name: string) => `${prefix}-${name}`;
  const defs = r.svg.querySelector('defs') ?? el('defs', {}, r.svg, r.svg.firstChild);
  const grad = (
    name: string,
    stops: [number, string, number?][],
    attrs: Record<string, string | number> = {},
  ) => {
    const gradient = el('linearGradient', { id: id(name), ...attrs }, defs);
    for (const [offset, color, opacity = 1] of stops)
      el('stop', { offset, 'stop-color': color, 'stop-opacity': opacity }, gradient);
    return gradient;
  };
  const coffeeClip = coffee.querySelector('g[clip-path]') ?? coffee;
  const afterBody = bodyLayer.nextSibling;
  const handle = r.p('handle')?.querySelector('path');

  grad('shadeH', [
    [0, '#fff', 0.13],
    [0.2, '#fff', 0.03],
    [0.55, '#000', 0],
    [1, '#000', 0.38],
  ]);
  grad(
    'shadeV',
    [
      [0, '#000', 0],
      [0.6, '#000', 0],
      [1, '#000', 0.32],
    ],
    { x1: 0, y1: 0, x2: 0, y2: 1 },
  );
  grad(
    'wall',
    [
      [0, '#2a1d12', 0.42],
      [0.45, '#2a1d12', 0.06],
      [1, '#2a1d12', 0.28],
    ],
    { x1: 0, y1: 0, x2: 0, y2: 1 },
  );
  grad(
    'liquid',
    [
      [0, `color-mix(in srgb, ${ACCENT} 85%, #fff7e9)`],
      [1, `color-mix(in srgb, ${ACCENT} 62%, #20140e)`],
    ],
    { x1: 0, y1: 0, x2: 0, y2: 1 },
  );
  el('path', { d: CUP_BODY }, el('clipPath', { id: id('body') }, defs));
  // The glaze is masked by a soft edge that rides the level.
  grad(
    'edge',
    [
      [0, '#000'],
      [0.45, '#000'],
      [0.55, '#fff'],
      [1, '#fff'],
    ],
    {
      x1: 0,
      y1: 0,
      x2: 0,
      y2: 1,
      gradientUnits: 'objectBoundingBox',
    },
  );
  const mask = el(
    'mask',
    { id: id('mask'), maskUnits: 'userSpaceOnUse', x: 200, y: -400, width: 1200, height: 1800 },
    defs,
  );
  const edge = el(
    'rect',
    { x: 200, y: 490, width: 1200, height: 1000, fill: `url(#${id('edge')})` },
    mask,
  );
  const glaze = el('g', { mask: `url(#${id('mask')})` }, torso, afterBody);
  el('path', { d: CUP_BODY, fill: `color-mix(in srgb, ${ACCENT} 72%, #2c2d2b)` }, glaze);
  if (handle)
    el(
      'path',
      { d: handle.getAttribute('d') ?? '', fill: `color-mix(in srgb, ${ACCENT} 60%, #2c2d2b)` },
      glaze,
      glaze.firstChild,
    );
  // The sheen rests off the body, so it shows only while the glint sweeps across.
  const sheen = el(
    'rect',
    {
      x: -140,
      y: 300,
      width: 110,
      height: 800,
      fill: '#fff',
      'fill-opacity': 0.2,
      transform: 'skewX(-18)',
    },
    el('g', { 'clip-path': `url(#${id('body')})` }, torso, afterBody),
  );
  el('path', { d: CUP_BODY, fill: `url(#${id('shadeH')})` }, torso, afterBody);
  el('path', { d: CUP_BODY, fill: `url(#${id('shadeV')})` }, torso, afterBody);
  el(
    'path',
    {
      d: 'M388 548C380 646 392 762 434 852',
      stroke: '#fff',
      'stroke-opacity': 0.17,
      'stroke-width': 20,
      'stroke-linecap': 'round',
    },
    torso,
    afterBody,
  );
  el(
    'ellipse',
    { cx: 404, cy: 522, rx: 11, ry: 7, fill: '#fff', 'fill-opacity': 0.35 },
    torso,
    afterBody,
  );
  el(
    'ellipse',
    { cx: 643, cy: 485, rx: 264, ry: 57, fill: `url(#${id('wall')})` },
    torso,
    rim.nextSibling,
  );
  surface.setAttribute('fill', `url(#${id('liquid')})`);
  const shine = el(
    'ellipse',
    { cx: 600, cy: 500, rx: 120, ry: 12, fill: '#fff7e9', 'fill-opacity': 0.28 },
    coffeeClip,
  );
  const rippleHost = el('g', {}, coffeeClip);
  const ripples = [0, 1].map(() =>
    el(
      'ellipse',
      {
        cx: 643,
        cy: 0,
        rx: 10,
        ry: 3,
        fill: 'none',
        stroke: '#fff7e9',
        'stroke-width': 4,
        'stroke-opacity': 0,
      },
      rippleHost,
    ),
  );
  // The pour stream shows above the rim and inside the mouth, so the front lip hides the part in the cup.
  const after = coffee.nextSibling;
  const streamClip = el('clipPath', { id: id('stream') }, defs);
  el('rect', { x: 0, y: -400, width: 1400, height: 885 }, streamClip);
  el('ellipse', { cx: 643, cy: 485, rx: 264, ry: 57 }, streamClip);
  const stream = el(
    'rect',
    { x: 628, y: -80, width: 30, height: 0, rx: 15, fill: ACCENT },
    el('g', { 'clip-path': `url(#${id('stream')})` }, torso, after),
  );
  const drops = [0, 1, 2].map(() =>
    el('circle', { cx: 643, cy: 0, r: 9, fill: ACCENT, 'fill-opacity': 0 }, torso, after),
  );
  el(
    'ellipse',
    { cx: 643, cy: 485, rx: 264, ry: 57, fill: 'none', stroke: '#48494570', 'stroke-width': 10 },
    torso,
    after,
  );
  el(
    'path',
    {
      d: 'M412 512Q643 560 874 512',
      stroke: '#fff',
      'stroke-opacity': 0.22,
      'stroke-width': 5,
      'stroke-linecap': 'round',
      fill: 'none',
    },
    torso,
    after,
  );

  const st = { level: 0, tilt: 0, head: 0, tail: 0 };
  const render = () => {
    const m = cupMouth(st.level);
    const rot = `rotate(${st.tilt} 643 ${m.cy})`;
    surface.setAttribute('cy', String(m.cy));
    surface.setAttribute('rx', String(m.rx));
    surface.setAttribute('ry', String(m.ry));
    surface.setAttribute('transform', rot);
    shine.setAttribute('cy', String(m.cy - m.ry * 0.35));
    shine.setAttribute('cx', String(600 - st.tilt * 10));
    shine.setAttribute('transform', rot);
    rippleHost.setAttribute('transform', `translate(0 ${m.cy})`);
    edge.setAttribute('y', String(glazeY(st.level) - 500));
    const top = -80 + st.tail * (m.cy + 80);
    const bottom = -80 + st.head * (m.cy + 80);
    stream.setAttribute('y', String(top));
    stream.setAttribute('height', String(Math.max(0, bottom - top)));
  };
  render();
  const made: CozyCup = { st, render, sheen, ripples, drops, impactY: () => cupMouth(st.level).cy };
  cups.set(r.svg, made);
  return made;
}

/** Fill level 0..100: the glaze edge and the coffee surface rise together. */
function level(r: CozyRig, pct: number, d = 0.4, ease = EASE.soft) {
  const c = cup(r);
  const tl = gsap.timeline();
  if (!c) return tl;
  const target = gsap.utils.clamp(0, 100, pct) / 100;
  return tl.to(c.st, {
    level: target,
    duration: d,
    ease,
    onUpdate: c.render,
    onComplete: c.render,
  });
}

/** A settling slosh after an impact: decaying tilts back to flat. */
function settleSurface(r: CozyRig, amp = 5, n = 4) {
  const c = cup(r);
  const tl = gsap.timeline(c ? { onUpdate: c.render } : undefined);
  if (!c) return tl;
  for (let i = 0; i < n; i++)
    tl.to(c.st, { tilt: amp * (1 - i / n) * (i % 2 ? -1 : 1), duration: 0.18, ease: 'sine.inOut' });
  return tl.to(c.st, { tilt: 0, duration: 0.25, ease: 'sine.out' });
}

function splash(c: CozyCup) {
  const tl = gsap.timeline();
  c.ripples.forEach((ripple, i) =>
    tl.fromTo(
      ripple,
      { attr: { rx: 12, ry: 3 }, strokeOpacity: 0.7 },
      {
        attr: { rx: 120, ry: 22 },
        strokeOpacity: 0,
        duration: 0.7,
        ease: 'power2.out',
        immediateRender: false,
      },
      i * 0.18,
    ),
  );
  c.drops.forEach((drop, i) => {
    const dx = (i - 1) * 46;
    tl.fromTo(
      drop,
      { attr: { cx: 643, cy: 0 }, fillOpacity: 1 },
      {
        keyframes: [
          {
            attr: { cx: 643 + dx * 0.6, cy: () => c.impactY() - 60 - (i % 2) * 20 },
            duration: 0.18,
            ease: 'power2.out',
          },
          {
            attr: { cx: 643 + dx, cy: () => c.impactY() },
            fillOpacity: 0,
            duration: 0.2,
            ease: 'power2.in',
          },
        ],
        immediateRender: false,
        onStart() {
          gsap.set(drop, { attr: { cy: c.impactY() } });
        },
      },
      i * 0.05,
    );
  });
  return tl;
}

/** A pour of length d: the stream falls in, keeps landing, and its tail drops in at the end. */
function pour(r: CozyRig, d: number) {
  const c = cup(r);
  const tl = gsap.timeline();
  if (!c) return tl;
  tl.set(c.st, { head: 0, tail: 0, onComplete: c.render }, 0).to(
    c.st,
    { head: 1, duration: Math.min(0.28, d / 3), ease: 'power2.in', onUpdate: c.render },
    0,
  );
  for (let at = 0.15; at < d - 0.1; at += 0.42) tl.add(splash(c), at);
  return tl
    .to(
      c.st,
      { tail: 1, duration: Math.min(0.24, d / 3), ease: 'power2.in', onUpdate: c.render },
      d,
    )
    .set(c.st, { head: 0, tail: 0, onComplete: c.render });
}

/** The warm glaze catches a light sweep, for "full". */
function glint(r: CozyRig) {
  const c = cup(r);
  const tl = gsap.timeline();
  if (!c) return tl;
  return tl.fromTo(
    c.sheen,
    { x: 0 },
    { x: 1160, duration: 0.9, ease: 'power2.inOut', immediateRender: false },
  );
}

// ---------- clips ----------
export type CozyClip =
  | 'idle'
  | 'rock'
  | 'steam'
  | 'fill'
  | 'success'
  | 'hello'
  | 'sketch'
  | 'offline'
  | 'watch'
  | 'brace';

/** Clips that loop; the others play once and rest on their last pose. */
export const LOOPING_CLIPS: ReadonlySet<CozyClip> = new Set([
  'idle',
  'rock',
  'steam',
  'fill',
  'watch',
]);

/** Where the thing that Cozy looks at stands, from the CSS around the mascot. */
function gaze(r: CozyRig) {
  const style = getComputedStyle(r.svg);
  return ['x', 'y'].map((axis) => Number(style.getPropertyValue(`--cozy-gaze-${axis}`)) || 0);
}

const clips: Record<CozyClip, (r: CozyRig) => Timeline> = {
  // Resting: chest rises, steam curls on its own beat, a glance and a double blink break the rhythm.
  idle(r) {
    const cycle = 4.8;
    return track(r)
      .add(breathe(r, cycle / 2, 0.6), 0)
      .add(breathe(r, cycle / 2, 0.45), cycle / 2)
      .add(steamSway(r, cycle, 6), 0)
      .add(blink(r), 0.9)
      .add(look(r, 0.55, -0.25, 0.45), 2.0)
      .add(look(r, 0, 0, 0.55), 3.0)
      .add(blink(r), 3.7)
      .add(blink(r), 3.92)
      .pad(cycle).tl;
  },
  // Tiny busy state: a pendulum rock with a small settle at each end and steam trailing the swing.
  rock(r) {
    const cycle = 1.6;
    const q = cycle / 4;
    const t = track(r)
      .to('torso', { rotation: -9, duration: q, ease: 'sine.out' }, 0)
      .to('torso', { rotation: 9, duration: 2 * q, ease: 'sine.inOut' }, q)
      .to('torso', { rotation: 0, duration: q, ease: 'sine.in' }, 3 * q)
      .to(STEAM, { skewX: 12, transformOrigin: '50% 100%', duration: q + 0.1, ease: 'sine.out' }, 0)
      .to(STEAM, { skewX: -12, duration: 2 * q, ease: 'sine.inOut' }, q + 0.1)
      .to(STEAM, { skewX: 0, duration: q - 0.1, ease: 'sine.in' }, 3 * q + 0.1)
      .add(eyes(r, -0.5, 0, q, 'sine.out'), 0)
      .add(eyes(r, 0.5, 0, 2 * q, 'sine.inOut'), q)
      .add(eyes(r, 0, 0, q, 'sine.in'), 3 * q);
    for (const at of [q, 3 * q])
      t.add(body(r, 0.5, 0.12, 'sine.out'), at - 0.06).add(
        body(r, 0, 0.18, 'sine.inOut'),
        at + 0.06,
      );
    return t.tl;
  },
  // Work in a larger surface: steam rises and grows back while the cup breathes.
  steam(r) {
    return track(r)
      .add(steamLoop(r, 2.4, 64), 0)
      .add(breathe(r, 2.4, 0.35), 0)
      .add(blink(r), 1.5).tl;
  },
  // Long work before a percent is known: pour, the warm glaze and the coffee rise, steam, a glint, drain.
  fill(r) {
    const pourTime = 2.4;
    const full = 0.45 + pourTime;
    const drain = full + 1.5;
    const t = track(r)
      .set(STEAM, { opacity: 0 }, 0)
      .add(level(r, 0, 0), 0)
      .add(look(r, 0, -0.9, 0.35), 0)
      .add(face(r, 'curious', 0.2), 0)
      .add(body(r, 0.4, 0.12), 0.1)
      .add(pour(r, pourTime), 0.3)
      .add(body(r, 0, 0.3, EASE.settle), 0.4)
      .add(level(r, 100, pourTime, 'power1.inOut'), 0.45)
      .add(face(r, 'calm', 0.3), 0.7)
      .add(body(r, 0.35, pourTime - 0.4, 'sine.inOut'), 0.8)
      .add(settleSurface(r, 5, 4), full + 0.05)
      .add(body(r, -0.5, 0.18), full + 0.05)
      .add(settle(r, 0.4), full + 0.23)
      .add(face(r, 'happy', 0.25), full + 0.1)
      .add(look(r, 0, 0, 0.4), full + 0.1)
      .fromTo(
        STEAM,
        { opacity: 0, y: 30, scaleY: 0.6, transformOrigin: '50% 100%' },
        {
          opacity: 1,
          y: 0,
          scaleY: 1,
          duration: 0.7,
          ease: 'power2.out',
          stagger: 0.12,
          immediateRender: false,
        },
        full + 0.3,
      )
      .add(glint(r), full + 0.5)
      .add(face(r, 'content', 0.3), drain)
      .add(level(r, 0, 1.0, 'power1.in'), drain + 0.1)
      .to(STEAM, { opacity: 0, y: 20, duration: 0.6, stagger: 0.08 }, drain + 0.2);
    for (const gulp of [0, 0.33, 0.66])
      t.add(body(r, 0.35, 0.08), drain + 0.1 + gulp).add(body(r, 0, 0.18), drain + 0.18 + gulp);
    return t.add(face(r, 'neutral', 0.3), drain + 1.2).pad(drain + 1.6).tl;
  },
  // A job finished well: crouch, hop, a cheer with the pencil, and the check pops.
  success(r) {
    return track(r)
      .add(face(r, 'happy', 0.15), 0)
      .add(hop(r, 100), 0)
      .add(pose(r, 'dip', 0.14, EASE.soft), 0)
      .add(pose(r, 'cheer', 0.26, 'back.out(1.6)', -14), 0.14)
      .add(pop(r, 'check', 0.36, EASE.snap), 0.2)
      .add(eyes(r, 0.6, -0.6, 0.2), 0.2)
      .add(face(r, 'joy', 0.15), 0.6)
      .add(eyes(r, 0, 0, 0.3), 0.75)
      .add(pose(r, 'rest', 0.45, EASE.settle, 12), 1.0)
      .add(out(r, 'check', 0.22), 1.45)
      .add(face(r, 'happy', 0.3), 1.55).tl;
  },
  // The first hello: Cozy drops in, lands with dust and a ring, blinks, then waves.
  hello(r) {
    return track(r)
      .set('world', { y: -460, opacity: 0 }, 0)
      .set('floor-shadow', { scaleX: 0.4, opacity: 0.3, transformOrigin: '50% 50%' }, 0)
      .add(body(r, -1.2, 0.01), 0)
      .add(steamLag(r, 'down', 0.3), 0)
      .to('world', { opacity: 1, duration: 0.12 }, 0.05)
      .to('world', { y: 0, duration: 0.45, ease: 'power2.in' }, 0.05)
      .to('floor-shadow', { scaleX: 1, opacity: 1, duration: 0.45, ease: 'power2.in' }, 0.05)
      .add(body(r, 1.4, 0.08), 0.5)
      .add(settle(r, 0.45), 0.58)
      .add(steamLag(r, 'rest', 0.5), 0.55)
      .add(dust(r), 0.5)
      .add(ring(r), 0.5)
      .add(face(r, 'surprised', 0.1), 0.5)
      .add(blink(r), 0.95)
      .add(blink(r), 1.12)
      .add(face(r, 'happy', 0.25), 1.25)
      .add(wave(r, 3), 1.3)
      .add(face(r, 'joy', 0.2), 1.7)
      .add(face(r, 'neutral', 0.3), 2.9).tl;
  },
  // Help guide greeting: the pencil flicks, a blink, and a small drawing appears in the notebook.
  sketch(r) {
    const drawing = r.p('ink-drawing');
    return track(r)
      .to(
        'pencil',
        { rotation: -16, transformOrigin: '50% 85%', duration: 0.28, ease: 'power2.out' },
        0,
      )
      .to('pencil', { rotation: 0, duration: 0.32, ease: 'sine.inOut' }, 0.28)
      .add(blink(r), 0.42)
      .to('ink-drawing', { opacity: 1, duration: 0.2 }, 0.6)
      .add(
        drawing
          ? gsap
              .timeline()
              .fromTo(
                drawing.querySelectorAll('path'),
                { strokeDasharray: 100, strokeDashoffset: 100 },
                { strokeDashoffset: 0, duration: 0.5, stagger: 0.12, ease: 'power1.inOut' },
              )
          : null,
        0.6,
      )
      .add(breathe(r, 1.2, 0.3), 0).tl;
  },
  // Disconnected: a small start, the steam dies down, and Cozy slumps and looks down. Ends held.
  offline(r) {
    return track(r)
      .add(face(r, 'surprised', 0.1), 0.1)
      .add(body(r, -0.7, 0.1), 0.1)
      .to(
        STEAM,
        {
          opacity: 0,
          y: 40,
          scaleY: 0.5,
          transformOrigin: '50% 100%',
          duration: 0.8,
          ease: 'power2.in',
          stagger: 0.12,
        },
        0.35,
      )
      .add(face(r, 'sad', 0.4), 0.45)
      .add(body(r, 0.9, 0.8, 'power2.inOut'), 0.45)
      .add(lean(r, 3, 0.8), 0.45)
      .add(look(r, 0.6, 0.6, 0.5), 0.6)
      .add(blink(r), 1.6).tl;
  },
  // Something beside Cozy is about to happen: the eyes stay on it, with one glance back at the person.
  watch(r) {
    const cycle = 4.8;
    const [x, y] = gaze(r);
    return track(r)
      .add(look(r, x, y, 0), 0)
      .add(breathe(r, cycle / 2, 0.6), 0)
      .add(breathe(r, cycle / 2, 0.45), cycle / 2)
      .add(steamSway(r, cycle, 6), 0)
      .add(blink(r), 1.1)
      .add(look(r, 0, 0, 0.4), 2.6)
      .add(blink(r), 3.1)
      .add(look(r, x, y, 0.4), 3.5)
      .pad(cycle).tl;
  },
  // It happens now: Cozy starts, crouches and holds, ready to jump. Ends held.
  brace(r) {
    const [x, y] = gaze(r);
    return track(r)
      .add(look(r, x, y, 0), 0)
      .add(face(r, 'surprised', 0.1), 0)
      .add(body(r, -0.6, 0.1), 0)
      .add(body(r, 0.85, 0.2, 'power2.inOut'), 0.12)
      .add(steamLag(r, 'up', 0.2), 0.12)
      .add(lean(r, -5 * x, 0.26), 0.06)
      .add(pose(r, 'dip', 0.24, EASE.soft), 0.06)
      .add(face(r, 'curious', 0.2), 0.4).tl;
  },
};

/** Reduced-motion poses: one still frame that says the same thing as the clip. */
const stills: Partial<Record<CozyClip, (r: CozyRig) => Timeline>> = {
  fill: (r) =>
    track(r)
      .set(STEAM, { opacity: 0 }, 0)
      .add(level(r, 50, 0), 0).tl,
  success: (r) =>
    track(r)
      .add(face(r, 'happy', 0), 0)
      .set('check', { opacity: 1 }, 0).tl,
  hello: (r) => face(r, 'happy', 0),
  offline: (r) =>
    track(r)
      .add(face(r, 'sad', 0), 0)
      .set(STEAM, { opacity: 0 }, 0)
      .add(look(r, 0.6, 0.6, 0), 0).tl,
  watch: (r) => look(r, ...(gaze(r) as [number, number]), 0),
  brace: (r) => look(r, ...(gaze(r) as [number, number]), 0),
};

export function playCozyClip(r: CozyRig, clip: CozyClip) {
  const timeline = gsap.timeline({ repeat: LOOPING_CLIPS.has(clip) ? -1 : 0 });
  timeline.add(clips[clip](r));
  return timeline;
}

/** Empties the cup that showed progress, before another clip plays on the same drawing. */
export function emptyCozyCup(r: CozyRig) {
  const shown = cups.get(r.svg);
  if (!shown) return;
  shown.st.level = 0;
  shown.render();
}

/** Applies the clip's reduced-motion pose. Call inside a gsap context so it reverts with it. */
export function stillCozyClip(r: CozyRig, clip: CozyClip) {
  stills[clip]?.(r).progress(1);
}

/**
 * Progress on the heat-reveal cup. `from` null places the level at once (first paint and reduced
 * motion); otherwise a short pour runs when the value goes up, the surface settles, and 100% gets
 * steam and a glint.
 */
export function setCozyProgress(r: CozyRig, value: number, from: number | null, reduced: boolean) {
  const v = gsap.utils.clamp(0, 100, value);
  const done = v >= 100;
  const gaze = 0.8 - (1.3 * v) / 100;
  if (from === null || reduced) {
    const still = track(r)
      .add(level(r, v, 0), 0)
      .add(face(r, done ? 'happy' : 'calm', 0), 0)
      .add(eyes(r, 0, gaze, 0), 0)
      .set(STEAM, { opacity: done ? 1 : 0 }, 0).tl;
    still.progress(1);
    return still;
  }
  const up = v > from;
  const t = track(r);
  if (up) t.add(pour(r, 0.5), 0).add(squash(r, 0.3, 0.07), 0.55);
  t.add(level(r, v, 0.7, EASE.soft), up ? 0.12 : 0)
    .add(eyes(r, 0, gaze, 0.4), 0)
    .add(settleSurface(r, up ? 3.5 : 2.5, 3), up ? 0.8 : 0.5)
    .add(face(r, done ? 'happy' : 'calm', 0.2), 0.1)
    .to(STEAM, { opacity: done ? 1 : 0, duration: 0.5 }, 0.8);
  if (up && done) t.add(glint(r), 0.9);
  return t.tl;
}
