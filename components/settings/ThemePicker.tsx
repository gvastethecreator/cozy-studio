import React, { useRef, type CSSProperties, type KeyboardEvent } from 'react';
import { IconCheck as Check } from '@tabler/icons-react';
import { useT } from '../../lib/i18n';
import {
  SURFACE_THEMES,
  resolveSurfaceTheme,
  type SurfaceThemeId,
  type SurfaceTuning,
} from '../../lib/surfaceThemes';
import { toOklchString } from '../../lib/themeColor';
import type { AppearanceMode } from '../../lib/workbenchAmbient';

type Accent = { hue: number; rgb500: string };

function miniatureStyle(
  theme: SurfaceThemeId,
  appearance: 'light' | 'dark',
  tuning: SurfaceTuning,
  accent: Accent,
): CSSProperties {
  const { colors } = resolveSurfaceTheme(theme, appearance, tuning, accent);
  return {
    '--mini-bg': toOklchString(colors.background),
    '--mini-panel': toOklchString(colors.panel),
    '--mini-card': toOklchString(colors.card),
    '--mini-well': toOklchString(colors.well),
    '--mini-fg': toOklchString(colors.foreground),
    '--mini-muted': toOklchString(colors.mutedForeground),
    '--mini-tint': toOklchString(colors.accentTint),
    '--mini-accent': `rgb(${accent.rgb500})`,
    '--mini-edge': colors.edge ? toOklchString(colors.edge) : 'transparent',
  } as CSSProperties;
}

/** A tiny live window drawn from the theme's real tokens and the current accent. */
function ThemeMiniature({ style }: { style: CSSProperties }) {
  return (
    <span className="theme-mini" style={style} aria-hidden="true">
      <span className="theme-mini-rail">
        <i />
        <i data-selected />
        <i />
      </span>
      <span className="theme-mini-main">
        <span className="theme-mini-card">
          <b />
          <s />
          <span className="theme-mini-well" />
        </span>
        <span className="theme-mini-button" />
      </span>
    </span>
  );
}

/**
 * Theme cards as a radio group. With System, each card shows light and dark on a diagonal split;
 * with Light or Dark it shows only that mode.
 */
export const ThemePicker = React.memo(function ThemePicker({
  value,
  mode,
  resolvedAppearance,
  tuning,
  accent,
  onChange,
}: {
  value: SurfaceThemeId;
  mode: AppearanceMode;
  resolvedAppearance: 'light' | 'dark';
  tuning: SurfaceTuning;
  accent: Accent;
  onChange: (theme: SurfaceThemeId) => void;
}) {
  const { t } = useT();
  const cards = useRef<(HTMLButtonElement | null)[]>([]);
  const move = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const columns = Math.max(
      1,
      Math.round(
        (event.currentTarget.parentElement?.clientWidth ?? 1) /
          Math.max(1, event.currentTarget.offsetWidth),
      ),
    );
    const step: Record<string, number> = {
      ArrowRight: 1,
      ArrowLeft: -1,
      ArrowDown: columns,
      ArrowUp: -columns,
    };
    let next: number | null = null;
    if (event.key in step) next = index + step[event.key];
    if (event.key === 'Home') next = 0;
    if (event.key === 'End') next = SURFACE_THEMES.length - 1;
    if (next === null) return;
    event.preventDefault();
    const bounded = (next + SURFACE_THEMES.length) % SURFACE_THEMES.length;
    onChange(SURFACE_THEMES[bounded].id);
    cards.current[bounded]?.focus();
  };
  return (
    <div className="theme-picker" role="radiogroup" aria-label={t('settings.row.theme')}>
      {SURFACE_THEMES.map((theme, index) => {
        const selected = theme.id === value;
        const name = t(theme.nameKey);
        const light = miniatureStyle(theme.id, 'light', tuning, accent);
        const dark = miniatureStyle(theme.id, 'dark', tuning, accent);
        return (
          <button
            key={theme.id}
            ref={(element) => {
              cards.current[index] = element;
            }}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={name}
            tabIndex={selected ? 0 : -1}
            className="theme-card"
            data-theme-id={theme.id}
            data-tooltip={t(theme.moodKey)}
            onClick={() => onChange(theme.id)}
            onKeyDown={(event) => move(event, index)}
          >
            <span className="theme-card-preview" data-split={mode === 'system'}>
              {mode === 'system' ? (
                <>
                  <ThemeMiniature style={light} />
                  <span className="theme-card-dark-half">
                    <ThemeMiniature style={dark} />
                  </span>
                </>
              ) : (
                <ThemeMiniature style={resolvedAppearance === 'dark' ? dark : light} />
              )}
            </span>
            <span className="theme-card-name">
              {name}
              {selected ? <Check width={16} height={16} aria-hidden="true" /> : null}
            </span>
          </button>
        );
      })}
    </div>
  );
});
