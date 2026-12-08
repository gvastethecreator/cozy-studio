import * as React from 'react';
import type { Anchor, PositionProps } from '@ui-sdk/core';

type Side = 'top' | 'bottom' | 'left' | 'right';
type Align = 'start' | 'center' | 'end';

export type CollisionAvoidance =
  | {
      side?: 'flip' | 'none';
      align?: 'flip' | 'shift' | 'none';
      fallbackAxisSide?: 'start' | 'end' | 'none';
    }
  | {
      side?: 'shift' | 'none';
      align?: 'shift' | 'none';
      fallbackAxisSide?: 'start' | 'end' | 'none';
    };

export const PopupAnchorContext = React.createContext<React.RefObject<Anchor | null> | null>(null);

const opposite: Record<Side, Side> = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' };

const isVertical = (side: Side) => side === 'top' || side === 'bottom';
const clamp = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(value, Math.max(min, max)));

function physicalSide(side: PositionProps['side'], rtl: boolean): Side {
  if (side === 'start' || side === 'inline-start') return rtl ? 'right' : 'left';
  if (side === 'end' || side === 'inline-end') return rtl ? 'left' : 'right';
  return side ?? 'bottom';
}

function bounds(anchor: Anchor) {
  if ('getBoundingClientRect' in anchor) return anchor.getBoundingClientRect();
  return { x: anchor.x, y: anchor.y, width: 0, height: 0 };
}

function choosePlacement(
  anchor: ReturnType<typeof bounds>,
  size: { width: number; height: number },
  viewport: { left: number; top: number; right: number; bottom: number },
  options: PositionProps & { collisionAvoidance: CollisionAvoidance },
  rtl: boolean,
) {
  const policy = options.collisionAvoidance;
  const gap = options.sideOffset ?? 0;
  const nudge = options.alignOffset ?? 0;
  let side = physicalSide(options.side, rtl);
  let align = options.align ?? 'center';
  const room = (s: Side) =>
    s === 'top'
      ? anchor.y - viewport.top - gap
      : s === 'bottom'
        ? viewport.bottom - (anchor.y + anchor.height) - gap
        : s === 'left'
          ? anchor.x - viewport.left - gap
          : viewport.right - (anchor.x + anchor.width) - gap;
  const extent = (s: Side) => (isVertical(s) ? size.height : size.width);
  if ((policy.side ?? 'flip') === 'flip' && room(side) < extent(side)) {
    const other = opposite[side];
    if (room(other) > room(side)) side = other;
    if (room(side) < extent(side) && policy.fallbackAxisSide !== 'none') {
      const start: Side = isVertical(side) ? (rtl ? 'right' : 'left') : 'top';
      const first = policy.fallbackAxisSide === 'start' ? start : opposite[start];
      const second = opposite[first];
      const fits = [first, second].find((candidate) => room(candidate) >= extent(candidate));
      if (fits) side = fits;
    }
  }
  const vertical = isVertical(side);
  const mainMin = vertical ? viewport.top : viewport.left;
  const mainMax = (vertical ? viewport.bottom : viewport.right) - extent(side);
  const mainStart = vertical ? anchor.y : anchor.x;
  const anchorExtent = vertical ? anchor.height : anchor.width;
  let main =
    side === 'top' || side === 'left'
      ? mainStart - gap - extent(side)
      : mainStart + anchorExtent + gap;
  if (policy.side === 'shift') main = clamp(main, mainMin, mainMax);
  const acrossStart = vertical ? anchor.x : anchor.y;
  const acrossAnchor = vertical ? anchor.width : anchor.height;
  const acrossSize = vertical ? size.width : size.height;
  const acrossMin = vertical ? viewport.left : viewport.top;
  const acrossMax = (vertical ? viewport.right : viewport.bottom) - acrossSize;
  const across = (a: Align) =>
    acrossStart +
    nudge +
    (a === 'center'
      ? (acrossAnchor - acrossSize) / 2
      : (a === 'start') !== (vertical && rtl)
        ? 0
        : acrossAnchor - acrossSize);
  let cross = across(align);
  if (
    (policy.align ?? 'flip') === 'flip' &&
    align !== 'center' &&
    (cross < acrossMin || cross > acrossMax)
  ) {
    const flipped = align === 'start' ? 'end' : 'start';
    const next = across(flipped);
    const overflow = (value: number) =>
      Math.max(0, acrossMin - value) + Math.max(0, value - acrossMax);
    if (overflow(next) < overflow(cross)) {
      align = flipped;
      cross = next;
    }
  } else if (policy.align === 'shift') {
    cross = clamp(cross, acrossMin, acrossMax);
  }
  return { side, align, x: vertical ? cross : main, y: vertical ? main : cross };
}

export const customCollisionClass =
  'data-custom-side:fixed! data-custom-side:m-0! data-custom-side:[position-area:none]! data-custom-side:[inset:var(--custom-popup-inset)]! data-custom-side:origin-(--custom-popup-origin)! data-[custom-side=top]:data-[entry=css]:not-data-instant:not-data-group-instant:motion-safe:data-starting-style:translate-x-0! data-[custom-side=top]:data-[entry=css]:not-data-instant:not-data-group-instant:motion-safe:data-starting-style:translate-y-(--motion-enter-distance)! data-[custom-side=bottom]:data-[entry=css]:not-data-instant:not-data-group-instant:motion-safe:data-starting-style:translate-x-0! data-[custom-side=bottom]:data-[entry=css]:not-data-instant:not-data-group-instant:motion-safe:data-starting-style:-translate-y-(--motion-enter-distance)! data-[custom-side=left]:data-[entry=css]:not-data-instant:not-data-group-instant:motion-safe:data-starting-style:translate-y-0! data-[custom-side=left]:data-[entry=css]:not-data-instant:not-data-group-instant:motion-safe:data-starting-style:translate-x-(--motion-enter-distance)! data-[custom-side=right]:data-[entry=css]:not-data-instant:not-data-group-instant:motion-safe:data-starting-style:translate-y-0! data-[custom-side=right]:data-[entry=css]:not-data-instant:not-data-group-instant:motion-safe:data-starting-style:-translate-x-(--motion-enter-distance)!';

// Only an explicit custom collision policy takes over placement. UI SDK still owns dismissal,
// focus and the native popover lifecycle; the default path retains its untouched positioning.
export function useCustomCollisionPlacement(
  options: PositionProps & { collisionAvoidance?: CollisionAvoidance },
) {
  const anchorRef = React.useContext(PopupAnchorContext);
  const latest = React.useRef(options);
  const hasCustomPlacement = Boolean(options.collisionAvoidance);
  React.useInsertionEffect(() => {
    latest.current = options;
  });
  return React.useCallback(
    (node: HTMLElement | null) => {
      if (!node) return;
      const win = node.ownerDocument.defaultView!;
      const clear = () => {
        node.removeAttribute('data-custom-side');
        node.removeAttribute('data-custom-align');
        node.style.removeProperty('--custom-popup-inset');
        node.style.removeProperty('--custom-popup-origin');
      };
      const place = () => {
        const { collisionAvoidance, anchor: given, ...rest } = latest.current;
        if (!collisionAvoidance || node.hidden || node.hasAttribute('data-closed')) {
          clear();
          return;
        }
        const anchor =
          typeof given === 'string'
            ? node.ownerDocument.querySelector<HTMLElement>(given)
            : (given ??
              anchorRef?.current ??
              node.ownerDocument.querySelector<HTMLElement>(
                `[aria-controls="${CSS.escape(node.id)}"],[aria-describedby~="${CSS.escape(node.id)}"]`,
              ));
        if (!anchor) {
          clear();
          return;
        }
        const rect = bounds(anchor);
        const padding = rest.collisionPadding ?? 8;
        const view = win.visualViewport;
        const left = (view?.offsetLeft ?? 0) + padding;
        const top = (view?.offsetTop ?? 0) + padding;
        const right = (view?.offsetLeft ?? 0) + (view?.width ?? win.innerWidth) - padding;
        const bottom = (view?.offsetTop ?? 0) + (view?.height ?? win.innerHeight) - padding;
        const width = node.offsetWidth,
          height = node.offsetHeight;
        const p = choosePlacement(
          rect,
          { width, height },
          { left, right, top, bottom },
          { ...rest, collisionAvoidance },
          win.getComputedStyle(node).direction === 'rtl',
        );
        const originX = clamp(rect.x + rect.width / 2 - p.x, 0, width);
        const originY = clamp(rect.y + rect.height / 2 - p.y, 0, height);
        const origin =
          p.side === 'top'
            ? `${originX}px 100%`
            : p.side === 'bottom'
              ? `${originX}px 0%`
              : p.side === 'left'
                ? `100% ${originY}px`
                : `0% ${originY}px`;
        const write = (key: string, value: string) => {
          if (node.style.getPropertyValue(key) !== value) node.style.setProperty(key, value);
        };
        write('--custom-popup-inset', `${p.y}px auto auto ${p.x}px`);
        write('--custom-popup-origin', origin);
        if (node.dataset.customSide !== p.side) node.dataset.customSide = p.side;
        if (node.dataset.customAlign !== p.align) node.dataset.customAlign = p.align;
      };
      // Observe UI SDK's placement writes and own dimensions; native scroll/resize events also cover
      // an anchor leaving the viewport. Only the opt-in route has these observers.
      if (!hasCustomPlacement) return;
      const observer = new MutationObserver(place);
      observer.observe(node, {
        attributes: true,
        attributeFilter: ['hidden', 'data-open', 'data-closed', 'style'],
      });
      const resize = new ResizeObserver(place);
      resize.observe(node);
      if (anchorRef?.current instanceof HTMLElement) resize.observe(anchorRef.current);
      win.addEventListener('scroll', place, true);
      win.addEventListener('resize', place);
      win.visualViewport?.addEventListener('resize', place);
      win.visualViewport?.addEventListener('scroll', place);
      place();
      return () => {
        observer.disconnect();
        resize.disconnect();
        win.removeEventListener('scroll', place, true);
        win.removeEventListener('resize', place);
        win.visualViewport?.removeEventListener('resize', place);
        win.visualViewport?.removeEventListener('scroll', place);
        clear();
      };
    },
    [anchorRef, hasCustomPlacement],
  );
}
