/**
 * A theme config resolved to the tokens `useTheme` writes on the root, the stage scope writes on its
 * element and Copy theme prints, plus the panel's contrast guard. Only a look other than the factory
 * one needs it (the factory look is the stylesheet itself), so the boot does not load it: `useTheme`
 * and `StageScope` import it when a theme first has to be applied.
 */
import { DENSITY_SCALE, defaultTheme, resolveThemeConfig, type ThemeConfig } from './theme-config';
import {
  SHADOW_PRESETS,
  clamp,
  getPatternLayerStyles,
  normalizeThemeColor,
  normalizeThemePrimaryColor,
  parseOklch,
  toOklch,
  withAlpha,
} from './theme-data';
import {
  contrastRatio,
  edgeStrengthFloor,
  finishPaint,
  getThemePalette,
  seeThroughSurfaces,
  strengthenEdge,
  themeSurfaceAlpha,
  worstContrast,
  type ThemeAppearance,
} from './theme-palette';
import { resolveAppearance, themeMotionCssVars } from './use-theme';

/** `font-variant-numeric` for prose per Typography › Figures. */
const FIGURES: Record<NonNullable<ThemeConfig['figures']>, string> = {
  auto: 'normal',
  lining: 'lining-nums',
  oldstyle: 'oldstyle-nums',
};

export function getThemePreviewTokens(config?: Partial<ThemeConfig>) {
  const resolvedConfig = resolveThemeConfig(config);
  const appearance = resolveAppearance(resolvedConfig.appearance);
  const palette = getThemePalette(resolvedConfig, appearance);
  const patternLayer = getPatternLayerStyles(
    resolvedConfig.patternOverlay,
    resolvedConfig.patternColor,
    resolvedConfig.patternSize,
    resolvedConfig.patternThickness,
    resolvedConfig.patternAngle,
  );

  return {
    config: resolvedConfig,
    appearance,
    palette,
    foundation: {
      background: palette.background,
      foreground: palette.foreground,
      card: palette.card,
      cardForeground: palette.cardForeground,
      popover: palette.popover,
      popoverForeground: palette.popoverForeground,
    },
    patternBackground: patternLayer.image,
    patternBackgroundSize: patternLayer.size,
    patternBackgroundPosition: patternLayer.position,
    patternBackgroundRepeat: patternLayer.repeat,
  };
}

/**
 * The focus outline color: the ring at the theme's strength, raised until it reaches `min` against
 * every page surface (3:1, or 4.5:1 at high contrast).
 */
function focusRingColor(ring: string, surfaces: string[], strength: number, min: number) {
  const ringColor = parseOklch(ring);
  const opaque = surfaces.map(parseOklch);
  let alpha = clamp(strength, 0.08, 1);
  while (
    alpha < 1 &&
    opaque.some((surface) => contrastRatio({ ...ringColor, alpha }, surface) < min)
  ) {
    alpha = Math.min(1, Number((alpha + 0.02).toFixed(2)));
  }
  return alpha >= 1 ? ring : toOklch({ ...ringColor, alpha: Number(alpha.toFixed(2)) });
}

/**
 * Material, Depth, Light and Density. Depth and glow are numbers the stylesheet multiplies into
 * every drop shadow and the signal glow; machined is the stylesheet itself, so it adds nothing.
 */
function instrumentTokens(config: ThemeConfig, appearance: ThemeAppearance) {
  const dark = appearance === 'dark';
  const tokens: Record<string, string> = {
    '--depth': String(clamp(config.depth ?? 1, 0, 2)),
    '--glow': String(clamp(config.glow ?? 0.4, 0, 1)),
    '--density': String(DENSITY_SCALE[config.density] ?? 1),
  };
  if (config.material === 'flat') {
    // Hairlines instead of light: no lit edge, no gradient, one soft drop on overlays only.
    Object.assign(tokens, {
      '--edge-highlight': 'inset 0 0 0 0 transparent',
      '--edge-shade': '0 0 0 0 transparent',
      '--control-top': 'var(--control-bottom)',
      '--control-shadow': '0 0 0 var(--border-size) var(--border)',
      '--control-shadow-press': 'inset 0 0 0 var(--border-size) var(--border)',
      '--well-shadow': 'inset 0 0 0 var(--border-size) var(--border)',
      '--shadow-raised': 'var(--surface-finish-shadow), 0 0 0 var(--border-size) var(--border)',
      '--shadow-overlay': `var(--surface-finish-shadow), 0 0 0 var(--border-size) var(--border), 0 calc(16px * var(--drop-y)) calc(32px * var(--drop-blur)) calc(-16px * var(--shadow-blur-scale)) oklch(from var(--shadow-color) l c h / calc(${dark ? 0.6 : 0.2} * var(--drop-alpha)))`,
    });
  }
  if (config.material === 'glass') {
    // Translucent surfaces over a backdrop blur, with a brighter lit edge.
    Object.assign(tokens, {
      '--surface-blur': '18px',
      '--edge-highlight': `inset 0 1px 0 ${withAlpha('white', dark ? 0.16 : 0.9)}`,
      '--well': `color-mix(in oklab, var(--foreground) ${dark ? 6 : 5}%, transparent)`,
      // A puck group's released keys: a mix with a tinted well lands under 4.5:1 on light glass
      // (translucent) or dark glass (with the opaque well); the muted ink holds on both. The inks
      // then sit under 3:1 apart, so the pressed key's state cue is a ring around the puck, in the
      // muted ink too: the control edge, set against the palette's surfaces, reads 2.2 to 3.1:1 on
      // the glass well, which renders lighter (dark) or darker (light) than they do.
      '--puck-ink': 'var(--muted-foreground)',
      '--puck-edge': 'var(--muted-foreground)',
    });
  }
  // Surface opacity multiplies the material's own: Glass is 62 % (dark) or 70 % (light), the
  // others opaque. Machined and Flat at 100 % are the stylesheet itself, so they write nothing.
  const surfaceAlpha = Math.round(themeSurfaceAlpha(config, appearance) * 100);
  if (surfaceAlpha !== 100) tokens['--surface-alpha'] = `${surfaceAlpha}%`;
  return tokens;
}

/** The page surfaces a control edge holds its target against (3:1, or 4.5:1 at high contrast). */
const edgeSurfaces = (palette: ReturnType<typeof getThemePalette>) =>
  [palette.background, palette.card, palette.popover, palette.well, palette.muted].map(parseOklch);

/**
 * The lowest Border strength at which input and control edges keep their target in both
 * appearances: below it, the panel marks the control beyond the safe range.
 */
export function borderStrengthFloor(config: ThemeConfig) {
  const min = config.contrast === 'high' ? 4.5 : 3;
  return Math.max(
    ...(['light', 'dark'] as const).map((appearance) => {
      const palette = getThemePalette(config, appearance);
      return edgeStrengthFloor(
        parseOklch(palette.controlEdge),
        edgeSurfaces(palette),
        min,
        parseOklch(palette.foreground),
      );
    }),
  );
}

/** One contrast pair the stage paints, against the level's target. */
export type ThemeContrastPair = {
  id: 'edges' | 'muted-text' | 'soft-on';
  label: string;
  ratio: number;
  target: number;
};

/**
 * The contrast guard: the pairs a visitor can push under their target from the panel, as
 * the stage paints them in `appearance`, weakest first. Control edges follow Border strength;
 * muted text sits on the card, the page and the well, and on a translucent card over them;
 * the soft "on" fill sits on every surface.
 */
export function themeContrastReport(
  config: ThemeConfig,
  appearance: ThemeAppearance,
): ThemeContrastPair[] {
  const high = config.contrast === 'high';
  const palette = getThemePalette(config, appearance);
  const surfaces = edgeSurfaces(palette);
  const edge = strengthenEdge(
    parseOklch(palette.controlEdge),
    config.borderStrength ?? 1,
    parseOklch(palette.foreground),
  );
  const [background, card, popover, well] = [
    palette.background,
    palette.card,
    palette.popover,
    palette.well,
  ].map(parseOklch);
  const pairs: ThemeContrastPair[] = [
    {
      id: 'edges',
      label: 'Control edges',
      ratio: worstContrast(edge, surfaces),
      target: high ? 4.5 : 3,
    },
    {
      id: 'muted-text',
      label: 'Muted text',
      ratio: worstContrast(parseOklch(palette.mutedForeground), [
        background!,
        card!,
        well!,
        ...seeThroughSurfaces(
          [card!, popover!],
          [background!, well!],
          themeSurfaceAlpha(config, appearance),
        ),
      ]),
      target: high ? 7 : 4.5,
    },
    {
      id: 'soft-on',
      label: 'Soft switch on',
      ratio: worstContrast(parseOklch(palette.signalSoft), surfaces),
      target: high ? 4.5 : 3,
    },
  ];
  return pairs.sort((a, b) => a.ratio / a.target - b.ratio / b.target);
}

/** The custom properties, root attributes, and appearance a theme config resolves to. */
export interface ThemeTokens {
  properties: Record<string, string>;
  dataset: Record<string, string>;
  appearance: ThemeAppearance;
}

/**
 * Inter Tight's metric-matched local face (`@font-face "Inter Tight Fallback"` in globals.css)
 * goes right after it in the stack, so the text keeps its place while the web font loads. A stack
 * without Inter Tight, or one that already names the fallback, is left as it is.
 */
function withMetricFallback(stack: string) {
  return stack.includes('"Inter Tight Fallback"')
    ? stack
    : stack.replace('"Inter Tight Variable"', '"Inter Tight Variable", "Inter Tight Fallback"');
}

/**
 * Resolves a theme config to what `useTheme` writes on the root. Copy theme prints it, and the
 * stage preview puts it on its own element, so all three show the same theme.
 */
export function buildThemeTokens(config: ThemeConfig): ThemeTokens {
  const resolvedAppearance = resolveAppearance(config.appearance);
  const dark = resolvedAppearance === 'dark';
  const palette = getThemePalette(config, resolvedAppearance);
  const targets = config.contrast === 'high' ? { ui: 4.5 } : { ui: 3 };
  const surfaceTintStrength = clamp(
    config.surfaceTintStrength ?? defaultTheme.surfaceTintStrength,
    0,
    1,
  );
  const surfaceBorderContrast = clamp(
    config.surfaceBorderContrast ?? defaultTheme.surfaceBorderContrast,
    0,
    1,
  );
  const floatingOpacity = clamp(config.floatingOpacity ?? defaultTheme.floatingOpacity, 0.78, 1);
  const overlayOpacity = clamp(config.overlayOpacity ?? defaultTheme.overlayOpacity, 0.18, 0.88);
  // The outline keeps Instrument's floor: 2 px wide, and 3:1 against the page surfaces.
  const focusRingWidth = Math.max(
    2,
    clamp(config.focusRingWidth ?? defaultTheme.focusRingWidth, 1, 8),
  );
  const focusRingOpacity = clamp(config.focusRingOpacity ?? defaultTheme.focusRingOpacity, 0.08, 1);
  const focusColor = focusRingColor(
    palette.ring,
    [palette.background, palette.card, palette.popover, palette.well, palette.muted],
    focusRingOpacity,
    targets.ui,
  );
  // Density scales the chosen control height: compact 40 px becomes 34 px, comfortable 48 px.
  const densityScale = DENSITY_SCALE[config.density] ?? 1;
  const baseControlHeight = clamp(config.controlHeight ?? defaultTheme.controlHeight, 28, 56);
  const controlHeight = Math.round(baseControlHeight * densityScale);
  const controlHeightSm = Math.round(clamp(baseControlHeight - 4, 24, 52) * densityScale);
  const controlHeightLg = Math.round(clamp(baseControlHeight + 4, 32, 64) * densityScale);
  const shadowColor = config.shadowColor ?? '#000000';
  const shadowOpacity = config.shadowOpacity ?? 0.12;
  const shadowOffset = config.shadowOffset ?? 10;
  const shadowBlur = config.shadowBlur ?? 30;
  const nextPattern = config.patternOverlay ?? 'none';
  const patternLayer = getPatternLayerStyles(
    nextPattern,
    config.patternColor ?? defaultTheme.patternColor,
    config.patternSize ?? 24,
    config.patternThickness ?? 1,
    config.patternAngle ?? 0,
  );
  const surfaceStyle = config.surfaceStyle ?? defaultTheme.surfaceStyle;
  const surfaceStyleStrength = clamp(
    config.surfaceStyleStrength ?? defaultTheme.surfaceStyleStrength,
    0,
    1,
  );
  const cardHeaderStyle = config.cardHeaderStyle ?? defaultTheme.cardHeaderStyle;
  const cardHeaderTintStrength = clamp(
    config.cardHeaderTintStrength ?? defaultTheme.cardHeaderTintStrength,
    0,
    1,
  );
  const sliderControlSize = clamp(
    config.sliderControlSize ?? defaultTheme.sliderControlSize,
    12,
    36,
  );
  const sliderTrackSize =
    sliderControlSize <= 16 ? 6 : sliderControlSize <= 20 ? 8 : sliderControlSize <= 28 ? 12 : 16;
  const sliderHandlerStyle = config.sliderHandlerStyle ?? 'default';
  // Default: Instrument's machined cap with a signal line. Its edge is a hairline (Border width);
  // the ring thumb's 3 px is its body, not an edge.
  const sliderThumbTokens = {
    width: '0.875rem',
    height: '1.5rem',
    radius: 'calc(var(--radius) * 0.5)',
    borderWidth: 'var(--border-size)',
    adornmentWidth: '2px',
    adornmentHeight: '0.875rem',
    adornmentRadius: '1px',
    adornmentBackground: 'var(--signal)',
    adornmentShadow: '0 0 6px var(--signal-glow)',
  };

  switch (sliderHandlerStyle) {
    case 'pill':
      sliderThumbTokens.width = '1.125rem';
      sliderThumbTokens.height = '2rem';
      sliderThumbTokens.adornmentWidth = '0.25rem';
      sliderThumbTokens.adornmentHeight = '0.875rem';
      sliderThumbTokens.adornmentBackground =
        'color-mix(in oklab, var(--primary) 85%, transparent)';
      sliderThumbTokens.adornmentShadow = 'none';
      break;
    case 'square':
      sliderThumbTokens.width = '1.25rem';
      sliderThumbTokens.height = '1.25rem';
      sliderThumbTokens.radius = '0.25rem';
      sliderThumbTokens.adornmentWidth = '0.625rem';
      sliderThumbTokens.adornmentHeight = '0.625rem';
      sliderThumbTokens.adornmentRadius = '2px';
      sliderThumbTokens.adornmentBackground = 'color-mix(in oklab, var(--primary) 80%, white 8%)';
      sliderThumbTokens.adornmentShadow =
        '0 0 12px color-mix(in oklab, var(--primary) 28%, transparent)';
      break;
    case 'ring':
      sliderThumbTokens.borderWidth = '3px';
      sliderThumbTokens.adornmentWidth = '0.75rem';
      sliderThumbTokens.adornmentHeight = '0.75rem';
      sliderThumbTokens.adornmentBackground = 'var(--background)';
      sliderThumbTokens.adornmentShadow = 'none';
      break;
  }
  // Elevated and panel surfaces lean on the neutral accent, so Surface tint is their only hue.
  const surfaceAccent = withAlpha(palette.accent, (dark ? 0.1 : 0.08) * (1 + surfaceTintStrength));
  // Border strength reaches every edge color: the palette's hairlines and control edges here, the
  // alpha edges of components through `--border-strength`. At 1 the palette's values stay as they are.
  const borderStrength = clamp(config.borderStrength ?? defaultTheme.borderStrength, 0, 2);
  const ink = parseOklch(palette.foreground);
  const edge = (color: string) =>
    borderStrength === 1 ? color : toOklch(strengthenEdge(parseOklch(color), borderStrength, ink));
  const surfaceBorderColor = toOklch(
    strengthenEdge(
      { ...parseOklch(palette.border), alpha: surfaceBorderContrast },
      borderStrength,
      ink,
    ),
  );

  // Surface style is a finish painted on whatever Material gives: Material owns translucency, blur
  // and the lit top edge, the finish adds paint (gradient, sheen) and an inset bevel.
  const finish = surfaceStyleStrength;
  // The paint of the finish, the same numbers the palette measures text against.
  const paint = finishPaint(surfaceStyle, surfaceStyleStrength, resolvedAppearance);
  let surfaceCardGradient = 'none';
  let surfaceFinishShadow = 'inset 0 0 0 0 transparent';
  let surfaceButtonGradient = 'none';
  let surfaceButtonShadow = 'inset 0 0 0 0 transparent';
  let surfaceButtonHoverShadow = 'inset 0 0 0 0 transparent';
  let surfaceButtonPressShadow = 'inset 0 0 0 0 transparent';
  const cardHeaderGradient =
    cardHeaderStyle === 'gradient'
      ? `radial-gradient(120% 110% at 0% 0%, ${withAlpha(palette.primary, 0.06 + cardHeaderTintStrength * 0.16)} 0%, transparent 72%), linear-gradient(180deg, ${withAlpha('white', cardHeaderTintStrength * 0.08)} 0%, transparent 100%)`
      : 'none';

  switch (surfaceStyle) {
    case 'solid':
      break;
    case 'glass':
      // Sheen only; pick Material Glass for the see-through body.
      surfaceCardGradient = `linear-gradient(135deg, ${withAlpha('white', paint.cardTopWhite)} 0%, ${withAlpha('white', 0)} 46%, ${dark ? withAlpha('white', paint.cardBottomWhite) : withAlpha('black', paint.cardBottomBlack)} 100%)`;
      surfaceFinishShadow = `inset 0 -1px 1px ${withAlpha('black', (dark ? 0.4 : 0.12) * finish)}`;
      surfaceButtonGradient = `linear-gradient(135deg, ${withAlpha('white', paint.buttonTopWhite)} 0%, ${withAlpha('white', 0)} 55%)`;
      surfaceButtonShadow = `inset 0 -1px 1px ${withAlpha('black', 0.3 * finish)}`;
      surfaceButtonHoverShadow = `inset 0 -1px 1px ${withAlpha('black', 0.3 * finish)}, inset 0 0 0 1px ${withAlpha('white', 0.24 * finish)}`;
      surfaceButtonPressShadow = `inset 0 1px 2px ${withAlpha('black', 0.35 * finish)}`;
      break;
    case 'gradient':
      surfaceCardGradient = `linear-gradient(180deg, ${withAlpha(palette.primary, paint.cardTopPrimary)} 0%, transparent 58%, ${withAlpha('black', paint.cardBottomBlack)} 100%)`;
      surfaceButtonGradient = `linear-gradient(180deg, ${withAlpha('white', paint.buttonTopWhite)} 0%, ${withAlpha('white', 0)} 55%, ${withAlpha('black', paint.buttonBottomBlack)} 100%)`;
      surfaceButtonShadow = `inset 0 1px 1px ${withAlpha('white', 0.4 * finish)}`;
      surfaceButtonHoverShadow = `inset 0 1px 1px ${withAlpha('white', 0.6 * finish)}`;
      surfaceButtonPressShadow = `inset 0 1px 2px ${withAlpha('black', 0.3 * finish)}`;
      break;
    case 'skeuomorph':
    case 'skeuomorph-strong': {
      const bevel = surfaceStyle === 'skeuomorph-strong' ? finish * 1.5 : finish;
      const lip = surfaceStyle === 'skeuomorph-strong' ? 2 : 1;
      surfaceCardGradient = `linear-gradient(180deg, ${withAlpha('white', paint.cardTopWhite)} 0%, ${withAlpha('black', paint.cardBottomBlack)} 100%)`;
      surfaceFinishShadow = `inset 0 ${lip}px ${lip}px ${withAlpha('white', (dark ? 0.5 : 1) * bevel)}, inset 0 -${lip}px ${lip * 2}px ${withAlpha('black', (dark ? 0.9 : 0.35) * bevel)}`;
      surfaceButtonGradient = `linear-gradient(180deg, ${withAlpha('white', paint.buttonTopWhite)} 0%, ${withAlpha('black', paint.buttonBottomBlack)} 100%)`;
      surfaceButtonShadow = `inset 0 ${lip}px ${lip}px ${withAlpha('white', 0.7 * bevel)}, inset 0 -${lip}px ${lip * 2}px ${withAlpha('black', 0.6 * bevel)}`;
      surfaceButtonHoverShadow = `inset 0 ${lip}px ${lip}px ${withAlpha('white', 0.9 * bevel)}, inset 0 -${lip}px ${lip * 2}px ${withAlpha('black', 0.6 * bevel)}`;
      surfaceButtonPressShadow = `inset 0 ${lip + 1}px ${lip + 2}px ${withAlpha('black', 0.7 * bevel)}, inset 0 -1px 1px ${withAlpha('white', 0.15 * bevel)}`;
      break;
    }
  }

  const overlayColor = dark
    ? withAlpha('black', overlayOpacity)
    : withAlpha(palette.foreground, overlayOpacity * 0.82);
  // A dialog over another modal adds this lighter tint on top of the first scrim.
  const overlayNestedColor = dark
    ? withAlpha('black', overlayOpacity * 0.4)
    : withAlpha(palette.foreground, overlayOpacity * 0.82 * 0.4);
  const floatingShadow = `0 28px 72px -38px ${withAlpha(
    dark ? 'black' : palette.foreground,
    dark ? 0.68 : 0.18,
  )}, inset 0 1px 0 ${withAlpha('white', dark ? 0.14 : 0.08)}`;
  const nextProperties: Record<string, string> = {
    '--radius': config.radius,
    '--brand': normalizeThemePrimaryColor(config.primaryColor),
    '--background': palette.background,
    '--foreground': palette.foreground,
    '--card': palette.card,
    '--card-foreground': palette.cardForeground,
    '--popover': palette.popover,
    '--popover-foreground': palette.popoverForeground,
    '--primary': palette.primary,
    '--primary-foreground': palette.primaryForeground,
    '--secondary': palette.secondary,
    '--secondary-foreground': palette.secondaryForeground,
    '--accent': palette.accent,
    '--accent-foreground': palette.accentForeground,
    '--muted': palette.muted,
    '--muted-foreground': palette.mutedForeground,
    '--border': edge(palette.border),
    '--input': edge(palette.input),
    '--control-edge': edge(palette.controlEdge),
    '--ring': palette.ring,
    '--well': palette.well,
    '--well-solid': palette.well,
    '--control-top': palette.controlTop,
    '--control-bottom': palette.controlBottom,
    '--sidebar': palette.sidebar,
    '--sidebar-foreground': palette.sidebarForeground,
    '--sidebar-primary': palette.sidebarPrimary,
    '--sidebar-primary-foreground': palette.sidebarPrimaryForeground,
    '--sidebar-accent': palette.sidebarAccent,
    '--sidebar-accent-foreground': palette.sidebarAccentForeground,
    '--sidebar-border': edge(palette.sidebarBorder),
    '--sidebar-ring': palette.sidebarRing,
    '--surface-code': palette.surfaceCode,
    '--surface-code-foreground': palette.surfaceCodeForeground,
    '--signal': palette.signal,
    '--signal-foreground': palette.signalForeground,
    '--signal-text': palette.signalText,
    '--signal-soft': palette.signalSoft,
    '--chart-1': palette.chart1,
    '--chart-2': palette.chart2,
    '--chart-3': palette.chart3,
    '--chart-4': palette.chart4,
    '--chart-5': palette.chart5,
    '--success': palette.success,
    '--success-foreground': palette.successForeground,
    '--success-text': palette.successText,
    '--warning': palette.warning,
    '--warning-foreground': palette.warningForeground,
    '--warning-text': palette.warningText,
    '--info': palette.info,
    '--info-foreground': palette.infoForeground,
    '--info-text': palette.infoText,
    '--destructive': palette.destructive,
    '--destructive-foreground': palette.destructiveForeground,
    '--destructive-text': palette.destructiveText,
    // The page layers above the body: clear under a pattern (the body paints the colour and the
    // pattern over it), else the page colour at Page background opacity.
    '--background-layer':
      nextPattern === 'none' ? withAlpha(palette.background, config.bgOpacity ?? 1) : 'transparent',
    '--app-font-family': withMetricFallback(config.fontFamily),
    // Headings read it with the UI face as the fallback; `initial` keeps a scope from inheriting
    // a heading face its own theme does not name.
    '--app-heading-font-family': config.headingFontFamily || 'initial',
    // Figures in prose; data keeps lining tabular figures (`[data-numeric]`).
    '--app-figures': FIGURES[config.figures ?? 'auto'],
    // State light: Toggles and Tabs that follow the theme light their LED beside the fill.
    '--state-led': config.stateLight === 'both' ? '1' : '0',
    // In rem, so the type scale keeps following the reader's browser text size.
    '--app-font-size': `${Number((config.fontSize / 16).toFixed(4))}rem`,
    '--app-font-weight': String(config.fontWeight ?? 400),
    '--app-line-height': String(config.lineHeight ?? 1.5),
    '--app-letter-spacing': `${config.letterSpacing ?? 0}px`,
    '--surface-padding': `${config.surfacePadding}px`,
    '--section-gap': `${config.sectionGap}px`,
    '--item-gap': `${config.itemGap}px`,
    '--control-height': `${controlHeight}px`,
    '--control-height-sm': `${controlHeightSm}px`,
    '--control-height-lg': `${controlHeightLg}px`,
    '--border-size': `${clamp(config.borderWidth ?? defaultTheme.borderWidth, 0, 4)}px`,
    '--border-style': config.borderStyle ?? 'solid',
    '--border-strength': String(borderStrength),
    '--border-angle': `${config.borderAngle ?? defaultTheme.borderAngle}deg`,
    // The gradient and split paint end on the hairline's neutral unless the theme names a second
    // color, so they read apart from the primary even when it is a grey.
    '--border-accent': config.borderAccentColor
      ? normalizeThemeColor(config.borderAccentColor)
      : 'var(--border)',
    '--border-intensity': String(clamp(config.borderIntensity ?? 0.8, 0, 1)),
    '--surface-shadow': SHADOW_PRESETS[config.shadow],
    '--shadow-color': shadowColor,
    '--shadow-opacity': String(shadowOpacity),
    // Fine control over the Depth drop, relative to the soft preset (10 px, 30 px, 12 %).
    '--shadow-y-scale': String(Number((shadowOffset / 10).toFixed(3))),
    '--shadow-blur-scale': String(Number((shadowBlur / 30).toFixed(3))),
    '--shadow-alpha-scale': String(Number((shadowOpacity / 0.12).toFixed(3))),
    '--surface-tint-strength': String(surfaceTintStrength),
    '--surface-border-contrast': String(surfaceBorderContrast),
    ...themeMotionCssVars(config),
    '--animation-transform-origin': config.animationTransformOrigin ?? 'center center',
    '--interaction-transform-origin': config.interactionTransformOrigin ?? 'center center',
    '--focus-ring-width': `${focusRingWidth}px`,
    '--focus-ring-opacity': String(focusRingOpacity),
    '--focus-ring-color': focusColor,
    '--focus-ring-shadow': `0 0 0 ${focusRingWidth}px ${focusColor}`,
    '--disabled-opacity': String(
      clamp(config.disabledOpacity ?? defaultTheme.disabledOpacity, 0.1, 1),
    ),
    '--track-strength': String(clamp(config.trackStrength ?? defaultTheme.trackStrength, 0, 2)),
    '--backdrop-blur': `${config.backdropBlur ?? 0}px`,
    // A frosted panel needs something to show: the blur turns modal panels up to a fifth more
    // see-through at 40 px, so the control paints the open dialog, not only what hides behind it.
    '--backdrop-frost': String(
      Number((1 - 0.2 * clamp((config.backdropBlur ?? 0) / 40, 0, 1)).toFixed(3)),
    ),
    '--bg-opacity': String(config.bgOpacity ?? 1),
    '--pattern-bg': patternLayer.image,
    '--pattern-bg-image': patternLayer.image,
    '--pattern-bg-size': patternLayer.size,
    '--pattern-bg-position': patternLayer.position,
    '--pattern-bg-repeat': patternLayer.repeat,
    '--pattern-opacity': String(config.patternOpacity ?? 0.2),
    '--slider-track-size': `${sliderTrackSize}px`,
    '--slider-thumb-width': sliderThumbTokens.width,
    '--slider-thumb-height': sliderThumbTokens.height,
    '--slider-thumb-radius': sliderThumbTokens.radius,
    '--slider-thumb-border-width': sliderThumbTokens.borderWidth,
    '--slider-thumb-adornment-width': sliderThumbTokens.adornmentWidth,
    '--slider-thumb-adornment-height': sliderThumbTokens.adornmentHeight,
    '--slider-thumb-adornment-radius': sliderThumbTokens.adornmentRadius,
    '--slider-thumb-adornment-bg': sliderThumbTokens.adornmentBackground,
    '--slider-thumb-adornment-shadow': sliderThumbTokens.adornmentShadow,
    '--slider-elasticity': config.sliderElasticity ? '1' : '0',
    '--slider-handler-style': config.sliderHandlerStyle ?? 'default',
    '--overlay-color': overlayColor,
    '--overlay-nested-color': overlayNestedColor,
    '--overlay-blur': `${config.overlayBlur ?? defaultTheme.overlayBlur}px`,
    '--floating-opacity': String(floatingOpacity),
    '--floating-blur': `${config.floatingBlur ?? defaultTheme.floatingBlur}px`,
    '--floating-background': `color-mix(in oklab, ${palette.popover} ${Math.round(floatingOpacity * 100)}%, transparent)`,
    '--floating-border': surfaceBorderColor,
    '--floating-shadow': floatingShadow,
    '--surface-elevated': `color-mix(in oklab, ${palette.card} ${Math.round(92 - surfaceTintStrength * 16)}%, ${surfaceAccent})`,
    '--surface-panel': `color-mix(in oklab, ${palette.card} ${Math.round(82 - surfaceTintStrength * 12)}%, ${palette.accent})`,
    '--surface-overlay': `color-mix(in oklab, ${palette.background} ${Math.round(floatingOpacity * 100)}%, transparent)`,
    '--surface-overlay-strong': `color-mix(in oklab, ${palette.background} ${Math.round(Math.min(0.99, floatingOpacity + 0.04) * 100)}%, transparent)`,
    '--surface-border-strong': surfaceBorderColor,
    '--surface-card-gradient': surfaceCardGradient,
    '--surface-finish-shadow': surfaceFinishShadow,
    '--card-header-style': cardHeaderStyle,
    '--card-header-tint-strength': String(cardHeaderTintStrength),
    '--card-header-background': 'var(--surface-elevated)',
    '--card-header-gradient': cardHeaderGradient,
    '--surface-button-gradient': surfaceButtonGradient,
    '--surface-button-shadow': surfaceButtonShadow,
    '--surface-button-shadow-hover': surfaceButtonHoverShadow,
    '--surface-button-shadow-press': surfaceButtonPressShadow,
  };

  Object.assign(nextProperties, instrumentTokens(config, resolvedAppearance));

  return {
    properties: nextProperties,
    dataset: {
      pattern: nextPattern,
      // The stage's well fades with Page background opacity only below 100 %.
      pageOpacity: (config.bgOpacity ?? 1) < 1 ? 'partial' : 'full',
      borderTreatment: config.borderTreatment ?? 'plain',
      sliderHandlerStyle,
      scrollbarStyle: config.scrollbarStyle || 'default',
      scrollBehavior: config.scrollBehavior || 'default',
      themeMaterial: config.material,
      themeContrast: config.contrast,
    },
    appearance: resolvedAppearance,
  };
}
