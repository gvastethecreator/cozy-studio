/**
 * WCAG contrast check for every surface theme x appearance x app accent.
 * Usage: bun run theme:contrast [--verbose]
 * Fails (exit 1) when any pair is below its target. Workspace accent colors join this check once
 * their fixed palette exists.
 */
import {
  DEFAULT_SURFACE_TUNING,
  SURFACE_THEMES,
  resolveSurfaceTheme,
  type SurfaceTheme,
} from '../lib/surfaceThemes';
import { WORKSPACE_ACCENT_SPECS } from '../packages/shared/src/workspaceContracts';
import { contrastRatio, mixOklab, oklch, relativeLuminance, type Oklab } from '../lib/themeColor';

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
      const surfaces = {
        background: colors.background,
        panel: colors.panel,
        card: colors.card,
        popover: colors.popover,
        elevated: colors.elevated,
        well: colors.well,
      };
      for (const [name, surface] of Object.entries(surfaces)) {
        record(scope, ratio(`text on ${name}`, colors.foreground, surface, 7));
        record(scope, ratio(`muted text on ${name}`, colors.mutedForeground, surface, 4.5));
      }
      const accentScope = `${scope} ${palette.name}`;
      for (const name of ['background', 'card', 'elevated'] as const) {
        record(
          accentScope,
          ratio(`accent text on ${name}`, colors.signalText, surfaces[name], 4.5),
        );
        record(accentScope, ratio(`focus ring on ${name}`, colors.focusRing, surfaces[name], 3));
      }
      record(
        accentScope,
        ratio('text on selected tint', colors.foreground, colors.accentTint, 4.5),
      );
      record(accentScope, ratio('selected tint vs card', colors.accentTint, colors.card, 1.25));
      if (colors.edge) {
        record(scope, ratio('control edge on card', colors.edge, colors.card, 3));
        record(scope, ratio('control edge on background', colors.edge, colors.background, 3));
      }
    }
    // Depth comes from the surface ladder: well < background < panel < card <= elevated.
    const { colors } = resolveSurfaceTheme(theme.id, appearance, DEFAULT_SURFACE_TUNING, {
      hue: 0,
      rgb500: '115 115 115',
    });
    const order: [string, Oklab][] = [
      ['well', colors.well],
      ['background', colors.background],
      ['panel', colors.panel],
      ['card', colors.card],
      ['elevated', colors.elevated],
    ];
    for (let index = 1; index < order.length; index += 1) {
      const [lowName, low] = order[index - 1];
      const [highName, high] = order[index];
      const strict = highName !== 'elevated';
      const ok = strict
        ? relativeLuminance(high) > relativeLuminance(low)
        : relativeLuminance(high) >= relativeLuminance(low);
      if (!ok)
        failures.push(`${scope} | surface ladder: ${lowName} must be darker than ${highName}`);
    }

    // Workspace 12-color palette: >= 3:1 marker contrast + >= 4.5:1 foreground on 14% surface tint.
    for (const ws of WORKSPACE_ACCENT_SPECS) {
      const [l, c, h] = appearance === 'light' ? ws.light : ws.dark;
      const wsColor = oklch(l, c, h);
      for (const surfaceName of ['background', 'panel', 'card'] as const) {
        const surface =
          surfaceName === 'background'
            ? colors.background
            : surfaceName === 'panel'
              ? colors.panel
              : colors.card;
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
