import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';

import {
  dispatchAnimation,
  killEngineTweens,
  useAnimationEngine,
  useEngineRuntimes,
  type AnimationEngine,
} from '@/lib/animation';
import { cn } from '@/lib/utils';
import type { Motion, MotionPreference } from '@/lib/animation/motion';
import { withMotionStyle } from '@/lib/animation/motion-style';
import { t } from '../../lib/i18n';

const skeletonVariants = cva('', {
  variants: {
    variant: {
      default: '',
      contrast:
        '[--skeleton-base:color-mix(in_oklab,var(--foreground)_18%,var(--background))] [--skeleton-noise:color-mix(in_oklab,var(--foreground)_34%,transparent)]',
    },
  },
  defaultVariants: {
    variant: 'default',
  },
});

export type SkeletonAnimation = 'shimmer' | 'noise' | 'solid';
export type SkeletonShape = 'block' | 'circle' | 'text';

type SkeletonLength = React.CSSProperties['width'];

export interface SkeletonProps
  extends React.ComponentProps<'div'>, VariantProps<typeof skeletonVariants> {
  /** Root element used by inline loading content. */
  as?: 'div' | 'span';
  /** Shows the placeholder. Defaults to true when the component has no children. */
  loading?: boolean;
  /** Shimmer is the default. Use noise for the pixel texture or solid for static placeholders. */
  animation?: SkeletonAnimation;
  /** Preset radius for the bone. `block` inherits, `circle` uses the full radius. */
  shape?: SkeletonShape;
  /** Explicit width for a standalone bone. `className` and `style` remain available. */
  width?: SkeletonLength;
  /** Explicit height for a standalone bone. `className` and `style` remain available. */
  height?: SkeletonLength;
  /** Horizontal offset for an absolutely positioned bone. */
  x?: SkeletonLength;
  /** Vertical offset for an absolutely positioned bone. */
  y?: SkeletonLength;
  /** Pixel size for the generated noise cells. */
  noiseCellSize?: number;
  /** Fraction of available pixels that render as noise. */
  noiseDensity?: number;
  /** Explicit cell count. Overrides density after the element is measured. */
  noiseCellCount?: number;
  /** Upper bound for rendered noise cells. */
  maxNoiseCells?: number;
  /** Duration of one stepped noise cycle. */
  noiseDurationMs?: number;
  /** Maximum delay between noise cells. */
  noiseStaggerMs?: number;
  /** Maximum opacity of a generated noise cell. */
  noiseOpacity?: number;
  /** Duration for dissolving noise and revealing wrapped content. */
  revealDurationMs?: number;
  /** Hides wrapped content from sight and assistive tech while loading. */
  hideContentWhileLoading?: boolean;
  /** Announces a wrapped loading region. Standalone bones remain decorative. */
  label?: React.ReactNode;
  /** Respects the app animation preference while resolving reduce-motion. */
  animationEngine?: AnimationEngine;
  /** This instance's motion: a preset name, a partial config, or `false` for none. */
  motion?: MotionPreference;
}

/**
 * A named loading boundary with a structural fixture. Keep the fixture in the
 * same layout as the resolved content so loading never changes the page shape.
 */
export interface SkeletonBoundaryProps
  extends Omit<React.ComponentProps<'div'>, 'children'>, VariantProps<typeof skeletonVariants> {
  /** Stable identifier for inspection, tests, and loading telemetry. */
  name: string;
  /** Controls whether the fixture or resolved content renders. */
  loading: boolean;
  /** Structural loading layout built from `Skeleton` bones when data is unavailable. */
  fixture?: React.ReactNode;
  /** Capture visible shapes from resolved content while loading when no fixture is supplied. */
  capture?: boolean;
  /** Shimmer is the default. Use noise for the pixel texture or solid for static placeholders. */
  animation?: SkeletonAnimation;
  /** Maximum number of automatically captured bones. Values above 48 clamp to 48. */
  maxCapturedBones?: number;
  /** Pixel size for automatically captured noise bones. */
  noiseCellSize?: number;
  /** Density for automatically captured noise bones. */
  noiseDensity?: number;
  /** Upper bound for noise cells in each automatically captured bone. */
  maxNoiseCells?: number;
  /** Duration for dissolving the loading layer. */
  revealDurationMs?: number;
  /** Respects the app animation preference while resolving reduce-motion. */
  animationEngine?: AnimationEngine;
  /** This instance's motion: a preset name, a partial config, or `false` for none. */
  motion?: MotionPreference;
  /** Resolved content with the same outer geometry as the fixture. */
  children: React.ReactNode;
  /** Accessible status text. Defaults to `Loading {name}`. */
  label?: React.ReactNode;
  /** Class forwarded to the fixture slot. */
  fixtureClassName?: string;
  /** Inline style forwarded to the fixture slot. */
  fixtureStyle?: React.CSSProperties;
  /** Extends the shared resolved-content layout while bones are captured. */
  captureClassName?: string;
  /** Extends the shared resolved-content style while bones are captured. */
  captureStyle?: React.CSSProperties;
  /** Class shared by captured and resolved content. */
  contentClassName?: string;
  /** Inline style shared by captured and resolved content. */
  contentStyle?: React.CSSProperties;
}

type CaptureBone = {
  kind: 'control' | 'surface' | 'text';
  key: string;
  x: number;
  y: number;
  width: number;
  height: number;
  borderRadius: string;
};

type CaptureResult = {
  bones: CaptureBone[];
  truncated: boolean;
};

type NoiseSurfaceProps = {
  active: boolean;
  as?: 'div' | 'span';
  animation: SkeletonAnimation;
  animationEngine: AnimationEngine;
  ariaBusy?: boolean;
  ariaHidden?: React.AriaAttributes['aria-hidden'];
  bones?: CaptureBone[];
  className?: string;
  height?: SkeletonLength;
  htmlProps?: Omit<React.ComponentProps<'div'>, 'children' | 'className' | 'style'> & {
    [key: `data-${string}`]: string | undefined;
  };
  loading?: boolean;
  maxNoiseCells: number;
  motionEnabled: boolean;
  noiseCellCount?: number;
  noiseCellSize: number;
  noiseDensity: number;
  noiseDurationMs: number;
  noiseOpacity: number;
  noiseStaggerMs: number;
  transitionPhase?: RevealPhase;
  revealDurationMs: number;
  rootRef?: React.RefObject<HTMLElement | null>;
  shape: SkeletonShape;
  slot?: string;
  style?: React.CSSProperties;
  width?: SkeletonLength;
  x?: SkeletonLength;
  y?: SkeletonLength;
  children?: React.ReactNode;
};

const DEFAULT_MAX_CAPTURED_BONES = 24;
const MAX_CAPTURED_BONES = 48;
const DEFAULT_MAX_NOISE_CELLS = 32;
const DEFAULT_NOISE_CELL_SIZE = 6;
const DEFAULT_NOISE_DENSITY = 0.38;
const DEFAULT_NOISE_DURATION_MS = 1200;
const DEFAULT_REVEAL_DURATION_MS = 200;

const DEFAULT_CAPTURE_LEAF_TAGS = new Set([
  'p',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'li',
  'td',
  'th',
]);

const CAPTURE_CONTROL_SELECTOR = [
  'button',
  'input',
  'textarea',
  'select',
  'img',
  'video',
  'canvas',
  'svg',
  '[role="img"]',
  '[data-skeleton-bone]',
].join(',');

type RevealPhase = 'idle' | 'prepare' | 'reveal';

const SkeletonTransitionContext = React.createContext<RevealPhase>('idle');

function clamp(value: number, minimum: number, maximum: number) {
  return Math.min(maximum, Math.max(minimum, value));
}

function normalizeNumber(
  value: number | undefined,
  fallback: number,
  minimum: number,
  maximum: number,
) {
  if (!Number.isFinite(value)) {
    return fallback;
  }

  return clamp(Math.round(value ?? fallback), minimum, maximum);
}

function pseudoRandom(seed: number) {
  const value = Math.sin(seed) * 43758.5453123;
  return value - Math.floor(value);
}

function hashString(value: string) {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function PixelNoiseCanvas({
  active,
  bones,
  cellCount,
  cellSize,
  density,
  maxCells,
  noiseOpacity,
}: {
  active: boolean;
  bones?: CaptureBone[];
  cellCount?: number;
  cellSize: number;
  density: number;
  maxCells: number;
  noiseOpacity: number;
}) {
  const canvasRef = React.useRef<HTMLCanvasElement>(null);
  const instanceId = React.useId();
  const seed = React.useMemo(() => hashString(instanceId), [instanceId]);

  React.useLayoutEffect(() => {
    const canvas = canvasRef.current;
    if (!active || !canvas) {
      return;
    }

    let frameId: number | null = null;
    const draw = () => {
      frameId = null;
      const bounds = canvas.getBoundingClientRect();
      if (bounds.width < 1 || bounds.height < 1) {
        return;
      }

      const workBudget = Math.max(256, maxCells * 2048);
      const requestedColumns = Math.max(1, Math.ceil(bounds.width / cellSize));
      const requestedRows = Math.max(1, Math.ceil(bounds.height / cellSize));
      const scale = Math.max(1, Math.sqrt((requestedColumns * requestedRows) / workBudget));
      const columns = Math.max(1, Math.ceil(requestedColumns / scale));
      const rows = Math.max(1, Math.ceil(requestedRows / scale));
      const capacity = columns * rows;
      const strongPixelCount = clamp(Math.round(cellCount ?? capacity * density), 1, capacity);
      const strongPixelRatio = strongPixelCount / capacity;

      canvas.width = columns;
      canvas.height = rows;
      canvas.dataset.noiseColumns = String(columns);
      canvas.dataset.noiseRows = String(rows);
      canvas.dataset.noisePixels = String(capacity);

      if (typeof CanvasRenderingContext2D === 'undefined') {
        return;
      }

      const context = canvas.getContext('2d', { alpha: true, willReadFrequently: true });
      if (!context) {
        return;
      }

      const computedStyle = window.getComputedStyle(canvas);
      const resolvedNoise = computedStyle.color;
      const resolvedBase = computedStyle.borderTopColor;
      context.clearRect(0, 0, columns, rows);

      context.fillStyle = resolvedBase;
      context.fillRect(0, 0, 1, 1);
      const sampledBase = Array.from(context.getImageData(0, 0, 1, 1).data);
      context.fillStyle = resolvedNoise;
      context.fillRect(0, 0, 1, 1);
      const sampledNoise = Array.from(context.getImageData(0, 0, 1, 1).data);
      const image = context.createImageData(columns, rows);
      const rasterBones = bones?.map((bone) => {
        const parsedRadius = Number.parseFloat(bone.borderRadius);
        const radius =
          bone.borderRadius === '50%'
            ? Math.min(bone.width, bone.height) / 2
            : Number.isFinite(parsedRadius)
              ? parsedRadius
              : Math.min(8, bone.width / 2, bone.height / 2);
        return {
          bottom: bone.y + bone.height,
          left: bone.x,
          radius,
          right: bone.x + bone.width,
          top: bone.y,
        };
      });
      const isInsideBone = (x: number, y: number) => {
        if (!rasterBones) {
          return true;
        }

        return rasterBones.some((bone) => {
          if (x < bone.left || x > bone.right || y < bone.top || y > bone.bottom) {
            return false;
          }

          if (bone.radius <= 0) {
            return true;
          }

          const innerLeft = bone.left + bone.radius;
          const innerRight = bone.right - bone.radius;
          const innerTop = bone.top + bone.radius;
          const innerBottom = bone.bottom - bone.radius;
          if (x >= innerLeft && x <= innerRight) {
            return true;
          }
          if (y >= innerTop && y <= innerBottom) {
            return true;
          }

          const centerX = x < innerLeft ? innerLeft : innerRight;
          const centerY = y < innerTop ? innerTop : innerBottom;
          const deltaX = x - centerX;
          const deltaY = y - centerY;
          return deltaX * deltaX + deltaY * deltaY <= bone.radius * bone.radius;
        });
      };

      for (let index = 0; index < capacity; index += 1) {
        const column = index % columns;
        const row = Math.floor(index / columns);
        const x = ((column + 0.5) / columns) * bounds.width;
        const y = ((row + 0.5) / rows) * bounds.height;
        if (!isInsideBone(x, y)) {
          continue;
        }

        const random = pseudoRandom(seed + index * 19.19 + columns * 7.13 + rows * 3.17);
        const variation = pseudoRandom(seed + index * 31.71 + 5.93);
        const strong = random <= strongPixelRatio;
        const mix = noiseOpacity * (strong ? 0.28 + variation * 0.34 : 0.04 + variation * 0.08);
        const offset = index * 4;
        image.data[offset] = Math.round(
          (sampledBase[0] ?? 0) * (1 - mix) + (sampledNoise[0] ?? 0) * mix,
        );
        image.data[offset + 1] = Math.round(
          (sampledBase[1] ?? 0) * (1 - mix) + (sampledNoise[1] ?? 0) * mix,
        );
        image.data[offset + 2] = Math.round(
          (sampledBase[2] ?? 0) * (1 - mix) + (sampledNoise[2] ?? 0) * mix,
        );
        image.data[offset + 3] = 255;
      }

      context.putImageData(image, 0, 0);
    };
    const scheduleDraw = () => {
      if (frameId === null) {
        frameId = window.requestAnimationFrame(draw);
      }
    };

    draw();

    const resizeObserver =
      typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(scheduleDraw);
    resizeObserver?.observe(canvas);
    const themeObserver = new MutationObserver(scheduleDraw);
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class', 'style'],
    });

    return () => {
      resizeObserver?.disconnect();
      themeObserver.disconnect();
      if (frameId !== null) {
        window.cancelAnimationFrame(frameId);
      }
    };
  }, [active, bones, cellCount, cellSize, density, maxCells, noiseOpacity, seed]);

  return (
    <canvas
      ref={canvasRef}
      data-slot="skeleton-noise-canvas"
      data-renderer="canvas"
      data-coverage={bones === undefined ? 'full' : 'bones'}
      data-noise-cell-count={cellCount}
      data-noise-density={density}
      className="ui-skeleton-noise-canvas"
      aria-hidden="true"
    />
  );
}

function useRevealPhase({
  enabled,
  loading,
  revealDurationMs,
  revealTailMs = 0,
}: {
  enabled: boolean;
  loading: boolean;
  revealDurationMs: number;
  revealTailMs?: number;
}) {
  const [phase, setPhase] = React.useState<RevealPhase>('idle');
  const previousLoadingRef = React.useRef(loading);

  React.useLayoutEffect(() => {
    const wasLoading = previousLoadingRef.current;
    previousLoadingRef.current = loading;

    if (loading) {
      setPhase('idle');
      return;
    }

    if (!wasLoading || !enabled) {
      setPhase('idle');
      return;
    }

    setPhase('prepare');
    let timeout: number | null = null;
    const frameId = window.requestAnimationFrame(() => {
      setPhase('reveal');
      timeout = window.setTimeout(() => setPhase('idle'), revealDurationMs + revealTailMs);
    });

    return () => {
      window.cancelAnimationFrame(frameId);
      if (timeout !== null) {
        window.clearTimeout(timeout);
      }
    };
  }, [enabled, loading, revealDurationMs, revealTailMs]);

  return phase;
}

/**
 * Reveal through the selected engine: the loading layer fades out on the shared ease-out while
 * the content is already in place underneath. Reduced motion and `solid` skip the fade.
 */
function useRevealMotion({
  animatePixels,
  animationEngine,
  timing,
  enabled,
  phase,
  revealDurationMs,
  rootRef,
}: {
  animatePixels: boolean;
  animationEngine: AnimationEngine;
  timing: Motion;
  enabled: boolean;
  phase: RevealPhase;
  revealDurationMs: number;
  rootRef: React.RefObject<HTMLElement | null>;
}) {
  const runtimes = useEngineRuntimes(enabled ? animationEngine : 'css', timing);

  React.useLayoutEffect(() => {
    if (!enabled || !animatePixels || !rootRef.current) return;

    const root = rootRef.current;
    const overlaySelector =
      root.dataset.slot === 'skeleton-boundary'
        ? ':scope > [data-slot="skeleton-capture-overlay"] > [data-slot="skeleton-capture-fill"] > .ui-skeleton-noise, :scope > [data-slot="skeleton-capture-overlay"] > [data-slot="skeleton-capture-fill"] > .ui-skeleton-solid'
        : ':scope > .ui-skeleton-noise, :scope > .ui-skeleton-solid';
    const overlays = Array.from(root.querySelectorAll<HTMLElement>(overlaySelector));
    const reset = () => {
      killEngineTweens(runtimes, ...overlays);
      for (const overlay of overlays) {
        overlay.style.removeProperty('opacity');
        overlay.style.removeProperty('transition');
      }
    };

    if (phase !== 'reveal') {
      reset();
      return;
    }

    dispatchAnimation(
      animationEngine,
      runtimes,
      overlays.map((element) => ({ element, props: { opacity: 0 } })),
      { duration: revealDurationMs, ease: 'ease-out' },
    );
    return reset;
  }, [animatePixels, animationEngine, enabled, phase, revealDurationMs, rootRef, runtimes]);
}

function NoiseSurface({
  active,
  as: Root = 'div',
  animation,
  animationEngine,
  ariaBusy,
  ariaHidden,
  bones,
  children,
  className,
  height,
  htmlProps,
  loading,
  maxNoiseCells,
  motionEnabled,
  noiseCellCount,
  noiseCellSize,
  noiseDensity,
  noiseDurationMs,
  noiseOpacity,
  transitionPhase = 'idle',
  revealDurationMs,
  rootRef: forwardedRootRef,
  shape,
  slot = 'skeleton',
  style,
  width,
  x,
  y,
}: NoiseSurfaceProps) {
  const localRootRef = React.useRef<HTMLElement>(null);
  const rootRef = forwardedRootRef ?? localRootRef;
  const hasPosition = x !== undefined || y !== undefined;

  return (
    <Root
      ref={rootRef as React.Ref<HTMLDivElement & HTMLSpanElement>}
      data-slot={slot}
      data-animation={animation}
      data-animation-engine={animationEngine}
      data-loading={loading}
      data-motion={motionEnabled ? 'enabled' : 'disabled'}
      data-noise-visible={active || undefined}
      data-render-mode={active && animation === 'noise' ? 'noise' : 'none'}
      data-shape={shape}
      data-transition={transitionPhase === 'reveal' ? 'reveal' : undefined}
      data-transition-phase={transitionPhase === 'idle' ? undefined : transitionPhase}
      className={cn('ui-skeleton', className)}
      aria-busy={ariaBusy}
      aria-hidden={ariaHidden}
      style={
        {
          '--skeleton-noise-duration': `${noiseDurationMs}ms`,
          '--skeleton-reveal-duration': `${revealDurationMs}ms`,
          '--skeleton-noise-opacity': noiseOpacity,
          height,
          insetInlineStart: x,
          position: hasPosition ? 'absolute' : undefined,
          top: y,
          width,
          ...style,
        } as React.CSSProperties
      }
      {...htmlProps}
    >
      {children}
      {active && animation === 'noise' ? (
        <div className="ui-skeleton-noise" aria-hidden="true">
          <PixelNoiseCanvas
            active
            bones={bones}
            cellCount={noiseCellCount}
            cellSize={noiseCellSize}
            density={noiseDensity}
            maxCells={maxNoiseCells}
            noiseOpacity={noiseOpacity}
          />
        </div>
      ) : null}
      {active && animation !== 'noise'
        ? (bones?.length ? bones : [null]).map((bone) => (
            <div
              key={bone?.key ?? 'fill'}
              className="ui-skeleton-solid overflow-hidden rounded-[inherit]"
              aria-hidden="true"
              style={
                bone
                  ? {
                      inset: 'auto',
                      left: bone.x,
                      top: bone.y,
                      width: bone.width,
                      height: bone.height,
                      borderRadius: bone.borderRadius,
                    }
                  : undefined
              }
            >
              {animation === 'shimmer' && motionEnabled ? (
                <span
                  data-slot="skeleton-shimmer"
                  className="absolute inset-y-0 left-0 w-1/2 animate-[ui-skeleton-shimmer_1.6s_var(--motion-ease-out)_infinite] bg-linear-to-r from-transparent via-foreground/6 to-transparent motion-reduce:hidden"
                />
              ) : null}
            </div>
          ))
        : null}
    </Root>
  );
}

function roundGeometry(value: number) {
  return Math.round(value * 100) / 100;
}

function hasOpaqueSurface(style: CSSStyleDeclaration) {
  const background = style.backgroundColor.trim();
  const hasBackground =
    background !== '' &&
    background !== 'transparent' &&
    background !== 'rgba(0, 0, 0, 0)' &&
    !background.endsWith('/ 0)');
  const hasRoundedBorder =
    Number.parseFloat(style.borderTopWidth) > 0 &&
    Number.parseFloat(style.borderTopLeftRadius) > 0 &&
    style.borderTopColor !== 'transparent' &&
    style.borderTopColor !== 'rgba(0, 0, 0, 0)';

  return style.backgroundImage !== 'none' || hasBackground || hasRoundedBorder;
}

function hasUsableBounds(bounds: Pick<DOMRect, 'height' | 'width'>) {
  return bounds.width >= 4 && bounds.height >= 4;
}

function getCaptureRadius(style: CSSStyleDeclaration, kind: CaptureBone['kind']) {
  if (kind === 'text') {
    return 'var(--radius-sm)';
  }

  return style.borderRadius === '0px' ? 'var(--radius-sm)' : style.borderRadius;
}

function toCaptureBone({
  bounds,
  key,
  kind,
  rootBounds,
  style,
}: {
  bounds: Pick<DOMRect, 'height' | 'left' | 'top' | 'width'>;
  key: string;
  kind: CaptureBone['kind'];
  rootBounds: Pick<DOMRect, 'left' | 'top'>;
  style: CSSStyleDeclaration;
}): CaptureBone | null {
  if (!hasUsableBounds(bounds)) {
    return null;
  }

  return {
    key,
    kind,
    x: roundGeometry(bounds.left - rootBounds.left),
    y: roundGeometry(bounds.top - rootBounds.top),
    width: roundGeometry(bounds.width),
    height: roundGeometry(bounds.height),
    borderRadius: getCaptureRadius(style, kind),
  };
}

function getTextLineBounds(element: HTMLElement, style: CSSStyleDeclaration) {
  const range = document.createRange();
  range.selectNodeContents(element);
  const rects = Array.from(range.getClientRects())
    .filter((rect) => rect.width >= 1 && rect.height >= 1)
    .sort((left, right) => left.top - right.top || left.left - right.left);

  if (rects.length === 0) {
    return [];
  }

  const parsedLineHeight = Number.parseFloat(style.lineHeight);
  const parsedFontSize = Number.parseFloat(style.fontSize);
  const lineHeight = Number.isFinite(parsedLineHeight)
    ? parsedLineHeight
    : Number.isFinite(parsedFontSize)
      ? parsedFontSize * 1.2
      : Math.max(...rects.map((rect) => rect.height));
  const lines: Array<{ bottom: number; left: number; right: number; top: number }> = [];

  for (const rect of rects) {
    const center = rect.top + rect.height / 2;
    const matchingLine = lines.find((line) => {
      const lineCenter = line.top + (line.bottom - line.top) / 2;
      return Math.abs(lineCenter - center) <= Math.max(2, lineHeight * 0.35);
    });

    if (matchingLine) {
      matchingLine.left = Math.min(matchingLine.left, rect.left);
      matchingLine.right = Math.max(matchingLine.right, rect.right);
      matchingLine.top = Math.min(matchingLine.top, rect.top);
      matchingLine.bottom = Math.max(matchingLine.bottom, rect.bottom);
    } else {
      lines.push({ bottom: rect.bottom, left: rect.left, right: rect.right, top: rect.top });
    }
  }

  const elementBounds = element.getBoundingClientRect();
  return lines.map((line) => {
    const visualHeight = line.bottom - line.top;
    const resolvedHeight = Math.min(elementBounds.height, Math.max(visualHeight, lineHeight));
    const centeredTop = line.top + visualHeight / 2 - resolvedHeight / 2;
    const maximumTop = elementBounds.bottom - resolvedHeight;
    const top = Math.min(Math.max(centeredTop, elementBounds.top), maximumTop);

    return {
      height: resolvedHeight,
      left: line.left,
      top,
      width: line.right - line.left,
    };
  });
}

function isIgnoredCaptureElement(element: Element) {
  return Boolean(
    element.closest(
      '[data-skeleton-capture-ignore], [data-slot="skeleton-capture-overlay"], [data-slot="skeleton-fixture"], .sr-only',
    ),
  );
}

function isVisibleCaptureElement(element: HTMLElement) {
  const style = window.getComputedStyle(element);
  return (
    style.display !== 'none' &&
    style.visibility !== 'hidden' &&
    Number.parseFloat(style.opacity || '1') > 0
  );
}

function captureBones(
  captureRoot: HTMLElement,
  positioningRoot: HTMLElement,
  maxCapturedBones: number,
): CaptureResult {
  const rootBounds = positioningRoot.getBoundingClientRect();

  if (rootBounds.width <= 0 || rootBounds.height <= 0) {
    return { bones: [], truncated: false };
  }

  const positioningStyle = window.getComputedStyle(positioningRoot);
  const borderLeft = Number.parseFloat(positioningStyle.borderLeftWidth || '0');
  const borderTop = Number.parseFloat(positioningStyle.borderTopWidth || '0');
  const overlayOrigin = {
    left: rootBounds.left + (Number.isFinite(borderLeft) ? borderLeft : 0),
    top: rootBounds.top + (Number.isFinite(borderTop) ? borderTop : 0),
  };

  const bones: CaptureBone[] = [];
  let captureIndex = 0;
  const addBone = (bone: CaptureBone | null) => {
    if (!bone) {
      return false;
    }

    if (bones.length >= maxCapturedBones) {
      return true;
    }

    bones.push(bone);
    return false;
  };

  const walk = (element: HTMLElement): boolean => {
    if (isIgnoredCaptureElement(element) || !isVisibleCaptureElement(element)) {
      return false;
    }

    const style = window.getComputedStyle(element);
    const tag = element.tagName.toLowerCase();
    const children = Array.from(element.children).filter(
      (child): child is HTMLElement =>
        child instanceof HTMLElement && isVisibleCaptureElement(child),
    );
    const isControl = element.matches(CAPTURE_CONTROL_SELECTOR);
    const hasText = (element.textContent?.trim().length ?? 0) > 0;
    const isTextLeaf = DEFAULT_CAPTURE_LEAF_TAGS.has(tag) || (children.length === 0 && hasText);
    const hasSurface = hasOpaqueSurface(style);

    if (isControl || (isTextLeaf && hasSurface)) {
      const kind: CaptureBone['kind'] = isControl ? 'control' : 'surface';
      const bone = toCaptureBone({
        bounds: element.getBoundingClientRect(),
        key: `${kind}-${tag}-${captureIndex}`,
        kind,
        rootBounds: overlayOrigin,
        style,
      });
      captureIndex += 1;
      return addBone(bone);
    }

    if (isTextLeaf) {
      const textLines = getTextLineBounds(element, style);
      const lineBounds = textLines.length > 0 ? textLines : [element.getBoundingClientRect()];

      for (const [lineIndex, bounds] of lineBounds.entries()) {
        const bone = toCaptureBone({
          bounds,
          key: `text-${tag}-${captureIndex}-${lineIndex}`,
          kind: 'text',
          rootBounds: overlayOrigin,
          style,
        });

        if (addBone(bone)) {
          return true;
        }
      }
      captureIndex += 1;
      return false;
    }

    if (hasSurface) {
      const bone = toCaptureBone({
        bounds: element.getBoundingClientRect(),
        key: `surface-${tag}-${captureIndex}`,
        kind: 'surface',
        rootBounds: overlayOrigin,
        style,
      });
      captureIndex += 1;
      if (addBone(bone)) {
        return true;
      }
    }

    return children.some((child) => walk(child));
  };

  const truncated = Array.from(captureRoot.children).some(
    (child) => child instanceof HTMLElement && walk(child),
  );

  return { bones, truncated };
}

function hasSameBones(current: CaptureBone[], next: CaptureBone[]) {
  return (
    current.length === next.length &&
    current.every(
      (bone, index) =>
        bone.key === next[index]?.key &&
        bone.kind === next[index]?.kind &&
        bone.x === next[index]?.x &&
        bone.y === next[index]?.y &&
        bone.width === next[index]?.width &&
        bone.height === next[index]?.height &&
        bone.borderRadius === next[index]?.borderRadius,
    )
  );
}

function Skeleton({
  animation = 'shimmer',
  animationEngine,
  motion,
  as = 'div',
  children,
  className,
  height,
  hideContentWhileLoading = true,
  label,
  loading,
  maxNoiseCells = DEFAULT_MAX_NOISE_CELLS,
  noiseCellCount,
  noiseCellSize = DEFAULT_NOISE_CELL_SIZE,
  noiseDensity = DEFAULT_NOISE_DENSITY,
  noiseDurationMs = DEFAULT_NOISE_DURATION_MS,
  noiseOpacity = 0.76,
  noiseStaggerMs = 180,
  revealDurationMs = DEFAULT_REVEAL_DURATION_MS,
  shape = 'block',
  style,
  variant = 'default',
  width,
  x,
  y,
  'aria-hidden': ariaHidden,
  ...props
}: SkeletonProps) {
  const rootRef = React.useRef<HTMLElement>(null);
  const inheritedRevealPhase = React.useContext(SkeletonTransitionContext);
  const Content = as === 'span' ? 'span' : 'div';
  const hasChildren = children !== undefined && children !== null;
  const isLoading = loading ?? !hasChildren;
  const {
    effectiveAnimationEngine,
    reduceMotion,
    motion: timing,
    motionStyle,
  } = useAnimationEngine(animationEngine, {
    motion,
    loadOptionalRuntime: false,
  });
  const motionEnabled = animation !== 'solid' && !reduceMotion;
  const normalizedRevealDuration = normalizeNumber(
    revealDurationMs,
    DEFAULT_REVEAL_DURATION_MS,
    0,
    600,
  );
  const localRevealPhase = useRevealPhase({
    enabled:
      (hasChildren || loading !== undefined) && motionEnabled && normalizedRevealDuration > 0,
    loading: isLoading,
    revealDurationMs: normalizedRevealDuration,
    revealTailMs: 0,
  });
  const revealPhase = inheritedRevealPhase === 'idle' ? localRevealPhase : inheritedRevealPhase;
  const revealing = revealPhase !== 'idle';
  const noiseVisible = isLoading || revealing;
  const hasSemanticLabel =
    props.role !== undefined ||
    props['aria-label'] !== undefined ||
    props['aria-labelledby'] !== undefined;
  const resolvedAriaHidden = ariaHidden ?? (!hasChildren && !hasSemanticLabel ? true : undefined);

  useRevealMotion({
    animatePixels: true,
    animationEngine: effectiveAnimationEngine,
    timing,
    enabled: motionEnabled,
    phase: revealPhase,
    revealDurationMs: normalizedRevealDuration,
    rootRef,
  });

  return (
    <NoiseSurface
      active={noiseVisible}
      animation={animation}
      animationEngine={effectiveAnimationEngine}
      as={as}
      ariaBusy={hasChildren ? isLoading : undefined}
      ariaHidden={resolvedAriaHidden}
      className={cn(skeletonVariants({ variant }), className)}
      height={height}
      htmlProps={{
        ...props,
        'data-variant': variant ?? undefined,
        'data-transition-phase': revealPhase === 'idle' ? undefined : revealPhase,
      }}
      loading={isLoading}
      maxNoiseCells={normalizeNumber(maxNoiseCells, DEFAULT_MAX_NOISE_CELLS, 1, 96)}
      motionEnabled={motionEnabled}
      noiseCellCount={noiseCellCount}
      noiseCellSize={normalizeNumber(noiseCellSize, DEFAULT_NOISE_CELL_SIZE, 3, 24)}
      noiseDensity={clamp(noiseDensity, 0.05, 1)}
      noiseDurationMs={normalizeNumber(noiseDurationMs, DEFAULT_NOISE_DURATION_MS, 180, 6000)}
      noiseOpacity={clamp(noiseOpacity, 0.24, 0.92)}
      noiseStaggerMs={normalizeNumber(noiseStaggerMs, 180, 0, 600)}
      revealDurationMs={normalizedRevealDuration}
      rootRef={rootRef}
      shape={shape}
      slot="skeleton"
      style={withMotionStyle(motionStyle, style)}
      transitionPhase={revealPhase}
      width={width}
      x={x}
      y={y}
    >
      {hasChildren && isLoading && label ? (
        <span className="sr-only" role="status">
          {label}
        </span>
      ) : null}
      <Content
        data-slot={hasChildren ? 'skeleton-content' : undefined}
        data-hidden={
          hideContentWhileLoading && (isLoading || revealPhase === 'prepare') ? 'true' : undefined
        }
        aria-hidden={
          hideContentWhileLoading && (isLoading || revealPhase === 'prepare') ? true : undefined
        }
        inert={hideContentWhileLoading && isLoading ? true : undefined}
        className={hasChildren ? 'ui-skeleton-content' : undefined}
      >
        {hasChildren ? children : null}
      </Content>
    </NoiseSurface>
  );
}

function SkeletonBoundary({
  animation = 'shimmer',
  animationEngine,
  motion,
  capture = true,
  captureClassName,
  captureStyle,
  children,
  className,
  contentClassName,
  contentStyle,
  fixture,
  fixtureClassName,
  fixtureStyle,
  label,
  loading,
  maxCapturedBones = DEFAULT_MAX_CAPTURED_BONES,
  maxNoiseCells = DEFAULT_MAX_NOISE_CELLS,
  name,
  noiseCellSize = DEFAULT_NOISE_CELL_SIZE,
  noiseDensity = DEFAULT_NOISE_DENSITY,
  revealDurationMs = DEFAULT_REVEAL_DURATION_MS,
  style,
  variant = 'default',
  ...props
}: SkeletonBoundaryProps) {
  const rootRef = React.useRef<HTMLDivElement>(null);
  const contentRef = React.useRef<HTMLDivElement>(null);
  const [captureResult, setCaptureResult] = React.useState<CaptureResult>({
    bones: [],
    truncated: false,
  });
  const {
    effectiveAnimationEngine,
    reduceMotion,
    motion: timing,
    motionStyle,
  } = useAnimationEngine(animationEngine, {
    motion,
    loadOptionalRuntime: false,
  });
  const normalizedRevealDuration = normalizeNumber(
    revealDurationMs,
    DEFAULT_REVEAL_DURATION_MS,
    0,
    600,
  );
  const motionEnabled = animation !== 'solid' && !reduceMotion;
  const revealPhase = useRevealPhase({
    enabled: motionEnabled && normalizedRevealDuration > 0,
    loading,
    revealDurationMs: normalizedRevealDuration,
    revealTailMs: 0,
  });
  const hasFixture = fixture !== undefined && fixture !== null;
  const shouldCapture = (loading || revealPhase === 'prepare') && !hasFixture && capture;
  const hasCaptureSource = !hasFixture;
  const normalizedMaxCapturedBones = normalizeNumber(
    maxCapturedBones,
    DEFAULT_MAX_CAPTURED_BONES,
    1,
    MAX_CAPTURED_BONES,
  );
  const normalizedMaxNoiseCells = normalizeNumber(maxNoiseCells, DEFAULT_MAX_NOISE_CELLS, 1, 96);
  const normalizedNoiseCellSize = normalizeNumber(noiseCellSize, DEFAULT_NOISE_CELL_SIZE, 3, 24);
  const normalizedNoiseDensity = clamp(noiseDensity, 0.05, 1);
  const shouldRenderLoadingLayer = loading || revealPhase !== 'idle';

  useRevealMotion({
    animatePixels: !hasFixture,
    animationEngine: effectiveAnimationEngine,
    timing,
    enabled: motionEnabled && !hasFixture,
    phase: revealPhase,
    revealDurationMs: normalizedRevealDuration,
    rootRef,
  });

  React.useLayoutEffect(() => {
    if (!shouldCapture) {
      if (hasFixture || !capture) {
        setCaptureResult((current) =>
          current.bones.length > 0 || current.truncated ? { bones: [], truncated: false } : current,
        );
      }
      return;
    }

    const root = rootRef.current;
    const content = contentRef.current;
    if (!root || !content) {
      return;
    }

    let frameId: number | null = null;
    const measure = () => {
      frameId = null;
      const next = captureBones(content, root, normalizedMaxCapturedBones);
      setCaptureResult((current) =>
        current.truncated === next.truncated && hasSameBones(current.bones, next.bones)
          ? current
          : next,
      );
    };
    const scheduleMeasure = () => {
      if (frameId === null) {
        frameId = window.requestAnimationFrame(measure);
      }
    };

    measure();

    if (typeof ResizeObserver === 'undefined') {
      return () => {
        if (frameId !== null) {
          window.cancelAnimationFrame(frameId);
        }
      };
    }

    const observer = new ResizeObserver(scheduleMeasure);
    observer.observe(root);
    observer.observe(content);
    const mutationObserver = new MutationObserver(scheduleMeasure);
    mutationObserver.observe(content, { characterData: true, childList: true, subtree: true });

    return () => {
      observer.disconnect();
      mutationObserver.disconnect();
      if (frameId !== null) {
        window.cancelAnimationFrame(frameId);
      }
    };
  }, [capture, children, hasFixture, normalizedMaxCapturedBones, shouldCapture]);

  const capturedNoiseLayer = (
    <div
      data-slot="skeleton-capture-overlay"
      data-transition-phase={revealPhase === 'idle' ? undefined : revealPhase}
      className="ui-skeleton-capture-overlay"
      aria-hidden="true"
      style={
        { '--skeleton-reveal-duration': `${normalizedRevealDuration}ms` } as React.CSSProperties
      }
    >
      <NoiseSurface
        active
        animation={animation}
        animationEngine={effectiveAnimationEngine}
        bones={captureResult.bones}
        className="ui-skeleton-capture-fill"
        loading={revealPhase !== 'reveal'}
        maxNoiseCells={normalizedMaxNoiseCells}
        motionEnabled={motionEnabled}
        noiseCellSize={normalizedNoiseCellSize}
        noiseDensity={normalizedNoiseDensity}
        noiseDurationMs={DEFAULT_NOISE_DURATION_MS}
        noiseOpacity={0.76}
        noiseStaggerMs={0}
        revealDurationMs={normalizedRevealDuration}
        shape="block"
        slot="skeleton-capture-fill"
        transitionPhase={revealPhase}
      />
    </div>
  );

  return (
    <div
      ref={rootRef}
      data-slot="skeleton-boundary"
      data-variant={variant}
      data-animation-engine={effectiveAnimationEngine}
      data-capture={shouldCapture || undefined}
      data-capture-fallback={
        shouldRenderLoadingLayer && hasCaptureSource && captureResult.bones.length === 0
          ? 'true'
          : undefined
      }
      data-capture-limit={shouldCapture ? normalizedMaxCapturedBones : undefined}
      data-capture-truncated={captureResult.truncated || undefined}
      data-captured-bones={captureResult.bones.length}
      data-has-fixture={hasFixture || undefined}
      data-loading={loading}
      data-skeleton-name={name}
      data-state={loading ? 'loading' : revealPhase === 'idle' ? 'ready' : 'revealing'}
      data-transition-phase={revealPhase === 'idle' ? undefined : revealPhase}
      className={cn(
        skeletonVariants({ variant }),
        'ui-skeleton-boundary',
        shouldRenderLoadingLayer && hasCaptureSource && 'ui-skeleton-boundary-capture',
        className,
      )}
      aria-busy={loading}
      style={withMotionStyle(motionStyle, style)}
      {...props}
    >
      {loading ? (
        <span className="sr-only" role="status" aria-busy="true">
          {label ?? t('ui.loading.named', { name })}
        </span>
      ) : null}
      {hasFixture ? (
        <>
          <div
            data-slot="skeleton-content"
            data-hidden={loading || revealPhase === 'prepare' ? 'true' : undefined}
            className={cn('ui-skeleton-boundary-content', contentClassName)}
            style={contentStyle}
            aria-hidden={loading ? true : undefined}
            inert={loading || revealPhase === 'prepare' ? true : undefined}
          >
            {children}
          </div>
          {shouldRenderLoadingLayer ? (
            <SkeletonTransitionContext.Provider value={revealPhase}>
              <div
                data-slot="skeleton-fixture"
                data-transition-phase={revealPhase === 'idle' ? undefined : revealPhase}
                className={cn('ui-skeleton-fixture', fixtureClassName)}
                style={
                  {
                    ...fixtureStyle,
                    '--skeleton-reveal-duration': `${normalizedRevealDuration}ms`,
                  } as React.CSSProperties
                }
                aria-hidden="true"
              >
                {fixture}
              </div>
            </SkeletonTransitionContext.Provider>
          ) : null}
        </>
      ) : (
        <>
          <div
            ref={contentRef}
            data-slot="skeleton-content"
            data-capture-source={capture ? 'true' : undefined}
            data-hidden={loading || revealPhase === 'prepare' ? 'true' : undefined}
            className={cn(
              'ui-skeleton-boundary-content',
              contentClassName,
              loading && 'ui-skeleton-capture-content',
              loading && captureClassName,
            )}
            style={{ ...contentStyle, ...(loading ? captureStyle : undefined) }}
            aria-hidden={loading ? true : undefined}
            inert={loading ? true : undefined}
          >
            {children}
          </div>
          {shouldRenderLoadingLayer ? capturedNoiseLayer : null}
        </>
      )}
    </div>
  );
}

export { Skeleton, SkeletonBoundary, skeletonVariants };
