/**
 * WCAG contrast check for every surface theme x appearance x app accent.
 * Usage: bun run theme:contrast [--verbose]
 * Fails (exit 1) when any pair is below its target. Workspace accent colors join this check once
 * their fixed palette exists.
 */
import {
  DEFAULT_SURFACE_TUNING,
  SURFACE_ROLES,
  SURFACE_THEMES,
  resolveSurfaceTheme,
  type SurfaceRole,
  type SurfaceTheme,
} from '../lib/surfaceThemes';
import { WORKSPACE_ACCENT_SPECS } from '../packages/shared/src/workspaceContracts';
import { contrastRatio, mixOklab, oklabDistance, oklch, type Oklab } from '../lib/themeColor';

type AccentPaletteEntry = {
  name: string;
  hue: number;
  colors: Record<'500', string>;
};

// Load ACCENT_PALETTES dynamically at runtime so tsconfig.scripts.json stays DOM-free
// (hooks/useTheme.ts imports browser DOM helpers).
const themeHookModulePath = '../hooks/useTheme';
const { ACCENT_PALETTES } = (await import(themeHookModulePath)) as {
  ACCENT_PALETTES: readonly AccentPaletteEntry[];
};

type Check = { name: string; value: number; target: number };

const verbose = process.argv.includes('--verbose');
const failures: string[] = [];
const lowest = new Map<string, Check>();

function record(scope: string, check: Check) {
  const key = `${scope} | ${check.name}`;
  const known = lowest.get(key);
  if (!known || check.value < known.value) lowest.set(key, check);
  if (check.value + 1e-6 < check.target) {
    failures.push(`${key}: ${check.value.toFixed(2)} < ${check.target}`);
  }
}

function ratio(name: string, a: Oklab, b: Oklab, target: number): Check {
  return { name, value: contrastRatio(a, b), target };
}

function checkThemeRules(theme: SurfaceTheme) {
  const dark = theme.dark;
  if (theme.id === 'graphite' && dark.chroma !== 0) {
    failures.push('graphite | dark must be chroma 0');
  }
  // A tinted dark is opt-in and only cool: hue 150-300, chroma <= 0.02. Never warm.
  if (dark.chroma > 0 && (dark.hue < 150 || dark.hue > 300 || dark.chroma > 0.02)) {
    failures.push(`${theme.id} | dark tint must be cool (hue 150-300) and chroma <= 0.02`);
  }
}

for (const theme of SURFACE_THEMES) {
  checkThemeRules(theme);
  for (const appearance of ['light', 'dark'] as const) {
    const scope = `${theme.id} ${appearance}`;
    for (const palette of ACCENT_PALETTES) {
      const { colors } = resolveSurfaceTheme(theme.id, appearance, DEFAULT_SURFACE_TUNING, {
        hue: palette.hue,
        rgb500: palette.colors[500],
      });
      for (const name of SURFACE_ROLES) {
        record(scope, ratio(`text on ${name}`, colors.foreground, colors[name], 7));
        record(scope, ratio(`muted text on ${name}`, colors.mutedForeground, colors[name], 4.5));
        record(scope, ratio(`control edge on ${name}`, colors.controlEdge, colors[name], 3));
        // The hover and press layers of `styles/state-layer.css`.
        const hovered = mixOklab(colors.foreground, colors[name], 0.08);
        const pressed = mixOklab(colors.foreground, colors[name], 0.16);
        record(scope, ratio(`muted text on hovered ${name}`, colors.mutedForeground, hovered, 4.5));
        record(scope, ratio(`text on pressed ${name}`, colors.foreground, pressed, 4.5));
      }
      const accentScope = `${scope} ${palette.name}`;
      for (const name of SURFACE_ROLES) {
        record(accentScope, ratio(`accent text on ${name}`, colors.signalText, colors[name], 4.5));
        record(accentScope, ratio(`focus ring on ${name}`, colors.focusRing, colors[name], 3));
      }
      // The bars (`.studio-frame-bar`) step their controls and selected items from their own tone.
      const barControl = mixOklab(colors.foreground, colors.bar, 0.05);
      const barTintDistance = oklabDistance(colors.barTint, colors.bar);
      record(accentScope, {
        name: 'selected item vs bar (OKLab distance)',
        value: barTintDistance,
        target: 0.06,
      });
      record(
        accentScope,
        ratio('text on a selected bar item', colors.foreground, colors.barTint, 4.5),
      );
      record(
        accentScope,
        ratio('muted text on a bar control', colors.mutedForeground, barControl, 4.5),
      );
      record(
        accentScope,
        ratio(
          'text on a pressed bar control',
          colors.foreground,
          mixOklab(colors.foreground, barControl, 0.16),
          4.5,
        ),
      );
      record(
        accentScope,
        ratio('text on selected tint', colors.foreground, colors.accentTint, 4.5),
      );
      const onTint = mixOklab(colors.foreground, colors.accentTint, 0.04);
      record(
        accentScope,
        ratio('muted text on a selected row control', colors.mutedForeground, onTint, 4.5),
      );
      record(accentScope, ratio('selected tint vs panel', colors.accentTint, colors.panel, 1.25));
    }
    // Tone does the separating, because borders are almost invisible: each rung must differ from the
    // others in lightness, and a control must sit on the text side of every surface it lies on.
    const { colors } = resolveSurfaceTheme(theme.id, appearance, DEFAULT_SURFACE_TUNING, {
      hue: 0,
      rgb500: '115 115 115',
    });
    const step = (from: SurfaceRole, to: SurfaceRole, least: number) => {
      const towardText = appearance === 'dark' ? 1 : -1;
      const change = colors[to].l - colors[from].l;
      const isUp = to === 'control' || to === 'bar' ? change * towardText : change;
      if (isUp + 1e-6 < least) {
        failures.push(`${scope} | surface ladder: ${to} is only ${isUp.toFixed(3)} from ${from}`);
      }
    };
    step('page', 'panel', 0.03);
    step('page', 'bar', 0.034);
    step('panel', 'overlay', 0.008);
    for (const surface of ['page', 'panel', 'overlay'] as const) step(surface, 'control', 0.034);

    // Workspace 12-color palette: >= 3:1 marker contrast + >= 4.5:1 foreground on 14% surface tint.
    for (const ws of WORKSPACE_ACCENT_SPECS) {
      const [l, c, h] = appearance === 'light' ? ws.light : ws.dark;
      const wsColor = oklch(l, c, h);
      for (const surfaceName of ['page', 'panel', 'overlay'] as const) {
        const surface = colors[surfaceName];
        record(`${scope} ws:${ws.id}`, ratio(`ws marker on ${surfaceName}`, wsColor, surface, 3));
        const tint = mixOklab(wsColor, surface, 0.14);
        record(
          `${scope} ws:${ws.id}`,
          ratio(`text on 14% ws tint (${surfaceName})`, colors.foreground, tint, 4.5),
        );
      }
    }
  }
}

const rows = [...lowest.entries()].sort(([a], [b]) => a.localeCompare(b));
if (verbose) {
  for (const [key, check] of rows) {
    console.log(`${check.value.toFixed(2).padStart(6)}  (>= ${check.target})  ${key}`);
  }
}
const pairs = rows.length;
if (failures.length > 0) {
  console.error(`Theme contrast: ${failures.length} failure(s) across ${pairs} checked pairs.`);
  for (const failure of failures) console.error(`  ${failure}`);
  process.exit(1);
}
console.log(
  `Theme contrast: ${SURFACE_THEMES.length} themes x 2 appearances x ${ACCENT_PALETTES.length} accents passed (${pairs} pairs at their lowest).`,
);
