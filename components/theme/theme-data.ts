/**
 * Datos puros y utilidades de color del sistema de theming.
 *
 * Separados del runtime (`use-theme.ts`) para que las ediciones de catálogos y el math de color no
 * compartan path de cambio con persistencia, DOM y estado del hook. Este módulo no depende de React.
 */

export type ThemeCardHeaderStyle = 'solid' | 'gradient';
export type ThemePatternOverlay =
  | 'none'
  | 'grid'
  | 'dots'
  | 'plus'
  | 'zigzag'
  | 'checkerboard'
  | 'diagonal'
  | 'graph-paper'
  | 'isometric'
  | 'rings'
  | 'weave';

export const PATTERN_OPTIONS: readonly ThemePatternOverlay[] = [
  'none',
  'grid',
  'dots',
  'plus',
  'diagonal',
  'zigzag',
  'checkerboard',
  'graph-paper',
  'isometric',
  'rings',
  'weave',
];

/**
 * The factory primary is a neutral grey (Graphite). The palette turns it into a near-white primary
 * and signal in dark and a deep neutral in light; the signal follows the primary unless the theme
 * sets its own signal color.
 */
export const DEFAULT_PRIMARY_COLOR = 'oklch(0.205 0 0)';
// The status colors are written in the canonical form `normalizeThemeColor` gives (`toOklch`), the
// form every theme stores: the page frame takes the shell's theme through `updateTheme`, and a
// copy that differed from the site theme by its spelling alone scoped every stage on every visit.
export const DEFAULT_SUCCESS_COLOR = 'oklch(0.640 0.120 150.000)';
export const DEFAULT_WARNING_COLOR = 'oklch(0.740 0.170 76.000)';
export const DEFAULT_INFO_COLOR = 'oklch(0.630 0.160 244.000)';
export const DEFAULT_DANGER_COLOR = 'oklch(0.577 0.170 27.325)';

/**
 * Faces a theme can name. Each web face ships as a Fontsource package (`theme-fonts.ts`) and loads
 * only when a theme names it; Inter Tight and JetBrains Mono are bundled.
 */
export const FONT_PRESETS = [
  { label: 'Inter Tight', value: '"Inter Tight Variable", system-ui, sans-serif' },
  { label: 'Geist', value: '"Geist Variable", system-ui, sans-serif' },
  { label: 'Inter', value: '"Inter Variable", system-ui, sans-serif' },
  { label: 'IBM Plex Sans', value: '"IBM Plex Sans Variable", system-ui, sans-serif' },
  {
    label: 'System UI',
    value: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  },
  { label: 'JetBrains Mono', value: '"JetBrains Mono Variable", ui-monospace, monospace' },
  { label: 'Archivo', value: '"Archivo Variable", system-ui, sans-serif' },
  { label: 'Playfair Display', value: '"Playfair Display Variable", Georgia, serif' },
  { label: 'DM Serif Display', value: '"DM Serif Display", Georgia, serif' },
  { label: 'Space Grotesk', value: '"Space Grotesk Variable", system-ui, sans-serif' },
  { label: 'Syne', value: '"Syne Variable", system-ui, sans-serif' },
  { label: 'Bebas Neue', value: '"Bebas Neue", system-ui, sans-serif' },
  { label: 'Press Start 2P', value: '"Press Start 2P", monospace' },
  { label: 'Courier New', value: '"Courier New", Courier, monospace' },
] as const;

export type ThemeFontLabel = (typeof FONT_PRESETS)[number]['label'];

/** The face a font stack starts with, when it is one of the theme faces. */
export function getThemeFontLabel(fontFamily: string): ThemeFontLabel | undefined {
  return FONT_PRESETS.find((font) => font.value === fontFamily)?.label;
}

export const DEFAULT_FONT_FAMILY = FONT_PRESETS[0].value;

export const SHADOW_PRESETS = {
  none: 'none',
  soft: '0 10px 30px oklch(0 0 0 / 0.12)',
  medium: '0 16px 40px oklch(0 0 0 / 0.18)',
  strong: '0 22px 56px oklch(0 0 0 / 0.24)',
  brutal: '6px 6px 0px oklch(0 0 0 / 0.85)',
} as const;

export const TRANSFORM_ORIGIN_PRESETS = [
  { label: 'Center', value: 'center center' },
  { label: 'Top', value: 'center top' },
  { label: 'Bottom', value: 'center bottom' },
  { label: 'Left', value: 'left center' },
  { label: 'Right', value: 'right center' },
  { label: 'Top left', value: 'left top' },
  { label: 'Top right', value: 'right top' },
  { label: 'Bottom left', value: 'left bottom' },
  { label: 'Bottom right', value: 'right bottom' },
] as const;

export const COLOR_SWATCHES = [
  { name: 'Neutral', value: 'oklch(0.205 0 0)' },
  // A cool slate: muted enough to sit beside Neutral, hued enough to read as a choice.
  { name: 'Zinc', value: 'oklch(0.5 0.06 255)' },
  { name: 'Blue', value: 'oklch(0.45 0.2 250)' },
  { name: 'Indigo', value: 'oklch(0.48 0.22 270)' },
  { name: 'Purple', value: 'oklch(0.45 0.22 295)' },
  { name: 'Pink', value: 'oklch(0.55 0.2 330)' },
  { name: 'Red', value: 'oklch(0.5 0.22 25)' },
  { name: 'Orange', value: 'oklch(0.62 0.2 50)' },
  { name: 'Amber', value: 'oklch(0.72 0.18 80)' },
  { name: 'Green', value: 'oklch(0.52 0.16 145)' },
  { name: 'Teal', value: 'oklch(0.55 0.14 185)' },
  { name: 'Cyan', value: 'oklch(0.6 0.15 205)' },
] as const;

export type OklchColor = {
  l: number;
  c: number;
  h: number;
  alpha?: number;
};

type RgbColor = {
  r: number;
  g: number;
  b: number;
  alpha?: number;
};

export const clamp = (value: number, min: number, max: number) =>
  Math.min(Math.max(value, min), max);

const wrapHue = (hue: number) => {
  const wrapped = hue % 360;
  return wrapped < 0 ? wrapped + 360 : wrapped;
};

const parseHexColor = (value: string): RgbColor | null => {
  const hex = value.trim().replace(/^#/, '');
  if (![3, 4, 6, 8].includes(hex.length)) {
    return null;
  }

  const normalized =
    hex.length <= 4
      ? hex
          .split('')
          .map((character) => character + character)
          .join('')
      : hex;

  const r = Number.parseInt(normalized.slice(0, 2), 16);
  const g = Number.parseInt(normalized.slice(2, 4), 16);
  const b = Number.parseInt(normalized.slice(4, 6), 16);
  const alpha =
    normalized.length === 8 ? Number.parseInt(normalized.slice(6, 8), 16) / 255 : undefined;

  if ([r, g, b].some((channel) => Number.isNaN(channel))) {
    return null;
  }

  return { r, g, b, alpha };
};

const parseRgbColor = (value: string): RgbColor | null => {
  const match = value.match(/rgba?\(([^)]+)\)/i);
  if (!match) {
    return null;
  }

  const parts = match[1]?.split(',').map((part) => part.trim()) ?? [];
  if (parts.length < 3) {
    return null;
  }

  const [r, g, b, alpha] = parts.map(Number.parseFloat);
  if ([r, g, b].some((channel) => Number.isNaN(channel))) {
    return null;
  }

  return {
    r: clamp(r, 0, 255),
    g: clamp(g, 0, 255),
    b: clamp(b, 0, 255),
    alpha: Number.isNaN(alpha) ? undefined : clamp(alpha, 0, 1),
  };
};

const srgbChannelToLinear = (channel: number) => {
  const normalized = channel / 255;
  return normalized <= 0.04045 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4;
};

const rgbToOklch = ({ r, g, b, alpha }: RgbColor): OklchColor => {
  const lr = srgbChannelToLinear(r);
  const lg = srgbChannelToLinear(g);
  const lb = srgbChannelToLinear(b);

  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);

  const lightness = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const bAxis = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;

  return {
    l: clamp(lightness, 0, 1),
    c: Math.sqrt(a * a + bAxis * bAxis),
    h: wrapHue((Math.atan2(bAxis, a) * 180) / Math.PI),
    alpha,
  };
};

const parseFlexibleColor = (value: string): OklchColor | null => {
  if (value.trim().startsWith('oklch(')) {
    return parseOklch(value);
  }

  return parseHexColor(value)
    ? rgbToOklch(parseHexColor(value)!)
    : parseRgbColor(value)
      ? rgbToOklch(parseRgbColor(value)!)
      : null;
};

export const parseOklch = (value: string): OklchColor => {
  const match = value.match(/oklch\(([^\s]+)\s+([^\s]+)\s+([^\s/)]+)(?:\s*\/\s*([^\s)]+))?\)/i);

  if (!match) {
    return { l: 0.62, c: 0, h: 0 };
  }

  const [, l, c, h, alpha] = match;
  return {
    l: Number.parseFloat(l ?? '0'),
    c: Number.parseFloat(c ?? '0'),
    h: Number.parseFloat(h ?? '0'),
    alpha: alpha ? Number.parseFloat(alpha) : undefined,
  };
};

export const normalizeThemeColor = (value: string, fallback = DEFAULT_PRIMARY_COLOR) => {
  const parsed = parseFlexibleColor(value);
  return parsed ? toOklch(parsed) : fallback;
};

export const normalizeThemePrimaryColor = (value: string) =>
  normalizeThemeColor(value, DEFAULT_PRIMARY_COLOR);

export const toOklch = ({ l, c, h, alpha }: OklchColor) => {
  const base = `oklch(${l.toFixed(3)} ${c.toFixed(3)} ${wrapHue(h).toFixed(3)}`;
  return alpha === undefined ? `${base})` : `${base} / ${alpha})`;
};

export const withAlpha = (color: string, alpha: number) =>
  `color-mix(in oklab, ${color} ${Math.round(clamp(alpha, 0, 1) * 100)}%, transparent)`;

export const getPatternLayerStyles = (
  pattern: ThemePatternOverlay,
  color: string,
  size: number,
  thickness = 1,
  angle = 0,
): {
  image: string;
  size: string;
  position: string;
  repeat: string;
} => {
  if (pattern === 'none') {
    return {
      image: 'none',
      size: 'auto',
      position: '0 0',
      repeat: 'repeat',
    };
  }

  const sz = Number.isFinite(size) ? clamp(size, 8, 120) : 24;
  const t = Number.isFinite(thickness) ? clamp(thickness, 0.5, Math.min(6, sz / 4)) : 1;
  const a = Number.isFinite(angle) ? angle : 0;
  const half = sz / 2;
  // A gradient stripe under 1 px rounds away at device scale 1, so a thinner stroke draws 1 px
  // wide at that share of the color: lighter instead of gone.
  const stroke = (width: number) =>
    width < 1
      ? { c: `color-mix(in oklab, ${color} ${Math.round(width * 100)}%, transparent)`, w: 1 }
      : { c: color, w: width };
  const { c: lc, w: lw } = stroke(t);

  switch (pattern) {
    case 'grid':
      return {
        image: `repeating-linear-gradient(${a}deg, ${lc} 0 ${lw}px, transparent ${lw}px ${sz}px), repeating-linear-gradient(${a + 90}deg, ${lc} 0 ${lw}px, transparent ${lw}px ${sz}px)`,
        size: 'auto',
        position: '0 0, 0 0',
        repeat: 'repeat, repeat',
      };
    case 'dots':
      return {
        image: `radial-gradient(circle, ${color} ${t * 1.5}px, transparent ${t * 1.5}px)`,
        size: `${sz}px ${sz}px`,
        position: '0 0',
        repeat: 'repeat',
      };
    case 'plus': {
      // Tile a bounded cross, rather than two lines that repeat as another grid.
      const arm = sz * 0.2;
      const points = [
        [half - arm, half, half + arm, half],
        [half, half - arm, half, half + arm],
      ];
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${sz}" height="${sz}" viewBox="0 0 ${sz} ${sz}"><g transform="rotate(${a} ${half} ${half})" stroke="${color.replace(/"/g, '&quot;')}" stroke-width="${t}">${points.map(([x1, y1, x2, y2]) => `<path d="M${x1} ${y1}L${x2} ${y2}"/>`).join('')}</g></svg>`;
      return {
        image: `url("data:image/svg+xml,${encodeURIComponent(svg)}")`,
        size: `${sz}px ${sz}px`,
        position: '0 0',
        repeat: 'repeat',
      };
    }
    case 'zigzag':
      return {
        image: `linear-gradient(135deg, ${color} 25%, transparent 25%), linear-gradient(225deg, ${color} 25%, transparent 25%), linear-gradient(315deg, ${color} 25%, transparent 25%), linear-gradient(45deg, ${color} 25%, transparent 25%)`,
        size: `${sz}px ${half}px, ${sz}px ${half}px, ${sz}px ${half}px, ${sz}px ${half}px`,
        position: `0 0, 0 0, 0 ${half}px, 0 ${half}px`,
        repeat: 'repeat, repeat, repeat, repeat',
      };
    case 'checkerboard':
      return {
        image: `linear-gradient(45deg, ${color} 25%, transparent 25%), linear-gradient(135deg, ${color} 25%, transparent 25%), linear-gradient(225deg, ${color} 25%, transparent 25%), linear-gradient(315deg, ${color} 25%, transparent 25%)`,
        size: `${sz}px ${sz}px, ${sz}px ${sz}px, ${sz}px ${sz}px, ${sz}px ${sz}px`,
        position: '0 0, 0 0, 0 0, 0 0',
        repeat: 'repeat, repeat, repeat, repeat',
      };
    case 'diagonal':
      return {
        image: `repeating-linear-gradient(${a + 45}deg, ${lc} 0 ${lw}px, transparent ${lw}px ${half}px)`,
        size: 'auto',
        position: '0 0',
        repeat: 'repeat',
      };
    case 'graph-paper':
      return {
        image: [a, a + 90]
          .flatMap((direction) => {
            const minor = stroke(t / 2);
            return [
              `repeating-linear-gradient(${direction}deg, ${lc} 0 ${lw}px, transparent ${lw}px ${sz}px)`,
              `repeating-linear-gradient(${direction}deg, color-mix(in srgb, ${minor.c} 35%, transparent) 0 ${minor.w}px, transparent ${minor.w}px ${sz / 4}px)`,
            ];
          })
          .join(', '),
        size: 'auto',
        position: '0 0',
        repeat: 'repeat',
      };
    case 'isometric':
      return {
        image: [a + 30, a + 90, a + 150]
          .map(
            (direction) =>
              `repeating-linear-gradient(${direction}deg, ${lc} 0 ${lw}px, transparent ${lw}px ${sz}px)`,
          )
          .join(', '),
        size: 'auto',
        position: '0 0',
        repeat: 'repeat',
      };
    case 'rings':
      return {
        image: `radial-gradient(circle at center, transparent ${sz * 0.28}px, ${lc} ${sz * 0.28}px ${sz * 0.28 + lw}px, transparent ${sz * 0.28 + lw}px)`,
        size: `${sz}px ${sz}px`,
        position: '0 0',
        repeat: 'repeat',
      };
    case 'weave': {
      const strokes = [0.18, 0.3, 0.42].flatMap((offset) => [
        `M${sz * 0.1} ${sz * offset}h${sz * 0.4}`,
        `M${sz * 0.5} ${sz * (offset + 0.4)}h${sz * 0.4}`,
        `M${sz * (offset + 0.4)} ${sz * 0.1}v${sz * 0.4}`,
        `M${sz * offset} ${sz * 0.5}v${sz * 0.4}`,
      ]);
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${sz}" height="${sz}" viewBox="0 0 ${sz} ${sz}"><g transform="rotate(${a} ${half} ${half})" fill="none" stroke="${color.replace(/"/g, '&quot;')}" stroke-width="${t}"><path d="${strokes.join(' ')}"/></g></svg>`;
      return {
        image: `url("data:image/svg+xml,${encodeURIComponent(svg)}")`,
        size: `${sz}px ${sz}px`,
        position: '0 0',
        repeat: 'repeat',
      };
    }
    default:
      return {
        image: 'none',
        size: 'auto',
        position: '0 0',
        repeat: 'repeat',
      };
  }
};
