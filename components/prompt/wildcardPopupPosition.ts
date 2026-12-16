/** Anchor a menu or chip editor on the side with enough room, inside the viewport. */
export function wildcardPopupPosition(rect: DOMRect, height = 320) {
  const width = Math.min(300, window.innerWidth - 16);
  const below = window.innerHeight - rect.bottom - 14;
  const above = rect.top - 14;
  const flip = below < height && above > below;
  return {
    'data-side': flip ? 'top' : 'bottom',
    style: {
      width,
      left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)),
      maxHeight: Math.min(height, flip ? above : below),
      ...(flip ? { bottom: window.innerHeight - rect.top + 6 } : { top: rect.bottom + 6 }),
    },
  };
}
