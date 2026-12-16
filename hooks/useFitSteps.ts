import { useLayoutEffect, useState, type RefObject } from 'react';

/**
 * Gives a one-line bar what fits. It tries with everything shown, then hides one more step at a
 * time until nothing overflows: the element's `data-hide` lists the hidden steps for the CSS, and
 * the returned list lets a component name in a tooltip what lost its label.
 */
export function useFitSteps(
  ref: RefObject<HTMLElement | null>,
  steps: readonly string[],
): readonly string[] {
  const [hidden, setHidden] = useState(0);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    let width = -1;
    const overflows = () => {
      if (element.scrollWidth > element.clientWidth) return true;
      // The last item may sit on the bar's padding without making it scroll.
      const end = element.lastElementChild?.getBoundingClientRect().right ?? 0;
      const padding = parseFloat(getComputedStyle(element).paddingRight) || 0;
      return end > element.getBoundingClientRect().right - padding + 0.5;
    };
    const fit = () => {
      width = element.clientWidth;
      let count = 0;
      element.dataset.hide = '';
      while (count < steps.length && overflows()) {
        count += 1;
        element.dataset.hide = steps.slice(0, count).join(' ');
      }
      setHidden(count);
    };
    fit();
    const resize = new ResizeObserver(() => {
      if (element.clientWidth !== width) fit();
    });
    resize.observe(element);
    // Text and items that come and go change what fits; hiding by CSS does not trigger this.
    const content = new MutationObserver(fit);
    content.observe(element, { childList: true, characterData: true, subtree: true });
    let active = true;
    void document.fonts?.ready.then(() => active && fit());
    return () => {
      active = false;
      resize.disconnect();
      content.disconnect();
    };
  }, [ref, steps]);
  return steps.slice(0, hidden);
}
