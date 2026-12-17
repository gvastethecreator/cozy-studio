import { useEffect, useRef, useState, type RefObject } from 'react';
import { useBoxSelect } from '../lib/canvas/use-box-select';
import type { Rect } from '../lib/canvas/geometry';

/** Distance from the scroll edge, in px, where a drag starts scrolling. */
const EDGE = 56;
/** Fastest auto-scroll step per frame, in px. */
const MAX_STEP = 28;

const CARD_SELECTOR = '[data-catalog-image-id]';

/**
 * Marquee selection over the Library grid. A drag that starts on empty space (gaps, padding, the
 * area under the last row) draws a box; Alt+drag also starts on a card. The box lives in the
 * surface's coordinates, which scroll with the content, and `toContent` turns it into the grid
 * layout's coordinates, so cards outside the rendered window are hit too. Shift, Ctrl or Cmd
 * adds to the selection. Dragging near the top or bottom edge scrolls.
 */
export function useGridMarquee({
  surfaceRef,
  cellsRef,
  scrollRef,
  disabled,
  onPreview,
  onCommit,
  onEmptyClick,
}: {
  /** The element the box is drawn in; it must be `position: relative` and hold the cells. */
  surfaceRef: RefObject<HTMLElement | null>;
  /** The cells container whose top-left corner is layout (0, 0). */
  cellsRef: RefObject<HTMLElement | null>;
  scrollRef: RefObject<HTMLElement | null>;
  disabled?: boolean;
  /** The live box in layout coordinates, or null when the drag ends. */
  onPreview: (rect: Rect | null, additive: boolean) => void;
  onCommit: (rect: Rect, additive: boolean) => void;
  /** A plain click on empty space, with no drag. */
  onEmptyClick?: () => void;
}) {
  const [box, setBox] = useState<Rect | null>(null);
  const latest = useRef({ onPreview, onCommit, onEmptyClick });
  useEffect(() => {
    latest.current = { onPreview, onCommit, onEmptyClick };
  });
  const modifierRef = useRef(false);
  const suppressClickRef = useRef(false);
  const activeRef = useRef(false);
  const pointerRef = useRef<{ id: number; x: number; y: number; shift: boolean } | null>(null);

  const toContent = (rect: Rect): Rect => {
    const cells = cellsRef.current;
    return {
      x: rect.x - (cells?.offsetLeft ?? 0),
      y: rect.y - (cells?.offsetTop ?? 0),
      width: rect.width,
      height: rect.height,
    };
  };

  useBoxSelect(surfaceRef, {
    disabled,
    isEmptySpace: (event) => {
      // A finger on the grid scrolls it; only a mouse or a pen draws the box.
      if (event.pointerType === 'touch') return false;
      const target = event.target as Element | null;
      if (target === surfaceRef.current || target === cellsRef.current) return true;
      return event.altKey && Boolean(target?.closest?.(CARD_SELECTOR));
    },
    onChange: (rect) => {
      // A box that ends, drawn or cancelled with Escape, is not a click on empty space.
      if (rect === null && activeRef.current) suppressClickRef.current = true;
      activeRef.current = rect !== null;
      setBox(rect);
      latest.current.onPreview(rect ? toContent(rect) : null, modifierRef.current);
    },
    onSelect: (rect, { additive }) => {
      suppressClickRef.current = true;
      latest.current.onCommit(toContent(rect), additive || modifierRef.current);
    },
  });

  useEffect(() => {
    const surface = surfaceRef.current;
    const scroller = scrollRef.current;
    if (!surface || !scroller || disabled) return;
    let frame = 0;

    // The box hook reads only pointer moves; a scroll under a still pointer needs one too.
    const replayPointer = () => {
      const pointer = pointerRef.current;
      if (!pointer || !activeRef.current) return;
      surface.dispatchEvent(
        new PointerEvent('pointermove', {
          pointerId: pointer.id,
          clientX: pointer.x,
          clientY: pointer.y,
          shiftKey: pointer.shift,
          bubbles: true,
        }),
      );
    };
    const step = () => {
      frame = 0;
      const pointer = pointerRef.current;
      if (!pointer || !activeRef.current) return;
      const bounds = scroller.getBoundingClientRect();
      const fromTop = pointer.y - bounds.top;
      const fromBottom = bounds.bottom - pointer.y;
      const speed =
        fromTop < EDGE
          ? -Math.ceil(((EDGE - Math.max(0, fromTop)) / EDGE) * MAX_STEP)
          : fromBottom < EDGE
            ? Math.ceil(((EDGE - Math.max(0, fromBottom)) / EDGE) * MAX_STEP)
            : 0;
      if (speed !== 0) {
        const before = scroller.scrollTop;
        scroller.scrollTop += speed;
        if (scroller.scrollTop !== before) replayPointer();
      }
      frame = requestAnimationFrame(step);
    };
    const onPointerDown = (event: PointerEvent) => {
      if (event.button !== 0) return;
      suppressClickRef.current = false;
      modifierRef.current = event.ctrlKey || event.metaKey || event.shiftKey;
      pointerRef.current = {
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        shift: event.shiftKey,
      };
      if (!frame) frame = requestAnimationFrame(step);
    };
    const onPointerMove = (event: PointerEvent) => {
      const pointer = pointerRef.current;
      if (!pointer || pointer.id !== event.pointerId || !event.isTrusted) return;
      pointer.x = event.clientX;
      pointer.y = event.clientY;
      pointer.shift = event.shiftKey;
    };
    const onPointerEnd = () => {
      pointerRef.current = null;
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
    };
    // A drag that ends over a card must not open or toggle it.
    const onClickCapture = (event: MouseEvent) => {
      if (suppressClickRef.current) {
        suppressClickRef.current = false;
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      if (event.target === surface || event.target === cellsRef.current) {
        if (!event.shiftKey && !event.ctrlKey && !event.metaKey) latest.current.onEmptyClick?.();
      }
    };
    // Alt+drag over an image is a box, not the browser's image drag.
    const onDragStart = (event: DragEvent) => {
      if (event.altKey) event.preventDefault();
    };

    surface.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerEnd);
    window.addEventListener('pointercancel', onPointerEnd);
    scroller.addEventListener('scroll', replayPointer, { passive: true });
    surface.addEventListener('click', onClickCapture, true);
    surface.addEventListener('dragstart', onDragStart);
    return () => {
      surface.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerEnd);
      window.removeEventListener('pointercancel', onPointerEnd);
      scroller.removeEventListener('scroll', replayPointer);
      surface.removeEventListener('click', onClickCapture, true);
      surface.removeEventListener('dragstart', onDragStart);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [surfaceRef, scrollRef, cellsRef, disabled]);

  return { box, isActiveRef: activeRef };
}
