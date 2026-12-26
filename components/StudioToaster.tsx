import React, { useEffect, useState, useSyncExternalStore } from 'react';
import { createToaster } from '@ui-sdk/react/toast';
import { Toaster } from '@/components/ui/toast';
import { getToastsSnapshot, removeToastFromStore, subscribeToasts } from '../contexts/toastStore';
import { useDialogPortalHost } from '../hooks/useDialogFocus';
import type { ToastMessage } from '../hooks/useToasts';
import { t } from '../lib/i18n';

/** An error stays until it is closed, or at least this long, so it can be read. */
export const MIN_ERROR_TOAST_MS = 10_000;

/** How long a message shows while nothing pauses it. 0 keeps it until it is closed. */
export function toastDuration({ type, duration = 4000 }: Pick<ToastMessage, 'type' | 'duration'>) {
  if (duration <= 0) return Infinity;
  return type === 'error' ? Math.max(duration, MIN_ERROR_TOAST_MS) : duration;
}

/** The rows that hold a dialog's actions, such as Close and Save. */
const DIALOG_ACTIONS = '.studio-dialog-actions, [data-slot$="-footer"], footer';

/**
 * How far above the viewport's bottom edge the stack sits so it clears the dialog's action row, or
 * null when there is no such row. While a message shows, a row can come in under it, such as the
 * actions of a page that opens in the dialog, so the dialog is watched until the last message leaves.
 */
function useActionsClearance(overlay: Element | null, messages: readonly unknown[]) {
  const [bottom, setBottom] = useState<number | null>(null);
  useEffect(() => {
    if (!overlay) {
      // A completion notice under the pointer pauses its timer and covers Generate.
      const footer = messages.length ? document.querySelector('.create-tool-footer') : null;
      if (!footer) {
        setBottom(null);
        return;
      }
      const clearFooter = () => {
        const bounds = footer.getBoundingClientRect();
        const stack = document.querySelector('[data-name="toaster"]')?.getBoundingClientRect();
        setBottom(
          stack && bounds.right > stack.left && bounds.top > 0
            ? Math.max(64, window.innerHeight - bounds.top + 8)
            : null,
        );
      };
      const resize = new ResizeObserver(clearFooter);
      resize.observe(footer);
      window.addEventListener('resize', clearFooter);
      return () => {
        resize.disconnect();
        window.removeEventListener('resize', clearFooter);
      };
    }
    const measure = () => {
      const actions = Array.from(overlay.querySelectorAll<HTMLElement>(DIALOG_ACTIONS))
        .filter((row) => row.getClientRects().length > 0)
        .at(-1);
      setBottom(
        actions ? Math.max(16, window.innerHeight - actions.getBoundingClientRect().top + 8) : null,
      );
    };
    measure();
    window.addEventListener('resize', measure);
    // The row slides in: its place is final when the animation ends.
    overlay.addEventListener('animationend', measure);
    const rows = messages.length > 0 ? new MutationObserver(measure) : null;
    rows?.observe(overlay, { childList: true, subtree: true });
    return () => {
      window.removeEventListener('resize', measure);
      overlay.removeEventListener('animationend', measure);
      rows?.disconnect();
    };
  }, [overlay, messages]);
  return bottom;
}

function subscribeFullscreen(listener: () => void) {
  document.addEventListener('fullscreenchange', listener);
  return () => document.removeEventListener('fullscreenchange', listener);
}

/**
 * Shows the messages of the toast store. The store keeps `addToast`, the sounds and the list that
 * other code reads; this stack owns the one timer, which pauses on pointer and focus. Closing a
 * message here removes it from the store, and removing it from the store closes it here.
 */
const StudioToaster: React.FC = () => {
  const [manager] = useState(() => createToaster<React.ReactNode>());
  const toasts = useSyncExternalStore(subscribeToasts, getToastsSnapshot, getToastsSnapshot);
  const [shown] = useState(() => new Set<string>());
  const dialog = useDialogPortalHost();
  const fullscreen = useSyncExternalStore(
    subscribeFullscreen,
    () => document.fullscreenElement,
    () => null,
  );
  // The viewer enters fullscreen inside its dialog; another modal may open above it. Inside the
  // active dialog the message stays reachable while the dialog makes the page inert.
  const overlay = dialog && !dialog.contains(fullscreen) ? dialog : (fullscreen ?? dialog);
  const clearance = useActionsClearance(overlay, toasts);

  useEffect(() => {
    const visible = toasts.filter((toast) => toast.placement !== 'status');
    const ids = new Set(visible.map((toast) => toast.id));
    for (const toast of visible) {
      if (shown.has(toast.id)) continue;
      shown.add(toast.id);
      const action = toast.action;
      manager({
        id: toast.id,
        title: toast.message,
        type: toast.type,
        duration: toastDuration(toast),
        action: action && { label: action.label, onAction: () => action.run() },
        onDismiss: () => {
          shown.delete(toast.id);
          removeToastFromStore(toast.id);
        },
      });
    }
    for (const id of shown) {
      if (ids.has(id)) continue;
      shown.delete(id);
      manager.dismiss(id);
    }
  }, [manager, shown, toasts]);

  return (
    <Toaster
      manager={manager}
      container={overlay ?? document.body}
      label={t('toast.region')}
      closeLabel={t('settings.inputNotice.dismiss')}
      pendingAnnouncement={t('library.loading')}
      className={overlay ? 'bottom-4' : 'bottom-16'}
      style={clearance === null ? undefined : { bottom: clearance }}
    />
  );
};

export default StudioToaster;
