/** The width the cards share inside a padded scroller. */
export function measureStyleGridWidth(element: HTMLElement) {
  const { paddingLeft, paddingRight } = getComputedStyle(element);
  return Math.max(
    0,
    element.clientWidth - (parseFloat(paddingLeft) || 0) - (parseFloat(paddingRight) || 0),
  );
}
