import { useEffect, useRef, useSyncExternalStore } from 'react';
import { useLatestRef } from './useLatestRef';

let scrollLocks = 0;
let previousOverflow = '';
const activeDialogs: HTMLDialogElement[] = [];
const dialogListeners = new Set<() => void>();

function subscribeDialogLayer(listener: () => void) {
  dialogListeners.add(listener);
  const observer = new MutationObserver(listener);
  observer.observe(document.body, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['data-open', 'data-closed', 'aria-modal', 'open'],
  });
  return () => {
    dialogListeners.delete(listener);
    observer.disconnect();
  };
}

function activeDialogHost() {
  // UI SDK places modal content in the browser top layer. Notifications need the
  // same DOM owner to remain visible and keyboard reachable during a modal.
  const registry = Array.from(
    document.querySelectorAll<HTMLElement>('[aria-modal="true"][data-open]'),
  ).at(-1);
  return registry ?? activeDialogs.at(-1) ?? null;
}

/** Interactive notifications belong to the active modal's focus and paint layer. */
export function useDialogPortalHost() {
  return useSyncExternalStore(subscribeDialogLayer, activeDialogHost, () => null);
}

export function useDialogFocus<T extends HTMLDialogElement = HTMLDialogElement>(
  isOpen: boolean,
  onClose: () => void,
  returnFocusSelector?: string,
  initialFocusSelector?: string,
) {
  const ref = useRef<T>(null);
  const openerRef = useRef<Element | null>(null);
  const restoreFrameRef = useRef<number | null>(null);
  const close = useLatestRef(onClose);
  // The selectors are read through refs so the registration effect re-runs only when `isOpen`
  // flips. Any other re-run would close the modal and re-register it at the end of the stack,
  // putting it above its own nested dialogs in both the browser top layer and activeDialogs.
  const returnFocus = useLatestRef(returnFocusSelector);
  const initialFocus = useLatestRef(initialFocusSelector);
  useEffect(() => {
    if (!isOpen || !ref.current) return;
    if (restoreFrameRef.current !== null) cancelAnimationFrame(restoreFrameRef.current);
    const previous = openerRef.current ?? document.activeElement;
    openerRef.current = previous;
    const previousLabel = previous?.getAttribute('aria-label');
    const root = ref.current;
    if (!root.open) root.showModal();
    activeDialogs.push(root);
    for (const listener of dialogListeners) listener();
    const cancel = (event: Event) => {
      event.preventDefault();
      close.current();
    };
    // A modal owns Escape. Without this boundary the same key press also reaches a sheet or
    // dialog underneath in the document bubble phase, so one Escape closes two layers.
    const keepEscapeInDialog = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      // A nested UI-SDK dialog owns this press first; its layer code must still see it.
      if (event.target instanceof Element && event.target.closest('[aria-modal="true"][data-open]'))
        return;
      event.stopPropagation();
    };
    root.addEventListener('cancel', cancel);
    root.addEventListener('keydown', keepEscapeInDialog);
    if (scrollLocks++ === 0) {
      previousOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
    }
    const preferred = initialFocus.current
      ? root.querySelector<HTMLElement>(initialFocus.current)
      : null;
    if (
      preferred &&
      !preferred.matches(':disabled') &&
      !preferred.closest('[inert]') &&
      preferred.getClientRects().length > 0
    )
      preferred.focus();
    return () => {
      root.removeEventListener('cancel', cancel);
      root.removeEventListener('keydown', keepEscapeInDialog);
      if (root.open) root.close();
      // splice(-1, 1) would pop an unrelated dialog when this one is not registered.
      const index = activeDialogs.lastIndexOf(root);
      if (index >= 0) activeDialogs.splice(index, 1);
      for (const listener of dialogListeners) listener();
      if (--scrollLocks === 0) document.body.style.overflow = previousOverflow;
      restoreFrameRef.current = requestAnimationFrame(() => {
        restoreFrameRef.current = null;
        openerRef.current = null;
        // An exit can finish after the user has already focused another control.
        if (document.activeElement !== document.body && !root.contains(document.activeElement))
          return;
        if (previous instanceof HTMLElement && previous !== document.body && previous.isConnected)
          previous.focus();
        else if (root.isConnected && returnFocus.current)
          document.querySelector<HTMLElement>(returnFocus.current)?.focus();
        else if (root.isConnected && previousLabel)
          document
            .querySelector<HTMLElement>(`[aria-label="${CSS.escape(previousLabel)}"]`)
            ?.focus();
      });
    };
  }, [isOpen, close, returnFocus, initialFocus]);
  return ref;
}
