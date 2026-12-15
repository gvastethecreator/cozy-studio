/**
 * The strict check for update showcase art. The art comes from a downloaded file and appears before
 * the user agrees to install, so this module accepts a small subset of SVG and rejects the rest.
 *
 * The subset is chosen so that this reader and a browser cannot disagree: no entities, comments,
 * CDATA, prefixes, escapes or single-quoted attributes exist in it. Everything else fails closed.
 * Each regular expression is anchored or sticky and has no nested repetition, so time stays linear.
 */

export const SHOWCASE_THEME_NAMES = [
  'ink',
  'muted',
  'accent',
  'on',
  'accent-ink',
  'tint',
  'pop',
  'well',
  'line',
] as const;
export type ShowcaseThemeName = (typeof SHOWCASE_THEME_NAMES)[number];

/** A language code, for example "en" or "pt-BR". A later language must not break an older reader. */
export const SHOWCASE_LANGUAGE = /^[a-z]{2}(?:-[A-Z]{2})?$/;

/** The "drawn" limits count a symbol, clip or mask again at each place that uses it. */
export const SHOWCASE_SVG_LIMITS = {
  bytes: 60 * 1024,
  elements: 600,
  depth: 16,
  uses: 64,
  filters: 4,
  filterSteps: 8,
  drawnElements: 1000,
  drawnSegments: 8000,
  drawnDashes: 5000,
  drawnFilterSteps: 24,
  /** Full pictures painted for one frame. A filter step costs as much as 50 of them. */
  drawnArea: 300,
  letters: 1000,
  coordinate: 4096,
  scale: 4,
  /** All scales around one element, multiplied. */
  combinedScale: 8,
  blur: 20,
  cssSelectors: 200,
  keyframes: 40,
  keyframeSteps: 24,
  animationsPerRule: 4,
  animationSeconds: 8,
  animationRepeats: 4,
} as const;

export type ShowcaseSvgCheck =
  | { ok: true; /** Languages that have their own text group. */ languages: string[] }
  | { ok: false; reason: string };

const LIMITS = SHOWCASE_SVG_LIMITS;
const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';
const VIEW_BOX = '0 0 640 400';

class Rejected extends Error {}

function reject(reason: string): never {
  throw new Rejected(reason);
}

/** Quotes a piece of the hostile input so that a log line stays short and on one line. */
export function quoteShowcaseInput(value: string) {
  return `"${value.slice(0, 40).replace(/[^ -~]/g, '?')}${value.length > 40 ? '...' : ''}"`;
}

function atMost(count: number, limit: number, what: string) {
  if (count > limit) reject(`too many ${what} (limit ${limit})`);
}

/** Control, formatting (bidi, zero width), private and broken characters. */
const HIDDEN_CHARACTER = /[\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Zl}\p{Zp}\uFFFE\uFFFF]/u;

/**
 * Characters that Chromium draws from a colour font. Outlined or animated, they can stall the window
 * for seconds. Covers emoji by default presentation (flags and skin tones included), the emoji
 * selector, and the keycap mark. Joiners and tag characters are format characters, already hidden.
 */
const EMOJI = /\p{Emoji_Presentation}|\uFE0F|\u20E3/u;

export function hasHiddenCharacter(value: string) {
  return HIDDEN_CHARACTER.test(value);
}

export function utf8Length(value: string) {
  let bytes = 0;
  for (const character of value) {
    const code = character.codePointAt(0) ?? 0;
    bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
  }
  return bytes;
}

// Values -----------------------------------------------------------------------------------------

const NUMBER = /^-?(?:\d{1,5}(?:\.\d{1,8})?|\.\d{1,8})$/;
const NAME = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/;
const CUSTOM_PROPERTY = /^--[a-z][a-z0-9-]{0,31}$/;

const words = (text: string) => text.split(' ').filter(Boolean);

function readNumber(text: string, min: number, max: number) {
  const value = NUMBER.test(text) ? Number(text) : Number.NaN;
  if (!(value >= min && value <= max)) {
    reject(`${quoteShowcaseInput(text)} is not a number from ${min} to ${max}`);
  }
  return value;
}

function readUnit(text: string, unit: string, min: number, max: number) {
  if (!text.endsWith(unit)) reject(`${quoteShowcaseInput(text)} needs the unit ${unit}`);
  return readNumber(text.slice(0, -unit.length), min, max);
}

/** Only the plain space: `trim()` also removes characters that are not white space in CSS. */
function trimSpaces(text: string) {
  let start = 0;
  let end = text.length;
  while (start < end && text[start] === ' ') start++;
  while (end > start && text[end - 1] === ' ') end--;
  return text.slice(start, end);
}

/** Splits at a separator outside parentheses. Unbalanced or deep parentheses are rejected. */
function splitOutside(text: string, separator: ' ' | ',') {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let index = 0; index <= text.length; index++) {
    const character = text[index];
    if (character === '(') depth++;
    if (character === ')') depth--;
    if (depth < 0 || depth > 4) reject(`parentheses in ${quoteShowcaseInput(text)}`);
    if (index < text.length && (character !== separator || depth > 0)) continue;
    const part = trimSpaces(text.slice(start, index));
    if (part) parts.push(part);
    else if (separator === ',') reject(`empty item in ${quoteShowcaseInput(text)}`);
    start = index + 1;
  }
  if (depth !== 0) reject(`parentheses in ${quoteShowcaseInput(text)}`);
  return parts;
}

function readCall(text: string) {
  const open = text.indexOf('(');
  if (open < 1 || !text.endsWith(')')) return null;
  return { name: text.slice(0, open), inner: text.slice(open + 1, -1) };
}

type NoteVariable = (name: string) => void;

function readVariable(inner: string, noteVariable?: NoteVariable) {
  if (!noteVariable || !CUSTOM_PROPERTY.test(inner)) {
    reject(`variable ${quoteShowcaseInput(inner)} is not allowed here`);
  }
  noteVariable(inner);
}

const COLOR_PART = /^(?:none|-?(?:\d{1,4}(?:\.\d{1,20})?|\.\d{1,20})(?:e-\d{1,2})?(?:%|deg)?)$/;
const COLOR_FUNCTIONS = new Set(words('rgb rgba hsl hsla oklch oklab lch lab color'));

function checkColor(text: string, noteVariable?: NoteVariable): void {
  if (text === 'transparent' || text === 'white' || text === 'black') return;
  if (/^#(?:[\da-fA-F]{3,4}|[\da-fA-F]{6}|[\da-fA-F]{8})$/.test(text)) return;
  const call = readCall(text);
  if (call?.name === 'var') return readVariable(call.inner, noteVariable);
  if (call?.name === 'color-mix') {
    const [space = '', ...colors] = splitOutside(call.inner, ',');
    if (!/^in (?:srgb|oklab|oklch)$/.test(space) || colors.length !== 2) {
      reject(`color ${quoteShowcaseInput(text)}`);
    }
    for (const entry of colors) {
      const [color = '', share, ...rest] = splitOutside(entry, ' ');
      if (rest.length) reject(`color ${quoteShowcaseInput(text)}`);
      if (share !== undefined) readUnit(share, '%', 0, 100);
      checkColor(color, noteVariable);
    }
    return;
  }
  if (call && COLOR_FUNCTIONS.has(call.name)) {
    const parts = call.inner.split(/[ ,/]/).filter(Boolean);
    const space = call.name === 'color' ? parts.shift() : 'srgb';
    if (
      (space === 'srgb' || space === 'display-p3') &&
      (parts.length === 3 || parts.length === 4) &&
      parts.every((part) => COLOR_PART.test(part))
    ) {
      return;
    }
  }
  reject(`color ${quoteShowcaseInput(text)}`);
}

/** True for one color without variables, so the value cannot end a declaration or load a file. */
export function isPlainShowcaseColor(text: string) {
  try {
    if (text.length > 400 || /[^ -~]/.test(text)) return false;
    checkColor(text);
    return true;
  } catch {
    return false;
  }
}

// Paths ------------------------------------------------------------------------------------------

interface DrawSize {
  segments: number;
  length: number;
  width: number;
  height: number;
}

const PATH_VALUES = new Map(
  Object.entries({ M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 }),
);

/**
 * Reads path data, keeps each absolute point inside the coordinate limit, and returns an upper
 * bound for the drawn length (the control polygon), which the dash limit needs.
 */
function readPath(text: string): DrawSize {
  const gapPattern = /[ ,]*/y;
  const numberPattern = /-?(?:\d{1,5}(?!\d)(?:\.\d{1,8}(?!\d))?|\.\d{1,8}(?!\d))/y;
  let index = 0;
  let segments = 0;
  let length = 0;
  let [x, y, startX, startY, controlX, controlY] = [0, 0, 0, 0, 0, 0];
  let previous = '';
  let [left, top, right, bottom, bulge] = [Infinity, Infinity, -Infinity, -Infinity, 0];

  /** Skips spaces and at most one comma. Returns true when there was a comma. */
  const skipGap = () => {
    gapPattern.lastIndex = index;
    const gap = gapPattern.exec(text)?.[0] ?? '';
    if (gap.indexOf(',') !== gap.lastIndexOf(',')) reject('path data has an empty value');
    index += gap.length;
    return gap.includes(',');
  };
  const readFlag = () => {
    const digit = text[index++];
    if (digit !== '0' && digit !== '1') reject('path data has a bad arc flag');
    return Number(digit);
  };
  const readValue = () => {
    numberPattern.lastIndex = index;
    const match = numberPattern.exec(text)?.[0];
    if (match === undefined) reject(`path data near ${quoteShowcaseInput(text.slice(index))}`);
    index += match.length;
    return readNumber(match, -LIMITS.coordinate, LIMITS.coordinate);
  };
  const moveTo = (nextX: number, nextY: number) => {
    if (Math.max(Math.abs(nextX), Math.abs(nextY)) > LIMITS.coordinate) {
      reject(`path leaves the ${LIMITS.coordinate} unit area`);
    }
    length += Math.hypot(nextX - x, nextY - y);
    x = nextX;
    y = nextY;
    [left, right] = [Math.min(left, x), Math.max(right, x)];
    [top, bottom] = [Math.min(top, y), Math.max(bottom, y)];
  };

  if (skipGap()) reject('path data starts with a comma');
  while (index < text.length) {
    const command = text[index++]!;
    const kind = command.toUpperCase();
    const count = PATH_VALUES.get(kind);
    if (count === undefined) reject(`path command ${quoteShowcaseInput(command)}`);
    if (segments === 0 && kind !== 'M') reject('path data must start with M');
    const relative = command !== kind;
    let first = true;
    let more = true;
    while (more) {
      const values: number[] = [];
      for (let position = 0; position < count; position++) {
        if (skipGap() && first && position === 0) reject('path data has an empty value');
        const flag = kind === 'A' && (position === 3 || position === 4);
        values.push(flag ? readFlag() : readValue());
      }
      segments++;
      const [fromX, fromY] = [x, y];
      const [baseX, baseY] = relative ? [x, y] : [0, 0];
      if (kind === 'Z') moveTo(startX, startY);
      else if (kind === 'H') moveTo(baseX + values[0]!, y);
      else if (kind === 'V') moveTo(x, baseY + values[0]!);
      else if (kind === 'A') {
        moveTo(baseX + values[5]!, baseY + values[6]!);
        const [radiusX, radiusY] = [Math.abs(values[0]!), Math.abs(values[1]!)];
        if (radiusX > 0 && radiusY > 0) {
          // A browser enlarges radii that are too small for the distance. A flat ellipse then
          // becomes huge, so the enlarged radius has to stay inside the area too.
          const distance = Math.hypot(x - fromX, y - fromY);
          const radius =
            Math.max(radiusX, radiusY) * Math.max(1, distance / Math.min(radiusX, radiusY));
          if (radius > LIMITS.coordinate) reject('path arc is too large');
          length += 2 * Math.PI * radius;
          bulge = Math.max(bulge, 2 * radius);
        }
      } else {
        if (kind === 'S' || kind === 'T') {
          const reflects = kind === 'S' ? /^[CS]$/ : /^[QT]$/;
          if (reflects.test(previous)) moveTo(2 * x - controlX, 2 * y - controlY);
          [controlX, controlY] = [x, y];
        }
        for (let position = 0; position < values.length; position += 2) {
          // The point before the last one is the control point that S and T reflect.
          if (position === values.length - 2 && kind !== 'T') [controlX, controlY] = [x, y];
          moveTo(baseX + values[position]!, baseY + values[position + 1]!);
        }
        if (kind === 'M' && first) [startX, startY] = [x, y];
      }
      previous = kind;
      first = false;
      const comma = skipGap();
      more = count > 0 && index < text.length && /[-.\d]/.test(text[index]!);
      if (comma && !more) reject('path data has an empty value');
    }
  }
  if (segments === 0) reject('path data is empty');
  return {
    segments,
    length,
    width: right - left + 2 * bulge,
    height: bottom - top + 2 * bulge,
  };
}

// CSS --------------------------------------------------------------------------------------------

interface CssState {
  readPath: (data: string) => void;
  readDashes: (text: string) => void;
  noteVariable: NoteVariable;
  defined: Set<string>;
  /** Each animation with the scales that its steps set. */
  keyframes: Map<string, Scales>;
  /** The largest plain number in a variable, for `scale(var(--x))`. */
  largestVariable: number;
  widestStroke: number;
}

/**
 * The scales that the art can reach: the largest known factor for each count of variables that
 * multiply it. The values of the variables are known only after the whole file is read.
 */
type Scales = number[];

function addScale(scales: Scales, factor: number, variables: number) {
  scales[variables] = Math.max(scales[variables] ?? 0, factor);
}

function addScales(scales: Scales, added: Scales) {
  added.forEach((factor, variables) => addScale(scales, factor, variables));
}

type CssPlace = 'rule' | 'keyframe' | 'attribute';
/** A check may add the scales that its value can reach. */
type ValueCheck = (value: string, css: CssState, scales?: Scales) => void;

const oneOf =
  (...allowed: string[]): ValueCheck =>
  (value) => {
    if (!allowed.includes(value)) reject(`value ${quoteShowcaseInput(value)}`);
  };

const numberFrom =
  (min: number, max: number): ValueCheck =>
  (value) => {
    readNumber(value, min, max);
  };

/** A share from 0 to 1, or a variable: the browser limits an opacity by itself. */
const opacity: ValueCheck = (value, css) => {
  const call = readCall(value);
  if (call?.name === 'var') readVariable(call.inner, css.noteVariable);
  else readNumber(value, 0, 1);
};

const color: ValueCheck = (value, css) => checkColor(value, css.noteVariable);

const paint: ValueCheck = (value, css) => {
  if (value !== 'none') checkColor(value, css.noteVariable);
};

function checkLength(text: string, css: CssState, nested = false): void {
  const call = readCall(text);
  if (call?.name === 'var') return readVariable(call.inner, css.noteVariable);
  if (call?.name === 'calc' && !nested) {
    const terms = splitOutside(call.inner, ' ');
    if (terms.length % 2 === 0 || terms.length > 5) reject(`calc ${quoteShowcaseInput(text)}`);
    terms.forEach((term, index) => {
      if (index % 2 === 0) checkLength(term, css, true);
      else if (term !== '+' && term !== '-') reject(`calc ${quoteShowcaseInput(text)}`);
    });
    return;
  }
  if (text === '0') return;
  if (text.endsWith('%')) readUnit(text, '%', -400, 400);
  else readUnit(text, 'px', -LIMITS.coordinate, LIMITS.coordinate);
}

const checkTransform: ValueCheck = (value, css, scales) => {
  if (value === 'none') return;
  let factor = 1;
  let variables = 0;
  const functions = splitOutside(value, ' ');
  if (!functions.length) reject('transform is empty');
  atMost(functions.length, 4, 'transform functions');
  for (const entry of functions) {
    const call = readCall(entry);
    const values = call ? splitOutside(call.inner, ',') : [];
    const most = call?.name === 'translate' || call?.name === 'scale' ? 2 : 1;
    if (!call || values.length > most) reject(`transform ${quoteShowcaseInput(entry)}`);
    let largest = 0;
    for (const argument of values) {
      const variable = readCall(argument);
      if (/^translate[XY]?$/.test(call.name)) checkLength(argument, css);
      else if (!/^(?:scale[XY]?|rotate)$/.test(call.name)) {
        reject(`transform ${quoteShowcaseInput(entry)}`);
      } else if (variable?.name === 'var') {
        readVariable(variable.inner, css.noteVariable);
        if (call.name !== 'rotate') variables++;
      } else if (call.name !== 'rotate') {
        largest = Math.max(largest, Math.abs(readNumber(argument, -LIMITS.scale, LIMITS.scale)));
      } else if (argument !== '0') readUnit(argument, 'deg', -1080, 1080);
    }
    // One axis can shrink while the other grows, so a factor never goes below 1 for two axes.
    if (call.name === 'scale' && values.length === 1 && largest > 0) factor *= largest;
    else factor *= Math.max(1, largest);
  }
  if (scales) addScale(scales, factor, variables);
};

const EASINGS = new Set(words('linear ease ease-in ease-out ease-in-out'));
const FILL_MODES = new Set(words('both forwards backwards'));

/** Words that mean something in the shorthand. A browser would not read them as a name. */
const RESERVED_NAMES = new Set([
  ...EASINGS,
  ...FILL_MODES,
  ...words('none auto infinite normal reverse alternate alternate-reverse running paused'),
  ...words('step-start step-end initial inherit unset revert revert-layer default'),
]);

function checkEasing(value: string) {
  if (EASINGS.has(value)) return;
  const call = readCall(value);
  const points = call?.name === 'cubic-bezier' ? splitOutside(call.inner, ',') : [];
  if (points.length !== 4) reject(`easing ${quoteShowcaseInput(value)}`);
  points.forEach((point, index) => {
    if (index % 2 === 0) readNumber(point, 0, 1);
    else readNumber(point, -1, 2);
  });
}

function readSeconds(text: string) {
  return text.endsWith('ms')
    ? readUnit(text, 'ms', 0, LIMITS.animationSeconds * 1000) / 1000
    : readUnit(text, 's', 0, LIMITS.animationSeconds);
}

function splitAnimations(value: string) {
  const list = splitOutside(value, ',');
  atMost(list.length, LIMITS.animationsPerRule, 'animations in one rule');
  return list;
}

/**
 * The shorthand is the only way to set a duration or a repeat count, so one is always checked
 * together with the other. Another rule can change only the delay and the easing.
 */
const checkAnimation: ValueCheck = (value, css, scales) => {
  for (const entry of splitAnimations(value)) {
    const seconds: number[] = [];
    let repeats: number | undefined;
    let easing: string | undefined;
    let fill: string | undefined;
    let name: string | undefined;
    for (const part of splitOutside(entry, ' ')) {
      if (/^[\d.]+m?s$/.test(part)) seconds.push(readSeconds(part));
      else if (repeats === undefined && /^\d+$/.test(part)) {
        repeats = readNumber(part, 1, LIMITS.animationRepeats);
      } else if (!easing && (EASINGS.has(part) || part.startsWith('cubic-bezier('))) {
        checkEasing(part);
        easing = part;
      } else if (!fill && FILL_MODES.has(part)) fill = part;
      else if (!name && css.keyframes.has(part)) name = part;
      else reject(`animation value ${quoteShowcaseInput(part)}`);
    }
    if (!name || seconds.length < 1 || seconds.length > 2) {
      reject(`animation ${quoteShowcaseInput(entry)} needs a name and a duration`);
    }
    if (seconds[0]! < 0.1 || seconds[0]! * (repeats ?? 1) > LIMITS.animationSeconds) {
      reject(`animation must run 0.1 to ${LIMITS.animationSeconds} seconds, repeats included`);
    }
    if (scales) addScales(scales, css.keyframes.get(name) ?? []);
  }
};

const CSS_PROPERTIES = new Map<string, ValueCheck>([
  ['opacity', opacity],
  ['fill', paint],
  ['fill-opacity', opacity],
  ['stroke', paint],
  ['stroke-opacity', opacity],
  [
    'stroke-width',
    (value, css) => {
      css.widestStroke = Math.max(css.widestStroke, readNumber(value, 0, 400));
    },
  ],
  ['stroke-linecap', oneOf('butt', 'round', 'square')],
  ['stroke-linejoin', oneOf('miter', 'round', 'bevel')],
  ['stroke-dasharray', (value, css) => css.readDashes(value)],
  ['stroke-dashoffset', numberFrom(-LIMITS.coordinate, LIMITS.coordinate)],
  ['transform', checkTransform],
  [
    'transform-origin',
    (value, css) => {
      const parts = splitOutside(value, ' ');
      if (parts.length !== 2) reject(`transform-origin ${quoteShowcaseInput(value)}`);
      for (const part of parts) checkLength(part, css);
    },
  ],
  ['transform-box', oneOf('view-box', 'fill-box')],
  [
    'offset-path',
    (value, css) => {
      if (!value.startsWith("path('") || !value.endsWith("')")) {
        reject(`offset-path ${quoteShowcaseInput(value)}`);
      }
      css.readPath(value.slice(6, -2));
    },
  ],
  [
    'offset-distance',
    (value) => {
      if (value !== '0') readUnit(value, '%', 0, 100);
    },
  ],
  ['animation', checkAnimation],
  ['animation-delay', (value) => splitAnimations(value).forEach(readSeconds)],
  ['animation-timing-function', (value) => splitAnimations(value).forEach(checkEasing)],
]);

/** One plain value only: a variable made of variables can double its size at each step. */
function checkCustomProperty(name: string, value: string, css: CssState) {
  const theme = (SHOWCASE_THEME_NAMES as readonly string[]).includes(name.slice(2));
  if (theme || !CUSTOM_PROPERTY.test(name)) {
    reject(`variable ${quoteShowcaseInput(name)} cannot be set`);
  }
  if (value.endsWith('px')) readUnit(value, 'px', -LIMITS.coordinate, LIMITS.coordinate);
  else if (value.endsWith('deg')) readUnit(value, 'deg', -1080, 1080);
  else if (value.endsWith('%')) readUnit(value, '%', -400, 400);
  else {
    const size = Math.abs(readNumber(value, -LIMITS.scale, LIMITS.scale));
    css.largestVariable = Math.max(css.largestVariable, size);
  }
  css.defined.add(name);
}

/** Returns the scales that the block can give to an element. */
function checkDeclarations(text: string, place: CssPlace, css: CssState) {
  const scales: Scales = [];
  for (const declaration of text.split(';')) {
    const entry = trimSpaces(declaration);
    if (!entry) continue;
    const colon = entry.indexOf(':');
    const name = trimSpaces(entry.slice(0, Math.max(colon, 0)));
    let value = trimSpaces(entry.slice(colon + 1));
    if (name.startsWith('--') && place !== 'keyframe') {
      checkCustomProperty(name, value, css);
      continue;
    }
    const check = CSS_PROPERTIES.get(name);
    const animation = name.startsWith('animation');
    if (!check || (place === 'keyframe' && animation && name !== 'animation-timing-function')) {
      reject(`CSS property ${quoteShowcaseInput(name || entry)}`);
    }
    if (value.endsWith('!important')) {
      // An important animation would win over the rule that stops all motion.
      if (place !== 'rule' || animation) reject(`!important on ${name}`);
      value = trimSpaces(value.slice(0, -'!important'.length));
    }
    check(value, css, scales);
  }
  return scales;
}

const SELECTOR_ELEMENTS = new Set(
  words('g path rect circle ellipse line polyline polygon text tspan use'),
);

function checkSelector(text: string) {
  const parts = words(text.replaceAll('+', ' '));
  const known = parts.every((part) => {
    const [element = '', ...classes] = part.split('.');
    return (
      (element ? SELECTOR_ELEMENTS.has(element) : classes.length > 0) &&
      classes.every((name) => NAME.test(name))
    );
  });
  if (!known || parts.length < 1 || parts.length > 3 || /^\+|\+ *\+|\+$/.test(text)) {
    reject(`CSS selector ${quoteShowcaseInput(text)}`);
  }
  return parts.at(-1)!;
}

/** A rule that scales, with the last part of its selector. The parts before it are ignored. */
interface ScaleRule {
  element: string;
  classes: string[];
  scales: Scales;
}

/**
 * The scanner splits at each brace, also inside quotes. That is safe: the only value with quotes is
 * path('...'), and its content accepts no brace, so a brace in quotes always ends in a rejection.
 */
function checkStylesheet(source: string, css: CssState) {
  const text = source.replace(/[\n\t]/g, ' ');
  const rules: Array<{ targets: string[]; body: string }> = [];
  let selectors = 0;
  let index = 0;
  const readUntil = (end: '{' | '}') => {
    const stop = text.indexOf(end, index);
    if (stop < 0) reject('CSS block is not closed');
    const part = trimSpaces(text.slice(index, stop));
    index = stop + 1;
    return part;
  };
  const skipSpaces = () => {
    while (text[index] === ' ') index++;
  };
  for (skipSpaces(); index < text.length; skipSpaces()) {
    const head = readUntil('{');
    if (!head.startsWith('@')) {
      const targets = splitOutside(head, ',').map(checkSelector);
      selectors += targets.length;
      atMost(selectors, LIMITS.cssSelectors, 'CSS selectors');
      rules.push({ targets, body: readUntil('}') });
      continue;
    }
    const name = head.startsWith('@keyframes ') ? head.slice('@keyframes '.length) : '';
    if (!NAME.test(name) || RESERVED_NAMES.has(name.toLowerCase())) {
      reject(`CSS rule ${quoteShowcaseInput(head)}`);
    }
    if (css.keyframes.has(name)) reject(`keyframes ${quoteShowcaseInput(name)} exist twice`);
    const scales: Scales = [];
    css.keyframes.set(name, scales);
    atMost(css.keyframes.size, LIMITS.keyframes, 'keyframes');
    let steps = 0;
    for (skipSpaces(); text[index] !== '}'; skipSpaces()) {
      for (const step of splitOutside(readUntil('{'), ',')) {
        if (step !== 'from' && step !== 'to') readUnit(step, '%', 0, 100);
        atMost(++steps, LIMITS.keyframeSteps, 'steps in one animation');
      }
      addScales(scales, checkDeclarations(readUntil('}'), 'keyframe', css));
    }
    index++;
  }
  // After the keyframes, because an animation may only name one that exists.
  return rules.flatMap(({ targets, body }): ScaleRule[] => {
    const scales = checkDeclarations(body, 'rule', css);
    if (!scales.length) return [];
    return targets.map((target) => {
      const [element = '', ...classes] = target.split('.');
      return { element, classes, scales };
    });
  });
}

// Elements ---------------------------------------------------------------------------------------

const SHAPES = words('path rect circle ellipse line polyline polygon');
const SHAPE_NAMES = new Set(SHAPES);
const CONTENT = [
  ...SHAPES,
  ...words('g use text title defs clipPath mask linearGradient radialGradient filter'),
];
const PAINT = words(
  `fill fill-opacity fill-rule stroke stroke-opacity stroke-width stroke-linecap stroke-linejoin
   stroke-dasharray stroke-dashoffset`.replace(/\s+/g, ' '),
);
const FONT = words('font-family font-size font-weight text-anchor');
const STYLED = [...words('class style opacity'), ...PAINT, ...FONT];
const GRAPHIC = [...STYLED, ...words('id transform clip-path mask filter')];

interface ElementRule {
  attributes: Set<string>;
  children: Set<string>;
  text: boolean;
}

function element(
  attributes: string,
  shared: string[] = [],
  children: string[] = [],
  text = false,
): ElementRule {
  return {
    attributes: new Set([...words(attributes), ...shared]),
    children: new Set(children),
    text,
  };
}

const ELEMENTS = new Map<string, ElementRule>([
  ['svg', element('xmlns viewBox', [...PAINT, ...FONT], [...CONTENT, 'symbol', 'style'])],
  ['g', element('', GRAPHIC, CONTENT)],
  ['defs', element('', [], [...CONTENT, 'symbol', 'style'])],
  ['symbol', element('id viewBox overflow', [], CONTENT)],
  ['use', element('href x y width height', GRAPHIC)],
  ['title', element('', [], [], true)],
  ['style', element('', [], [], true)],
  ['path', element('d pathLength', GRAPHIC)],
  ['rect', element('x y width height rx ry', GRAPHIC)],
  ['circle', element('cx cy r', GRAPHIC)],
  ['ellipse', element('cx cy rx ry', GRAPHIC)],
  ['line', element('x1 y1 x2 y2', GRAPHIC)],
  ['polyline', element('points', GRAPHIC)],
  ['polygon', element('points', GRAPHIC)],
  ['text', element('x y dx dy', GRAPHIC, ['tspan'], true)],
  ['tspan', element('x y dx dy', STYLED, [], true)],
  ['clipPath', element('id', [], SHAPES)],
  ['mask', element('id', [], [...SHAPES, 'g'])],
  ['linearGradient', element('id x1 y1 x2 y2', [], ['stop'])],
  ['radialGradient', element('id cx cy r fx fy', [], ['stop'])],
  ['stop', element('offset stop-color stop-opacity')],
  [
    'filter',
    element('id x y width height', [], words('feDropShadow feGaussianBlur feOffset feMerge')),
  ],
  ['feDropShadow', element('dx dy stdDeviation flood-color flood-opacity in result')],
  ['feGaussianBlur', element('stdDeviation in result')],
  ['feOffset', element('dx dy in result')],
  ['feMerge', element('result', [], ['feMergeNode'])],
  ['feMergeNode', element('in')],
]);

interface SvgNode {
  name: string;
  attributes: Map<string, string>;
  children: SvgNode[];
  text: string;
  /** The nearest definition around this node: symbol, clipPath or mask. */
  inside: string | null;
  size: DrawSize;
  /** How much the node can enlarge what it holds, from its transform, class and style. */
  scale: number;
  references: Array<{ name: string; id: string }>;
}

/** Text to tree, for the accepted XML subset only. */
function parseMarkup(source: string) {
  const nodes: SvgNode[] = [];
  const stack: SvgNode[] = [];
  const namePattern = /[A-Za-z]+/y;
  const attributePattern = /[ \n\t]+([A-Za-z][A-Za-z0-9-]*)="([^"<>]*)"/y;
  const closePattern = /[ \n\t]*(\/?)>/y;
  let index = 0;
  const read = (pattern: RegExp) => {
    pattern.lastIndex = index;
    const match = pattern.exec(source);
    if (match) index = pattern.lastIndex;
    return match;
  };

  if (!source.startsWith('<svg')) reject('the file must start with <svg');
  do {
    const tag = source.indexOf('<', index);
    if (tag < 0) reject('an element is not closed');
    const text = source.slice(index, tag);
    const parent = stack.at(-1);
    const parentRule = parent && ELEMENTS.get(parent.name);
    if (text.includes('>')) reject('a loose ">" in text');
    if (parent && parentRule?.text) parent.text += text;
    else if (/[^ \n\t]/.test(text)) {
      reject(`text ${quoteShowcaseInput(text)} outside a text element`);
    }
    index = tag + 1;

    if (source[index] === '!' || source[index] === '?') {
      reject('comments, CDATA, doctypes and processing instructions are not allowed');
    }
    if (source[index] === '/') {
      index++;
      const name = read(namePattern)?.[0];
      if (!parent || name !== parent.name || read(closePattern)?.[1] !== '') {
        reject(`closing tag near ${quoteShowcaseInput(source.slice(tag, tag + 30))}`);
      }
      stack.pop();
      continue;
    }

    const name = read(namePattern)?.[0] ?? '';
    const rule = ELEMENTS.get(name);
    if (!rule) reject(`element ${quoteShowcaseInput(name || source.slice(tag, tag + 30))}`);
    if (parent ? !parentRule?.children.has(name) : name !== 'svg') {
      reject(`<${name}> inside ${parent ? `<${parent.name}>` : 'nothing'}`);
    }
    const attributes = new Map<string, string>();
    for (let match = read(attributePattern); match; match = read(attributePattern)) {
      const [key, value] = [match[1]!, match[2]!];
      if (!rule.attributes.has(key)) reject(`attribute ${quoteShowcaseInput(key)} on <${name}>`);
      if (attributes.has(key)) reject(`attribute ${key} exists twice on <${name}>`);
      if (/[^ -~\n\t]/.test(value)) reject(`attribute ${key} has characters outside ASCII`);
      const trimmed = trimSpaces(value.replace(/[\n\t]/g, ' '));
      // A browser compares these two exactly, while it trims the other values.
      if ((key === 'xmlns' || key === 'id') && value !== trimmed) {
        reject(`attribute ${key} has spaces around its value`);
      }
      attributes.set(key, trimmed);
    }
    const close = read(closePattern);
    if (!close) reject(`attribute near ${quoteShowcaseInput(source.slice(index, index + 30))}`);

    const definition = parent && /^(?:symbol|clipPath|mask)$/.test(parent.name);
    const node: SvgNode = {
      name,
      attributes,
      children: [],
      text: '',
      inside: definition ? parent.name : (parent?.inside ?? null),
      size: { segments: 1, length: 0, width: 0, height: 0 },
      scale: 1,
      references: [],
    };
    parent?.children.push(node);
    nodes.push(node);
    atMost(nodes.length, LIMITS.elements, 'elements');
    if (close[1] && !parent) reject('the root <svg> has no content');
    if (!close[1]) {
      stack.push(node);
      atMost(stack.length, LIMITS.depth, 'nested elements');
    }
  } while (stack.length);
  if (/[^ \n\t]/.test(source.slice(index))) reject('content after </svg>');
  return nodes;
}

const filterInput: ValueCheck = (value) => {
  if (!NAME.test(value)) reject(`filter input ${quoteShowcaseInput(value)}`);
};

/** Attributes whose meaning does not depend on the element. */
const ATTRIBUTES = new Map<string, ValueCheck>([
  ...[...CSS_PROPERTIES].filter(([name]) => name === 'opacity' || PAINT.includes(name)),
  ['fill-rule', oneOf('evenodd', 'nonzero')],
  ['font-family', oneOf('Studio', 'Studio,system-ui,sans-serif', 'Studio, system-ui, sans-serif')],
  ['font-size', numberFrom(1, 200)],
  ['font-weight', numberFrom(100, 900)],
  ['text-anchor', oneOf('start', 'middle', 'end')],
  ['overflow', oneOf('hidden')],
  ['xmlns', oneOf(SVG_NAMESPACE)],
  ...words('x y cx cy x1 y1 x2 y2 fx fy dx dy').map(
    (name) => [name, numberFrom(-LIMITS.coordinate, LIMITS.coordinate)] as const,
  ),
  ...words('width height r rx ry').map((name) => [name, numberFrom(0, LIMITS.coordinate)] as const),
  ['pathLength', numberFrom(1, 1000)],
  ['offset', numberFrom(0, 1)],
  ['stop-color', color],
  ['stop-opacity', opacity],
  ['flood-color', color],
  ['flood-opacity', opacity],
  ['stdDeviation', numberFrom(0, LIMITS.blur)],
  ['in', filterInput],
  ['result', filterInput],
]);

/** Which attribute may point to which element. Each other url() or link is rejected. */
const REFERENCES = new Map<string, string[]>([
  ['href', ['symbol']],
  ['fill', ['linearGradient', 'radialGradient']],
  ['stroke', ['linearGradient', 'radialGradient']],
  ['clip-path', ['clipPath']],
  ['mask', ['mask']],
  ['filter', ['filter']],
]);

/** Returns the id that a link attribute points to, or null when the value is not a link. */
function readReference(name: string, value: string) {
  if (!REFERENCES.has(name)) return null;
  const id =
    name === 'href'
      ? value.startsWith('#') && value.slice(1)
      : value.startsWith('url(#') && value.endsWith(')') && value.slice(5, -1);
  if (id && NAME.test(id)) return id;
  if (name === 'fill' || name === 'stroke') return null;
  return reject(`${name} ${quoteShowcaseInput(value)} must point to an id in the art`);
}

function readViewBox(text: string) {
  const parts = words(text);
  if (parts.length !== 4) reject(`viewBox ${quoteShowcaseInput(text)}`);
  const [, , width, height] = parts.map((part, index) =>
    readNumber(part, index < 2 ? -LIMITS.coordinate : 1, LIMITS.coordinate),
  );
  return { width: width!, height: height! };
}

const TRANSFORM_ATTRIBUTE = new Map([
  ['translate', { limit: LIMITS.coordinate as number, counts: [1, 2] }],
  ['scale', { limit: LIMITS.scale, counts: [1, 2] }],
  ['rotate', { limit: LIMITS.coordinate, counts: [1, 3] }],
]);

/** The attribute has its own grammar: no units, and a space or a comma between values. */
function checkTransformAttribute(text: string) {
  const functions = splitOutside(text, ' ');
  atMost(functions.length, 4, 'transform functions');
  let scale = 1;
  for (const entry of functions) {
    const call = readCall(entry);
    const rule = call && TRANSFORM_ATTRIBUTE.get(call.name);
    const values = call ? words(call.inner.replaceAll(',', ' ')) : [];
    if (!rule?.counts.includes(values.length)) reject(`transform ${quoteShowcaseInput(entry)}`);
    const sizes = values.map((value) => Math.abs(readNumber(value, -rule.limit, rule.limit)));
    if (call?.name === 'scale') scale *= Math.max(...sizes);
  }
  return scale;
}

function checkClasses(value: string, languages: Set<string>) {
  const classes = words(value);
  atMost(classes.length, 8, 'classes on one element');
  for (const name of classes) {
    if (!NAME.test(name)) reject(`class ${quoteShowcaseInput(name)}`);
    if (!name.startsWith('t-')) continue;
    if (!SHOWCASE_LANGUAGE.test(name.slice(2))) {
      reject(`language class ${quoteShowcaseInput(name)}`);
    }
    languages.add(name.slice(2));
  }
}

const numberOf = (node: SvgNode, name: string) => Number(node.attributes.get(name) ?? 0);

/** Adds the outline length and the box of a shape that has no path data. */
function measureShape(node: SvgNode) {
  const { size } = node;
  const set = (length: number, width = 0, height = 0) => {
    size.length = length;
    size.width = width;
    size.height = height;
  };
  const value = (name: string) => numberOf(node, name);
  if (node.name === 'rect') {
    set(2 * (value('width') + value('height')), value('width'), value('height'));
  } else if (node.name === 'circle') {
    set(2 * Math.PI * value('r'), 2 * value('r'), 2 * value('r'));
  } else if (node.name === 'ellipse') {
    set(2 * Math.PI * Math.max(value('rx'), value('ry')), 2 * value('rx'), 2 * value('ry'));
  } else if (node.name === 'line') {
    const [width, height] = [value('x2') - value('x1'), value('y2') - value('y1')].map(Math.abs);
    set(Math.hypot(width!, height!), width, height);
  } else if (node.name === 'polygon') {
    // The closing side is never longer than the other sides together.
    size.length *= 2;
  } else if (node.name === 'text' || node.name === 'tspan') {
    // About ten times the largest letter size for each letter.
    set(node.text.length * 2000);
  }
}

/** A step reads only earlier results, and few steps keep repeated merges from doubling up. */
function checkFilter(filter: SvgNode) {
  const results = new Set(['SourceGraphic', 'SourceAlpha']);
  let steps = 0;
  for (const step of filter.children) {
    for (const reader of [step, ...step.children]) {
      const input = reader.attributes.get('in');
      if (input !== undefined && !results.has(input)) {
        reject(`filter input ${quoteShowcaseInput(input)} does not exist`);
      }
      atMost(++steps, LIMITS.filterSteps, 'steps in one filter');
    }
    const result = step.attributes.get('result');
    if (result !== undefined) results.add(result);
  }
  if (!steps) reject('<filter> is empty');
  return steps;
}

/** A small viewBox in a large <use> is a hidden scale. */
function readSymbolScale(use: SvgNode, symbol: SvgNode) {
  const viewBox = symbol.attributes.get('viewBox');
  if (viewBox === undefined) return 1;
  if (!use.attributes.has('width') || !use.attributes.has('height')) {
    reject('<use> needs a width and a height when its symbol has a viewBox');
  }
  const { width, height } = readViewBox(viewBox);
  return Math.min(numberOf(use, 'width') / width, numberOf(use, 'height') / height);
}

interface CostInput {
  ids: Map<string, SvgNode>;
  shortestDash: number;
  widestStroke: number;
  largestFont: number;
}

const PICTURE_AREA = 640 * 400;
const FILTER_STEP_COST = 50;
const DEFINITIONS = new Set(words('defs symbol clipPath mask'));

/**
 * Walks the art the way a browser draws it: the content of a symbol, clip or mask counts at each
 * place that uses it. The walk stops at the first limit, so a hostile file cannot make this
 * function slow. A loop of references is not possible: a definition holds no other definition, a
 * symbol holds no `<use>`, and a clip or a mask holds no clip or mask.
 *
 * Areas count in full pictures. They bound the two things that make small art slow: many layers on
 * top of each other, and filters. Nested groups and filters pay again at each level.
 */
function checkCost(root: SvgNode, input: CostInput) {
  const { ids, shortestDash, widestStroke, largestFont } = input;
  let elements = 0;
  let segments = 0;
  let dashes = 0;
  let filterSteps = 0;
  let painted = 0;
  const paint = (area: number) => {
    painted += area;
    atMost(painted, LIMITS.drawnArea, 'full pictures of drawn area');
  };
  /** Returns the area that the node covers, at most one picture. */
  const draw = (node: SvgNode, outerScale: number): number => {
    const { size } = node;
    const scale = outerScale * node.scale;
    if (scale > LIMITS.combinedScale) {
      reject(`scales multiply to more than ${LIMITS.combinedScale}`);
    }
    segments += size.segments;
    dashes += (numberOf(node, 'pathLength') || size.length) / shortestDash;
    atMost(++elements, LIMITS.drawnElements, 'drawn elements');
    atMost(segments, LIMITS.drawnSegments, 'drawn path segments');
    atMost(dashes, LIMITS.drawnDashes, 'drawn dashes');

    let area = 0;
    let filter: SvgNode | undefined;
    /** What a clip or a mask leaves of the node. It applies after the filter. */
    let visible = 1;
    const share = (width: number, height: number) =>
      Math.min(1, (width * height * scale * scale) / PICTURE_AREA);
    if (SHAPE_NAMES.has(node.name)) {
      area = share(size.width + 2 * widestStroke, size.height + 2 * widestStroke);
      paint(area);
    } else if (node.name === 'text' || node.name === 'tspan') {
      const letter = largestFont + 2 * widestStroke;
      area = node.text.length * share(letter, letter);
      paint(area);
    }
    for (const { name, id } of node.references) {
      const target = ids.get(id)!;
      if (name === 'filter') filter = target;
      else if (name === 'href') {
        const inner = scale * readSymbolScale(node, target);
        let content = 0;
        for (const child of target.children) content += draw(child, inner);
        // A symbol with a viewBox is cut at the size of its <use>.
        area += target.attributes.has('viewBox')
          ? Math.min(content, share(numberOf(node, 'width'), numberOf(node, 'height')))
          : content;
      } else if (name === 'clip-path' || name === 'mask') {
        let shape = 0;
        for (const child of target.children) shape += draw(child, scale);
        visible = Math.min(visible, shape);
      }
    }
    for (const child of node.children) {
      // A definition is drawn only where something uses it.
      if (!DEFINITIONS.has(child.name)) area += draw(child, scale);
    }
    area = Math.min(1, area);
    // A group can need its own layer for its opacity.
    if (node.children.length || node.name === 'use') paint(area);
    if (filter) {
      filterSteps += filter.size.segments;
      atMost(filterSteps, LIMITS.drawnFilterSteps, 'drawn filter steps');
      area = Math.min(1, area * filter.size.width * filter.size.height);
      paint(area * filter.size.segments * FILTER_STEP_COST);
    }
    // The layer that a mask or a soft clip needs.
    if (node.attributes.has('mask') || node.attributes.has('clip-path')) paint(area);
    return Math.min(area, visible);
  };
  draw(root, 1);
}

function inspect(source: string) {
  if (source.length > LIMITS.bytes || utf8Length(source) > LIMITS.bytes) {
    reject(`the art is larger than ${LIMITS.bytes} bytes`);
  }
  if (hasHiddenCharacter(source.replace(/[\n\t]/g, ' '))) reject('hidden or broken characters');
  if (EMOJI.test(source)) reject('emoji are not allowed in scene text');
  if (source.includes('&')) reject('"&" is not allowed, because an entity can hide text');
  if (source.includes('\\')) reject('"\\" is not allowed, because an escape can hide text');

  const nodes = parseMarkup(source);
  const root = nodes[0]!;
  if (!root.attributes.has('xmlns')) reject('<svg> needs the SVG namespace');
  if (root.attributes.get('viewBox') !== VIEW_BOX) reject(`<svg> needs viewBox="${VIEW_BOX}"`);

  const ids = new Map<string, SvgNode>();
  const nodeScales = new Map<SvgNode, { attributeScale: number; scales: Scales }>();
  const languages = new Set<string>();
  const variables = new Set<string>();
  let current = root;
  let letters = 0;
  let largestFont = 16;
  let shortestDash = Infinity;
  const addPath = (data: string) => {
    const { segments, length, width, height } = readPath(data);
    current.size.segments += segments;
    current.size.length += length;
    current.size.width = Math.max(current.size.width, width);
    current.size.height = Math.max(current.size.height, height);
  };
  const css: CssState = {
    defined: new Set(SHOWCASE_THEME_NAMES.map((name) => `--${name}`)),
    keyframes: new Map(),
    largestVariable: 1,
    widestStroke: 1,
    noteVariable: (name) => variables.add(name),
    readPath: addPath,
    readDashes: (text) => {
      if (text === 'none') return;
      const values = words(text.replaceAll(',', ' '));
      atMost(values.length, 8, 'dash values');
      const total = values.reduce((sum, value) => sum + readNumber(value, 0, LIMITS.coordinate), 0);
      if (total < 1) reject('the dash pattern is shorter than 1 unit');
      shortestDash = Math.min(shortestDash, total);
    },
  };

  const [style, ...otherStyles] = nodes.filter((node) => node.name === 'style');
  if (otherStyles.length) reject('more than one <style>');
  let scaleRules: ScaleRule[] = [];
  if (style) {
    if (/[^ -~\n\t]/.test(style.text)) reject('CSS has characters outside ASCII');
    scaleRules = checkStylesheet(style.text, css);
  }

  for (const node of nodes) {
    current = node;
    const scales: Scales = [];
    let attributeScale = 1;
    if (node.name === 'use' && node.inside === 'symbol') reject('<use> inside <symbol>');
    if (node.inside && DEFINITIONS.has(node.name)) {
      reject(`<${node.name}> inside <${node.inside}>`);
    }
    for (const [name, value] of node.attributes) {
      const id = readReference(name, value);
      if (id !== null) {
        // A clip or a mask inside another one multiplies the work at each level.
        const gradient = name === 'fill' || name === 'stroke';
        if (!gradient && (node.inside === 'clipPath' || node.inside === 'mask')) {
          reject(`${name} inside <${node.inside}>`);
        }
        node.references.push({ name, id });
      } else if (name === 'id') {
        if (!NAME.test(value)) reject(`id ${quoteShowcaseInput(value)}`);
        if (ids.has(value)) reject(`id ${quoteShowcaseInput(value)} exists twice`);
        ids.set(value, node);
      } else if (name === 'class') checkClasses(value, languages);
      else if (name === 'style') {
        addScales(scales, checkDeclarations(value, 'attribute', css));
      } else if (name === 'd') addPath(value);
      else if (name === 'points') addPath(`M${value}`);
      else if (name === 'viewBox') readViewBox(value);
      else if (name === 'transform') {
        attributeScale = checkTransformAttribute(value);
      } else if (node.name === 'filter') {
        // A share of the element, never user units, so a filter cannot name a huge canvas.
        if (name === 'x' || name === 'y') readUnit(value, '%', -100, 0);
        else node.size[name as 'width' | 'height'] = readUnit(value, '%', 1, 300) / 100;
      } else {
        const check = ATTRIBUTES.get(name);
        if (!check) reject(`attribute ${quoteShowcaseInput(name)}`);
        check(value, css);
      }
    }
    measureShape(node);
    if (node.name === 'text' || node.name === 'tspan') letters += node.text.length;
    if (node.name === 'filter') {
      node.size.segments = checkFilter(node);
      // A browser adds a tenth at each side when the filter names no size.
      node.size.width ||= 1.2;
      node.size.height ||= 1.2;
    }
    largestFont = Math.max(largestFont, numberOf(node, 'font-size'));
    const classes = words(node.attributes.get('class') ?? '');
    for (const rule of scaleRules) {
      const applies =
        (!rule.element || rule.element === node.name) &&
        rule.classes.every((name) => classes.includes(name));
      if (applies) addScales(scales, rule.scales);
    }
    nodeScales.set(node, { attributeScale, scales });
  }
  // A CSS transform replaces the attribute and the other CSS transforms, so the largest one counts.
  // With any CSS transform the normal size counts too: an animation can start or end there.
  for (const [node, { attributeScale, scales }] of nodeScales) {
    const reached = scales.map((factor, variables) => factor * css.largestVariable ** variables);
    node.scale = scales.length
      ? Math.max(1, attributeScale, ...reached.filter(Boolean))
      : attributeScale;
  }
  atMost(letters, LIMITS.letters, 'letters');
  atMost(nodes.filter((node) => node.name === 'filter').length, LIMITS.filters, 'filters');
  atMost(nodes.filter((node) => node.name === 'use').length, LIMITS.uses, '<use> elements');
  if (languages.size && !languages.has('en')) reject('translated text needs a "t-en" group');
  for (const name of variables) {
    if (!css.defined.has(name)) reject(`variable ${name} has no value`);
  }
  for (const { name, id } of nodes.flatMap((node) => node.references)) {
    const targets = REFERENCES.get(name) ?? [];
    if (!targets.includes(ids.get(id)?.name ?? '')) {
      reject(`${name} "#${id}" does not point to <${targets.join('> or <')}>`);
    }
  }
  checkCost(root, { ids, shortestDash, widestStroke: css.widestStroke, largestFont });
  return [...languages];
}

/** Checks one scene. It never throws, whatever the text holds. */
export function checkShowcaseSvg(source: string): ShowcaseSvgCheck {
  try {
    return { ok: true, languages: inspect(source) };
  } catch (error) {
    // An unexpected error means that the art reached a case nobody planned: also a rejection.
    return {
      ok: false,
      reason: error instanceof Rejected ? error.message : 'the art could not be read',
    };
  }
}
