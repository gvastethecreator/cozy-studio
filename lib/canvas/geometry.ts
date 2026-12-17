// Vendored from the customUI registry item `geometry` (only the parts Studio uses).
export type Point = { x: number; y: number };
export type Rect = { x: number; y: number; width: number; height: number };

export function rectFromPoints(a: Point, b: Point): Rect {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(a.x - b.x),
    height: Math.abs(a.y - b.y),
  };
}

/**
 * An element's client rectangle for the length of a gesture: read once, and again only after the
 * page scrolls or resizes, or after `drop()`. It listens until the signal aborts.
 */
export function trackClientRect(element: Element, signal: AbortSignal) {
  let rect: DOMRect | null = null;
  const drop = () => {
    rect = null;
  };
  // A scroll does not bubble, so the capture phase hears every scroller around the element.
  window.addEventListener('scroll', drop, { capture: true, passive: true, signal });
  window.addEventListener('resize', drop, { signal });
  return {
    read: () => (rect ??= element.getBoundingClientRect()),
    drop,
  };
}
