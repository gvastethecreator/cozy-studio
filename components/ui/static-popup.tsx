'use client';

import * as React from 'react';

import { cn } from '@/lib/utils';

/**
 * A popup's static first frame: the open popup as plain inert markup in the pre-rendered
 * page, placed under its trigger by CSS anchor positioning, so a popup shown open on load paints
 * with the page. The live native popup can only open after
 * hydration. The server renders the frame; the client keeps that HTML as it is (React does not
 * hydrate it, so it costs no hydration work) until the live popup replaces it, opened with no
 * entry, in one commit. A browser without anchor positioning shows no frame, as before.
 *
 * A root takes `staticFrame` and wraps its tree in `StaticPopupAnchor`; its trigger takes the
 * anchor's name and the open state (`useStaticTrigger`); its content renders `StaticPopupFrame`
 * instead of the live popup while `staticFrame` holds; inside the frame each part renders its own
 * markup in place (`useInStaticPopup`) with no UI SDK context.
 */

type Side = 'top' | 'bottom' | 'left' | 'right' | 'inline-start' | 'inline-end';
type Align = 'start' | 'center' | 'end';

const StaticAnchorContext = React.createContext<string | null>(null);
const StaticPopupContext = React.createContext(false);
const KEEP_HTML = { __html: '' };

/** True for a popup part rendered inside a static first frame (on the server only). */
export function useInStaticPopup() {
  return React.useContext(StaticPopupContext);
}

/** Names the anchor of a root's static first frame while `active`. */
export function StaticPopupAnchor({
  active,
  children,
}: {
  active: boolean;
  children: React.ReactNode;
}) {
  const id = React.useId();
  const name = active ? `--static-popup-${id.replace(/[^\w-]/g, '')}` : null;
  return <StaticAnchorContext.Provider value={name}>{children}</StaticAnchorContext.Provider>;
}

/** True while the root shows its static first frame: the content renders it instead of the live popup. */
export function useStaticFrame() {
  return React.useContext(StaticAnchorContext) !== null;
}

/**
 * The trigger's props while its static first frame shows: the anchor name the frame is placed
 * against, and the open state the live trigger shows (`data-popup-open`: a turned chevron, a lit
 * edge).
 */
export function useStaticTrigger<S>(style: S): {
  style: S;
  'data-popup-open'?: '';
  'data-open'?: '';
} {
  const name = React.useContext(StaticAnchorContext);
  if (!name || typeof style === 'function') return { style };
  return {
    style: { ...(style as React.CSSProperties | undefined), anchorName: name } as S,
    'data-popup-open': '',
    'data-open': '',
  };
}

/** A primitive button part in a static first frame: its `render` element, or a plain button. */
export function StaticButton({
  render,
  className,
  children,
  'aria-pressed': pressed,
  'aria-label': label,
}: {
  render?: unknown;
  className?: unknown;
  children?: unknown;
  'aria-pressed'?: React.AriaAttributes['aria-pressed'];
  'aria-label'?: string;
}) {
  if (React.isValidElement<{ children?: React.ReactNode }>(render)) {
    return children === undefined
      ? render
      : React.cloneElement(render, { children: children as React.ReactNode });
  }
  return (
    <button
      type="button"
      className={typeof className === 'string' ? className : undefined}
      aria-pressed={pressed}
      aria-label={label}
    >
      {children as React.ReactNode}
    </button>
  );
}

/** A class name a primitive part takes as a string or a function of its state: the string only. */
export function staticClass(className: unknown) {
  return typeof className === 'string' ? className : undefined;
}

/** CSS `position-area` for a popup side and align (writing mode left to right). */
function positionArea(side: Side, align: Align) {
  const block = side === 'top' || side === 'bottom';
  const along = block
    ? align === 'start'
      ? 'span-right'
      : align === 'end'
        ? 'span-left'
        : ''
    : align === 'start'
      ? 'span-bottom'
      : align === 'end'
        ? 'span-top'
        : '';
  const physical = side === 'inline-start' ? 'left' : side === 'inline-end' ? 'right' : side;
  return `${physical} ${along}`.trim();
}

/** Collision padding for the inert first frame. */
const COLLISION_PADDING = 5;

const SIDE_MARGIN: Record<Side, string> = {
  bottom: 'marginTop',
  top: 'marginBottom',
  left: 'marginRight',
  right: 'marginLeft',
  'inline-start': 'marginRight',
  'inline-end': 'marginLeft',
};

/**
 * The positioner of a static first frame: placed like the live popup (side, align, offsets,
 * the 5 px collision padding of a centred popup), with the room variables used by the live content
 * (`--available-width`, `--available-height`), above the page on the popup layer.
 */
export function StaticPopupFrame({
  side = 'bottom',
  align = 'center',
  sideOffset: sideOffsetProp,
  alignOffset: alignOffsetProp,
  matchAnchorWidth = false,
  className,
  children,
}: {
  side?: Side;
  align?: Align;
  /** A number, as the live popup takes it; an offset function places the frame at 0. */
  sideOffset?: unknown;
  alignOffset?: unknown;
  /**
   * At least as wide as the trigger, as a popup whose width reads `--anchor-width` (Select). Only
   * the anchored frame can read the anchor's size, so it takes the width and the popup fills it.
   */
  matchAnchorWidth?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  const anchor = React.useContext(StaticAnchorContext);
  const sideOffset = typeof sideOffsetProp === 'number' ? sideOffsetProp : 0;
  const alignOffset = typeof alignOffsetProp === 'number' ? alignOffsetProp : 0;
  const block = side === 'top' || side === 'bottom';
  const alignMargin =
    align === 'center' || alignOffset === 0
      ? {}
      : {
          [block
            ? align === 'start'
              ? 'marginLeft'
              : 'marginRight'
            : align === 'start'
              ? 'marginTop'
              : 'marginBottom']: alignOffset,
        };
  // A centred frame wider than the room around its trigger shifts to stay in the viewport, as
  // floating-ui's shift does; the margins keep floating-ui's 5 px collision padding from the edge.
  const collisionMargin =
    align === 'center'
      ? block
        ? { marginLeft: COLLISION_PADDING, marginRight: COLLISION_PADDING }
        : { marginTop: COLLISION_PADDING, marginBottom: COLLISION_PADDING }
      : {};
  const style: Record<string, unknown> = {
    positionAnchor: anchor ?? undefined,
    positionArea: positionArea(side, align),
    ...collisionMargin,
    [SIDE_MARGIN[side]]: sideOffset,
    ...alignMargin,
    ...(matchAnchorWidth ? { minWidth: 'anchor-size(width)' } : {}),
    '--available-width': '100vw',
    '--available-height': '100dvh',
  };
  const frame = {
    'data-slot': 'popup-static',
    inert: true,
    'aria-hidden': true,
    className: cn('fixed z-(--layer-popup) hidden supports-[anchor-name:--a]:block', className),
    style: style as React.CSSProperties,
  } as const;
  if (typeof window === 'undefined') {
    return (
      <div {...frame}>
        <StaticPopupContext.Provider value>{children}</StaticPopupContext.Provider>
      </div>
    );
  }
  return <div {...frame} suppressHydrationWarning dangerouslySetInnerHTML={KEEP_HTML} />;
}
