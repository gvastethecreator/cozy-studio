import { useEffect, type RefObject } from 'react';

/** Without pointer movement for this long, the controls over the picture fade out. */
const IDLE_MS = 2500;
const FLOATING = '.viewer-view-tools, .viewer-nav';
/** While one of these is on screen, the controls stay. Closed menus can stay in the page hidden. */
const OPEN_SURFACES = '[role="menu"], [role="tooltip"], [role="listbox"]';

/**
 * Fades the controls that float over the picture while the pointer rests. A pointer move, a key
 * or focus in the controls shows them again. The hook writes one attribute, so waiting renders
 * nothing.
 */
export function useIdleControls(rootRef: RefObject<HTMLElement | null>, enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    let timer = 0;
    const isInUse = (root: HTMLElement) => {
      const surfaces = document.querySelectorAll<HTMLElement>(OPEN_SURFACES);
      const isShown = (surface: HTMLElement) =>
        surface.checkVisibility?.({ visibilityProperty: true, opacityProperty: true }) ??
        surface.getClientRects().length > 0;
      if ([...surfaces].some(isShown)) return true;
      if (root.querySelector(':is(.viewer-view-tools, .viewer-nav):hover')) return true;
      const focused = document.activeElement;
      return Boolean(
        focused && root.contains(focused) && focused.closest(`${FLOATING}, .viewer-inspector`),
      );
    };
    const hide = () => {
      const root = rootRef.current;
      if (!root) return;
      if (isInUse(root)) {
        timer = window.setTimeout(hide, IDLE_MS);
        return;
      }
      root.dataset.idle = '';
    };
    const show = () => {
      const root = rootRef.current;
      if (root && 'idle' in root.dataset) delete root.dataset.idle;
      window.clearTimeout(timer);
      timer = window.setTimeout(hide, IDLE_MS);
    };
    const onFocus = (event: FocusEvent) => {
      if ((event.target as Element | null)?.closest?.(FLOATING)) show();
    };

    show();
    document.addEventListener('pointermove', show, { passive: true });
    document.addEventListener('pointerdown', show, { passive: true });
    document.addEventListener('keydown', show, true);
    document.addEventListener('focusin', onFocus);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('pointermove', show);
      document.removeEventListener('pointerdown', show);
      document.removeEventListener('keydown', show, true);
      document.removeEventListener('focusin', onFocus);
      const root = rootRef.current;
      if (root) delete root.dataset.idle;
    };
  }, [enabled, rootRef]);
}
